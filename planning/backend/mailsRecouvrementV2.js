// ─────────────────────────────────────────────────────────────────────────────
//  MAILS RECOUVREMENT v2 (01/12/2026, Marion) — lundi, quotidien, récap du vendredi soir.
//  Maquettes validées le 25/11/2026 : lundi v13, quotidien v8, vendredi v11.
//
//  Phase de test : envoyés uniquement à RECOUVREMENT_V2_DESTINATAIRES (par défaut
//  marion.d@openmedias.fr). L'ancien mail (reportRelancesQuotidien) continue tel quel.
//
//  Principe :
//  - classerFactures() : même classement que le mail actuel (mêmes exclusions, Trello prime,
//    statut choisi à la main prioritaire), plus le détail des échéances non réglées.
//  - Chaque lundi, l'objectif de la semaine et celui de la quinzaine (15 jours glissants, même
//    quinzaine que le dashboard) sont figés. (Avant le 09/12/2026 : quinzaine le lundi impair.)
//    Si le serveur démarre en cours de période, l'objectif est figé le jour même (« partiel »).
//  - Chaque passage compare le reste dû de chaque facture de l'objectif à celui du jour où
//    l'objectif a été figé : ce qui a baissé est « rentré » ; une facture passée en litige,
//    report projet, douteux (ou annulée) est « sortie ».
//  - (09/12/2026) L'objectif peut grossir, jamais baisser : chaque passage ajoute ce qui est
//    apparu depuis le figeage dans la période (nouvelle facture ou échéance, date avancée, retour
//    de litige / report, reste dû revu à la hausse). Le montant figé reste visible (montant_initial).
//  - (09/12/2026) Bloc « Rentré hier » : baisse du reste dû depuis le dernier mail (photos du jour).
//  Rien n'est écrit dans Pennylane ni dans Trello.
// ─────────────────────────────────────────────────────────────────────────────

const URL_DASH = 'https://openmedias-sales-dashboard.onrender.com/recouvrement/';
const MAX_LIGNES = 8;
const HORS_RECOUVREMENT_PL = ['draft', 'credit_note', 'cancelled', 'partially_cancelled', 'archived', 'incomplete', 'paid'];
const ANNULEES_PL = ['credit_note', 'cancelled', 'partially_cancelled', 'archived'];
const STATUTS_PHASE = ['', 'a_relancer', 'a_venir', 'en_cours', 'promesse_paiement'];

// ── Dates (jour local du serveur, comme le reste du module reports) ──
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const depuisIso = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00`);
const ajouterJours = (s, n) => { const d = depuisIso(s); d.setDate(d.getDate() + n); return iso(d); };
const ecartJours = (a, b) => Math.round((depuisIso(a) - depuisIso(b)) / 86400000); // a − b
const dateFr = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}` : '');
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const jourSemaine = (s) => depuisIso(s).getDay();

function semaineIso(s) {
  const d = depuisIso(s);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const j = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - j);
  return Math.ceil(((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / 86400000 + 1) / 7);
}
// Semaine : lundi → dimanche (09/12/2026 : échéances du week-end comprises). Quinzaine : du lundi au
// dimanche de la semaine suivante, repartant CHAQUE lundi (09/12/2026, la compta reçoit le fichier des
// 15 prochains jours tous les lundis), identique à financeQuinzaine() du dashboard et au mail actuel.
function periodes(jour) {
  const lundi = ajouterJours(jour, -((jourSemaine(jour) + 6) % 7));
  const lundiQ = lundi; // (09/12/2026) quinzaine glissante : repart chaque lundi
  return {
    semaine: { cle: `semaine:${lundi}`, type: 'semaine', debut: lundi, fin: ajouterJours(lundi, 6), finTravail: ajouterJours(lundi, 4) },
    quinzaine: { cle: `quinzaine:${lundiQ}`, type: 'quinzaine', debut: lundiQ, fin: ajouterJours(lundiQ, 13), finTravail: ajouterJours(lundiQ, 11) },
  };
}

// ── Mise en forme ──
const fmt = (n) => Math.round(n || 0).toLocaleString('fr-FR').replace(/[   ]/g, ' ') + ' €';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);
const somme = (l, k = 'montant') => l.reduce((s, r) => s + (Number(r[k]) || 0), 0);

function creerMailsRecouvrementV2({ db, sendMailOnly, claimReportOnce, empreinteHtml }) {
  const destinataires = () => (process.env.RECOUVREMENT_V2_DESTINATAIRES || 'marion.d@openmedias.fr').split(',').map((s) => s.trim()).filter(Boolean);

  // ── Tables ──
  db.prepare(`CREATE TABLE IF NOT EXISTS recouvrement_objectifs (
    cle TEXT PRIMARY KEY, type TEXT, debut TEXT, fin TEXT, fige_le TEXT, partiel INTEGER DEFAULT 0, montant REAL)`).run();
  db.prepare(`CREATE TABLE IF NOT EXISTS recouvrement_objectif_factures (
    cle TEXT, facture_id TEXT, numero TEXT, client TEXT, montant_objectif REAL, reste_initial REAL,
    reste_actuel REAL, rentre REAL DEFAULT 0, sorti REAL DEFAULT 0, sorti_motif TEXT, sorti_le TEXT, paye_le TEXT, maj_le TEXT,
    PRIMARY KEY (cle, facture_id))`).run();
  // (09/12/2026) Mails réellement envoyés par l'envoi automatique, pour les revoir tels quels (menu « Mail test »).
  db.prepare(`CREATE TABLE IF NOT EXISTS recouvrement_mails_envoyes (
    jour TEXT, quel TEXT, sujet TEXT, html TEXT, envoye_le TEXT, PRIMARY KEY (jour, quel))`).run();
  // (09/12/2026) Objectif évolutif : montant figé conservé + ajouts facture par facture.
  for (const sql of ['ALTER TABLE recouvrement_objectifs ADD COLUMN montant_initial REAL',
    'ALTER TABLE recouvrement_objectif_factures ADD COLUMN ajoute REAL DEFAULT 0',
    'ALTER TABLE recouvrement_objectif_factures ADD COLUMN ajoute_le TEXT']) { try { db.prepare(sql).run(); } catch (e) { /* colonne déjà là */ } }
  db.prepare('UPDATE recouvrement_objectifs SET montant_initial=montant WHERE montant_initial IS NULL').run();
  // (09/12/2026) Semaines déjà figées du lundi au vendredi : étendues au dimanche (les échéances du week-end s'ajoutent au passage suivant).
  db.prepare("UPDATE recouvrement_objectifs SET fin=date(debut, '+6 days') WHERE type='semaine' AND fin=date(debut, '+4 days')").run();
  db.prepare(`CREATE TABLE IF NOT EXISTS recouvrement_photos_v2 (
    jour TEXT PRIMARY KEY, en_retard REAL, nb_retard INTEGER, encours REAL, nb_encours INTEGER)`).run();
  db.prepare(`CREATE TABLE IF NOT EXISTS recouvrement_photos_factures (
    jour TEXT, facture_id TEXT, numero TEXT, client TEXT, reste REAL, categorie TEXT, PRIMARY KEY (jour, facture_id))`).run();

  // ── Rapport Trello (attendu, comme le mail actuel) ──
  function rapportTrello() {
    try {
      const trello = require('./trelloRecouvrement');
      if (trello._etat && trello._etat.board) return trello._construireRapport(db);
    } catch (e) { console.warn('[RECOUVREMENT v2] Trello :', e.message); }
    return null;
  }

  // ── Classement des factures (mêmes règles que reportRelancesQuotidien) ──
  // categorie : retard | a_venir | pdt (pas de date de tournage) | litige | report | douteux | solde | annulee | exclue
  function classerFactures(jour, rapport) {
    const r = rapport || {};
    let liste = [];
    try { liste = require('./financeRoutes').listeFacturesDashboard() || []; } catch (e) { console.warn('[RECOUVREMENT v2] factures :', e.message); }
    const decisions = new Map((r.decisionsTrello || []).map((d) => [String(d.id), d]));
    const scp = new Set((r.scp || []).map((x) => String(x.facture)));
    // (10/12/2026) Comme le dashboard : carte Trello dans ANNULATIONS (ou étiquette « clôture dossier ») sans reste
    // réel → annulée (Madity F7425 était comptée dans l'objectif) ; virements notés dans Trello → reste attendu.
    const listes = new Map((r.listesFactures || []).map((x) => [String(x.id), String(x.l || '')]));
    const clotures = new Set((r.etiquettesFactures || []).filter((x) => (x.e || []).some((e) => /cl[oô]ture\s+dossier/i.test(e.n || ''))).map((x) => String(x.id)));
    const partiels = new Map((r.partielsTrello || []).map((x) => [String(x.id), Number(x.montantTrello) || 0]));
    const relances = new Map(); const promesses = new Map();
    for (const x of (r.commentairesFatima || [])) {
      const cs = x.c || [];
      const der = cs.filter((c) => (c.relance || c.promesse) && c.date).map((c) => String(c.date)).sort().pop();
      if (der) relances.set(String(x.id), der);
      const dp = cs.filter((c) => c.promesse && c.dp).map((c) => String(c.dp).slice(0, 10)).sort().pop();
      if (dp) promesses.set(String(x.id), dp);
    }
    const out = [];
    for (const f of liste) {
      const id = String(f.id);
      const numero = String(f.invoiceNumber || '');
      const base = { id, numero, client: f.customerName || '', clientId: f.customerId != null ? String(f.customerId) : '' };
      if (numero === 'F5885' || scp.has(numero) || /groupe\s*scp/i.test(f.customerName || '')) { out.push({ ...base, categorie: 'exclue', reste: 0 }); continue; }
      if ((f.dateEmission || '') < '2025-01-01') { out.push({ ...base, categorie: 'exclue', reste: 0 }); continue; }
      if (f.status && ANNULEES_PL.includes(f.status)) { out.push({ ...base, categorie: 'annulee', reste: 0 }); continue; }
      if (f.status && HORS_RECOUVREMENT_PL.includes(f.status)) { out.push({ ...base, categorie: 'solde', reste: 0 }); continue; }
      let statut = f.internalStatus || '';
      let reste = Number(f.remainingAmountTtc != null ? f.remainingAmountTtc : (f.remainingAmount || 0)) || 0;
      const d = decisions.get(id);
      if (d) {
        if (!f.statutManuelLe && ['solde', 'report_projet', 'litige', 'pas_de_date_tournage'].includes(d.statut)) statut = d.statut;
        // (07/12/2026) étiquette « Pas de date de tournage » retirée : la facture reprend son état réel
        if (d.finPasDeDate && statut === 'pas_de_date_tournage' && (!f.statutManuelLe || String(f.statutManuelLe) < String(d.finPasDeDate))) statut = d.statutCarte === 'report_projet' ? 'report_projet' : '';
        if (d.resteReel != null) reste = Number(d.resteReel);
      }
      // (10/12/2026, F7111 Richard Avocat) virements notés un à un dans Trello : plus précis qu'une étiquette « règlement X % ».
      if (statut !== 'solde' && partiels.has(id)) { const ttc = Number(f.amountTtc) || 0; const pl = Number(f.remainingAmountTtc != null ? f.remainingAmountTtc : (f.remainingAmount || 0)) || 0;
        const regle = Math.max(ttc - pl, partiels.get(id)); const rp = Math.round((ttc - regle) * 100) / 100; if (rp > 0.5 && Math.abs(rp - reste) > 0.5) reste = rp; }
      if (/^\s*annulations?\s*$/i.test(listes.get(id) || '') || clotures.has(id)) { out.push({ ...base, categorie: 'annulee', reste: 0 }); continue; }
      // (10/12/2026, point compta) « Pas de date de tournage » supprimé : ces factures reprennent le suivi normal.
      if (statut === 'pas_de_date_tournage') statut = '';
      if (statut === 'solde' || !(reste > 0.5)) { out.push({ ...base, categorie: 'solde', reste: 0 }); continue; }
      if (statut === 'litige') { out.push({ ...base, categorie: 'litige', reste }); continue; }
      if (statut === 'report_projet') { out.push({ ...base, categorie: 'report', reste }); continue; }
      if (statut === 'douteux') { out.push({ ...base, categorie: 'douteux', reste }); continue; }
      if (statut === 'pas_de_date_tournage') { out.push({ ...base, categorie: 'pdt', reste }); continue; }
      if (!STATUTS_PHASE.includes(statut)) { out.push({ ...base, categorie: 'exclue', reste: 0 }); continue; }

      // Échéances non réglées, avec leur montant : échéancier Pennylane (mention spéciale)
      // s'il existe et que Trello n'a pas recalculé les parts payées ; sinon échéance de la
      // facture + échéances ajoutées dans le dashboard ; sinon la date d'échéance de la facture.
      let echeances = [];
      const acomptes = (!(d && d.resteReel != null) && !(f.installments || []).length && f.echeancesPennylane && f.echeancesPennylane.acomptes) || [];
      // (02/12/2026) Échéances marquées réglées à la main dans le dashboard (demande n°9) : plus dues.
      const regleesMain = new Set((f.echeancesReglees || []).map((x) => Number(x.rang)));
      const ouverts = acomptes.filter((a) => a.etat !== 'soldee' && a.date && !regleesMain.has(Number(a.rang)));
      if (ouverts.length) {
        echeances = ouverts.map((a) => ({ date: String(a.date).slice(0, 10), montant: a.resteAPayer != null ? Number(a.resteAPayer) : (a.montant != null ? Number(a.montant) : null) }));
      } else if ((f.installments || []).length) {
        const its = f.installments.filter((it) => Number(it.solde) > 0.5 && it.dueDate);
        const partFacture = Math.max(0, reste - its.reduce((s, it) => s + Number(it.solde), 0));
        if (partFacture > 0.5 && f.deadline) echeances.push({ date: String(f.deadline).slice(0, 10), montant: partFacture });
        for (const it of its) echeances.push({ date: String(it.dueDate).slice(0, 10), montant: Number(it.solde) });
      }
      if (!echeances.length && f.deadline) echeances.push({ date: String(f.deadline).slice(0, 10), montant: reste });
      echeances.sort((a, b) => (a.date < b.date ? -1 : 1));
      // Montants manquants ou supérieurs au reste dû (Trello « 1/2 payé »…) : ramenés au reste dû.
      let cumul = 0;
      for (const e of echeances) {
        if (e.montant == null) e.montant = Math.max(0, reste - cumul);
        e.montant = Math.max(0, Math.min(e.montant, reste - cumul));
        cumul += e.montant;
      }
      const resteNonDate = Math.max(0, reste - cumul); // part sans date : comptée sur la dernière échéance
      if (resteNonDate > 0.5 && echeances.length) echeances[echeances.length - 1].montant += resteNonDate;

      let joursRetard = Number(f.daysLate) || 0;
      for (const e of echeances) { if (e.montant > 0.5 && e.date < jour) { joursRetard = Math.max(joursRetard, ecartJours(jour, e.date)); break; } }
      const derniere = [relances.get(id), f.lastRelanceAt].filter(Boolean).map(String).sort().pop() || null;
      const datePromesse = statut === 'promesse_paiement' || promesses.has(id) ? (promesses.get(id) || null) : null;
      out.push({
        ...base, categorie: joursRetard > 0 ? 'retard' : 'a_venir', reste, joursRetard, echeances,
        derniereRelance: derniere, promesse: statut === 'promesse_paiement' || !!datePromesse, datePromesse,
      });
    }
    return out;
  }

  // Montant dû d'ici une date (échéances passées comprises), pour une facture classée.
  const duJusqua = (f, date) => (f.echeances || []).filter((e) => e.date <= date).reduce((s, e) => s + e.montant, 0);
  const duLe = (f, date) => (f.echeances || []).filter((e) => e.date === date).reduce((s, e) => s + e.montant, 0);
  const actives = (cl) => cl.filter((f) => f.categorie === 'retard' || f.categorie === 'a_venir');

  // ── Objectifs ──
  // Objectif = factures en retard + échéances jusqu'à la fin de la période. Une facture dont
  // la promesse de paiement est datée après la fin de la période n'est pas attendue : exclue.
  function composerObjectif(cl, periode) {
    const lignes = [];
    for (const f of actives(cl)) {
      if (f.datePromesse && f.datePromesse > periode.fin) continue;
      const m = duJusqua(f, periode.fin);
      if (m > 0.5) lignes.push({ f, montant: Math.round(m * 100) / 100 });
    }
    return lignes;
  }
  function figerObjectif(periode, cl, jour) {
    const existe = db.prepare('SELECT * FROM recouvrement_objectifs WHERE cle=?').get(periode.cle);
    if (existe) return existe;
    const lignes = composerObjectif(cl, periode);
    const partiel = jour !== periode.debut ? 1 : 0;
    const ins = db.prepare('INSERT OR IGNORE INTO recouvrement_objectif_factures (cle,facture_id,numero,client,montant_objectif,reste_initial,reste_actuel,maj_le) VALUES (?,?,?,?,?,?,?,?)');
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO recouvrement_objectifs (cle,type,debut,fin,fige_le,partiel,montant,montant_initial) VALUES (?,?,?,?,?,?,?,?)')
        .run(periode.cle, periode.type, periode.debut, periode.fin, jour, partiel, somme(lignes), somme(lignes));
      for (const { f, montant } of lignes) ins.run(periode.cle, f.id, f.numero, f.client, montant, f.reste, f.reste, jour);
    })();
    console.log(`[RECOUVREMENT v2] objectif ${periode.cle} figé le ${jour}${partiel ? ' (partiel)' : ''} : ${Math.round(somme(lignes))} € (${lignes.length} factures)`);
    return db.prepare('SELECT * FROM recouvrement_objectifs WHERE cle=?').get(periode.cle);
  }
  // Rentré / sorti, facture par facture, par rapport au jour où l'objectif a été figé.
  // (09/12/2026) Puis ajouts : l'objectif grossit de ce qui est devenu dû dans la période depuis
  // le figeage ; il ne baisse jamais (ce qui est payé ou sorti est déduit du reste, pas de l'objectif).
  function suivreObjectif(cle, cl, jour) {
    const parId = new Map(cl.map((f) => [f.id, f]));
    const o0 = db.prepare('SELECT * FROM recouvrement_objectifs WHERE cle=?').get(cle);
    const fin = o0 ? o0.fin : jour;
    const lignes = db.prepare('SELECT * FROM recouvrement_objectif_factures WHERE cle=?').all(cle);
    const maj = db.prepare('UPDATE recouvrement_objectif_factures SET reste_initial=?, montant_objectif=?, ajoute=?, ajoute_le=?, reste_actuel=?, rentre=?, sorti=?, sorti_motif=?, sorti_le=?, paye_le=?, maj_le=? WHERE cle=? AND facture_id=?');
    const ins = db.prepare('INSERT OR IGNORE INTO recouvrement_objectif_factures (cle,facture_id,numero,client,montant_objectif,reste_initial,reste_actuel,ajoute,ajoute_le,maj_le) VALUES (?,?,?,?,?,?,?,?,?,?)');
    const attendu = (f) => ((f.categorie === 'retard' || f.categorie === 'a_venir') && !(f.datePromesse && f.datePromesse > fin) ? duJusqua(f, fin) : 0);
    let ajout = 0;
    db.transaction(() => {
      const vus = new Set();
      for (const l of lignes) {
        vus.add(String(l.facture_id));
        const f = parId.get(String(l.facture_id));
        const cat = f ? f.categorie : 'solde';
        if (cat === 'exclue') continue; // sortie du périmètre pour une autre raison : on garde le dernier état connu
        const resteActuel = f ? Number(f.reste) || 0 : 0;
        let resteInitial = l.reste_initial;
        let rentre = l.rentre || 0;
        if (resteActuel > resteInitial + 0.5 && cat !== 'annulee') resteInitial = resteActuel + rentre; // reste revu à la hausse : le rentré déjà constaté est gardé
        else if (cat !== 'annulee') rentre = Math.min(l.montant_objectif, Math.max(0, resteInitial - resteActuel));
        let montantObj = l.montant_objectif; let ajoute = l.ajoute || 0; let ajouteLe = l.ajoute_le;
        let motif = { litige: 'litige', report: 'report projet', douteux: 'douteux', annulee: 'annulée (avoir)' }[cat] || null;
        let sorti = motif ? Math.max(0, montantObj - rentre) : 0;
        if (!motif && f) {
          const besoin = rentre + attendu(f);
          if (besoin > montantObj + 0.5) { const d = Math.round((besoin - montantObj) * 100) / 100; montantObj += d; ajoute += d; ajouteLe = jour; ajout += d; }
          else if (besoin < montantObj - 0.5) {
            // (09/12/2026) Échéance décalée après la fin de la période (ou promesse datée après) sans paiement :
            // le montant sort du reste ; il revient si la date est ramenée dans la période.
            sorti = Math.round((montantObj - besoin) * 100) / 100;
            const apres = (f.echeances || []).map((e) => e.date).filter((d) => d > fin).sort()[0];
            motif = f.datePromesse && f.datePromesse > fin ? `promesse au ${dateFr(f.datePromesse)}` : apres ? `reportée au ${dateFr(apres)}` : 'reportée après la période';
          }
        }
        const payeLe = rentre > (l.rentre || 0) + 0.5 ? jour : l.paye_le;
        maj.run(resteInitial, montantObj, ajoute, ajouteLe, resteActuel, rentre, sorti, motif, motif ? (l.sorti_le || jour) : null, payeLe, jour, cle, l.facture_id);
      }
      // Factures entrées dans la période depuis le figeage.
      for (const f of cl) {
        if (vus.has(f.id)) continue;
        const m = Math.round(attendu(f) * 100) / 100;
        if (m > 0.5) { ins.run(cle, f.id, f.numero, f.client, m, f.reste, f.reste, m, jour, jour); ajout += m; }
      }
      if (ajout > 0.5) db.prepare('UPDATE recouvrement_objectifs SET montant=montant+? WHERE cle=?').run(Math.round(ajout * 100) / 100, cle);
    })();
    const o = db.prepare('SELECT * FROM recouvrement_objectifs WHERE cle=?').get(cle);
    const ls = db.prepare('SELECT * FROM recouvrement_objectif_factures WHERE cle=?').all(cle);
    const rentre = somme(ls, 'rentre'); const sorti = somme(ls, 'sorti');
    const ajoutes = ls.filter((l) => (l.ajoute || 0) > 0.5);
    return { ...o, lignes: ls, rentre, sorti, ajoute: somme(ajoutes, 'ajoute'), nbAjouts: ajoutes.length, reste: Math.max(0, (o ? o.montant : 0) - rentre - sorti) };
  }

  // ── Photos (comparaison à 7 jours + paiements hors objectif) ──
  // (09/12/2026) Première photo du jour conservée (celle du mail de 9 h) : un aperçu dans la journée ne la
  // remplace pas, sinon les paiements entre 9 h et l'aperçu disparaîtraient de « Rentré hier » le lendemain.
  function photographier(jour, cl) {
    const enRetard = cl.filter((f) => f.categorie === 'retard');
    const encours = cl.filter((f) => ['retard', 'a_venir', 'pdt'].includes(f.categorie));
    db.prepare('INSERT OR IGNORE INTO recouvrement_photos_v2 (jour,en_retard,nb_retard,encours,nb_encours) VALUES (?,?,?,?,?)')
      .run(jour, somme(enRetard, 'reste'), enRetard.length, somme(encours, 'reste'), encours.length);
    const ins = db.prepare('INSERT OR IGNORE INTO recouvrement_photos_factures (jour,facture_id,numero,client,reste,categorie) VALUES (?,?,?,?,?,?)');
    db.transaction(() => {
      for (const f of cl) if (f.reste > 0.5) ins.run(jour, f.id, f.numero, f.client, f.reste, f.categorie);
      db.prepare('DELETE FROM recouvrement_photos_factures WHERE jour < ?').run(ajouterJours(jour, -45));
    })();
  }
  function photoIl7Jours(jour) {
    return db.prepare('SELECT * FROM recouvrement_photos_v2 WHERE jour <= ? AND jour >= ? ORDER BY jour DESC LIMIT 1').get(ajouterJours(jour, -7), ajouterJours(jour, -10)) || null;
  }
  // (09/12/2026) Rentré depuis le dernier mail : baisse du reste dû entre la photo du dernier jour
  // ouvré (avant aujourd'hui) et maintenant. Litiges, reports, douteux, avoirs et annulées exclus.
  function rentresDepuisHier(jour, cl) {
    const ref = db.prepare("SELECT DISTINCT jour FROM recouvrement_photos_factures WHERE jour < ? AND jour >= ? ORDER BY jour DESC").all(jour, ajouterJours(jour, -7))
      .map((x) => x.jour).find((j) => jourSemaine(j) >= 1 && jourSemaine(j) <= 5);
    if (!ref) return { ref: null, lignes: [] };
    const avant = new Map(db.prepare('SELECT * FROM recouvrement_photos_factures WHERE jour=?').all(ref).map((x) => [String(x.facture_id), x]));
    const lignes = [];
    for (const f of cl) {
      const a = avant.get(f.id);
      if (!a || ['litige', 'report', 'douteux', 'annulee', 'exclue'].includes(f.categorie)) continue;
      if (['litige', 'report', 'douteux'].includes(a.categorie)) continue;
      const baisse = (Number(a.reste) || 0) - (Number(f.reste) || 0);
      if (baisse > 0.5) lignes.push({ ...f, montant: Math.round(baisse * 100) / 100, resteApres: Number(f.reste) || 0 });
    }
    return { ref, lignes: lignes.sort((x, y) => y.montant - x.montant) };
  }
  // Paiements de la semaine sur des factures hors objectif (paiement en avance).
  function rentresHorsObjectif(debut, cl, cleSemaine) {
    const dansObj = new Set(db.prepare('SELECT facture_id FROM recouvrement_objectif_factures WHERE cle=?').all(cleSemaine).map((x) => String(x.facture_id)));
    const jourRef = db.prepare('SELECT MIN(jour) AS j FROM recouvrement_photos_factures WHERE jour >= ?').get(debut);
    if (!jourRef || !jourRef.j) return [];
    const avant = new Map(db.prepare('SELECT * FROM recouvrement_photos_factures WHERE jour=?').all(jourRef.j).map((x) => [String(x.facture_id), x]));
    const out = [];
    for (const f of cl) {
      if (dansObj.has(f.id)) continue;
      const a = avant.get(f.id);
      if (!a || ['litige', 'report', 'douteux', 'annulee', 'exclue'].includes(f.categorie)) continue;
      const baisse = (Number(a.reste) || 0) - (Number(f.reste) || 0);
      if (baisse > 0.5) out.push({ numero: f.numero, client: f.client, montant: baisse });
    }
    return out.sort((a, b) => b.montant - a.montant);
  }

  // ── Briques HTML (mêmes que les maquettes validées) ──
  const COUL = { quinz: '#7c3aed', sem: '#4338ca', auj: '#ea580c', reste: '#2563eb', retard: '#dc2626', encours: '#1e293b', vert: '#16a34a' };
  const lien = (n) => `<a href="${URL_DASH}?facture=${encodeURIComponent(n)}" target="_blank" rel="noopener" style="color:#2563eb;text-decoration:underline">${esc(n)}</a>`;
  const pastille = (c) => `<span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:${c};margin-right:8px;vertical-align:middle"></span>`;
  const badge = (fond, texte, t) => ` <span style="display:inline-block;padding:1px 6px;border-radius:8px;background:${fond};color:${texte};font-size:11px;font-weight:bold">${t}</span>`;
  const barre = (p, h = 8) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${p > 0 ? `<td style="background:${COUL.vert};height:${h}px;width:${p}%;font-size:0;line-height:0">&nbsp;</td>` : ''}<td style="background:#e2e8f0;height:${h}px;font-size:0;line-height:0">&nbsp;</td></tr></table>`;
  const evolution = (actuel, avant, jourAvant) => {
    if (!avant || !(avant > 0)) return '';
    const v = ((actuel - avant) / avant) * 100;
    const bon = v <= 0;
    const t = `${v >= 0 ? '▲ +' : '▼ −'}${Math.abs(v).toFixed(1).replace('.', ',')} %`;
    return ` <span style="display:inline-block;margin-left:6px;padding:1px 6px;border-radius:8px;background:${bon ? '#dcfce7' : '#fee2e2'};color:${bon ? '#15803d' : '#b91c1c'};font-size:11px;font-weight:bold;vertical-align:middle">${t} vs ${dateFr(jourAvant)}</span>`;
  };
  const ligneT = (c, label, sous, v, opts = {}) => {
    const fond = opts.fond ? `background:${opts.fond};` : '';
    const pad = opts.fond ? '11px 12px' : '8px 12px';
    const legende = (Array.isArray(sous) ? sous : [sous]).filter(Boolean).map((t, i) => `<span style="font-size:11px;line-height:15px;color:${i === 0 ? '#64748b' : '#94a3b8'};display:block;padding-left:18px${i === 0 ? ';margin-top:2px' : ''}">${t}</span>`).join('');
    return `<tr><td style="padding:${pad};border-top:1px solid #e2e8f0;${fond}font-size:13px;color:#0f172a">${pastille(c)}${opts.fond ? `<strong>${label}</strong>` : label}${legende}</td><td style="padding:${pad};border-top:1px solid #e2e8f0;${fond}text-align:right;white-space:nowrap;font-size:${opts.grand ? 17 : 15}px;font-weight:bold;color:${c}">${v == null ? '—' : fmt(v)}${opts.pill || ''}</td></tr>${opts.barre !== undefined ? `<tr><td colspan="2" style="padding:0 12px 10px;${fond}">${barre(opts.barre)}</td></tr>` : ''}`;
  };
  const tableau = (titre, lignes) => `<tr><td style="padding:0 0 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden"><tr><td colspan="2" style="padding:8px 12px;background:#f8fafc;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#64748b;font-weight:bold">${titre}</td></tr>${lignes.join('')}</table></td></tr>`;
  const titreBloc = (c, texte, nb, montant, sous = '') => `<tr><td style="padding:18px 0 6px"><span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:${c};margin-right:6px"></span><strong style="font-size:15px;color:#0f172a">${texte}</strong> <span style="color:#64748b;font-size:13px">· ${nb} · ${fmt(montant)}</span>${sous ? `<br><span style="font-size:12px;color:#94a3b8">${sous}</span>` : ''}</td></tr>`;
  const ligneFacture = (r, detail, c, tag = '') => `<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-bottom:1px solid #eef2f7"><tr><td style="padding:8px 4px;font-size:14px;color:#0f172a">${esc(r.client)}${tag}<br><span style="font-size:12px;color:#64748b">${lien(r.numero)} · ${detail}</span></td><td style="padding:8px 4px;text-align:right;white-space:nowrap;font-size:14px;font-weight:bold;color:${c}">${fmt(r.montant)}</td></tr></table></td></tr>`;
  const plus = (l, mot) => (l.length > MAX_LIGNES ? `<tr><td style="padding:8px 4px;font-size:12px;color:#64748b">+ ${l.length - MAX_LIGNES} autre${l.length - MAX_LIGNES > 1 ? 's' : ''} ${mot} (${fmt(somme(l.slice(MAX_LIGNES)))}) dans le dashboard</td></tr>` : '');
  const vide = (t) => `<tr><td style="padding:8px 4px;font-size:13px;color:#64748b">${t}</td></tr>`;
  const HORS = 'Hors litiges, reports projet et douteux.';

  function enveloppe(sousTitre, haut, corps, cl, mention) {
    const parCat = (c) => { const l = cl.filter((f) => f.categorie === c); return `${l.length} ${c === 'report' ? 'report' + (l.length > 1 ? 's' : '') + ' projet' : c + (l.length > 1 ? 's' : '')} (${fmt(somme(l, 'reste'))})`; };
    const notes = `<tr><td style="padding:12px 4px 0;font-size:11px;line-height:16px;color:#94a3b8">Suivis à part, exclus de tous les chiffres et blocs ci-dessus : ${parCat('litige')} · ${parCat('report')} · ${parCat('douteux')}. Également exclus partout : factures du Groupe SCP, factures émises avant 2025, brouillons, avoirs et factures annulées.${mention ? `<br><strong style="color:#b45309">${mention}</strong>` : ''}</td></tr>`;
    const bouton = `<tr><td style="padding:22px 0 4px;text-align:center"><a href="${URL_DASH}" target="_blank" rel="noopener" style="display:inline-block;background:#1e293b;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:11px 22px;border-radius:8px">Ouvrir le recouvrement</a></td></tr>`;
    return `<div style="background:#f1f5f9;padding:16px 8px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:#1e293b;padding:16px 18px;color:#ffffff"><span style="font-size:18px;font-weight:bold">💶 Recouvrement</span><br><span style="font-size:13px;color:#cbd5e1">${sousTitre}</span></td></tr>
<tr><td style="padding:16px 16px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${haut}</table></td></tr>
<tr><td style="padding:0 16px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${corps}${bouton}${notes}</table></td></tr>
</table>${empreinteHtml ? empreinteHtml('recouvrement v2') : ''}</div>`;
  }

  // Lignes et blocs communs
  const fige = (o) => (o ? `Fixé le ${JOURS[jourSemaine(o.fige_le)]} ${dateFr(o.fige_le)}${o.partiel ? ' (en cours de période : les paiements reçus avant ce jour ne sont pas comptés)' : ''}.` : 'Pas encore fixé.');
  // (09/12/2026) Ajouts depuis le figeage (nouvelles factures ou échéances, dates avancées, montants revus).
  const ajouts = (o) => (o && o.ajoute > 0.5 ? `Fixé à ${fmt(o.montant_initial != null ? o.montant_initial : o.montant - o.ajoute)} le ${dateFr(o.fige_le)} + ${fmt(o.ajoute)} ajoutés depuis (${o.nbAjouts} facture${o.nbAjouts > 1 ? 's' : ''} ou échéance${o.nbAjouts > 1 ? 's' : ''} entrée${o.nbAjouts > 1 ? 's' : ''} dans la période).` : '');
  const lObjQuinz = (o, fond) => ligneT(COUL.quinz, 'Objectif de la quinzaine', [`= Factures en retard le ${dateFr(o && o.fige_le)} + échéances du ${dateFr(o && o.debut)} au ${dateFr(o && o.fin)}.`, ajouts(o), `${fige(o)} ${HORS}`], o ? o.montant : null, fond ? { fond: '#f5f3ff' } : {});
  const lObjSem = (o, fond) => ligneT(COUL.sem, 'Objectif de la semaine', [`= Factures en retard le ${dateFr(o && o.fige_le)} + échéances du ${dateFr(o && o.debut)} au ${dateFr(o && o.fin)}.`, ajouts(o), `${fige(o)} ${HORS}`], o ? o.montant : null, fond ? { fond: '#eef2ff' } : {});
  const lAujourdhui = (jour, montant, fort) => ligneT(COUL.auj, 'Aujourd’hui', [`Reste dû des factures à échéance ce ${JOURS[jourSemaine(jour)]} ${dateFr(jour)}.`, 'Acomptes d’échéancier du jour inclus.'], montant, fort ? { fond: '#fff7ed', grand: true } : {});
  const lReste = (s, quoi, coul, debutTxt, jusqua) => ligneT(coul, `Reste de la ${quoi}`, [`= Objectif de la ${quoi} − rentré du ${debutTxt} à ${jusqua} (${fmt(s.rentre)}) − passé en litige, report projet, douteux ou échéance reportée après la période depuis le ${dateFr(s.fige_le)} (${fmt(s.sorti)}).`, 'Recalculé chaque matin. Ce qui n’est pas rentré les jours précédents y reste compté.'], s.reste);
  const lRetard = (cl, photo7) => { const v = somme(cl.filter((f) => f.categorie === 'retard'), 'reste'); return ligneT(COUL.retard, 'En retard', ['Reste dû des factures dont l’échéance est passée, avec ou sans promesse de paiement.', `Acomptes d’échéancier échus inclus. ${HORS}`], v, { pill: evolution(v, photo7 && photo7.en_retard, photo7 && photo7.jour) }); };
  const lEncours = (cl, photo7) => { const v = somme(cl.filter((f) => ['retard', 'a_venir', 'pdt'].includes(f.categorie)), 'reste'); return ligneT(COUL.encours, 'Encours total', ['Reste dû de toutes les factures, en retard ou à venir, quelle que soit la date d’échéance.', HORS], v, { pill: evolution(v, photo7 && photo7.encours, photo7 && photo7.jour) }); };

  const clientsEnRetard = (cl) => { const m = new Map(); for (const f of cl) if (f.categorie === 'retard' && f.clientId && !m.has(f.clientId)) m.set(f.clientId, f.numero); return m; };
  function blocAujourdhui(cl, jour) {
    const enRetard = clientsEnRetard(cl);
    const l = actives(cl).map((f) => ({ ...f, montant: duLe(f, jour) })).filter((f) => f.montant > 0.5).sort((a, b) => b.montant - a.montant);
    return titreBloc(COUL.auj, 'À encaisser aujourd’hui', l.length, somme(l), `échéance ce ${JOURS[jourSemaine(jour)]} ${dateFr(jour)}`)
      + (l.length ? l.slice(0, MAX_LIGNES).map((f) => ligneFacture(f, 'échéance aujourd’hui', COUL.auj, enRetard.has(f.clientId) && enRetard.get(f.clientId) !== f.numero ? badge('#fee2e2', '#b91c1c', `client en retard (${esc(enRetard.get(f.clientId))})`) : '')).join('') + plus(l, 'à encaisser') : vide('Aucune échéance aujourd’hui.'));
  }
  const libHier = (ref, jour) => (ref && ajouterJours(jour, -1) !== ref ? `depuis ${JOURS[jourSemaine(ref)]}` : 'hier');
  const lRentreHier = (rh, jour) => ligneT(COUL.vert, `Rentré ${libHier(rh.ref, jour)}`, [rh.ref ? `Paiements constatés entre le mail du ${JOURS_COURTS[jourSemaine(rh.ref)]} ${dateFr(rh.ref)} et ce matin 9 h, sur toutes les factures.` : 'Pas encore de point de comparaison.', HORS], rh.ref ? somme(rh.lignes) : null);
  function blocRentreHier(rh, jour) {
    if (!rh.ref) return '';
    const l = rh.lignes;
    return titreBloc(COUL.vert, `Rentré ${libHier(rh.ref, jour)}`, l.length, somme(l), `paiements constatés depuis le mail du ${JOURS_COURTS[jourSemaine(rh.ref)]} ${dateFr(rh.ref)} · du plus gros au plus petit`)
      + (l.length ? l.slice(0, MAX_LIGNES).map((f) => ligneFacture(f, f.resteApres > 0.5 ? `paiement partiel · reste ${fmt(f.resteApres)}` : 'soldée', COUL.vert, f.resteApres > 0.5 ? badge('#fef9c3', '#854d0e', 'partiel') : '')).join('') + plus(l, 'rentrées') : vide('Aucun paiement constaté.'));
  }
  function blocRetard(cl, jour) {
    const l = cl.filter((f) => f.categorie === 'retard').map((f) => ({ ...f, montant: f.reste })).sort((a, b) => b.joursRetard - a.joursRetard || b.montant - a.montant);
    // (09/12/2026) Relancée = relance notée pour l'échéance en cours (au plus tôt 14 jours avant la 1re échéance
    // non réglée) : reste « relancée » jusqu'au paiement, comme dans le dashboard.
    // (10/12/2026, point compta) Relance AVANT l'échéance (J-7, J-3) : valable jusqu'au jour de l'échéance. Échéance passée :
    // « à relancer » tous les 7 jours de retard (J+7, J+14…).
    const recent = (f) => { if (!f.derniereRelance) return false; const e = (f.echeances || []).find((x) => x.montant > 0.5);
      const r = String(f.derniereRelance).slice(0, 10); if (!e) return r < '2026-12-11' ? true : jour < ajouterJours(r, 7);
      if (r < ajouterJours(e.date, -14)) return false;
      if (r < '2026-12-11') return true; // relance d'avant le 11/12/2026 : règle d'avant, « Relancé » jusqu'au paiement
      if (r < e.date) return jour < e.date;
      // retard : « à relancer » tous les 7 jours de retard (J+7, J+14…), une relance vaut jusqu'au palier suivant
      const ecart = Math.round((new Date(r + 'T12:00:00') - new Date(e.date + 'T12:00:00')) / 86400000);
      return jour < ajouterJours(e.date, 7 * (Math.floor(ecart / 7) + 1)); };
    const nb = l.filter((f) => f.promesse || recent(f)).length;
    const tag = (f) => (f.promesse ? badge('#dcfce7', '#15803d', f.datePromesse ? `promesse ${dateFr(f.datePromesse)}` : 'promesse') : recent(f) ? badge('#e0e7ff', '#3730a3', `relancée ${dateFr(String(f.derniereRelance).slice(0, 10))}`) : '');
    return titreBloc(COUL.retard, 'En retard — à relancer', l.length, somme(l), `de la plus ancienne échéance à la plus récente · dont ${nb} relancée${nb > 1 ? 's' : ''} pour leur échéance ou en promesse`)
      + (l.length ? l.slice(0, MAX_LIGNES).map((f) => ligneFacture(f, `${f.joursRetard} j de retard`, COUL.retard, tag(f))).join('') + plus(l, 'en retard') : vide('Aucune facture en retard.'));
  }
  function blocEcheances(cl, du, au, titre, sous) {
    const enRetard = clientsEnRetard(cl);
    const l = [];
    for (const f of actives(cl)) for (const e of f.echeances || []) if (e.date >= du && e.date <= au && e.montant > 0.5) l.push({ ...f, montant: e.montant, date: e.date });
    l.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.montant - a.montant));
    return titreBloc(COUL.reste, titre, l.length, somme(l), sous)
      + (l.length ? l.slice(0, MAX_LIGNES).map((f) => ligneFacture(f, `échéance ${dateFr(f.date)}`, COUL.reste, enRetard.has(f.clientId) && enRetard.get(f.clientId) !== f.numero ? badge('#fee2e2', '#b91c1c', `client en retard (${esc(enRetard.get(f.clientId))})`) : '')).join('') + plus(l, 'à échoir') : vide('Aucune échéance sur la période.'));
  }

  // ── Préparation commune (classement, photos, objectifs, suivi) ──
  function preparer(jour, { figer = true, photo = true } = {}) {
    const rapport = rapportTrello();
    const cl = classerFactures(jour, rapport);
    const p = periodes(jour);
    let sem = null, quinz = null;
    if (rapport) {
      if (photo) photographier(jour, cl);
      if (figer && jourSemaine(jour) !== 0 && jourSemaine(jour) !== 6) {
        figerObjectif(p.quinzaine, cl, jour);
        figerObjectif(p.semaine, cl, jour);
      }
    }
    if (db.prepare('SELECT 1 FROM recouvrement_objectifs WHERE cle=?').get(p.semaine.cle)) sem = rapport ? suivreObjectif(p.semaine.cle, cl, jour) : null;
    if (db.prepare('SELECT 1 FROM recouvrement_objectifs WHERE cle=?').get(p.quinzaine.cle)) quinz = rapport ? suivreObjectif(p.quinzaine.cle, cl, jour) : null;
    const rentreHier = rapport ? rentresDepuisHier(jour, cl) : { ref: null, lignes: [] };
    return { rapport, cl, p, sem, quinz, rentreHier, photo7: photoIl7Jours(jour) };
  }

  // ── Les trois mails ──
  function mailLundi(jour, x) {
    const { cl, p, sem, quinz, photo7 } = x;
    const auj = somme(actives(cl).map((f) => ({ montant: duLe(f, jour) })));
    const haut = tableau('Objectifs et ce qu’il y a à recouvrer', [lObjQuinz(quinz, true), lObjSem(sem, true), lRentreHier(x.rentreHier, jour), lAujourdhui(jour, auj, false), lRetard(cl, photo7), lEncours(cl, photo7)]);
    const demain = ajouterJours(jour, 1);
    const dernier = blocEcheances(cl, demain, p.quinzaine.fin, 'Prochaines échéances — 15 jours', `du ${dateFr(demain)} au ${dateFr(p.quinzaine.fin)} · la plus proche en premier`);
    const corps = blocRentreHier(x.rentreHier, jour) + blocAujourdhui(cl, jour) + blocRetard(cl, jour) + dernier;
    const sujet = `💶 Recouvrement lundi ${dateFr(jour)} — objectif quinzaine ${quinz ? fmt(quinz.montant) : '—'} · objectif semaine ${sem ? fmt(sem.montant) : '—'}`;
    const sousTitre = `Lundi ${dateFr(jour)} · quinzaine du ${dateFr(p.quinzaine.debut)} au ${dateFr(p.quinzaine.fin)} (semaine ${semaineIso(jour)})`;
    return { sujet, html: enveloppe(sousTitre, haut, corps, cl, x.rapport ? '' : 'Trello n’était pas chargé : statuts Trello non appliqués, objectifs non mis à jour.') };
  }
  function mailQuotidien(jour, x) {
    const { cl, p, sem, quinz, photo7 } = x;
    const auj = somme(actives(cl).map((f) => ({ montant: duLe(f, jour) })));
    const lignes = [lObjQuinz(quinz, false), lObjSem(sem, false), lRentreHier(x.rentreHier, jour), lAujourdhui(jour, auj, true)];
    if (quinz) lignes.push(lReste(quinz, 'quinzaine', COUL.quinz, `lundi ${dateFr(p.quinzaine.debut)}`, 'ce matin 9 h'));
    if (sem) lignes.push(lReste(sem, 'semaine', COUL.reste, `lundi ${dateFr(p.semaine.debut)}`, 'ce matin 9 h'));
    lignes.push(lRetard(cl, photo7), lEncours(cl, photo7));
    const haut = tableau('Objectifs et ce qu’il y a à recouvrer · chiffres du jour', lignes);
    const corps = blocRentreHier(x.rentreHier, jour) + blocAujourdhui(cl, jour) + blocRetard(cl, jour);
    const sujet = `💶 Recouvrement ${JOURS_COURTS[jourSemaine(jour)]} ${dateFr(jour)} — ${fmt(auj)} à encaisser aujourd’hui · reste semaine ${sem ? fmt(sem.reste) : '—'}`;
    return { sujet, html: enveloppe(`${JOURS[jourSemaine(jour)].replace(/^./, (c) => c.toUpperCase())} ${dateFr(jour)} · ce qu’il y a à encaisser aujourd’hui`, haut, corps, cl, x.rapport ? '' : 'Trello n’était pas chargé : statuts Trello non appliqués.') };
  }
  function mailRecapVendredi(jour, x) {
    const { cl, p, sem, quinz } = x;
    const recap = (s, quoi, coul, titre, finTxt) => tableau(titre, s ? [
      ligneT(coul, quoi === 'semaine' ? 'Objectif fixé lundi' : 'Objectif fixé au début de la quinzaine', [`= Factures en retard le ${dateFr(s.fige_le)} + échéances du ${dateFr(s.debut)} au ${dateFr(s.fin)}.`, ajouts(s), `${fige(s)} ${HORS}`], s.montant),
      ligneT(COUL.vert, 'Rentré sur l’objectif', [`Paiements reçus sur les factures de l’objectif, du ${dateFr(s.fige_le)} à ce soir 18 h.`, `${pct(s.rentre, s.montant)} % de l’objectif atteint.`], s.rentre, { fond: '#f0fdf4', grand: true, barre: pct(s.rentre, s.montant) }),
      ligneT(COUL.retard, 'Reste à faire rentrer', [`= Objectif de la ${quoi} − rentré du ${dateFr(s.fige_le)} à ce soir 18 h (${fmt(s.rentre)}) − passé en litige, report projet, douteux ou échéance reportée après la période depuis le ${dateFr(s.fige_le)} (${fmt(s.sorti)}).`, finTxt], s.reste),
    ] : [ligneT(coul, 'Objectif', ['Pas d’objectif fixé pour cette période.'], null)]);
    const haut = recap(sem, 'semaine', COUL.sem, `Récap de la semaine · du lundi ${dateFr(p.semaine.debut)} au vendredi ${dateFr(p.semaine.finTravail)}`, 'Le détail des factures rentrées et sorties est plus bas.')
      + recap(quinz, 'quinzaine', COUL.quinz, `Récap de la quinzaine · du lundi ${dateFr(p.quinzaine.debut)} au vendredi ${dateFr(p.quinzaine.finTravail)}`, jour >= p.quinzaine.finTravail ? 'Fin de la quinzaine aujourd’hui.' : `Fin de la quinzaine le vendredi ${dateFr(p.quinzaine.finTravail)}.`);
    const rentres = sem ? sem.lignes.filter((l) => l.rentre > 0.5).map((l) => ({ numero: l.numero, client: l.client, montant: l.rentre, partiel: l.rentre < l.montant_objectif - 0.5, objectif: l.montant_objectif, payeLe: l.paye_le, resteFacture: l.reste_actuel })).sort((a, b) => b.montant - a.montant) : [];
    const sortis = sem ? sem.lignes.filter((l) => l.sorti > 0.5) : [];
    const hors = sem ? rentresHorsObjectif(p.semaine.debut, cl, sem.cle) : [];
    const constate = (s) => (s ? `${JOURS_COURTS[jourSemaine(s)]} ${dateFr(s)}` : '');
    let corps = titreBloc(COUL.vert, 'Ce qui est rentré cette semaine', rentres.length, somme(rentres), 'sur l’objectif · du plus gros au plus petit · date = jour où le paiement a été constaté dans Pennylane')
      + (rentres.length ? rentres.slice(0, MAX_LIGNES).map((r) => ligneFacture(r, r.partiel ? `réglée en partie, constaté ${constate(r.payeLe)} (${fmt(r.montant)} sur ${fmt(r.objectif)})` : `${r.resteFacture > 0.5 ? 'échéance réglée' : 'réglée'}, constaté ${constate(r.payeLe)}`, COUL.vert, r.partiel ? badge('#fef9c3', '#854d0e', 'partiel') : '')).join('') + plus(rentres, 'rentrées') : vide('Rien de rentré sur l’objectif cette semaine.'));
    if (hors.length) corps += `<tr><td style="padding:8px 4px 0;font-size:12px;color:#64748b">Rentré aussi hors objectif (paiement en avance) : ${hors.slice(0, 6).map((r) => `${lien(r.numero)} ${esc(r.client)} (${fmt(r.montant)})`).join(' ; ')}${hors.length > 6 ? ` ; + ${hors.length - 6} autres` : ''}.</td></tr>`;
    if (sortis.length) corps += `<tr><td style="padding:4px 4px 8px;font-size:12px;color:#64748b">Sorti sans paiement : ${sortis.map((l) => `${lien(l.numero)} ${esc(l.client)} (${fmt(l.sorti)}, ${/^(reportée|promesse)/.test(l.sorti_motif || '') ? `${esc(l.sorti_motif)}, constaté le ${dateFr(l.sorti_le)}` : `${esc(l.sorti_motif)} depuis le ${dateFr(l.sorti_le)}`})`).join(' ; ')}.</td></tr>`;
    const sujet = `💶 Recouvrement — récap de la semaine du ${dateFr(p.semaine.debut)} : ${sem ? `${fmt(sem.rentre)} rentrés sur ${fmt(sem.montant)} (${pct(sem.rentre, sem.montant)} %)` : 'pas d’objectif'}`;
    return { sujet, html: enveloppe(`${JOURS[jourSemaine(jour)].replace(/^./, (c) => c.toUpperCase())} ${dateFr(jour)} · récap de la semaine et de la quinzaine`, haut, corps, cl, x.rapport ? '' : 'Trello n’était pas chargé : chiffres non mis à jour.') };
  }

  // ── Exécution ──
  // type : 'matin' (9 h tous les jours : photos, objectifs, puis lundi ou quotidien en semaine)
  //        'recap' (vendredi 18 h). apercu : renvoie le mail sans l'envoyer.
  function executer({ type = 'matin', jour = iso(new Date()), apercu = false, force = false, tentative = 0, quel = null } = {}) {
    const x = preparer(jour);
    if (!x.rapport && !apercu && tentative < 6) {
      console.log('[RECOUVREMENT v2] Trello pas encore chargé — nouvel essai dans 5 min');
      setTimeout(() => executer({ type, jour, force, tentative: tentative + 1 }), 5 * 60 * 1000).unref();
      return null;
    }
    const js = jourSemaine(jour);
    const choix = quel || (type === 'recap' ? 'recap' : js === 1 ? 'lundi' : js >= 2 && js <= 5 ? 'quotidien' : null);
    if (!choix) return null; // week-end : photos seulement
    const mail = choix === 'lundi' ? mailLundi(jour, x) : choix === 'recap' ? mailRecapVendredi(jour, x) : mailQuotidien(jour, x);
    if (apercu) return mail;
    const dest = destinataires();
    if (!dest.length) return mail;
    if (!force && !claimReportOnce(`recouvrement_v2_${choix}_${jour}`)) { console.log(`[RECOUVREMENT v2] ${choix} ${jour} déjà envoyé — doublon ignoré`); return mail; }
    sendMailOnly(mail.sujet, mail.html, dest)
      .then(() => {
        console.log(`[RECOUVREMENT v2] ${choix} ${jour} envoyé à ${dest.join(', ')}`);
        if (!force) { // envoi automatique seulement (pas les mails de test)
          try {
            db.prepare("INSERT OR REPLACE INTO recouvrement_mails_envoyes (jour,quel,sujet,html,envoye_le) VALUES (?,?,?,?,datetime('now','localtime'))").run(jour, choix, mail.sujet, mail.html);
            db.prepare('DELETE FROM recouvrement_mails_envoyes WHERE jour < ?').run(ajouterJours(jour, -60));
          } catch (e) { console.warn('[RECOUVREMENT v2] archive :', e.message); }
        }
      })
      .catch((e) => console.error('[RECOUVREMENT v2] envoi :', e.message));
    return mail;
  }

  // Dernier mail réellement envoyé d'un type (lundi | quotidien | recap), ou null.
  function dernierEnvoye(quel) {
    return db.prepare('SELECT * FROM recouvrement_mails_envoyes WHERE quel=? ORDER BY jour DESC LIMIT 1').get(quel) || null;
  }
  // Renvoie ce mail tel quel aux destinataires du test.
  function renvoyer(quel) {
    const m = dernierEnvoye(quel);
    if (!m) return null;
    const dest = destinataires();
    sendMailOnly(`[Renvoi] ${m.sujet}`, m.html, dest).catch((e) => console.error('[RECOUVREMENT v2] renvoi :', e.message));
    return { ...m, dest };
  }

  // (09/12/2026, Marion) Carte « Objectif quinzaine » du dashboard : mêmes chiffres que le mail, recalculés à
  // la demande (5 min de cache). Ne fige rien et ne prend pas de photo : seul le passage de 9 h 05 le fait.
  let cacheObjectifs = null;
  function objectifsDashboard() {
    if (cacheObjectifs && Date.now() - cacheObjectifs.t < 5 * 60 * 1000) return cacheObjectifs.v;
    const x = preparer(iso(new Date()), { figer: false, photo: false });
    const resume = (o) => (o ? {
      debut: o.debut, fin: o.fin, figeLe: o.fige_le, partiel: !!o.partiel, montant: o.montant,
      montantInitial: o.montant_initial != null ? o.montant_initial : o.montant, ajoute: o.ajoute || 0, nbAjouts: o.nbAjouts || 0,
      rentre: o.rentre, sorti: o.sorti, reste: o.reste,
      factures: (o.lignes || []).map((l) => ({ numero: l.numero, client: l.client, objectif: l.montant_objectif, rentre: l.rentre || 0, sorti: l.sorti || 0, motif: l.sorti_motif || null, payeLe: l.paye_le || null, ajoute: l.ajoute || 0 })),
    } : null);
    const p = periodes(iso(new Date()));
    const v = { trello: !!x.rapport, quinzaine: resume(x.quinz), semaine: resume(x.sem), periodeQuinzaine: { debut: p.quinzaine.debut, fin: p.quinzaine.fin }, calculeLe: new Date().toISOString() };
    if (x.rapport && v.quinzaine) cacheObjectifs = { t: Date.now(), v }; // pas de cache tant que rien n'est figé (lundi avant 9 h 05)
    return v;
  }

  return { executer, destinataires, dernierEnvoye, renvoyer, objectifsDashboard, preparerAujourdhui: () => preparer(iso(new Date())), _interne: { classerFactures, periodes, composerObjectif, figerObjectif, suivreObjectif, rentresDepuisHier, photographier, preparer, mailLundi, mailQuotidien, mailRecapVendredi } };
}

module.exports = { creerMailsRecouvrementV2, periodes, semaineIso };
