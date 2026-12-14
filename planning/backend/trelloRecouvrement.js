const crypto = require('crypto');
// ── TRELLO × RECOUVREMENT (14/10/2026) — LECTURE SEULE ───────────────────────
// Lit le tableau Trello « Clients OpenMedias » (TRELLO_BOARD_ID) et le croise avec
// les factures Pennylane déjà en base. AUCUNE écriture : ni dans Trello (requêtes
// GET uniquement), ni dans Pennylane, ni dans les statuts du dashboard.
// Étape 1 : rapport d'incohérences (simulation) pour Lina, avant tout classement.
// Décisions : claude/decisions-trello-recouvrement-14-10.md (projet).

const TRELLO_API = 'https://api.trello.com/1';
const DEPUIS = '2025-01-01T00:00:00.000Z';
const LECTEURS = ['arianesmirnoff', 'comptaopenmedias']; // Ariane + compte Comptabilité
// 05/11/2026 (Lina) : commentaires de Fatima Louzi (recouvrement), lus pour l'information
// et l'onglet « Relancé » du dashboard. Ils ne changent jamais le statut d'une facture.
const ID_FATIMA = '67693c54e36bbceffbcf54d4';
// Échéancier écrit dans la mention Pennylane (05/11/2026) : sert à lire « a/b payé » en échéances.
let echeancesLib = null;
try { echeancesLib = require('./echeancesPennylane'); } catch (e) { /* facultatif */ }
function analyserCommentaireRelance(texte) {
  const t = String(texte || '');
  const pasRelance = /facture envoy|(mail|sms|message|msg|appel|vocal) re[çc]u|re[çc]u ce jour|virement re[çc]u|reprise du projet/i.test(t); // (10/12/2026) « Reprise du projet » (nouvelle formulation) ≠ relance de paiement // un message REÇU du client n'est pas une relance
  const relance = !pasRelance && /relanc|\bNRP\b|mail envoy|e-?mail (fait|envoy)|\bsms\b|whats+a?p+|messagerie|msg laiss|message laiss|appel|app?l[ée]|tent[ée] de (le |la |les )?(joindre|contacter|t[ée]l[ée]phoner)|\beu (au t[ée]l|ce jour|le client|[A-Z][a-z]+ au t[ée]l)|\bj'?ai eu\b|rappel[ée]?|vocal|mise en demeure|courrier|^\s*bonjour/i.test(t); // 05/11/2026 : appels (« appler », « eu au tél », « tenté de joindre »)
  let canal = null;
  if (/mise en demeure|courrier|recommand/i.test(t)) canal = 'courrier';
  else if (/whats+a?p+/i.test(t)) canal = 'WhatsApp';
  else if (/\bsms\b/i.test(t)) canal = 'SMS';
  else if (/mail|^\s*bonjour/i.test(t)) canal = 'mail';
  else if (/\bNRP\b|appel|messagerie|t[ée]l[ée]phon/i.test(t)) canal = 'appel';
  // Promesse de paiement (05/11/2026, Lina) : le client annonce un paiement, ce n'est pas un paiement.
  // (07/12/2026) « Avis de virement reçu » (F7559) = paiement annoncé, pas encore confirmé → promesse.
  // « Virement reçu » tout court = paiement confirmé (voir estVirementRecu) → pas une promesse.
  const sansAvis = t.replace(RE_AVIS_VIREMENT, ' ');
  const avis = /(avis|preuve|justificatif|copie)\s+(de|du)\s+virement[^.\n]{0,40}(re[çc]u|en pj|en pi[èe]ce jointe|ci-?joint|joint|transmis)|(re[çc]u|ci-?joint)[^.\n]{0,25}(avis|preuve|justificatif|copie)\s+(de|du)\s+virement/i.test(t)
    && !/ferai suivre|enverr|transmettr|d[èe]s que/i.test(t);
  // (07/12/2026, F7529) Consigne envoyée par nous au client (« merci de nous transmettre l'avis de
  // virement », « veuillez trouver ci-joint la facture ») : ce n'est pas une promesse du client.
  const consigne = /merci de (bien vouloir )?nous (transmettre|envoyer|faire parvenir|adresser)|veuillez trouver ci-?joint (la|notre) facture|pourriez-vous|pouvez-vous nous/i.test(t);
  // (08/12/2026) Doute ou négation DANS la phrase de la promesse (« je pense qu'il ne payera pas »,
  // « quand penses-tu qu'il paiera le solde ? ») : pas une promesse. Le reste du mail n'est pas regardé.
  const RE_PROMESSE = /s'?en occupe|va (r[ée]gler|payer|faire le virement|virer|proc[ée]der)|virement (pr[ée]vu|programm|en cours|sera|part)|(r[èe]glement|paiement) (pr[ée]vu|programm|en cours)|en cours de paiement|r[ée]glera|paiera|payera|fai[ts]? le virement|fera le virement|virement (demain|ce jour|cette semaine|lundi|mardi|mercredi|jeudi|vendredi)/i;
  const mp = RE_PROMESSE.exec(t);
  const phraseP = mp ? t.slice(Math.max(t.lastIndexOf('\n', mp.index), t.lastIndexOf('. ', mp.index), 0), (() => { const k = t.slice(mp.index).search(/[.\n?]/); return k < 0 ? t.length : mp.index + k + 1; })()) : '';
  const douteNeg = /\bne\s+(\S+\s+)?(payera|paiera|r[ée]glera|va|fera)\s+(pas|jamais)|\bn['’]\s?(a|va|fera)\s+pas|\bjamais\b|quand\s+(penses?|pensez|crois|croyez)|\?\s*$/i;
  const promesse = !consigne && (avis || (!!mp && !douteNeg.test(phraseP.trim()) && !/virement (de [\d\s.,]+ ?€ )?(bien )?re[çc]u|r[ée]gl[ée] le \d/i.test(sansAvis)));
  let datePromesse = null;
  if (promesse && !avis) { const m = t.match(/(?:le|au|avant le|pour le|d'ici le)\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/i); if (m) { const now = new Date(); let y = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : now.getFullYear(); const mo = Number(m[2]); if (!m[3] && mo < now.getMonth() + 1 - 6) y += 1; if (mo >= 1 && mo <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31) datePromesse = `${y}-${String(mo).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`; } }
  if (promesse && !avis && !datePromesse) { // (07/12/2026) « vendredi 4 décembre »
    const mm = t.match(/\b(\d{1,2})(?:er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)(?:\s+(\d{4}))?/i);
    if (mm) { const mois = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'].indexOf(mm[2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')) + 1;
      const now = new Date(); let y = mm[3] ? Number(mm[3]) : now.getFullYear(); if (!mm[3] && mois < now.getMonth() + 1 - 6) y += 1;
      if (mois >= 1 && Number(mm[1]) >= 1 && Number(mm[1]) <= 31) datePromesse = `${y}-${String(mois).padStart(2, '0')}-${String(mm[1]).padStart(2, '0')}`; }
  }
  return { relance, canal, promesse, datePromesse, avis };
}
// ── Montants écrits dans les commentaires (08/12/2026, F7524) ─────────────────
// Toutes les écritures : « 1992 € », « 1 992 € », « 1.992,00 € », « 8 376.00€ », « 7176 euros »,
// « **50,00 € TTC** », et sans symbole après « virement / règlement / paiement de 1992 ».
// Quand le commentaire cite plusieurs montants (mail recopié, échéancier…), on retient celui de la
// phrase qui parle du paiement reçu (« bien reçu votre règlement de 50 € … le montant convenu de 2 500 € »).
const RE_MONTANT_EUR = /(\d[\d \u00a0\u202f.,]*\d|\d)\s?\**\s?(?:€|euros?\b|eur\b)/gi;
const RE_MONTANT_SANS_EUR = /\b(?:virement|r[èe]glement|paiement|versement)\s+(?:de|d['’]un\s+montant\s+de)\s+(\d[\d \u00a0\u202f.,]*\d)(?!\s*[\/%\d])/gi;
function lireMontantFR(brut) {
  const m = String(brut || '').trim().match(/(?:\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d{1,2})?$/);
  if (!m) return null;
  const dec = m[0].match(/[.,](\d{1,2})$/);
  const ent = (dec ? m[0].slice(0, -dec[0].length) : m[0]).replace(/[ .\u00a0\u202f]/g, '');
  const n = Number(ent + (dec ? '.' + dec[1] : ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}
function montantsDans(texte) {
  // « 1435\.20€ » : point échappé par l'éditeur Trello (markdown).
  const s = String(texte || '').replace(/\\([.,*_-])/g, '$1').replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ');
  const out = [];
  for (const m of s.matchAll(RE_MONTANT_EUR)) { const v = lireMontantFR(m[1]); if (v) out.push({ v, i: m.index, ht: /^\s*HT\b/i.test(s.slice(m.index + m[0].length, m.index + m[0].length + 4)) }); }
  if (!out.length) for (const m of s.matchAll(RE_MONTANT_SANS_EUR)) { const v = lireMontantFR(m[1]); if (v && v >= 10) out.push({ v, i: m.index }); }
  return { s, out };
}
const RE_PHRASE_PAIEMENT = /re[çc]u|virement|r[ée]gl[ée]|r[èe]glement|paiement|pay[ée]|encaiss|sold[ée]e|effectu/i;
const RE_PHRASE_DU = /attente|devons|devez|proc[ée]der|reste|restant|convenu|demand|merci de|d['’]ici|pr[ée]vu|[ée]ch[ée]ancier|total|avoir|propos|r[ée]clam/i;
function montantPaiement(texte) {
  const { s, out: tous } = montantsDans(texte);
  const out = tous.some((x) => !x.ht) ? tous.filter((x) => !x.ht) : tous; // « 800 € HT soit 960 € TTC » → 960
  if (out.length <= 1) return out.length ? out[0].v : null;
  // (08/12/2026, F1111) « deux fois 500,00 € soit 1.000,00 € » : le total annoncé par « soit » l'emporte.
  const soit = out.find((x) => /\b(soit|au total|total de|en tout)\s*(de\s+)?$/i.test(s.slice(Math.max(0, x.i - 16), x.i)));
  if (soit && /(\d|deux|trois|quatre|cinq|six)\s*fois|\+/i.test(s.slice(Math.max(0, soit.i - 60), soit.i))) return soit.v;
  const phrase = (i) => { const a = Math.max(s.lastIndexOf('\n', i), s.lastIndexOf('. ', i)) + 1; let b = s.slice(i).search(/\n|\.\s/); b = b < 0 ? s.length : i + b; return s.slice(a, b); };
  const bon = out.find((x) => RE_PHRASE_PAIEMENT.test(phrase(x.i)) && !RE_PHRASE_DU.test(phrase(x.i)))
    || out.find((x) => RE_PHRASE_PAIEMENT.test(phrase(x.i)));
  return (bon || out[0]).v;
}
// (08/12/2026, F7460) Crédit (trop payé d'un autre projet) imputé sur une facture : montant = TTC − « reste dû X € »
// écrit par la compta ; à défaut, le montant du crédit (« report crédit 3.684 € »), plafonné au TTC.
function creditImpute(texte, ttc) {
  const t = String(texte || '');
  if (!/cr[ée]dit|trop[\s-]+(pay|per[çc]u|vers|r[ée]gl)/i.test(t) || !/imput|report|d[ée]duit|reste\s+d[uû]/i.test(t)) return null;
  const rd = t.match(/reste\s+d[uû]\s*(?:de|:|=)?\s*(\d[\d \u00a0\u202f.,]*\d)\s?(?:€|euros?)/i);
  if (rd) { const v = lireMontantFR(rd[1]); const c = v != null ? Math.round((ttc - v) * 100) / 100 : null; if (c > 1 && c < ttc - 1) return c; }
  const cm = t.match(/cr[ée]dit\s+(?:de\s+)?(\d[\d \u00a0\u202f.,]*\d)\s?(?:€|euros?)/i);
  if (cm) { const v = lireMontantFR(cm[1]); if (v > 1) return Math.min(v, ttc); }
  return null;
}
const RE_AVIS_VIREMENT = /(avis|preuve|justificatif|copie)\s+(de|du)\s+virement/gi;
// (07/12/2026) « Virement reçu » noté par l'équipe = facture soldée (comme « Soldée le »).
// Jamais « avis de virement reçu » (paiement annoncé seulement), ni une négation, ni un acompte
// ou une échéance (« 1/3 virement reçu »), ni un montant plus petit que le reste dû.
function estVirementRecu(texte, resteDu) {
  const s = String(texte || '').replace(RE_AVIS_VIREMENT, ' ').replace(/\b(le|du|au|ce)\s+\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/gi, ' $1 DATE');
  if (!/\bvirement\s+(de\s+[\d\s.,\u00a0\u202f]+\s?€\s+)?(bien\s+)?re[çc]u\b/i.test(s)) return false;
  if (/\b(pas|aucun|non|jamais|attend\w*|en attente)\b[^.\n]{0,25}virement|virement\s+(n['’]?\s?a\s+)?(toujours\s+)?(pas|non)\b|\b\d+\s*\/\s*\d+\b|acompte|[ée]ch[ée]ance|partiel|\?/i.test(s)) return false;
  const v = montantPaiement(texte);
  if (v && resteDu != null && v < resteDu - 1) return false;
  return true;
}
// ── Prélèvements GoCardless (25/11/2026) ─────────────────────────────────────
// Cartes avec l'étiquette « GCL » (ou « CGL ») : la compta note les dates de
// prélèvement prévues dans un commentaire qui COMMENCE par « GCL », ex. :
//   « GCL les 12/10/2026 et 13/11/2026 »
//   « GCL de 100,00 € le 10/11/2026 + 100,00 € le 10/12/2026 »
//   « GCL les 21/07/2026 (1/4 + 2/4), 17/08/2026 et 15/09/2026 »  → 2 échéances le 21/07
//   « GCL le 29/07/2026 de 3.588,00 € en remplacement de l'impayé du 23/07/2026 »
// Le commentaire GCL le plus récent donne le plan ; un « en remplacement de l'impayé
// du … » postérieur déplace seulement la ou les dates concernées du plan.
// Les autres commentaires (« 1/2 le 14/10 », « échoué »…) ne sont pas lus ici.
const RE_ETIQUETTE_GCL = /^\s*(gcl|cgl)\b/i;
function nombreFR(txt) {
  let t = String(txt || '').replace(/[\s\u00a0\u202f]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}
function dateIsoFR(j, m, a) {
  const an = a.length === 2 ? 2000 + Number(a) : Number(a); const mo = Number(m), jo = Number(j);
  if (!(mo >= 1 && mo <= 12 && jo >= 1 && jo <= 31 && an >= 2020 && an <= 2100)) return null;
  const d = new Date(Date.UTC(an, mo - 1, jo)); if (d.getUTCMonth() !== mo - 1) return null;
  return `${an}-${String(mo).padStart(2, '0')}-${String(jo).padStart(2, '0')}`;
}
// (01/12/2026) Échéancier Rubypayeur collé en commentaire : « Un échéancier de … a été mis
// en place … : - 1 391,10 € le 05/12/2026 - En attente … ». Seules les lignes « montant € le
// date » sont lues (pas la date du commentaire ni celle de mise en place).
const RE_RUBYPAYEUR = /rubypayeur/i;
function estEcheancierRubypayeur(texte) { return RE_RUBYPAYEUR.test(texte || '') && /[ée]ch[ée]ancier/i.test(texte || '') && /€\s*le\s*\d{1,2}\/\d{1,2}\/\d{4}/.test(texte || ''); }
function analyserEcheancierRubypayeur(texte) {
  if (!estEcheancierRubypayeur(texte)) return null;
  const lignes = []; const re = /(\d[\d\s.,\u00a0\u202f]*)\s*€\s*le\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*[-–]\s*([^\n*]{1,30}))?/g; let m;
  while ((m = re.exec(texte))) { const iso = dateIsoFR(m[2], m[3], m[4]); if (iso) lignes.push({ date: iso, montant: nombreFR(m[1]), statut: String(m[5] || '').trim() || null }); }
  return lignes.length ? { lignes, remplace: null } : null;
}
function analyserCommentaireGcl(texte) {
  const ruby = analyserEcheancierRubypayeur(texte); if (ruby) return ruby;
  const net = String(texte || '').replace(/@[\w.-]+/g, ' ').replace(/[*_#>]+/g, ' ').trim();
  if (!/^(gcl|cgl)\b/i.test(net)) return null;
  // (07/12/2026) « GCL annulé le 25/11/2026 » (F7559) : le prélèvement est abandonné, ce n'est pas une date de prélèvement.
  if (/^(gcl|cgl)\b[^\n]{0,30}\bannul/i.test(net)) return { annule: true, lignes: [], remplace: null };
  let corps = net; let remplace = null;
  const mr = net.match(/en\s+remplacement\s+d[ue]s?\s+(?:l['’]\s*)?(?:impay[ée]e?s?|pr[ée]l[èe]vements?|[ée]ch[ée]ances?)?\s*(?:du|de)?\s*(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/i);
  if (mr) { remplace = dateIsoFR(mr[1], mr[2], mr[3]); corps = net.slice(0, mr.index); }
  const re = /(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b(\s*\(([^)]*)\))?/g;
  const lignes = []; let m; let fin = 0; const toks = [];
  while ((m = re.exec(corps))) toks.push({ m, debut: m.index, fin: m.index + m[0].length });
  toks.forEach((t, i) => {
    const iso = dateIsoFR(t.m[1], t.m[2], t.m[3]); if (!iso) return;
    const fractions = (String(t.m[5] || '').match(/\d+\s*\/\s*\d+/g) || []).length;
    const avant = corps.slice(fin, t.debut); const apres = corps.slice(t.fin, i + 1 < toks.length ? toks[i + 1].debut : corps.length);
    const ma = avant.match(/(\d[\d\s.,\u00a0\u202f]*)\s*€[^€]*$/) || apres.match(/^\s*(?:de|d['’]un montant de|pour)?\s*(\d[\d\s.,\u00a0\u202f]*)\s*€/);
    const montant = ma ? nombreFR(ma[1]) : null;
    const n = fractions >= 2 ? fractions : 1;
    for (let k = 0; k < n; k++) lignes.push({ date: iso, montant: n > 1 ? null : montant });
    fin = t.fin;
  });
  if (!lignes.length) return null;
  return { lignes, remplace };
}
// ── Échéances réglées notées par la compta (01/12/2026) ─────────────────────
// La compta écrit en commentaire « 1/3 le 02/11/2026 », « 2/3 le 16/11/2026 »,
// « 1/4 et 2/4 le 23/07/2026 » quand une échéance est encaissée. Lecture stricte : le
// commentaire ne contient QUE ça. « … > échoué le … », « impayé », « rejeté » → ignoré,
// et un commentaire postérieur « impayé / échoué / rejeté » à la même date l'annule.
const RE_PAIEMENT_ECHEANCE = /^((?:\d{1,2}\s*\/\s*\d{1,2}\s*(?:,|et|\+|&)?\s*)+)le\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\s*\.?$/i;
function paiementsEcheances(commentaires) {
  const coms = (commentaires || []).filter((c) => c && c.date).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const out = [];
  for (const c of coms) {
    const net = String(c.texte || '').replace(/@[\w.-]+/g, ' ').replace(/[*_#>]+(?!\s*[ée]chou)/g, ' ').replace(/\s+/g, ' ').trim();
    if (/[ée]chou|impay|rejet|annul/i.test(c.texte || '')) {
      const d = (String(c.texte).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) || []);
      const iso = d.length ? dateIsoFR(d[1], d[2], d[3]) : null;
      if (iso) for (const p of out) if (p.date === iso && p.date <= c.date.slice(0, 10)) p.annule = true;
      continue;
    }
    const m = net.match(RE_PAIEMENT_ECHEANCE); if (!m) continue;
    const iso = dateIsoFR(m[2], m[3], m[4]); if (!iso) continue;
    for (const f of m[1].matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})/g)) { const n = Number(f[1]), sur = Number(f[2]); if (n >= 1 && sur >= n && sur <= 60) out.push({ n, m: sur, date: iso, le: c.date }); }
  }
  return out.filter((p) => !p.annule).map(({ n, m, date, le }) => ({ n, m, date, le })); // le = date du commentaire
}
// Plan de prélèvement d'après les commentaires GCL d'une carte (du plus ancien au plus récent).
function planGcl(commentaires) {
  const coms = (commentaires || []).filter((c) => c && c.date && !/^\[Pi[èe]ce jointe/.test(c.texte || '')).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  let plan = null;
  for (const c of coms) {
    const a = analyserCommentaireGcl(c.texte); if (!a) continue;
    const extrait = String(c.texte || '').replace(/@[\w.-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (a.annule) { plan = { annule: true, lignes: [], le: c.date, textes: [extrait], source: 'gcl' }; continue; }
    if (a.remplace && plan && !plan.annule) {
      // Date remplacée cherchée dans le plan ; à défaut, la date du plan la plus proche
      // (10 jours au plus) : le prélèvement part parfois 1 ou 2 jours après la date notée.
      let cible = plan.lignes.some((l) => l.date === a.remplace) ? a.remplace : null;
      if (!cible) {
        const ecart = (d) => Math.abs(new Date(d + 'T00:00:00Z') - new Date(a.remplace + 'T00:00:00Z')) / 86400000;
        const proche = plan.lignes.map((l) => l.date).filter((d) => ecart(d) <= 10).sort((x, y) => ecart(x) - ecart(y))[0];
        if (proche) cible = proche;
      }
      const idx = plan.lignes.map((l, i) => (cible && l.date === cible ? i : -1)).filter((i) => i >= 0);
      if (idx.length) {
        const nouvelles = a.lignes.map((l) => l.date);
        idx.forEach((i, k) => { plan.lignes[i] = { date: nouvelles[Math.min(k, nouvelles.length - 1)], montant: plan.lignes[i].montant, statut: plan.lignes[i].statut || null }; });
        plan.lignes.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
      } else plan.lignes.push(...a.lignes);
      plan.le = c.date; plan.textes.push(extrait);
      continue;
    }
    plan = { lignes: a.lignes.slice(), le: c.date, textes: [extrait], source: estEcheancierRubypayeur(c.texte) ? 'rubypayeur' : 'gcl' };
  }
  return plan;
}

// (03/11/2026, Lina) Paiements lus dans les commentaires : désactivés. Les étiquettes (« 1/2 payé »…)
// et Pennylane font foi ; un commentaire comme « relancé 6k » faussait le reste dû (F7236).
const PAIEMENTS_COMMENTAIRES = false;
const LISTES_RECOUVREMENT = ['RECOUVREMENT', 'STAND BY TRESORERIE / PROBLEMATIQUES', 'ANNULATIONS', 'Projets Groupe SCP', 'Projets SCP', 'Clients Forbes - Stand By'];
const FILTRE_ACTIONS = 'commentCard,updateComment,deleteComment,updateCard,addAttachmentToCard,createCard,addLabelToCard,removeLabelFromCard';

function config() {
  const key = process.env.TRELLO_API_KEY;
  const token = process.env.TRELLO_TOKEN;
  const board = process.env.TRELLO_BOARD_ID;
  return key && token && board ? { key, token, board } : null;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// GET uniquement. La clé et le jeton ne sont jamais journalisés.
async function trelloGet(path, params = {}) {
  const c = config();
  if (!c) throw new Error('Trello non configuré (TRELLO_API_KEY / TRELLO_TOKEN / TRELLO_BOARD_ID)');
  const u = new URL(TRELLO_API + path);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, String(v));
  u.searchParams.set('key', c.key);
  u.searchParams.set('token', c.token);
  for (let essai = 0; essai < 5; essai++) {
    const r = await fetch(u, { method: 'GET', headers: { Accept: 'application/json' } });
    if (r.status === 429) { await pause(1500 * (essai + 1)); continue; }
    if (!r.ok) throw new Error(`Trello ${path} : HTTP ${r.status}`);
    return r.json();
  }
  throw new Error(`Trello ${path} : trop de requêtes`);
}

// ── Cache mémoire du tableau ─────────────────────────────────────────────────
const etat = { board: null, cartes: [], actions: [], chargeLe: null, derniereAction: null, erreur: null, enCours: null };

// ── Pièces jointes Trello (15/10/2026, demande Lina) ─────────────────────────
// Les PDF joints aux cartes depuis 2025 sont téléchargés en lecture seule (jeton
// Trello, jamais journalisé), leur texte est extrait (pdf-parse) et gardé en base,
// puis lu comme un commentaire (numéros de facture, avis de virement, montants).
// 15 fichiers par cycle de 20 s ; les images (captures) ne sont pas encore lues.
let pdfParse = null;
try { pdfParse = require('pdf-parse/lib/pdf-parse.js'); } catch (e) { console.warn('[trello-pj] pdf-parse absent : pièces jointes non lues'); }
const pj = { db: null, enCours: false, lus: 0, erreurs: 0 };
function pjInit(db) {
  if (pj.db) return;
  pj.db = db;
  db.exec(`CREATE TABLE IF NOT EXISTS trello_pieces_jointes (
    attachment_id TEXT PRIMARY KEY, card_id TEXT, nom TEXT, date TEXT, texte TEXT, erreur TEXT,
    lu_le TEXT DEFAULT (datetime('now'))
  )`);
}

// Avoirs ↔ factures d'après Pennylane (credited_invoice), relu au démarrage puis toutes
// les 30 min (lecture seule). Complété par le contexte dans construireRapport (section H).
const avoirsPl = { liens: new Map(), chargeLe: null };
async function chargerLiensAvoirsPennylane() {
  try {
    const { getAllPaginated } = require('./pennylane');
    const toutes = await getAllPaginated('customer_invoices');
    const m = new Map();
    for (const inv of toutes || []) {
      const c = inv && (inv.credited_invoice || inv.credited_invoice_id);
      const id = c && typeof c === 'object' ? c.id : c;
      if (id) m.set(String(inv.id), String(id));
    }
    avoirsPl.liens = m; avoirsPl.chargeLe = new Date().toISOString();
    console.log(`[avoirs] ${m.size} avoir(s) relié(s) à leur facture par Pennylane`);
  } catch (e) { console.warn('[avoirs] lecture Pennylane :', e.message); }
}
function pjTextes() {
  const m = new Map();
  if (!pj.db) return m;
  for (const r of pj.db.prepare("SELECT card_id, nom, date, texte FROM trello_pieces_jointes WHERE texte IS NOT NULL AND texte != ''").all()) {
    if (!m.has(r.card_id)) m.set(r.card_id, []);
    m.get(r.card_id).push({ date: r.date, texte: `[Pièce jointe « ${r.nom} »] ${r.texte}`, auteur: 'Pièce jointe', pj: true });
  }
  return m;
}
async function lirePiecesJointes() {
  if (!pdfParse || !pj.db || pj.enCours || !etat.actions.length) return;
  pj.enCours = true;
  try {
    const c = config();
    const deja = new Set(pj.db.prepare('SELECT attachment_id FROM trello_pieces_jointes').all().map((r) => r.attachment_id));
    const aLire = [];
    for (const a of etat.actions) {
      if (a.type !== 'addAttachmentToCard' || !a.data || !a.data.attachment || !a.data.card) continue;
      const at = a.data.attachment;
      if (!at.id || deja.has(at.id) || !/\.pdf$/i.test(at.name || '')) continue;
      deja.add(at.id);
      aLire.push({ id: at.id, nom: at.name, card: a.data.card.id, date: a.date });
    }
    aLire.sort((x, y) => (x.date < y.date ? 1 : -1));
    // Seules les pièces jointes JAMAIS lues sont téléchargées (table trello_pieces_jointes) :
    // une fois le stock historique traité, chaque passage ne lit que les nouveaux PDF.
    // 3 au maximum par passage (au lieu de 15) pour ne pas saturer la mémoire (512 Mo).
    for (const x of aLire.slice(0, 1)) {
      let texte = null, erreur = null;
      // Noté AVANT la lecture : si ce PDF fait tomber le serveur (mémoire), il n'est jamais relu.
      pj.db.prepare('INSERT OR REPLACE INTO trello_pieces_jointes (attachment_id, card_id, nom, date, texte, erreur) VALUES (?,?,?,?,?,?)')
        .run(x.id, x.card, x.nom, x.date, null, 'lecture interrompue (PDF trop lourd)');
      try {
        const u = `${TRELLO_API}/cards/${x.card}/attachments/${x.id}/download/${encodeURIComponent(x.nom)}`;
        const r = await fetch(u, { headers: { Authorization: `OAuth oauth_consumer_key="${c.key}", oauth_token="${c.token}"` } });
        if (r.status === 429) break;
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        // Taille vérifiée AVANT de charger le fichier en mémoire (5 Mo max).
        const taille = Number(r.headers.get('content-length') || 0);
        if (taille > 5 * 1024 * 1024) { try { r.body && r.body.destroy && r.body.destroy(); } catch (_) { /* rien */ } throw new Error('fichier trop gros'); }
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 5 * 1024 * 1024) throw new Error('fichier trop gros');
        const res = await pdfParse(buf, { max: 5 }); // 5 premières pages : n° et montants y sont
        texte = String(res.text || '').replace(/\s+/g, ' ').trim().slice(0, 4000);
        pj.lus++;
      } catch (e) { erreur = String(e.message || e).slice(0, 200); pj.erreurs++; }
      pj.db.prepare('INSERT OR REPLACE INTO trello_pieces_jointes (attachment_id, card_id, nom, date, texte, erreur) VALUES (?,?,?,?,?,?)')
        .run(x.id, x.card, x.nom, x.date, texte, erreur);
    }
  } finally { pj.enCours = false; }
}


// Seuls les champs réellement utilisés sont gardés en mémoire (≈ 66 000 actions).
function allegerAction(a) {
  const d = a.data || {}, o = {};
  if (d.card) o.card = d.card.idLabels ? { id: d.card.id, idLabels: d.card.idLabels } : { id: d.card.id };
  if (d.text != null) o.text = d.text;
  if (d.label) o.label = { id: d.label.id, name: d.label.name };
  if (d.old && 'idLabels' in d.old) o.old = { idLabels: d.old.idLabels };
  if (d.attachment) o.attachment = { id: d.attachment.id, name: d.attachment.name };
  // (14/12/2026) Déplacement de carte : liste de départ / d'arrivée (sortie de « Reports projets » / Forbes).
  if (d.listBefore) o.listBefore = { id: d.listBefore.id, name: d.listBefore.name };
  if (d.listAfter) o.listAfter = { id: d.listAfter.id, name: d.listAfter.name };
  return { id: a.id, type: a.type, date: a.date, idMemberCreator: a.idMemberCreator, data: o };
}

async function chargerActions(boardId, since, before) {
  const out = [];
  let avant = before || null;
  for (let page = 0; page < 200; page++) {
    const lot = await trelloGet(`/boards/${boardId}/actions`, {
      limit: 1000, since, before: avant, filter: FILTRE_ACTIONS,
      fields: 'type,date,data,idMemberCreator', memberCreator: 'false', member: 'false',
    });
    for (const a of lot) out.push(allegerAction(a));
    if (lot.length < 1000) break;
    avant = lot[lot.length - 1].id;
  }
  return out;
}

async function chargerTout() {
  const c = config();
  const board = await trelloGet(`/boards/${c.board}`, {
    fields: 'name', lists: 'all', list_fields: 'name,closed', labels: 'all', label_fields: 'name,color', members: 'all', member_fields: 'username,fullName',
  });
  const cartes = await trelloGet(`/boards/${c.board}/cards/all`, { fields: 'name,desc,idList,idLabels,closed,dateLastActivity,shortUrl,idMembers', attachments: 'true', attachment_fields: 'name' });
  const actions = await chargerActions(c.board, DEPUIS);
  etat.board = board; etat.cartes = cartes; etat.actions = actions; etat.cartesLe = Date.now(); etat.cartesVersion = (etat.cartesVersion || 0) + 1;
  etat.derniereAction = actions.length ? actions[0].date : DEPUIS;
  etat.chargeLe = new Date().toISOString(); etat.erreur = null;
}

// Nouveautés seulement (mise à jour toutes les 20 s, étape suivante).
async function rafraichir() {
  const c = config();
  if (!etat.board) return chargerTout();
  const nouvelles = await chargerActions(c.board, etat.derniereAction);
  const vues = new Set(etat.actions.map((a) => a.id));
  const ajout = nouvelles.filter((a) => !vues.has(a.id));
  if (ajout.length) {
    etat.actions = ajout.concat(etat.actions);
    etat.derniereAction = etat.actions[0].date;
    // (14/12/2026, performance) Seules les cartes touchées par les nouvelles actions sont relues (au lieu des ~2 700
    // cartes du tableau à chaque nouveauté) ; relecture complète si beaucoup de cartes ou toutes les heures.
    const touchees = [...new Set(ajout.map((a) => a.data && a.data.card && a.data.card.id).filter(Boolean))];
    if (touchees.length && touchees.length <= 40 && etat.cartesLe && Date.now() - etat.cartesLe < 60 * 60 * 1000) {
      const parId = new Map(etat.cartes.map((x, i) => [x.id, i]));
      for (const id of touchees) {
        try {
          const carte = await trelloGet(`/cards/${id}`, { fields: 'name,desc,idList,idLabels,closed,dateLastActivity,shortUrl,idMembers', attachments: 'true', attachment_fields: 'name' });
          if (parId.has(id)) etat.cartes[parId.get(id)] = carte; else etat.cartes.push(carte);
        } catch (e) { if (/404/.test(e.message)) { if (parId.has(id)) etat.cartes.splice(parId.get(id), 1); parId.clear(); etat.cartes.forEach((x, i) => parId.set(x.id, i)); } else throw e; }
      }
      etat.cartesVersion = (etat.cartesVersion || 0) + 1;
      return ajout.length;
    }
    etat.cartesLe = Date.now(); etat.cartesVersion = (etat.cartesVersion || 0) + 1;
    etat.cartes = await trelloGet(`/boards/${c.board}/cards/all`, { fields: 'name,desc,idList,idLabels,closed,dateLastActivity,shortUrl,idMembers', attachments: 'true', attachment_fields: 'name' });
  }
  etat.chargeLe = new Date().toISOString();
  return ajout.length;
}

function assurerCharge() {
  if (etat.board) return Promise.resolve();
  if (!etat.enCours) {
    etat.enCours = chargerTout().catch((e) => { etat.erreur = e.message; throw e; }).finally(() => { etat.enCours = null; });
  }
  return etat.enCours;
}

// ── Outils ───────────────────────────────────────────────────────────────────
function normNom(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\b(sarl|sas|sasu|eurl|sa|sci|selarl|selas|ets|etablissements|societe|ste|groupe|group|holding|cabinet|et cie|cie)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function numerosDans(txt) {
  const out = new Set();
  const re = /\bF\s?-?(\d{4,5})\b/gi;
  let m;
  while ((m = re.exec(String(txt || '')))) out.add('F' + m[1]);
  return out;
}
// Nom de carte → nom de client : on retire ce qui suit « - » (média, SCP, Article…)
function nomCarte(s) { return normNom(String(s || '').split(/\s[-–|]\s/)[0]); }
function memeClient(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;
  const ta = a.split(' ').filter((x) => x.length >= 3), tb = new Set(b.split(' ').filter((x) => x.length >= 3));
  if (!ta.length || !tb.size) return false;
  const communs = ta.filter((x) => tb.has(x)).length;
  return communs / Math.max(ta.length, tb.size) >= 0.6;
}
const extrait = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 160);
// (09/12/2026, Marion) Commentaire qui dit qu'une facture est annulée ou refaite (« F7500 annulée et refaite en F7612 »,
// « facture annulée », « annulation de la facture F7500 », « refaite »). Renvoie les numéros annulés (pas la nouvelle
// facture citée après « en / par / nouvelle »), et sansNumero = la facture de la carte quand aucun numéro n'est cité.
// Jamais : prélèvement GCL, tournage, rendez-vous, virement ou relance annulés, avoir annulé, négation.
// (10/12/2026, point compta) Fin d'un litige écrite en commentaire (« Fin du litige », « litige réglé / terminé / levé »,
// « accord trouvé ») : vaut tant qu'aucun commentaire plus récent ne reparle de litige.
const RE_FIN_LITIGE = /fin d[ue]s?\s+litige|litige\s+(r[ée]gl[ée]|termin[ée]|clos|clôtur[ée]|lev[ée])|sortie\s+d[ue]\s+litige|accord\s+trouv[ée]/i;
function litigeTermineCarte(carteId) {
  const coms = (etat.actions || []).filter((a) => a.type === 'commentCard' && depuisNouvellesRegles(a.date) && a.data && a.data.card && a.data.card.id === carteId && /litige|accord trouv/i.test(a.data.text || ''))
    .sort((x, y) => (x.date < y.date ? 1 : -1));
  return coms.length && RE_FIN_LITIGE.test(coms[0].data.text || '') ? coms[0].date : null;
}
// (10/12/2026, point compta) Commentaire qui ressemble à une mise à jour mais que le dashboard ne sait pas lire
// → « À vérifier », pour que la compta le reformule (formulations fixes du guide). Renvoie la raison, ou null.
// (10/12/2026, Marion) Les nouvelles lectures (point compta du 10/12) ne valent que pour ce qui est écrit / fait dans
// Trello à partir du 11/12/2026 : les anciens commentaires sont lus comme avant, rien d'avant n'est relu autrement.
const DEBUT_NOUVELLES_REGLES = '2026-12-11';
const depuisNouvellesRegles = (d) => !!d && String(d).slice(0, 10) >= DEBUT_NOUVELLES_REGLES;
// Carte sortie d'une liste (ou étiquette retirée) à partir du 11/12/2026.
function carteSortieDepuis(carteId, reListe, reEtiquette) {
  return (etat.actions || []).some((a) => depuisNouvellesRegles(a.date) && a.data && a.data.card && a.data.card.id === carteId
    && ((a.type === 'updateCard' && a.data.listBefore && reListe.test(String(a.data.listBefore.name || '')))
      || (reEtiquette && a.type === 'removeLabelFromCard' && a.data.label && reEtiquette.test(String(a.data.label.name || '')))));
}
const DEBUT_CONTROLE_COMMENTAIRES = '2026-12-11T00:00:00.000Z'; // point compta du 10/12 : contrôle des nouveaux commentaires seulement
const RE_RESSEMBLE_MAJ = /virement|pay[ée]|paiement|r[ée]gl[ée]|sold[ée]|encaiss|relanc|promesse|report|d[ée]cal|repouss|[ée]ch[ée]ance|acompte|litige|annul|refai|nrp|ch[èe]que|pr[ée]l[èe]vement/i;
function commentaireNonCompris(texte, lu) {
  const t = String(texte || '').replace(/@[\w.-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 300 || /^\[Pi[èe]ce jointe/i.test(t) || /facture envoy|mail re[çc]u|re[çc]u ce jour|^\s*(bonjour|hello|cher|ch[èe]re)\b/i.test(t)) return null;
  if (!RE_RESSEMBLE_MAJ.test(t)) return null;
  if (lu) return null;
  // date d'échéance changée sans l'année → la date n'est pas appliquée
  if (/([ée]ch[ée]ance|acompte|solde)[^.\n]{0,40}(report|d[ée]cal|repouss|nouvelle|chang|modif)|(report|d[ée]cal|repouss|nouvelle)[^.\n]{0,25}([ée]ch[ée]ance|acompte)/i.test(t)
    && /\b\d{1,2}\/\d{1,2}\b(?!\/\d)/.test(t)) return 'date d’échéance sans l’année : écrire JJ/MM/AAAA';
  if (/\b(le|au)\s+\d{1,2}\b(?!\/)|fin (de )?(semaine|mois)|semaine prochaine|d[ée]but (de )?(semaine|mois)/i.test(t) && /virement|pay|r[ée]gl|[ée]ch[ée]ance|report|d[ée]cal/i.test(t)) return 'date incomplète : écrire JJ/MM/AAAA';
  return 'formulation non reconnue : utiliser une phrase du guide';
}
const RE_REPRISE_PROJET = /reprise du projet|projet repris|relance du projet|projet relanc[ée]|nouvelle date de (diffusion|tournage)|date de (diffusion|tournage) (fix[ée]e|confirm[ée]e|cal[ée]e|valid[ée]e)/i;
const RE_MOT_ANNUL = /^(?:\s|est|a\s+[ée]t[ée]|ont\s+[ée]t[ée]|bien|donc|:|-|,)*(annul[ée]e?s?|refai(?:te|t)s?|re-?faite?s?|remplac[ée]e?s?|r[ée][ée]dit[ée]e?s?|r[ée]-?[ée]mise?s?)\b/i;
function annulationsDansCommentaire(texte) {
  let t = String(texte || '').replace(/@[\w.-]+/g, ' ').replace(/[*_#]+/g, ' ').replace(/\s+/g, ' ').trim();
  const out = { annulees: new Set(), sansNumero: false };
  if (!/annul|refai|re-?fait|remplac|r[ée][ée]dit|r[ée]-?[ée]mis/i.test(t)) return out;
  if (/\b(pas|plus|jamais)\s+(\S+\s+)?(annul|refai|remplac)|ne\s+(pas|plus)\s+annul|[àa]\s+annuler|\?/i.test(t)) return out;
  // ce qui est annulé n'est pas une facture (prélèvement GCL, tournage, rendez-vous, virement, relance, avoir) : on retire ce bout
  t = t.replace(/\b(gcl|cgl|gocardless|pr[ée]l[èe]vements?|rubypayeur|tournage|rdv|rendez-vous|r[ée]union|virement|relance|mandat)\b[^.,;\n]{0,30}annul\w*|annul\w*\s+(le\s+|du\s+|de\s+l[ae']\s*)?(gcl|cgl|pr[ée]l[èe]vement|tournage|rdv|rendez-vous|virement|relance|mandat)\w*|annule\s+(l['’]\s*)?avoir|avoir\s+(\S+\s+)?annul\w*/gi, ' ');
  // « Nouvelle facture F7612 (remplace F7500) » : c'est F7500 qui est annulée
  for (const r of t.matchAll(/\bremplace\s+(la\s+)?(facture\s+)?(n°\s*)?F\s?-?(\d{4,5})\b/gi)) out.annulees.add('F' + r[4]);
  const re = /\bF\s?-?(\d{4,5})\b/gi; let m; let nb = 0;
  while ((m = re.exec(t))) {
    nb++;
    const n = 'F' + m[1];
    const apres = t.slice(m.index + m[0].length, m.index + m[0].length + 50).split(/\bF\s?-?\d{4,5}\b/i)[0];
    const avant = t.slice(Math.max(0, m.index - 45), m.index);
    if (/\b(en|par|nouvelle(\s+facture)?|nouvelles?|→|>|remplac[ée]e?\s+par|refaite?\s+en)\s*(la\s+)?(facture\s+)?(n°\s*)?$/i.test(avant)) continue;
    if (RE_MOT_ANNUL.test(apres) || /(annul\w*|refai\w*|r[ée][ée]dit\w*)\s+(de\s+)?(la\s+|l['’]\s*)?(facture\s+)?(n°\s*)?$/i.test(avant)) out.annulees.add(n);
  }
  if (!nb && (/\bfact(ure)?s?\.?\s+(\S+\s+){0,3}?(annul|refai|re-?fait|remplac|r[ée][ée]dit|r[ée]-?[ée]mis)/i.test(t) || /(annul\w*|refai\w*|r[ée][ée]dit\w*)\s+(de\s+)?(la\s+|l['’]\s*)?facture/i.test(t))) out.sansNumero = true;
  return out;
}
// (10/12/2026, point compta) Changement de date d'échéance écrit dans un commentaire, format fixé avec la compta :
//   « Échéance 2 reportée au 15/01/2027 » (ou « Acompte 2 », « 2e acompte », « 1er acompte »),
//   « Solde reporté au 15/01/2027 », « Nouvelle échéance : 15/01/2027 » (= la prochaine échéance non réglée).
// Verbes acceptés : reporté(e), décalé(e), repoussé(e), fixé(e), modifié(e), changé(e), « au », « : ». L'année est
// obligatoire (JJ/MM/AAAA ou JJ/MM/AA). Renvoie [{ rang: n | 'premiere' | 'solde', date }].
function datesEcheanceDansCommentaire(texte) {
  const t = String(texte || '').replace(/[*_]+/g, ' ').replace(/\s+/g, ' ');
  const out = [];
  const D = String.raw`(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b`;
  const V = String.raw`(?:report[ée]e?|d[ée]cal[ée]e?|repouss[ée]e?|fix[ée]e?|modifi[ée]e?|chang[ée]e?|pass[ée]e?)?\s*(?:au|à|a|le|pour le|:|->|→|=>|>)?\s*(?:le\s+|au\s+)?`;
  const iso = (j, m, a) => { let y = Number(a); if (y < 100) y += 2000; const mm = Number(m), jj = Number(j); if (mm < 1 || mm > 12 || jj < 1 || jj > 31) return null; return `${y}-${String(mm).padStart(2, '0')}-${String(jj).padStart(2, '0')}`; };
  const motifs = [
    [new RegExp(String.raw`(?<![A-Za-zÀ-ÿ])(?:[ée]ch[ée]ances?|acomptes?)\s*(?:n\s*°|n°|no\.?|num[ée]ro)?\s*(\d)\s*(?:\/\s*\d)?\s+` + V + D, 'gi'), (m) => ({ rang: Number(m[1]), date: iso(m[2], m[3], m[4]) })],
    [new RegExp(String.raw`(?<![\dA-Za-zÀ-ÿ])(\d)\s*(?:er|ère|ere|re|e|ème|eme|nd|nde)\s+(?:[ée]ch[ée]ance|acompte)\s*` + V + D, 'gi'), (m) => ({ rang: Number(m[1]), date: iso(m[2], m[3], m[4]) })],
    [new RegExp(String.raw`(?<![A-Za-zÀ-ÿ])solde\s+` + V + D, 'gi'), (m) => ({ rang: 'solde', date: iso(m[1], m[2], m[3]) })],
    [new RegExp(String.raw`(?<![A-Za-zÀ-ÿ])nouvelle\s+(?:date\s+d['’]\s*)?[ée]ch[ée]ance\s*` + V + D, 'gi'), (m) => ({ rang: 'premiere', date: iso(m[1], m[2], m[3]) })],
  ];
  for (const [re, f] of motifs) for (const m of t.matchAll(re)) { const x = f(m); if (x.date && x.rang !== 0) out.push(x); }
  // (10/12/2026) Plusieurs dates à la suite sans numéro : « Changements de dates d'échéances : 11/12/2026, 11/01/2027,
  // 11/02/2027 » → échéances 1, 2, 3 dans l'ordre.
  if (!out.length) {
    const m = t.match(/changements?\s+(?:de\s+|des\s+)?dates?\s+d['’]\s*[ée]ch[ée]ances?\s*:?\s*((?:\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})\b[\s,;et&+\-–]*){2,})/i);
    if (m) [...m[1].matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g)].forEach((d, i) => { const x = iso(d[1], d[2], d[3]); if (x) out.push({ rang: i + 1, date: x }); });
  }
  // même échéance citée deux fois : la dernière mention l'emporte
  const parRang = new Map(); for (const x of out) parRang.set(String(x.rang), x);
  return [...parRang.values()];
}
// Date d'un paiement écrite dans le commentaire (« soldée le 08/12 », « virement reçu le 08/12/2026 ») ; sinon null.
function datePaiementDansCommentaire(texte, dateCom) {
  const d = String(texte || '').match(/(re[çc]us?|r[ée]gl[ée]e?s?|pay[ée]e?s?|sold[ée]e?s?|encaiss[ée]e?s?|effectu[ée]e?s?)\s+le\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/i);
  if (!d) return null;
  let a = d[4] ? Number(d[4]) : Number(String(dateCom || '').slice(0, 4)); if (a < 100) a += 2000;
  return dateIsoFR(d[2], d[3], String(a));
}
const dateFR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

// ── Croisement Trello × Pennylane (simulation, ne change rien) ───────────────
// Rapport gardé en cache : recalculé seulement si Trello a bougé (ou toutes les 10 min pour Pennylane).
const cacheRapport = { cle: null, le: 0, r: null };
const memoFactures = { ctx: null, m: new Map(), le: 0 }; // (14/12/2026) résultats par facture, voir construireRapportComplet
// (14/12/2026, performance) Le rapport n'est reconstruit que si quelque chose a changé : Trello (actions, cartes,
// pièces jointes lues), Pennylane (empreinte des factures, relue au plus toutes les 20 s), les tables du dashboard
// utilisées, ou le jour. Avant : reconstruit au moins toutes les 10 minutes même sans changement.
const empreinteCache = { le: 0, v: null };
function empreintePennylane(db) {
  if (empreinteCache.v && Date.now() - empreinteCache.le < 20 * 1000) return empreinteCache.v;
  const h = crypto.createHash('md5');
  for (const r of db.prepare('SELECT id, amount, remaining_amount, status, internal_status, internal_status_manual_at, deadline, date_emission, customer_id, special_mention FROM pennylane_invoices').raw().iterate()) h.update(r.join('|') + '\n');
  for (const t of ['finance_echeancier_base', 'finance_pas_de_date', 'pennylane_customers']) {
    try { for (const r of db.prepare(`SELECT * FROM ${t}`).raw().iterate()) h.update(t + r.join('|') + '\n'); } catch (e) { /* table absente */ }
  }
  empreinteCache.v = h.digest('hex'); empreinteCache.le = Date.now();
  return empreinteCache.v;
}
function construireRapport(db) {
  const jour = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const cle = `${etat.actions.length}|${etat.derniereAction}|${etat.cartes.length}|${etat.cartesVersion || 0}|${pj.lus}|${jour}|${empreintePennylane(db)}`;
  if (cacheRapport.r && cacheRapport.cle === cle && Date.now() - cacheRapport.le < 60 * 60 * 1000) return cacheRapport.r;
  const t0 = Date.now(), m0 = process.memoryUsage();
  cacheRapport.r = null; // libère l'ancien rapport avant d'en construire un nouveau (pic mémoire plus bas)
  const r = construireRapportComplet(db);
  cacheRapport.cle = cle; cacheRapport.le = Date.now(); cacheRapport.r = r;
  const m1 = process.memoryUsage();
  console.log(`[trello] rapport reconstruit en ${Date.now() - t0} ms (${r.resume_memo ? r.resume_memo.recalculees + ' factures recalculées, ' + r.resume_memo.rejouees + ' inchangées' : ''}) · mémoire ${Math.round(m0.rss / 1048576)} → ${Math.round(m1.rss / 1048576)} Mo (tas ${Math.round(m1.heapUsed / 1048576)} Mo)`);
  return r;
}
function construireRapportComplet(db) {
  const b = etat.board;
  const listes = new Map(b.lists.map((l) => [l.id, l.name]));
  const etiquettes = new Map(b.labels.map((l) => [l.id, l.name || '']));
  const couleurEtiquette = new Map(b.labels.map((l) => [l.id, l.color || ''])); // (04/11/2026) pastilles Trello sur la liste des factures
  const lecteurs = new Set(b.members.filter((m) => LECTEURS.includes(m.username)).map((m) => m.id));
  const nomsMembres = new Map(b.members.map((m) => [m.id, m.fullName || m.username || ''])); // 05/11/2026 : auteur des commentaires
  const nomsParPseudo = new Map(b.members.map((m) => [String(m.username || '').toLowerCase(), m.fullName || m.username || ''])); // personnes identifiées avec @

  // Factures en base (toutes, pour savoir si un numéro existe ; périmètre ≥ 2025 pour les contrôles)
  const factures = db.prepare(`
    SELECT i.id, i.invoice_number, i.customer_id, i.date_emission, i.amount, i.remaining_amount, i.status, i.internal_status, i.internal_status_manual_at, i.special_mention,
           c.name AS client
    FROM pennylane_invoices i LEFT JOIN pennylane_customers c ON c.id = i.customer_id
  `).all();
  const parNumero = new Map();
  for (const f of factures) {
    const n = String(f.invoice_number || '').toUpperCase().replace(/\s|-/g, '');
    if (!n) continue;
    if (!parNumero.has(n)) parNumero.set(n, []);
    parNumero.get(n).push(f);
  }
  const dansPerimetre = (f) => String(f.date_emission || '') >= '2025-01-01';
  const restant = (f) => (f.status === 'paid' ? 0 : Number(f.remaining_amount) || 0);
  const avoirsClient = new Map();
  for (const f of factures) if (Number(f.amount) < 0 && dansPerimetre(f)) avoirsClient.set(f.customer_id, (avoirsClient.get(f.customer_id) || 0) + Math.abs(Number(f.amount)));
  const parClient = new Map();
  for (const f of factures) if (Number(f.amount) > 0 && dansPerimetre(f)) {
    const k = normNom(f.client);
    if (!k) continue;
    if (!parClient.has(k)) parClient.set(k, []);
    parClient.get(k).push(f);
  }

  // Commentaires et pièces jointes par carte
  const comms = new Map(); const nums = new Map(); const commsFatima = new Map();
  const pdfFacture = new Map(); // n° de facture → cartes qui portent son PDF (lien direct, 03/11/2026)
  const ajouterNum = (id, txt) => { if (!id) return; const s = nums.get(id) || new Set(); numerosDans(txt).forEach((x) => s.add(x)); nums.set(id, s); };
  for (const a of etat.actions) {
    const id = a.data && a.data.card && a.data.card.id;
    if (!id) continue;
    if (a.type === 'commentCard') {
      ajouterNum(id, a.data.text);
      if (lecteurs.has(a.idMemberCreator)) { if (!comms.has(id)) comms.set(id, []); comms.get(id).push({ date: a.date, texte: a.data.text || '' }); }
      // 05/11/2026 (Lina) : commentaires de TOUTE l'équipe (pas seulement Fatima), avec leur auteur ;
      // seulement les commentaires utiles (texte réel, hors liens et @mentions), les 5 plus récents par carte.
      { const lst = commsFatima.get(id) || []; if (lst.length < 5) { const brut = String(a.data.text || ''); const net = brut.replace(/\[?https?:\/\/\S+/g, '').replace(/@\w+/g, '').replace(/\s+/g, ' ').trim(); if (net.length >= 8) { const an = analyserCommentaireRelance(brut); lst.push({ date: a.date, texte: net.slice(0, 240), a: nomsMembres.get(a.idMemberCreator) || '', relance: an.relance, canal: an.canal, promesse: an.promesse, dp: an.datePromesse, m: [...new Set((brut.match(/@([\w.-]+)/g) || []).map((x) => nomsParPseudo.get(x.slice(1).toLowerCase()) || x.slice(1)))].slice(0, 6) }); commsFatima.set(id, lst); } } }
    }
    if (a.type === 'addAttachmentToCard') {
      const nomPj = (a.data.attachment && a.data.attachment.name) || '';
      // (03/11/2026) les pièces jointes sont lues sur les cartes telles qu'elles sont aujourd'hui (plus bas) :
      // un PDF joint par erreur puis supprimé ne rattache plus la facture (F6654 REMA sur la carte Schnebelen).
      // (03/11/2026, Lina) la carte qui porte le PDF de la facture est SA carte : les autres
      // cartes du même client qui la citent ne lui donnent plus leurs étiquettes (F7065, F7460…).
      void nomPj;
    }
  }
  for (const c of etat.cartes) { ajouterNum(c.id, c.name); ajouterNum(c.id, c.desc); }
  // (03/11/2026) PDF « Facture-…-Fxxxx.pdf » actuellement joints aux cartes (y compris copiés d'une autre
  // carte, sans action « ajout de pièce jointe ») : lien direct facture ↔ carte.
  for (const c of etat.cartes) for (const at of (c.attachments || [])) { const nomPj = at.name || ''; ajouterNum(c.id, nomPj); if (!/avoir/i.test(nomPj)) numerosDans(nomPj).forEach((x) => { if (!pdfFacture.has(x)) pdfFacture.set(x, new Set()); pdfFacture.get(x).add(c.id); }); }
  // Pièces jointes lues (PDF) : leurs numéros de facture relient aussi la carte.
  const textesPj = pjTextes();
  for (const [id, l] of textesPj) for (const t of l) ajouterNum(id, t.texte);
  // Date à laquelle « Soldée » a été posée sur chaque carte (la plus récente)
  const idSoldee = new Set(b.labels.filter((l) => l.name === 'Soldée').map((l) => l.id));
  const soldeeLe = new Map();
  for (const a of etat.actions) {
    const id = a.data && a.data.card && a.data.card.id;
    if (!id) continue;
    let pose = false;
    if (a.type === 'addLabelToCard' && a.data.label && idSoldee.has(a.data.label.id)) pose = true;
    if (a.type === 'updateCard' && a.data.old && 'idLabels' in a.data.old && a.data.card.idLabels) {
      const avant = new Set(a.data.old.idLabels || []);
      pose = a.data.card.idLabels.some((x) => idSoldee.has(x) && !avant.has(x));
    }
    if (a.type === 'commentCard' && (/\bsold[ée]es?\s+(le|au|ce\s+jour)\b/i.test(a.data.text || '') || (depuisNouvellesRegles(a.date) && /\bsold[ée]\s+(le|au|ce\s+jour)\b/i.test(a.data.text || '')))) pose = true;
    if (pose && (!soldeeLe.has(id) || a.date > soldeeLe.get(id))) soldeeLe.set(id, a.date);
  }

  const rapport = {
    genereLe: new Date().toISOString(), trelloLuLe: etat.chargeLe, cartes: etat.cartes.length, actions: etat.actions.length,
    liens: { parNumero: 0, parNom: 0, nonRelieesRecouvrement: [] },
    numerosInconnus: [], scp: [], nouveauxDouteux: [],
    incoherences: [], classementsPrevus: [], expliquees: {},
  };
  const carteDeFacture = new Map();
  const cartesDeFacture = new Map(); // toutes les cartes liées à une facture (pas seulement la dernière)
  const tousNumerosCites = new Set(); for (const s of nums.values()) for (const n of s) tousNumerosCites.add(n);
  const expliquee = (raison) => { rapport.expliquees[raison] = (rapport.expliquees[raison] || 0) + 1; };

  for (const carte of etat.cartes) {
    const liste = listes.get(carte.idList) || '';
    const labels = carte.idLabels.map((id) => etiquettes.get(id)).filter(Boolean);
    const coms = (comms.get(carte.id) || []).sort((a, b) => (a.date < b.date ? 1 : -1));
    const dernierCom = coms[0];
    const enRecouvrement = LISTES_RECOUVREMENT.includes(liste);

    // Lien carte ↔ factures
    let liees = [];
    const cites = [...(nums.get(carte.id) || [])];
    for (const n of cites) {
      const pc = pdfFacture.get(n); if (pc && !pc.has(carte.id)) continue; // facture rattachée à la carte qui porte son PDF
      const fs = parNumero.get(n);
      if (fs) liees.push(...fs.filter(dansPerimetre));
      else if (Number(n.slice(1)) >= 5300 && carte.dateLastActivity >= DEPUIS) rapport.numerosInconnus.push({ carte: carte.name, numero: n, lien: carte.shortUrl });
    }
    if (liees.length) rapport.liens.parNumero++;
    else {
      // (02/11/2026) Une facture dont le n° est cité sur une AUTRE carte (commentaire, PDF
      // joint…) appartient à cette carte-là : on ne la rattache plus ici par le seul nom
      // (cas F7515 : carte « ICARE » ≠ carte « ICARE SERVICES » qui porte le PDF F7515).
      const citeeAilleurs = (f) => tousNumerosCites.has(String(f.invoice_number || '').toUpperCase().replace(/\s|-/g, ''));
      const k = nomCarte(carte.name);
      let fs = k.length >= 3 ? parClient.get(k) : null;
      if (!fs && k.length >= 3) {
        const cands = [...parClient.keys()].filter((c) => memeClient(k, c));
        if (cands.length === 1) fs = parClient.get(cands[0]);
      }
      if (fs && fs.length) fs = fs.filter((f) => !citeeAilleurs(f));
      if (fs && fs.length) { liees = fs.slice(); rapport.liens.parNom++; }
      else if (enRecouvrement && !carte.closed) {
        if (liste === 'ANNULATIONS' && !cites.length) expliquee('projet annulé sans facture (ANNULATIONS)');
        else rapport.liens.nonRelieesRecouvrement.push({ carte: carte.name, liste, lien: carte.shortUrl, numerosCites: cites });
      }
    }
    liees = [...new Map(liees.filter((f) => Number(f.amount) > 0).map((f) => [f.id, f])).values()];
    if (!liees.length) continue;
    for (const f of liees) carteDeFacture.set(String(f.id), { carte, coms, labels, liste });
    for (const f of liees) { const k = String(f.id); if (!cartesDeFacture.has(k)) cartesDeFacture.set(k, []); cartesDeFacture.get(k).push({ carte, liste }); }
    if (carte.closed) { expliquee('carte archivée'); continue; }

    const ouvertes = liees.filter((f) => restant(f) > 1 && !['cancelled'].includes(f.status));
    const ligne = (f, raison, detail) => rapport.incoherences.push({
      id: f.id, facture: f.invoice_number, client: f.client, montant: f.amount, restantPennylane: restant(f), statutPennylane: f.status,
      carte: carte.name, liste, etiquettes: labels, raison, detail,
      dernierCommentaire: dernierCom ? `${dateFR(dernierCom.date)} : ${extrait(dernierCom.texte)}` : null, lien: carte.shortUrl,
    });

    // SCP : à retirer du dashboard (Clients Forbes remis en Litige le 03/11/2026, Lina)
    if (/SCP/i.test(liste)) { liees.forEach((f) => rapport.scp.push({ facture: f.invoice_number, client: f.client, montant: f.amount })); continue; }

    // A. « Soldée » dans Trello mais restant dû dans Pennylane
    if (labels.includes('Soldée') && ouvertes.length) {
      for (const f of ouvertes) {
        const citeExplicitement = coms.some((c) => numerosDans(c.texte).has(String(f.invoice_number).toUpperCase()));
        if (ouvertes.length < liees.length && !citeExplicitement) { expliquee('« Soldée » concerne une autre facture de la carte'); continue; }
        if ((avoirsClient.get(f.customer_id) || 0) >= restant(f) - 1) { expliquee('restant couvert par un avoir'); continue; }
        const poseLe = soldeeLe.get(carte.id) || '2024-12-31';
        if (!citeExplicitement && String(f.date_emission) > poseLe.slice(0, 10)) { expliquee('« Soldée » posée avant l\'émission de cette facture'); continue; }
        const comFacture = coms.find((c) => numerosDans(c.texte).has(String(f.invoice_number).toUpperCase()) && /sold|trop[- ]?pay|trop[- ]?per[çc]u|r[ée]gl[ée]/i.test(c.texte));
        if (comFacture) {
          rapport.classementsPrevus.push({ id: f.id, facture: f.invoice_number, client: f.client, restantPennylane: restant(f), nouveauClassement: 'Soldée', raison: `Trello plus récent : « ${extrait(comFacture.texte)} » (${dateFR(comFacture.date)})`, lien: carte.shortUrl });
          continue;
        }
        const solde = coms.find((c) => /sold[ée]e?\s+le\s+\d{1,2}\/\d{1,2}/i.test(c.texte));
        ligne(f, 'Soldée dans Trello, restant dû dans Pennylane', solde ? `Trello : « ${extrait(solde.texte)} » (${dateFR(solde.date)})` : 'Aucune date de paiement dans les commentaires');
      }
    }

    // B. Payée dans Pennylane mais carte en RECOUVREMENT / « client douteux »
    const dossierClos = labels.includes('clôture dossier') || labels.includes('Soldée') || coms.some((c) => /cl[ôo]ture|sold[ée]e|liquidation|avoir (fait|établi|etabli)/i.test(c.texte));
    if ((liste === 'RECOUVREMENT' || labels.includes('client douteux')) && liees.length && !ouvertes.length && dossierClos) expliquee('dossier clos dans Trello (clôture, soldée, liquidation, avoir)');
    else if ((liste === 'RECOUVREMENT' || labels.includes('client douteux')) && liees.length && !ouvertes.length) {
      ligne(liees[0], 'Payée dans Pennylane, carte encore en recouvrement dans Trello', `${liees.length} facture(s) liée(s), toutes soldées ou annulées`);
    }

    // C. ANNULATIONS sans avoir
    if (liste === 'ANNULATIONS') {
      for (const f of ouvertes) {
        if (['partially_cancelled'].includes(f.status) || (avoirsClient.get(f.customer_id) || 0) > 0) { expliquee('annulation avec avoir dans Pennylane'); continue; }
        ligne(f, 'Annulée dans Trello, aucun avoir dans Pennylane', null);
      }
    }

    // D. « client douteux » dans Trello, pas douteux dans le dashboard → à ajouter (2026)
    if (labels.includes('client douteux')) {
      for (const f of ouvertes) if (!['douteux', 'solde'].includes(f.internal_status)) rapport.nouveauxDouteux.push({ id: f.id, facture: f.invoice_number, client: f.client, restant: restant(f), emise: f.date_emission, lien: carte.shortUrl });
    }
  }
  // E. « Soldée » dans le dashboard alors que Pennylane affiche encore un reste : on lit
  // les commentaires Trello pour comprendre (paiement via Rubypayeur, avoir, virement…).
  rapport.soldeesAvecReste = [];
  for (const f of factures) {
    if (!dansPerimetre(f) || Number(f.amount) <= 0) continue;
    if (f.internal_status !== 'solde' || restant(f) <= 1 || ['cancelled', 'partially_cancelled'].includes(f.status)) continue;
    const c = carteDeFacture.get(String(f.id));
    const preuve = c && c.coms.find((x) => /sold[ée]e|virement|r[ée]gl|avoir|cl[ôo]ture|rubypayeur|pay[ée]/i.test(x.texte));
    rapport.soldeesAvecReste.push({
      id: f.id, facture: f.invoice_number, client: f.client, restant: restant(f), statutPennylane: f.status, lien: c ? c.carte.shortUrl : null,
      raison: preuve
        ? `Soldée selon Trello (${dateFR(preuve.date)} : « ${extrait(preuve.texte)} »), mais il reste ${restant(f).toFixed(2)} € dans Pennylane : paiement ou avoir à rapprocher dans Pennylane.`
        : `Marquée Soldée dans le dashboard, mais il reste ${restant(f).toFixed(2)} € dans Pennylane et rien dans Trello ne l'explique.`,
    });
  }
  // F. Vieilles factures (émises il y a plus de 90 jours) encore impayées → « À vérifier »
  // (15/10/2026, demande Lina). On lit TOUS les commentaires des cartes du client (pas
  // seulement Ariane/Compta). Un commentaire de paiement sans numéro est attribué d'après le
  // contexte : daté après l'émission, quand c'est la seule facture du client encore ouverte
  // à cette date. Sinon on le signale comme « à attribuer ». « Suivi par » = membres de la carte.
  rapport.vieillesFactures = [];
  const limite90 = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const nomMembre = new Map(b.members.map((m) => [m.id, m.fullName || m.username]));
  const tousComms = new Map();
  for (const a of etat.actions) {
    if (a.type !== 'commentCard' || !a.data || !a.data.card) continue;
    const id = a.data.card.id;
    if (!tousComms.has(id)) tousComms.set(id, []);
    tousComms.get(id).push({ date: a.date, texte: a.data.text || '', auteur: nomMembre.get(a.idMemberCreator) || '' });
  }
  for (const [id, l] of textesPj) { if (!tousComms.has(id)) tousComms.set(id, []); tousComms.get(id).push(...l); }
  const cartesParNom = new Map();
  for (const c of etat.cartes) {
    const k = nomCarte(c.name);
    if (k.length < 3) continue;
    if (!cartesParNom.has(k)) cartesParNom.set(k, []);
    cartesParNom.get(k).push(c);
  }
  // Paiement annoncé : formulations positives seulement (« Soldée le », « virement reçu »…).
  const estPaiement = (t) => /sold[ée]e?\s+le|virements?\b[^\n]{0,40}\b(re[çc]u|fait|effectu)|r[ée]gl[ée]e?\s+le|pay[ée]e?\s+le|encaiss[ée]e?\s+le/i.test(t)
    && !/\bn['’]?\s?(est|a|ont)\s+(toujours\s+)?pas|pas\s+(encore\s+)?(r[ée]gl|pay|re[çc]u)|pourquoi|toujours pas|\b(demand|relanc|attend|en attente|pr[ée]vu|promet|promesse|va\s+(payer|r[ée]gler|faire|envoyer))/i.test(t)
    // (08/12/2026) paiement à venir ou seulement annoncé : « sera réglée le 15/07 », « si vous pouvez effectuer le virement »,
    // « dès le premier versement effectué », « avis de virement reçu » (pas encore confirmé), « il manque 20 € », « trop versé »
    && !/\bser(a|ont)\b|pourr(a|ez|iez)|pouvez|\bsi\s+(vous|le|la|elle|il)\b|d[èe]s\s+(le|la|que|r[ée]ception)|une\s+fois|lorsque|(avis|preuve|justificatif)\s+de\s+virement|il\s+manque|trop\s+vers/i.test(t)
    && !/^\[Pièce jointe « [^»]*(facture|avoir|devis|bdc|bon de commande)/i.test(t);
  const montantDans = (t) => montantPaiement(t);
  const eur = (n) => `${Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;
  for (const f of factures) {
    if (!dansPerimetre(f) || Number(f.amount) <= 0 || restant(f) <= 1) continue;
    if (['solde', 'douteux'].includes(f.internal_status)) continue;
    if (['draft', 'credit_note', 'cancelled', 'partially_cancelled', 'archived', 'paid'].includes(f.status)) continue;
    if (String(f.date_emission || '') >= limite90) continue;
    if (/groupe\s*scp/i.test(f.client || '')) continue;
    const kc = normNom(f.client);
    let parNomCarte = cartesParNom.get(kc) || [];
    if (!parNomCarte.length && kc.length >= 3) {
      const cands = [...cartesParNom.keys()].filter((k) => memeClient(k, kc));
      if (cands.length === 1) parNomCarte = cartesParNom.get(cands[0]);
    }
    const cs = [...new Map([...(cartesDeFacture.get(String(f.id)) || []).map((x) => x.carte), ...((cartesDeFacture.get(String(f.id)) || []).length ? [] : parNomCarte)].map((c) => [c.id, c])).values()];
    const ouvertesClient = (parClient.get(kc) || []).filter((x) => restant(x) > 1 && !['cancelled', 'partially_cancelled', 'archived'].includes(x.status));
    const coms = cs.flatMap((c) => tousComms.get(c.id) || []).sort((a, b) => (a.date < b.date ? 1 : -1));
    const membres = [...new Set(cs.flatMap((c) => (c.idMembers || []).map((m) => nomMembre.get(m)).filter(Boolean)))];
    const num = String(f.invoice_number).toUpperCase();
    const candidats = coms.filter((c) => estPaiement(c.texte) && c.date.slice(0, 10) >= String(f.date_emission)
      && (!numerosDans(c.texte).size || numerosDans(c.texte).has(num)));
    const ouvertesA = (c) => ouvertesClient.filter((x) => String(x.date_emission) <= c.date.slice(0, 10)).length;
    const paiement = candidats.find((c) => numerosDans(c.texte).has(num) || ouvertesA(c) === 1);
    const ambigu = !paiement && candidats[0];
    // Règle Lina (02/11/2026) : une vieille facture n'est « à vérifier » que s'il s'est
    // passé quelque chose que Pennylane doit refléter — paiement reçu, avoir, nouvelle
    // facture, annulation. Une relance ou un virement simplement attendu / promis ne
    // compte pas : la facture reste en retard, à relancer, sans encombrer « À vérifier ».
    const faitNouveau = coms.find((c) => c.date.slice(0, 10) >= String(f.date_emission)
      && (/\b(un|cet|notre|votre|d['’]un)\s+avoir\b|\bl['’]avoir\s+(n°|F\s?\d|de\s+\d)|\bavoir\s+(partiel|total|n°|F\s?\d|[ée]tabli|fait|[ée]mis|de\s+\d)|refactur|nouvelle facture|\bannul(?:[ée]e?s?|ation|er)(?![a-z])/i.test(c.texte)
        || (/^\[Pièce jointe « [^»]*(avoir|facture)/i.test(c.texte) && !numerosDans(String(c.texte).slice(0, 200)).has(num))));
    if (!paiement && !ambigu && !faitNouveau) continue;

    const listesCartes = [...new Set(cs.map((c) => listes.get(c.idList) || ''))];
    const parties = [`Impayée depuis le ${dateFR(String(f.date_emission))} (plus de 90 jours).`];
    if (!cs.length) parties.push('Aucune carte Trello trouvée : personne ne semble la suivre.');
    else if (!listesCartes.some((l) => l === 'RECOUVREMENT' || l === 'STAND BY TRESORERIE / PROBLEMATIQUES')) parties.push(`Carte Trello dans « ${listesCartes.join(' », « ')} », pas en RECOUVREMENT.`);
    if (paiement) {
      const m = montantDans(paiement.texte);
      const ecart = m && Math.abs(m - restant(f)) > 1 && Math.abs(m - Number(f.amount)) > 1;
      parties.push(`Trello indique un paiement le ${dateFR(paiement.date)} : « ${extrait(paiement.texte)} »`
        + (ecart ? ` (${eur(m)} pour un reste de ${eur(restant(f))} : paiement partiel ou autre facture).` : ' → à rapprocher dans Pennylane.'));
    } else if (ambigu) {
      parties.push(`Trello indique « ${extrait(ambigu.texte)} » le ${dateFR(ambigu.date)}, mais ${ouvertesA(ambigu)} factures de ce client étaient ouvertes : à attribuer.`);
    } else if (faitNouveau) {
      parties.push(`Fait nouveau le ${dateFR(faitNouveau.date)} : « ${extrait(faitNouveau.texte)} » → avoir, facture ou annulation à répercuter dans Pennylane.`);
    } else if (coms[0]) {
      parties.push(`Dernier commentaire le ${dateFR(coms[0].date)}${coms[0].auteur ? ' par ' + coms[0].auteur : ''} : « ${extrait(coms[0].texte)} ».`);
    }
    if (membres.length) parties.push(`Suivi par : ${membres.join(', ')}.`);
    rapport.vieillesFactures.push({
      id: f.id, facture: f.invoice_number, client: f.client, restant: restant(f), raison: parties.join(' '),
      lien: cs[0] ? cs[0].shortUrl : null, suiviPar: membres, paiementTrello: !!paiement,
    });
  }
  // G. Paiements partiels connus de Trello (commentaires + pièces jointes, 15/10/2026) :
  // paiements attribués à la facture (numéro cité, ou contexte) dont le total reste
  // inférieur au reste dû Pennylane → onglet « Part. encaissée ».
  rapport.partielsTrello = [];
  for (const f of factures) {
    if (!dansPerimetre(f) || Number(f.amount) <= 0 || restant(f) <= 1) continue;
    if (['draft', 'credit_note', 'cancelled', 'partially_cancelled', 'archived', 'paid'].includes(f.status)) continue;
    if (/groupe\s*scp/i.test(f.client || '')) continue;
    const kc = normNom(f.client);
    let parNomCarte = cartesParNom.get(kc) || [];
    if (!parNomCarte.length && kc.length >= 3) {
      const cands = [...cartesParNom.keys()].filter((k) => memeClient(k, kc));
      if (cands.length === 1) parNomCarte = cartesParNom.get(cands[0]);
    }
    const cs = [...new Map([...(cartesDeFacture.get(String(f.id)) || []).map((x) => x.carte), ...((cartesDeFacture.get(String(f.id)) || []).length ? [] : parNomCarte)].map((c) => [c.id, c])).values()];
    const ouvertesClient = (parClient.get(kc) || []).filter((x) => restant(x) > 1 && !['cancelled', 'partially_cancelled', 'archived'].includes(x.status));
    const num = String(f.invoice_number).toUpperCase();
    const vus = new Set(); let total = 0; const details = []; const paiements = [];
    for (const c of cs.flatMap((x) => tousComms.get(x.id) || [])) {
      // (08/12/2026, F7460 Qolumbus) Trop payé d'un projet précédent reporté en crédit sur cette facture :
      // « Report crédit 3.684,00 € trop payé … 1er acompte − 3.684 = reste crédit 516 € à imputer sur 2ème
      // acompte … reste dû 2.652,00 € ». Le crédit imputé compte comme un paiement : il couvre le 1er acompte
      // et se reporte sur les suivants.
      { const cr = creditImpute(c.texte, Number(f.amount));
        const citesC = numerosDans(c.texte);
        // plusieurs factures citées (« F7403 soldée par le trop payé … crédit à reporter sur F7460 ») : seulement celle
        // qui reçoit le crédit (« sur … F7460 », « F7460 > »)
        const cible = citesC.size === 1 || new RegExp('(\\bsur\\b|report|imput)[^\\n]{0,60}' + num + '|' + num + '\\s*>', 'i').test(c.texte);
        if (cr && c.date.slice(0, 10) >= String(f.date_emission) && citesC.has(num) && cible) {
          const cle = `credit|${cr}`; if (!vus.has(cle)) { vus.add(cle); total += cr; details.push(`${dateFR(c.date)} : ${eur(cr)} (crédit reporté)`); paiements.push({ date: c.date.slice(0, 10), montant: cr, credit: true, texte: String(c.texte || '').replace(/@[\w.-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 140) }); }
          continue; } }
      if (!estPaiement(c.texte) || c.date.slice(0, 10) < String(f.date_emission)) continue;
      const cite = numerosDans(c.texte);
      if (!(cite.has(num) || (!cite.size && ouvertesClient.filter((x) => String(x.date_emission) <= c.date.slice(0, 10)).length === 1))) continue;
      const m = montantDans(c.texte);
      // (08/12/2026, F1111) comparé au montant de la facture, pas au reste Pennylane (qui peut déjà inclure
      // ces virements) : le front prend le plus grand de « payé selon Pennylane » et « payé selon Trello ».
      if (!m || m >= Number(f.amount) - 1) continue;
      // (08/12/2026) date du virement écrite dans le commentaire (« reçu le 15/10/2026 ») plutôt que celle du commentaire
      const dv = String(c.texte).match(/re[çc]us?\s+le\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i); const dPay = (dv && dateIsoFR(dv[1], dv[2], dv[3])) || c.date.slice(0, 10);
      const cle = `${m}|${dPay}`;
      if (vus.has(cle)) continue;
      vus.add(cle); total += m; details.push(`${dateFR(dPay)} : ${eur(m)}${c.pj ? ' (pièce jointe)' : ''}`); paiements.push({ date: dPay, montant: m, texte: String(c.texte || '').replace(/@[\w.-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 140) });
    }
    if (total > 1 && total < Number(f.amount) - 1) rapport.partielsTrello.push({ id: f.id, facture: f.invoice_number, montantTrello: total, details, paiements: paiements.sort((a, b) => (a.date < b.date ? -1 : 1)) });
  }
  // H. Avoirs ↔ factures (15/10/2026, demande Lina : « même raisonnement que F6336 pour
  // tous les avoirs »). 1) lien Pennylane (credited_invoice) ; 2) sinon contexte : même
  // client, avoir émis après la facture, montant égal sur une facture annulée, ou avoir
  // partiel sur la seule facture encore ouverte qu'il peut réduire ; 3) facture émise pour
  // annuler un avoir (cas F6336 qui annule l'avoir F6243) : facture annulée, même client,
  // même montant qu'un avoir antérieur.
  rapport.avoirs = [];
  const parIdFacture = new Map(factures.map((f) => [String(f.id), f]));
  const montantAbs = (f) => Math.abs(Number(f.amount) || 0);
  const avoirsTous = factures.filter((f) => Number(f.amount) < 0 && dansPerimetre(f));
  const avoirLie = new Set();
  const facturesAvecAvoir = new Set();
  const lier = (av, f, source, type) => {
    rapport.avoirs.push({ avoirId: av.id, avoirNumero: av.invoice_number, factureId: f.id, factureNumero: f.invoice_number,
      montant: montantAbs(av), date: type === 'annule_avoir' ? f.date_emission : av.date_emission, source, type: type || 'avoir' });
    avoirLie.add(String(av.id)); facturesAvecAvoir.add(String(f.id));
  };
  for (const av of avoirsTous) {
    const fid = avoirsPl.liens.get(String(av.id));
    if (fid && parIdFacture.has(fid)) lier(av, parIdFacture.get(fid), 'Pennylane');
  }
  // 1 bis) Mentions écrites SUR les PDF joints aux cartes Trello (20/10/2026, demande
  // Lina : « lire tous les PDF »). Les factures et avoirs Pennylane portent une
  // « Mention spéciale » tapée à la main : « Avoir concernant la facture F6336 »,
  // « Facture annule avoir F6243 du 20/10/2025 »… Quand Pennylane n'a pas fait le
  // lien (credited_invoice vide), c'est le document lui-même qui fait foi. Si
  // Pennylane et le PDF se contredisent, on garde Pennylane et on le signale.
  rapport.avoirsConflits = [];
  const facParNum = (n) => { const l = parNumero.get(String(n || '').toUpperCase().replace(/\s|-/g, '')); return l && l.length ? l[0] : null; };
  const mentionsPdf = [];
  for (const [, l] of textesPj) for (const x of l) {
    const nomPj = (String(x.texte).match(/« ([^»]+) »/) || [])[1] || '';
    const propres = [...numerosDans(nomPj)];
    if (propres.length !== 1) continue;
    const txt = String(x.texte).replace(/\s+/g, ' ');
    const mAv = txt.match(/avoir concernant (?:la )?facture\s*(?:n°\s*)?(F\s?-?\d{4,5})/i);
    if (mAv) mentionsPdf.push({ type: 'avoir', avoir: propres[0], facture: mAv[1].replace(/\s|-/g, '').toUpperCase() });
    const mAn = txt.match(/facture annule (?:l')?avoir\s*(?:n°\s*)?(F\s?-?\d{4,5})/i);
    if (mAn) mentionsPdf.push({ type: 'annule_avoir', avoir: mAn[1].replace(/\s|-/g, '').toUpperCase(), facture: propres[0] });
  }
  const dejaPaire = new Set();
  for (const m of mentionsPdf) {
    const av = facParNum(m.avoir), f = facParNum(m.facture);
    if (!av || !f || Number(av.amount) >= 0 || Number(f.amount) <= 0) continue;
    const cle = av.id + '>' + f.id + '>' + m.type;
    if (dejaPaire.has(cle)) continue;
    dejaPaire.add(cle);
    if (m.type === 'annule_avoir') {
      if (!rapport.avoirs.some((x) => x.avoirId === av.id && x.factureId === f.id)) lier(av, f, 'PDF (mention « Facture annule avoir »)', 'annule_avoir');
      continue;
    }
    const dejaLie = rapport.avoirs.find((x) => x.avoirId === av.id && x.type !== 'annule_avoir');
    if (dejaLie) {
      if (dejaLie.factureId !== f.id && dejaLie.factureNumero !== f.invoice_number) rapport.avoirsConflits.push({ avoir: av.invoice_number, avoirId: av.id, selonPennylane: dejaLie.factureNumero, factureIdPl: dejaLie.factureId, selonPdf: f.invoice_number, factureIdPdf: f.id });
      continue;
    }
    lier(av, f, 'PDF (mention « Avoir concernant la facture »)');
  }
  const plusRecente = (l) => l.slice().sort((a, b) => (a.date_emission < b.date_emission ? 1 : -1))[0];
  for (const av of avoirsTous) {
    if (avoirLie.has(String(av.id))) continue;
    const cands = factures.filter((f) => Number(f.amount) > 0 && f.customer_id === av.customer_id
      && String(f.date_emission) <= String(av.date_emission) && montantAbs(f) + 1 >= montantAbs(av) && !facturesAvecAvoir.has(String(f.id)));
    if (!cands.length) continue;
    const exacts = cands.filter((f) => Math.abs(montantAbs(f) - montantAbs(av)) <= 1 && ['cancelled', 'partially_cancelled'].includes(f.status));
    const partiels = cands.filter((f) => f.status === 'partially_cancelled' || (montantAbs(f) - montantAbs(av) > 1 && restant(f) > 1));
    const f = plusRecente(exacts) || (partiels.length === 1 ? partiels[0] : null);
    if (f) lier(av, f, 'contexte (même client, montant, date)');
  }
  for (const f of factures) {
    if (Number(f.amount) <= 0 || f.status !== 'cancelled' || !dansPerimetre(f) || facturesAvecAvoir.has(String(f.id))) continue;
    const av = plusRecente(avoirsTous.filter((a) => a.customer_id === f.customer_id && !avoirLie.has(String(a.id))
      && Math.abs(montantAbs(a) - montantAbs(f)) <= 1 && String(a.date_emission) <= String(f.date_emission)));
    if (av) lier(av, f, 'contexte (facture émise pour annuler l\'avoir)', 'annule_avoir');
  }
  // I. CONTRÔLE DE CALCUL facture par facture (20/10/2026, demande Lina : « si il y a une
  // erreur dans Pennylane ou Trello, mentionne-le sur la facture »). Chaque écart
  // part dans « À vérifier » ET s'affiche sur la fiche de la facture concernée.
  // 1) Conflit Pennylane ↔ PDF sur un avoir : si la facture que Pennylane désigne est
  //    déjà entièrement couverte par d'autres avoirs, Pennylane se trompe → le
  //    dashboard suit le PDF (cas F7435 : Pennylane → F6241, déjà annulée par F6243 ;
  //    PDF → F6336). Sinon on garde Pennylane et on signale.
  rapport.anomaliesCalcul = [];
  const lienCarte = (fid) => { const l = cartesDeFacture.get(String(fid)) || []; return l[0] && l[0].carte ? l[0].carte.shortUrl : null; };
  const anomalie = (f, raison) => { if (f) rapport.anomaliesCalcul.push({ id: f.id, facture: f.invoice_number, client: f.client, raison, lien: lienCarte(f.id) }); };
  const couvertPar = (fid, saufAvoirId) => rapport.avoirs.filter((x) => x.factureId === fid && x.type !== 'annule_avoir' && x.avoirId !== saufAvoirId).reduce((s, x) => s + (x.montant || 0), 0);
  for (const c of rapport.avoirsConflits || []) {
    const fPl = parIdFacture.get(String(c.factureIdPl)), fPdf = parIdFacture.get(String(c.factureIdPdf)), av = parIdFacture.get(String(c.avoirId));
    if (!fPl || !fPdf || !av) continue;
    const plDejaCouverte = couvertPar(fPl.id, av.id) >= montantAbs(fPl) - 1;
    if (plDejaCouverte) {
      const e = rapport.avoirs.find((x) => x.avoirId === av.id && x.type !== 'annule_avoir');
      if (e) { e.factureId = fPdf.id; e.factureNumero = fPdf.invoice_number; e.source = 'PDF (lien Pennylane corrigé par le calcul)'; }
      c.resolu = true;
      const msg = `Pennylane rattache l'avoir ${av.invoice_number} (${montantAbs(av).toFixed(2)} €) à ${fPl.invoice_number}, déjà entièrement couverte par un autre avoir ; le PDF de l'avoir indique ${fPdf.invoice_number}. Le dashboard suit le PDF — rattachement à corriger dans Pennylane.`;
      anomalie(fPl, msg); anomalie(fPdf, msg);
    }
    // Sinon : le lien Pennylane est cohérent avec les montants (ex. SIAL : l'avoir F7268
    // annule la refacture F7281, la mention du PDF cite la facture d'origine F7233) —
    // on garde Pennylane sans alerter : c'est le lettrage comptable qui fait foi.
  }
  // 2) Écarts de calcul : avoirs liés vs montant de la facture vs reste dû Pennylane.
  for (const f of factures) {
    if (Number(f.amount) <= 0 || !dansPerimetre(f)) continue;
    const lies = rapport.avoirs.filter((x) => x.factureId === f.id && x.type !== 'annule_avoir');
    if (!lies.length) continue;
    const totAv = lies.reduce((s, x) => s + (x.montant || 0), 0);
    const ttc = montantAbs(f), reste = restant(f);
    const nums = lies.map((x) => x.avoirNumero).join(', ');
    if (totAv > ttc + 1) {
      anomalie(f, `Avoirs liés (${nums} : ${totAv.toFixed(2)} €) supérieurs au montant de la facture (${ttc.toFixed(2)} €) : un avoir est rattaché à la mauvaise facture.`);
    } else if (totAv >= ttc - 1 && reste > 1) {
      anomalie(f, `Facture entièrement annulée par ${nums} (${totAv.toFixed(2)} €) mais Pennylane affiche encore ${reste.toFixed(2)} € dû : lettrage de l'avoir à corriger dans Pennylane. Reste dû réel : 0 €.`);
    } else if (reste > ttc - totAv + 1) {
      anomalie(f, `Reste dû Pennylane (${reste.toFixed(2)} €) supérieur au maximum possible après avoir (${ttc.toFixed(2)} − ${totAv.toFixed(2)} = ${(ttc - totAv).toFixed(2)} €) : l'avoir ${nums} n'est pas lettré dans Pennylane.`);
    }
  }
  // 3) Avoir rattaché à aucune facture (ni Pennylane, ni PDF, ni contexte).
  for (const av of avoirsTous) {
    if (!rapport.avoirs.some((x) => x.avoirId === av.id)) anomalie(av, `Avoir ${av.invoice_number} (${montantAbs(av).toFixed(2)} €) rattaché à aucune facture : ni Pennylane, ni la mention du PDF, ni le contexte ne permettent de le lier.`);
  }
  // J. ÉTIQUETTES ET MENTIONS TRELLO → STATUT ET RESTE DÛ (02/11/2026, règles Lina)
  // Trello l'emporte sur Pennylane : ce qui est écrit sur la carte met le dashboard à jour.
  //  • « Soldée » (étiquette, ou écrit dans un commentaire), « clôture dossier »,
  //    « ANNULATION DANS LES DELAIS », « annulation projet » → Soldée, reste dû 0 €.
  //  • Facture annulée dans Pennylane → Soldée, reste dû 0 €.
  //  • Étiquette « report projet » ou carte dans la liste « Reports projets » → Report projet.
  //  • « 1/2 payé », « 1/3 payé », « 2/3 payé », « 1/4 payé », « 3/4 payé », « règlement 20 % »,
  //    « règlement 35 % »… = part DÉJÀ payée → reste dû = TTC × (1 − part), noté sur la facture.
  // Une étiquette « Soldée » posée AVANT l'émission de la facture concerne une facture
  // précédente (sauf si la carte cite ce n° de facture) : elle n'est pas appliquée.
  rapport.decisionsTrello = [];
  rapport.commentairesFatima = []; // 05/11/2026 : derniers commentaires de Fatima par facture
  rapport.liensTrello = []; // 05/11/2026 : lien de la carte Trello de chaque facture (carte ouverte en priorité)
  rapport.listesFactures = []; // 05/11/2026 : colonne Trello de cette carte (report projet / diffusion faite)
  rapport.etiquettesFactures = []; // étiquettes Trello « recouvrement » de chaque facture, pour l'affichage et la recherche
  rapport.virementsEch = []; // 07/12/2026 : « virement reçu » sur facture en plusieurs échéances
  rapport.promesses = []; // 07/12/2026 : dernière promesse de paiement / avis de virement par facture
  rapport.nonCompris = []; // 10/12/2026 : commentaires récents non compris (à reformuler)
  rapport.sortiesReport = []; // 10/12/2026 : reports projet terminés d'après Trello (sortie automatique)
  rapport.datesComms = []; // 10/12/2026 : dates d'échéance changées en commentaire (« Échéance 2 reportée au 15/01/2027 »)
  rapport.annulationsComms = []; // 09/12/2026 : facture annulée / refaite d'après un commentaire Trello
  rapport.soldesComms = []; // 09/12/2026 : dates des paiements notés en commentaire (« soldée le », « virement reçu »)
  rapport.paiementsEch = []; // 01/12/2026 : échéances réglées notées « n/m le JJ/MM/AAAA » par la compta
  rapport.gcl = []; // 25/11/2026 : factures des cartes « GCL » (prélèvement GoCardless) + dates de prélèvement prévues
  const nbFacturesParCarte = new Map(); // (09/12/2026) carte → nombre de factures rattachées (payées comprises)
  for (const [, ents] of cartesDeFacture) for (const id of new Set(ents.map((x) => x.carte.id))) nbFacturesParCarte.set(id, (nbFacturesParCarte.get(id) || 0) + 1);
  const facturesOuvertesParCarte = new Map(); // carte → factures encore dues (un plan GCL ne s'applique qu'à une facture seule)
  for (const [fid, ents] of cartesDeFacture) for (const { carte } of ents) {
    const f0 = parIdFacture.get(String(fid)); if (!f0 || carte.closed || restant(f0) <= 1 || f0.status === 'cancelled') continue;
    if (!facturesOuvertesParCarte.has(carte.id)) facturesOuvertesParCarte.set(carte.id, new Set());
    facturesOuvertesParCarte.get(carte.id).add(String(fid));
  }
  const fractionEtiquette = (nom) => {
    const n = String(nom || '').toLowerCase().replace(/\s+/g, ' ').trim();
    let m = n.match(/^(\d)\s*\/\s*(\d)\s+pay/); if (m && Number(m[2]) > 0) return Number(m[1]) / Number(m[2]);
    m = n.match(/r[èe]glement\s+(\d{1,3})\s*%/); if (m) return Number(m[1]) / 100;
    return null;
  };
  const listeReports = new Set(b.lists.filter((l) => /^reports? projets?$/i.test(String(l.name || '').trim())).map((l) => l.id));
  const listeForbes = new Set(b.lists.filter((l) => /forbes/i.test(String(l.name || ''))).map((l) => l.id)); // (03/11/2026) Forbes → Litige
  // Répartition PAR CARTE (02/11/2026, règles Lina) : une carte peut porter plusieurs
  // factures (acomptes). On ne met plus rien « à vérifier » pour ça, on classe :
  //  • étiquette « 1/2 payé », « règlement 20 % »… = part payée du PROJET (somme des
  //    factures de la carte) ; on l'impute aux factures dans l'ordre d'émission (la 1re
  //    facture est soldée d'abord) ;
  //  • paiement noté en commentaire (« virement de 1 000 € reçu ») : attribué à la facture
  //    dont le n° est cité ; sinon à celle dont le PDF a été joint en dernier sur la carte
  //    (30 jours avant le paiement) ; sinon à celle dont le reste dû vaut ce montant ;
  //    sinon à la plus ancienne encore ouverte. Seule la part que Pennylane n'a pas déjà
  //    enregistrée est déduite.
  const allocationCarte = new Map();
  {
    const facturesDeCarte = new Map();
    for (const [fid, ents] of cartesDeFacture) for (const { carte } of ents) {
      if (carte.closed) continue;
      const f = parIdFacture.get(String(fid)); if (!f || Number(f.amount) <= 0) continue;
      if (!facturesDeCarte.has(carte.id)) facturesDeCarte.set(carte.id, { carte, fs: new Map() });
      facturesDeCarte.get(carte.id).fs.set(String(f.id), f);
    }
    for (const { carte, fs } of facturesDeCarte.values()) {
      const invs = [...fs.values()].sort((a, c) => String(a.date_emission).localeCompare(String(c.date_emission)));
      const noms = (carte.idLabels || []).map((id) => String(etiquettes.get(id) || '').trim()).filter(Boolean);
      const fr = noms.map((x) => ({ x, p: fractionEtiquette(x) })).filter((y) => y.p != null && y.p > 0 && y.p < 1);
      const part = fr.length ? Math.max(...fr.map((y) => y.p)) : null;
      const etiq = part != null ? fr.find((y) => y.p === part).x : null;
      const res = new Map(invs.map((f) => [String(f.id), { frac: null, etiq, paye: 0, details: [] }]));
      if (part != null) {
        // (03/11/2026) factures annulées hors calcul de la part payée (Cellnex : F7355 annulée, remplacée par F7375).
        const invsFr = invs.filter((f) => f.status !== 'cancelled' && Number(f.amount) > 0);
        // (05/11/2026, Lina) « a/b payé » = a échéances payées sur b. Quand la facture a un échéancier
        // Pennylane de b échéances (ex. F7359 « 1/3 payé » : 50 % / 25 % / 25 %), les a premières
        // échéances sont payées — et non a/b du montant total.
        const mFr = String(etiq || '').toLowerCase().match(/^(\d)\s*\/\s*(\d)\s+pay/);
        // (01/12/2026, F7469) Avec plusieurs factures sur la carte (ex. facture en 3 acomptes +
        // facture d'upsell sous-titres), « 2/3 payé » vise la facture qui a 3 échéances, pas la
        // somme des factures : avant, 2/3 de 7 176 € + 504 € = 5 120 € étaient imputés à F7469,
        // d'où un faux paiement partiel de 336 € sur son 3e acompte. Les autres factures de la
        // carte gardent le reste dû de Pennylane.
        const lireEch = (f) => { if (!echeancesLib) return []; try { return echeancesLib.lireAcomptes(f.special_mention || '', Number(f.amount)) || []; } catch (e) { return []; } };
        const avecEch = mFr ? invsFr.map((f) => ({ f, ac: lireEch(f) })).filter((x) => x.ac.length === Number(mFr[2]) && x.ac.every((y) => Number(y.montant) > 0)) : [];
        if (avecEch.length === 1) {
          const { f: f0, ac: acEch } = avecEch[0];
          const payeEch = acEch.slice(0, Number(mFr[1])).reduce((s, x) => s + Number(x.montant), 0);
          res.get(String(f0.id)).frac = Math.round(Math.max(0, Number(f0.amount) - payeEch) * 100) / 100;
        } else {
          let paye = invsFr.reduce((s, f) => s + Number(f.amount), 0) * part;
          for (const f of invsFr) { const a = Math.min(Number(f.amount), paye); paye -= a; res.get(String(f.id)).frac = Math.round((Number(f.amount) - a) * 100) / 100; }
        }
      }
      const coms = (tousComms.get(carte.id) || []).slice().sort((a, c) => (a.date < c.date ? -1 : 1));
      const ouvertes = invs.filter((f) => restant(f) > 1);
      for (const c of coms) {
        if (!PAIEMENTS_COMMENTAIRES || !c.date || !estPaiement(c.texte || '')) continue;
        const m = montantDans(c.texte); if (!m) continue;
        const dispo = ouvertes.filter((f) => String(f.date_emission) <= c.date.slice(0, 10)); if (!dispo.length) continue;
        const numF = (f) => String(f.invoice_number || '').toUpperCase().replace(/\s|-/g, '');
        let cible = dispo.find((f) => numerosDans(c.texte).has(numF(f)));
        if (!cible) {
          const limite = new Date(new Date(c.date).getTime() - 30 * 86400000).toISOString();
          const pjs = coms.filter((x) => /^\[Pièce jointe/.test(x.texte || '') && x.date <= c.date && x.date >= limite).sort((a, b2) => (a.date < b2.date ? 1 : -1));
          for (const x of pjs) { cible = dispo.find((f) => numerosDans(String(x.texte).slice(0, 250)).has(numF(f))); if (cible) break; }
        }
        if (!cible) cible = dispo.find((f) => Math.abs(restant(f) - m) <= 1);
        if (!cible) cible = dispo[0];
        const r = res.get(String(cible.id)); r.paye += m; r.details.push(`${m.toLocaleString('fr-FR')} € le ${dateFR(c.date)}`);
      }
      for (const [fid, r] of res) allocationCarte.set(fid, r);
    }
  }
  // (14/12/2026, performance) Mémoire par facture : si rien n'a changé pour une facture (sa ligne Pennylane, ses
  // cartes Trello, leurs commentaires, sa part de paiement sur la carte, le jour), on rejoue ce qu'elle avait produit
  // au lieu de la recalculer. Seules les factures modifiées sont relues.
  const SORTIES_FACTURE = ['decisionsTrello', 'commentairesFatima', 'liensTrello', 'listesFactures', 'etiquettesFactures', 'virementsEch', 'promesses', 'nonCompris', 'sortiesReport', 'datesComms', 'annulationsComms', 'soldesComms', 'paiementsEch', 'gcl'];
  const ctxMemo = `${new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })}|${[...etiquettes].join(',')}|${b.lists.map((l) => l.id + l.name).join(',')}`;
  // Sécurité (14/12/2026, demandée par Marion) : recalcul complet de toutes les factures au moins une fois par heure.
  if (memoFactures.ctx !== ctxMemo || Date.now() - (memoFactures.le || 0) > 60 * 60 * 1000) { memoFactures.ctx = ctxMemo; memoFactures.m = new Map(); memoFactures.le = Date.now(); }
  const vusMemo = new Set(); let nbRejoues = 0, nbCalcules = 0;
  let qBase = null; try { qBase = db.prepare('SELECT plan_le, couvert_initial FROM finance_echeancier_base WHERE invoice_id=?'); } catch (e) { /* table absente */ }
  let qPdt = null; try { qPdt = db.prepare('SELECT vu_le, retire_le FROM finance_pas_de_date WHERE invoice_id=?'); } catch (e) { /* table absente */ }
  const cleFacture = (f) => {
    const ents = cartesDeFacture.get(String(f.id)) || [];
    const cartes = [...new Set(ents.map((x) => x.carte))].map((c) => { const tc = tousComms.get(c.id) || [], cf = commsFatima.get(c.id) || [];
      return [c.id, c.idList, (c.idLabels || []).join('+'), c.closed ? 1 : 0, c.dateLastActivity, nbFacturesParCarte.get(c.id) || 0, [...(facturesOuvertesParCarte.get(c.id) || [])].join('+'),
        soldeeLe.get(c.id) || '', tc.length, tc.reduce((m, x) => (x.date > m ? x.date : m), ''), tc.reduce((m, x) => m + String(x.texte || '').length, 0), cf.length, ents.filter((x) => x.carte === c).map((x) => x.liste).join('/')].join('~'); });
    const al = allocationCarte.get(String(f.id));
    return JSON.stringify([f.amount, f.remaining_amount, f.status, f.internal_status, f.internal_status_manual_at, f.deadline, f.date_emission, f.special_mention, f.invoice_number, f.client, cartes, al ? [al.frac, al.paye, al.details] : null, qBase ? qBase.get(f.id) || null : null, qPdt ? qPdt.get(f.id) || null : null]);
  };
  for (const f of factures) {
    const idMemo = String(f.id); vusMemo.add(idMemo);
    const cleMemo = cleFacture(f); const dejaMemo = memoFactures.m.get(idMemo);
    if (dejaMemo && dejaMemo.cle === cleMemo) { for (const [k, x] of dejaMemo.sorties) rapport[k].push(x); nbRejoues++; continue; }
    nbCalcules++;
    const longueursMemo = SORTIES_FACTURE.map((k) => rapport[k].length);
    try {
    if (Number(f.amount) <= 0 || !dansPerimetre(f)) continue;
    const num = String(f.invoice_number || '').toUpperCase().replace(/\s|-/g, '');
    const entrees = cartesDeFacture.get(String(f.id)) || [];
    const ttc = Number(f.amount) || 0, reste = restant(f);
    let statut = null, resteReel = null; const notes = []; let lien = entrees[0] ? entrees[0].carte.shortUrl : null;
    let pdt = false; // (07/12/2026) étiquette « Pas de date de tournage »
    // (07/12/2026) Facture en plusieurs échéances (acomptes Pennylane, étiquette GCL, échéancier Rubypayeur) :
    // « virement reçu » solde l'échéance en cours, pas la facture — sauf si le montant écrit couvre le reste dû.
    let nbEchF = 0; if (echeancesLib) { try { nbEchF = (echeancesLib.lireAcomptes(f.special_mention || '', Number(f.amount)) || []).length; } catch (e) { nbEchF = 0; } }
    const multiEch = nbEchF >= 2 || entrees.some(({ carte }) => !carte.closed && ((carte.idLabels || []).some((idl) => RE_ETIQUETTE_GCL.test(String(etiquettes.get(idl) || ''))) || (tousComms.get(carte.id) || []).some((c) => estEcheancierRubypayeur(c.texte))));
    const couvreLeReste = (t) => { const v = montantPaiement(t); return !!v && v >= reste - 1; };
    if (f.status === 'cancelled') { statut = 'solde'; resteReel = 0; notes.push('Annulée dans Pennylane → Soldée'); }
    for (const { carte } of entrees) {
      if (carte.closed) continue;
      const noms = (carte.idLabels || []).map((id) => String(etiquettes.get(id) || '').trim()).filter(Boolean);
      const bas = noms.map((x) => x.toLowerCase());
      const citeLaFacture = (nums.get(carte.id) || new Set()).has(num);
      const pose = soldeeLe.get(carte.id);
      const soldeeValable = citeLaFacture || !pose || pose.slice(0, 10) >= String(f.date_emission || '');
      const comSoldee = (tousComms.get(carte.id) || []).find((c) => c.date && c.date.slice(0, 10) >= String(f.date_emission || '')
        && (/\bsold[ée]es?\s+(le|au|ce\s+jour)\b/i.test(c.texte || '') || (depuisNouvellesRegles(c.date) && /\bsold[ée]\s+(le|au|ce\s+jour)\b/i.test(c.texte || ''))) && !/\b(pas|non|plus|jamais)\s+(encore\s+)?sold/i.test(c.texte || '')
        && (!numerosDans(c.texte).size || numerosDans(c.texte).has(num)))
        || (tousComms.get(carte.id) || []).find((c) => c.date && c.date.slice(0, 10) >= String(f.date_emission || '')
        && !/^\[Pi[èe]ce jointe/.test(c.texte || '') && estVirementRecu(c.texte, reste) && (!multiEch || couvreLeReste(c.texte))
        && (numerosDans(c.texte).size ? numerosDans(c.texte).has(num) : (facturesOuvertesParCarte.get(carte.id) || new Set()).size <= 1));
      if ((bas.includes('soldée') || bas.includes('soldee') || bas.includes('clôture dossier') || bas.includes('cloture dossier')) && soldeeValable) {
        statut = 'solde'; resteReel = 0; lien = carte.shortUrl; notes.push(`Trello : étiquette « ${noms.find((x) => /sold|cl[ôo]ture/i.test(x))} »${pose ? ' (posée le ' + dateFR(pose) + ')' : ''} → Soldée${reste > 1 ? ', Pennylane affiche encore ' + reste.toFixed(2) + ' € (à rapprocher)' : ''}`);
      } else if (comSoldee) {
        statut = 'solde'; resteReel = 0; lien = carte.shortUrl; notes.push(`Trello le ${dateFR(comSoldee.date)} : « ${extrait(comSoldee.texte)} » → Soldée${reste > 1 ? ', Pennylane affiche encore ' + reste.toFixed(2) + ' € (à rapprocher)' : ''}`);
      }
      if (statut !== 'solde' && bas.some((x) => /annulation dans les d[ée]lais|annulation projet/.test(x))) {
        statut = 'solde'; resteReel = 0; lien = carte.shortUrl; notes.push(`Trello : étiquette « ${noms.find((x) => /annulation/i.test(x))} » → plus rien à encaisser (avoir à établir dans Pennylane si ce n'est pas fait)`);
      }
      if (statut !== 'solde' && (bas.includes('report projet') || listeReports.has(carte.idList))) {
        statut = 'report_projet'; lien = carte.shortUrl; notes.push(bas.includes('report projet') ? 'Trello : étiquette « report projet »' : 'Trello : carte dans la liste « Reports projets »');
      }
      // (07/12/2026) Étiquette « Pas de date de tournage » : facture en stand-by le temps de trouver une date.
      // Prime sur « report projet » ; retirée → la facture reprend son état réel (report projet, échéances…).
      if (statut !== 'solde' && bas.some((x) => /pas de date (de )?tournage/.test(x))) { pdt = true; lien = carte.shortUrl; }
      // (03/11/2026, Lina) report confirmé par nous en commentaire, même sans étiquette (F7170).
      let comReport = (tousComms.get(carte.id) || []).find((c) => /je vous confirme le report|report (du projet|de la diffusion)[^.\n]{0,40}(confirm|valid|act[ée])|(projet|diffusion) report[ée]e? (au|à|en|sur)\b/i.test(c.texte || '')
        || (depuisNouvellesRegles(c.date) && /^\s*(projet|diffusion) report[ée]e?(?![a-zà-ÿ])|^\s*report (du |de la )?(projet|diffusion)\b/i.test(c.texte || ''))); // formulations courtes : à partir du 11/12
      // (10/12/2026, point compta) Projet statué après un report : un commentaire de reprise plus récent
      // (« Reprise du projet : nouvelle date de diffusion le JJ/MM/AAAA », nouvelle date de tournage / diffusion,
      // changement de date d'échéance) annule le report → la facture reprend le suivi normal.
      const comReprise = (tousComms.get(carte.id) || []).find((c) => depuisNouvellesRegles(c.date) && (RE_REPRISE_PROJET.test(c.texte || '') || datesEcheanceDansCommentaire(c.texte).length));
      if (comReport && comReprise && comReprise.date > comReport.date) { notes.push(`Trello le ${dateFR(comReprise.date)} : reprise du projet → suivi normal`); comReport = null; }
      if (statut !== 'solde' && statut !== 'report_projet' && comReport) { statut = 'report_projet'; lien = carte.shortUrl; notes.push(`Trello le ${dateFR(comReport.date)} : report confirmé en commentaire → Report projet`); }
      // (03/11/2026, Lina) carte dans la liste « Clients Forbes » → Litige (passe avant le report).
      if (statut !== 'solde' && listeForbes.has(carte.idList)) { const fin = litigeTermineCarte(carte.id);
        if (fin) notes.push(`Trello le ${dateFR(fin)} : fin du litige notée en commentaire → suivi normal`);
        else { statut = 'litige'; lien = carte.shortUrl; notes.push('Trello : carte dans la liste « Clients Forbes - Stand By » → Litige'); } }
      // (fractions et paiements : calculés par carte, voir allocationCarte ci-dessus)
    }
    if (statut !== 'solde') {
      const al = allocationCarte.get(String(f.id));
      if (al) {
        const cands = [];
        if (al.frac != null && al.frac < reste - 1) cands.push({ v: al.frac, n: `Trello : étiquette « ${al.etiq} » (part payée du projet, imputée aux factures dans l'ordre) → reste dû ${al.frac.toFixed(2)} €` });
        const dejaPl = Math.max(0, ttc - reste);
        const nonEnregistre = Math.max(0, al.paye - dejaPl);
        if (nonEnregistre > 1) cands.push({ v: Math.max(0, Math.round((reste - nonEnregistre) * 100) / 100), n: `Trello : paiement(s) ${al.details.join(', ')} attribué(s) à cette facture → reste dû ${Math.max(0, reste - nonEnregistre).toFixed(2)} €` });
        if (cands.length) {
          const best = cands.sort((a, c) => a.v - c.v)[0];
          resteReel = best.v; notes.push(best.n + ` (Pennylane : ${reste.toFixed(2)} €)`);
          if (best.v <= 1) { statut = 'solde'; resteReel = 0; }
        }
      }
    }
    { const etq = new Map();
      for (const { carte } of entrees) for (const idl of (carte.idLabels || [])) { const n = String(etiquettes.get(idl) || '').trim(); if (n && (/sold|cl[oô]ture|pay[ée]|r[èe]glement|report|douteux|annul|upsell|impay|d[ée]calage|avoir/i.test(n) || RE_ETIQUETTE_GCL.test(n))) etq.set(n, couleurEtiquette.get(idl) || ''); }
      if (etq.size) rapport.etiquettesFactures.push({ id: f.id, e: [...etq].map(([n, c]) => ({ n, c })) }); }
    { const fs = []; const vus = new Set();
      for (const { carte } of entrees) { if (vus.has(carte.id)) continue; vus.add(carte.id); for (const c of (commsFatima.get(carte.id) || [])) fs.push(c); }
      if (fs.length) { fs.sort((a, b) => (a.date < b.date ? 1 : -1)); rapport.commentairesFatima.push({ id: f.id, c: fs.slice(0, 5) }); } }
    // (07/12/2026) Dernière promesse de paiement (ou avis de virement reçu) de la carte, sur TOUS
    // les commentaires : la facture reste dans le filtre « Promesse de paiement » jusqu'à « Soldée le »
    // ou « virement reçu ».
    { let best = null; const vus = new Set();
      for (const { carte } of entrees) { if (carte.closed || vus.has(carte.id)) continue; vus.add(carte.id);
        for (const c of (tousComms.get(carte.id) || [])) {
          if (!c.date || /^\[Pi[èe]ce jointe/.test(c.texte || '') || c.date.slice(0, 10) < String(f.date_emission || '')) continue;
          const n = numerosDans(c.texte); if (n.size && !n.has(num)) continue;
          const an = analyserCommentaireRelance(c.texte); if (!an.promesse) continue;
          if (!best || c.date > best.date) best = { date: c.date, dp: an.datePromesse || null, avis: !!an.avis, a: c.auteur || '', texte: extrait(String(c.texte).replace(/@[\w.-]+/g, '')),
            montant: montantPaiement(c.texte) || null, brut: String(c.texte) }; // (08/12/2026) montant annoncé → échéance visée
        } }
      // (07/12/2026) « virement reçu » noté après la promesse : promesse tenue. Pour les factures en
      // plusieurs échéances, la promesse est rattachée à une échéance côté écran (financeRangPromesse).
      if (best && !multiEch && [...vus].some((id) => (tousComms.get(id) || []).some((c) => c.date > best.date && estVirementRecu(c.texte, null)))) best = null;
      // (08/12/2026, CIRAD) Échéance notée réglée par la compta (« 1/2 le 10/08/2026 ») APRÈS la promesse ou
      // l'avis de virement : promesse tenue. Si la promesse cite son échéance (« avis de virement 1/2 »),
      // il faut que ce soit celle-là.
      if (best) { const rang = [...String(best.brut).matchAll(/(\S+\s+)?\b(\d{1,2})\s*\/\s*(\d{1,2})\b(?!\s*\/)/g)]
          .filter((x) => !/^(le|du|au|avant|ce|d['’]ici|jusqu['’]au|pour)\s/i.test(x[1] || '') && Number(x[2]) <= Number(x[3]) && Number(x[3]) <= 24).map((x) => [x[0], x[2], x[3]])[0] || [];
        const payees = [...vus].flatMap((id) => paiementsEcheances(tousComms.get(id) || [])).filter((p) => p.le > best.date);
        if (payees.some((p) => !rang[1] || (p.n === Number(rang[1]) && p.m === Number(rang[2])))) best = null; }
      // (08/12/2026) Relance faite un jour suivant la promesse (après la date promise s'il y en a une) et qui n'en
      // est pas une nouvelle : promesse non tenue, la facture reprend son suivi normal. Notre réponse le jour même
      // (« merci, nous restons dans l'attente de l'avis ») ne compte pas.
      if (best && [...vus].some((id) => (tousComms.get(id) || []).some((c) => c.date.slice(0, 10) > best.date.slice(0, 10) && (!best.dp || c.date.slice(0, 10) > best.dp) && !/^\[Pi[èe]ce jointe/.test(c.texte || '') && (() => { const x = analyserCommentaireRelance(c.texte); return x.relance && !x.promesse; })()))) best = null;
      if (best) { const r = [...String(best.brut).matchAll(/(\S+\s+)?\b(\d{1,2})\s*\/\s*(\d{1,2})\b(?!\s*\/)/g)].filter((x) => !/^(le|du|au|avant|ce|d['’]ici|jusqu['’]au|pour)\s/i.test(x[1] || '') && Number(x[2]) <= Number(x[3]) && Number(x[3]) <= 24)[0];
        if (r) best.rang = [Number(r[2]), Number(r[3])]; delete best.brut; }
      if (best) rapport.promesses.push(Object.assign({ id: f.id }, best)); }
    { const cartesGcl = []; const vus = new Set();
      for (const { carte } of entrees) { if (carte.closed || vus.has(carte.id)) continue; vus.add(carte.id);
        if ((carte.idLabels || []).some((idl) => RE_ETIQUETTE_GCL.test(String(etiquettes.get(idl) || ''))) || (tousComms.get(carte.id) || []).some((c) => estEcheancierRubypayeur(c.texte))) cartesGcl.push(carte); }
      if (cartesGcl.length) {
        const plan = planGcl(cartesGcl.flatMap((c) => tousComms.get(c.id) || []));
        const autres = new Set(); for (const c of cartesGcl) for (const x of (facturesOuvertesParCarte.get(c.id) || [])) autres.add(x);
        // Base de suivi de l'échéancier : montant déjà couvert dans Pennylane quand l'échéancier
        // apparaît. Ce qui est payé ensuite dans Pennylane est imputé aux échéances dans l'ordre.
        let couvertInitial = null;
        if (plan && plan.lignes.length >= 2 && plan.lignes.every((l) => Number(l.montant) > 0)) {
          try {
            const couvert = Math.max(0, Math.round((Number(f.amount) - restant(f)) * 100) / 100);
            const b0 = db.prepare('SELECT plan_le, couvert_initial FROM finance_echeancier_base WHERE invoice_id=?').get(f.id);
            if (!b0 || b0.plan_le !== plan.le) db.prepare(`INSERT INTO finance_echeancier_base (invoice_id, plan_le, couvert_initial) VALUES (?,?,?)
              ON CONFLICT(invoice_id) DO UPDATE SET plan_le=excluded.plan_le, couvert_initial=excluded.couvert_initial, cree_le=datetime('now')`).run(f.id, plan.le, couvert);
            couvertInitial = b0 && b0.plan_le === plan.le ? Number(b0.couvert_initial) : couvert;
          } catch (e) { couvertInitial = null; }
        }
        rapport.gcl.push({ id: f.id, annule: !!(plan && plan.annule), couvertInitial, dates: plan ? plan.lignes.map((l) => l.date) : [], montants: plan ? plan.lignes.map((l) => l.montant) : [], statuts: plan ? plan.lignes.map((l) => l.statut || null) : [], le: plan ? plan.le : null, texte: plan ? plan.textes[plan.textes.length - 1] : null, source: plan ? plan.source : 'gcl', facturesCarte: Math.max(1, autres.size) });
      } }
    { // Échéances réglées « n/m le … » : sur une carte qui porte plusieurs factures, seulement
      // pour la facture qui a m échéances dans sa mention Pennylane (même règle que « a/b payé »).
      const vus = new Set(); const ps = [];
      for (const { carte } of entrees) { if (carte.closed || vus.has(carte.id)) continue; vus.add(carte.id);
        const plusieurs = (facturesOuvertesParCarte.get(carte.id) || new Set()).size > 1;
        let nbEch = 0; if (plusieurs && echeancesLib) { try { nbEch = (echeancesLib.lireAcomptes(f.special_mention || '', Number(f.amount)) || []).length; } catch (e) { nbEch = 0; } }
        for (const p of paiementsEcheances(tousComms.get(carte.id) || [])) if (!plusieurs || p.m === nbEch) ps.push(p); }
      if (ps.length) rapport.paiementsEch.push({ id: f.id, p: ps });
      // (09/12/2026, Marion) « il faut aussi se fier aux commentaires » : facture annulée ou refaite, et date des
      // paiements notés (« soldée le 08/12 », « virement reçu »). Commentaire qui cite cette facture, ou sans numéro
      // sur une carte qui ne porte que cette facture.
      { const vus3 = new Set(); let annul = null; const pays = []; const dates = [];
        for (const { carte } of entrees) { if (vus3.has(carte.id)) continue; vus3.add(carte.id);
          const seule = (nbFacturesParCarte.get(carte.id) || 0) <= 1;
          for (const c of (tousComms.get(carte.id) || [])) {
            if (!c.date || /^\[Pi[èe]ce jointe/.test(c.texte || '') || c.date.slice(0, 10) < String(f.date_emission || '')) continue;
            const n = numerosDans(c.texte); if (n.size ? !n.has(num) : !seule) continue;
            if (depuisNouvellesRegles(c.date)) { const ds = datesEcheanceDansCommentaire(c.texte); for (const x of ds) dates.push({ ...x, le: c.date }); } // à partir du 11/12 seulement
            const an = annulationsDansCommentaire(c.texte);
            if (an.annulees.has(num) || (an.sansNumero && seule)) { if (!annul || c.date > annul.date) annul = { date: c.date.slice(0, 10), texte: extrait(String(c.texte).replace(/@[\w.-]+/g, '')), a: c.auteur || '' }; continue; }
            if (estPaiement(c.texte) && (!multiEch || couvreLeReste(c.texte))) pays.push(datePaiementDansCommentaire(c.texte, c.date) || c.date.slice(0, 10));
          } }
        if (annul) rapport.annulationsComms.push(Object.assign({ id: f.id }, annul));
        // (10/12/2026) Commentaires que le dashboard n'a pas su lire (facture encore due), sur 14 jours glissants,
        // et seulement ceux écrits à partir du 11/12/2026 : les anciens commentaires ne sont jamais contrôlés.
        if (reste > 0.5 && !['cancelled', 'credit_note', 'draft', 'paid'].includes(f.status)) {
          const glissant = new Date(Date.now() - 14 * 86400000).toISOString(); const depuis = glissant > DEBUT_CONTROLE_COMMENTAIRES ? glissant : DEBUT_CONTROLE_COMMENTAIRES; const vusC = new Set();
          for (const { carte } of entrees) { if (vusC.has(carte.id)) continue; vusC.add(carte.id);
            const seule = (nbFacturesParCarte.get(carte.id) || 0) <= 1;
            for (const c of (tousComms.get(carte.id) || [])) {
              if (!c.date || c.date < depuis) continue;
              const n = numerosDans(c.texte); if (n.size ? !n.has(num) : !seule) continue;
              const rel = analyserCommentaireRelance(c.texte);
              const lu = rel.relance || rel.promesse || estPaiement(c.texte) || estVirementRecu(c.texte, reste)
                || /\bsold[ée]e?s?\s+(le|au|ce\s+jour)\b/i.test(c.texte) || paiementsEcheances([{ date: c.date, texte: c.texte }]).length
                || datesEcheanceDansCommentaire(c.texte).length || annulationsDansCommentaire(c.texte).annulees.size || annulationsDansCommentaire(c.texte).sansNumero
                || RE_REPRISE_PROJET.test(c.texte) || RE_FIN_LITIGE.test(c.texte) || !!analyserCommentaireGcl(c.texte)
                || /je vous confirme le report|report (du projet|de la diffusion)|(projet|diffusion) report[ée]e?|cr[ée]dit|trop (pay|per[çc]u|vers)/i.test(c.texte);
              const raison = commentaireNonCompris(c.texte, lu);
              if (raison) rapport.nonCompris.push({ id: f.id, facture: f.invoice_number, client: f.client, date: c.date.slice(0, 10), auteur: c.auteur || '', texte: extrait(String(c.texte).replace(/@[\w.-]+/g, '')), raison, lien: carte.shortUrl });
            } } }
        if (pays.length) rapport.soldesComms.push({ id: f.id, d: [...new Set(pays)].sort() });
        if (dates.length) { const der = new Map(); for (const x of dates.sort((a, b) => (a.le < b.le ? -1 : 1))) der.set(String(x.rang), x); rapport.datesComms.push({ id: f.id, d: [...der.values()] }); } }
      // (07/12/2026) « virement reçu » sur une facture en plusieurs échéances : l'écran solde l'échéance en
      // cours. Ignoré s'il est noté à 7 jours près d'un « n/m le JJ/MM/AAAA » (même paiement noté deux fois).
      if (multiEch) { const vs = []; const vus2 = new Set();
        for (const { carte } of entrees) { if (carte.closed || vus2.has(carte.id)) continue; vus2.add(carte.id);
          const unique = (facturesOuvertesParCarte.get(carte.id) || new Set()).size <= 1;
          for (const c of (tousComms.get(carte.id) || [])) {
            if (!c.date || c.date.slice(0, 10) < String(f.date_emission || '') || /^\[Pi[èe]ce jointe/.test(c.texte || '') || !estVirementRecu(c.texte, null) || couvreLeReste(c.texte)) continue;
            const n = numerosDans(c.texte); if (n.size ? !n.has(num) : !unique) continue;
            const j = new Date(c.date).getTime(); if (ps.some((p) => Math.abs(new Date(p.date + 'T12:00:00Z').getTime() - j) <= 7 * 86400000)) continue;
            // (07/12/2026, F1111 Richard Avocat) montant écrit dans le commentaire : un virement plus petit que
            // l'échéance est un paiement partiel, il ne la solde pas (le reste dû vient de Pennylane).
            const montant = montantPaiement(c.texte);
            vs.push({ date: c.date.slice(0, 10), montant: montant > 0 ? montant : null, texte: extrait(String(c.texte).replace(/@[\w.-]+/g, '')) });
          } }
        if (vs.length) rapport.virementsEch.push({ id: f.id, v: vs.sort((a, b) => (a.date < b.date ? -1 : 1)) }); } }
    { const e = entrees.find((x) => x.carte && !x.carte.closed) || entrees[0]; if (e && e.carte && e.carte.shortUrl) rapport.liensTrello.push({ id: f.id, u: e.carte.shortUrl }); if (e && e.liste) rapport.listesFactures.push({ id: f.id, l: e.liste }); }
      // (07/12/2026) Suivi de l'étiquette « Pas de date de tournage » dans la base du dashboard : on retient
      // quand elle est retirée, pour qu'un statut « Pas de date de tournage » choisi à la main avant ce
      // retrait soit levé lui aussi (la facture reprend alors report projet / échéances).
      let finPdt = null;
      try {
        const r0 = db.prepare('SELECT vu_le, retire_le FROM finance_pas_de_date WHERE invoice_id=?').get(f.id);
        if (pdt) {
          if (!r0 || r0.retire_le) db.prepare(`INSERT INTO finance_pas_de_date (invoice_id, vu_le, retire_le) VALUES (?, datetime('now'), NULL)
            ON CONFLICT(invoice_id) DO UPDATE SET vu_le=excluded.vu_le, retire_le=NULL`).run(f.id);
        } else if (r0) {
          if (!r0.retire_le) { db.prepare("UPDATE finance_pas_de_date SET retire_le=datetime('now') WHERE invoice_id=?").run(f.id); finPdt = new Date().toISOString(); }
          else finPdt = String(r0.retire_le).replace(' ', 'T') + 'Z';
        }
      } catch (e) { /* table absente : sans suivi */ }
      const reportCarte = statut === 'report_projet';
      if (f.internal_status === 'report_projet' && !f.internal_status_manual_at && !reportCarte && statut !== 'litige' && entrees.some(({ carte }) => !carte.closed)
        && (notes.some((n) => /reprise/.test(n)) || entrees.some(({ carte }) => carteSortieDepuis(carte.id, /reports? projets?/i, /report projet/i)))) // sortie à partir du 11/12 seulement
        rapport.sortiesReport.push({ id: f.id, statutActuel: 'report_projet', facture: f.invoice_number, client: f.client, raison: notes.find((n) => /reprise/.test(n)) || 'carte sortie de « Reports projets »' });
      // (10/12/2026, point compta) Sortie automatique du litige : « Fin du litige » en commentaire, ou carte sortie de la liste Forbes.
      if (f.internal_status === 'litige' && !f.internal_status_manual_at && statut !== 'litige' && entrees.some(({ carte }) => !carte.closed)
        && (notes.some((n) => /fin du litige/.test(n)) || entrees.some(({ carte }) => carteSortieDepuis(carte.id, /forbes/i, null)))) // sortie à partir du 11/12 seulement
        rapport.sortiesReport.push({ id: f.id, statutActuel: 'litige', facture: f.invoice_number, client: f.client, raison: notes.find((n) => /fin du litige/.test(n)) || 'carte sortie de « Clients Forbes - Stand By »' });
      // (10/12/2026) « Pas de date de tournage » supprimé : l'étiquette ne change plus le statut.
      if (finPdt) notes.push(`Trello : étiquette « Pas de date de tournage » retirée le ${dateFR(finPdt)}`);
      if (statut || resteReel != null || finPdt) rapport.decisionsTrello.push({ id: f.id, finPasDeDate: finPdt, statutCarte: reportCarte ? 'report_projet' : null, facture: f.invoice_number, client: f.client, statutActuel: f.internal_status || 'a_relancer', statut, resteReel, restePennylane: reste, note: notes.join(' · '), lien });
    } finally {
      memoFactures.m.set(idMemo, { cle: cleMemo, sorties: SORTIES_FACTURE.flatMap((k, i) => rapport[k].slice(longueursMemo[i]).map((x) => [k, x])) });
    }
  }
  for (const id of [...memoFactures.m.keys()]) if (!vusMemo.has(id)) memoFactures.m.delete(id);
  rapport.resume_memo = { rejouees: nbRejoues, recalculees: nbCalcules };

  rapport.resume = {
    incoherences: rapport.incoherences.length, classementsPrevus: rapport.classementsPrevus.length, numerosInconnus: rapport.numerosInconnus.length,
    nonRelieesRecouvrement: rapport.liens.nonRelieesRecouvrement.length, scp: rapport.scp.length, nouveauxDouteux: rapport.nouveauxDouteux.length,
  };
  return rapport;
}

// « client douteux » en étiquette Trello → Douteux dans le dashboard (15/10/2026, Lina).
// Statut interne du dashboard seulement (rien n'est écrit dans Pennylane ni Trello).

// ── Application des décisions Trello (statuts) ───────────────────────────────────
// APPLIQUER_DECISIONS_TRELLO = false : simulation seule, consultable sur
// /api/finance/trello/decisions. Passer à true après validation de la liste.
const APPLIQUER_DECISIONS_TRELLO = false;
function decisionsAChanger(r) {
  return (r.decisionsTrello || []).filter((d) => d.statut && d.statut !== d.statutActuel
    && (d.statut === 'solde' || ['a_relancer', 'a_venir', 'en_cours', 'litige', ''].includes(d.statutActuel)));
}
function appliquerDecisionsTrello(db) {
  if (!APPLIQUER_DECISIONS_TRELLO) return;
  const aChanger = decisionsAChanger(construireRapport(db));
  if (aChanger.length > 80) { console.warn(`[trello] décisions : ${aChanger.length} changements, au-delà du garde-fou (80) — rien n'est appliqué`); return; }
  const maj = db.prepare('UPDATE pennylane_invoices SET internal_status=? WHERE id=?');
  for (const d of aChanger) { maj.run(d.statut, d.id); console.log(`[trello] ${d.facture} ${d.client || ''} : ${d.statutActuel} → ${d.statut} (${d.note})`); }
}
function appliquerDouteuxTrello(db) {
  const r = construireRapport(db);
  const maj = db.prepare("UPDATE pennylane_invoices SET internal_status='douteux' WHERE id=? AND COALESCE(internal_status,'') NOT IN ('douteux','solde') AND internal_status_manual_at IS NULL");
  for (const x of r.nouveauxDouteux || []) {
    const res = maj.run(x.id);
    if (res.changes) console.log(`[trello] ${x.facture} ${x.client || ''} → Douteux (étiquette « client douteux » dans Trello)`);
  }
  return r;
}

// ── LISTE TRELLO « Clients Forbes - Stand By » → Litige (20/10/2026, demande Lina) ──
// Toute facture OUVERTE d'un client qui a une carte dans cette liste passe en
// « Litige ». Rapprochement : n° de facture cité sur la carte (titre ou
// description) en priorité, sinon nom de la carte ≈ nom du client Pennylane
// (+ alias quand le nom Trello diffère du nom Pennylane).
// Sens unique : si la carte sort de la liste, la facture GARDE son statut
// (reclassement manuel par les expertes) — une carte déplacée par erreur ne doit
// pas relancer un client en litige.
// Ne touche qu'aux factures « À relancer » / « Relancé » (ou sans statut) : jamais
// à une facture déjà Douteux, Soldée, en Report projet ou en Promesse de paiement.
const LISTE_FORBES = 'clients forbes - stand by';
const ALIAS_FORBES = { 'ila consulting': 'international links & audit consulting' };
const STATUTS_PL_FERMES = ['paid', 'cancelled', 'partially_cancelled', 'archived', 'credit_note'];
const STATUTS_INTERNES_REMPLACABLES = ['', 'a_relancer', 'a_venir', 'en_cours'];
function candidatsLitigeForbes(db) { return candidatsListeTrello(db, LISTE_FORBES); }
// Cartes ouvertes d'une liste Trello → factures ouvertes de ces clients (n° cité sur la
// carte, sinon nom de la carte ≈ nom du client). Partagé Forbes / Reports projets.
function candidatsListeTrello(db, nomListe) {
  const b = etat.board;
  if (!b || !etat.cartes) return { cartes: [], factures: [] };
  const idsListe = new Set(b.lists.filter((l) => String(l.name || '').trim().toLowerCase() === nomListe).map((l) => l.id));
  const cartes = etat.cartes.filter((c) => !c.closed && idsListe.has(c.idList) && !(nomListe === LISTE_FORBES && litigeTermineCarte(c.id))); // (10/12/2026) « Fin du litige » en commentaire
  const factures = db.prepare(`
    SELECT i.id, i.invoice_number, i.amount, i.remaining_amount, i.status, i.internal_status, c.name AS client
    FROM pennylane_invoices i LEFT JOIN pennylane_customers c ON c.id = i.customer_id
  `).all().filter((f) => Number(f.amount) > 0 && !STATUTS_PL_FERMES.includes(f.status) && (Number(f.remaining_amount) || 0) > 0);
  const resume = [];
  const aPasser = [];
  for (const carte of cartes) {
    const nums = numerosDans(`${carte.name || ''} ${carte.desc || ''}`);
    const nomC = nomCarte(carte.name);
    const nomAlias = ALIAS_FORBES[nomC] ? normNom(ALIAS_FORBES[nomC]) : null;
    const liees = factures.filter((f) => {
      const num = String(f.invoice_number || '').toUpperCase().replace(/\s|-/g, '');
      if (nums.size) return nums.has(num);
      const nomF = normNom(f.client);
      return memeClient(nomC, nomF) || (nomAlias && memeClient(nomAlias, nomF));
    });
    resume.push({ carte: carte.name, url: carte.shortUrl || null, factures: liees.map((f) => ({ facture: f.invoice_number, client: f.client, reste: Number(f.remaining_amount) || 0, statut: f.internal_status || 'a_relancer' })) });
    for (const f of liees) if (STATUTS_INTERNES_REMPLACABLES.includes(f.internal_status || '')) aPasser.push({ id: f.id, facture: f.invoice_number, client: f.client, reste: Number(f.remaining_amount) || 0, carte: carte.name });
  }
  return { cartes: resume, factures: aPasser };
}
// ── LISTE TRELLO « Reports projets » → Report projet (20/10/2026, demande Lina) ──
// Même logique que Forbes : facture ouverte d'un client dont la carte est dans la liste
// « Reports projets » → statut « Report projet ». Ne touche qu'aux factures À relancer /
// Relancé (jamais Douteux, Litige, Soldée, Promesse). Sens unique : une carte qui sort
// de la liste laisse la facture telle quelle (reclassement manuel).
const LISTE_REPORTS = 'reports projets';
function appliquerReportsProjets(db) {
  const r = candidatsListeTrello(db, LISTE_REPORTS);
  if (r.factures.length > 10) { console.warn(`[trello] Reports projets : ${r.factures.length} factures candidates, au-delà du garde-fou (10) — rien n'est appliqué`); return r; }
  const maj = db.prepare("UPDATE pennylane_invoices SET internal_status='report_projet' WHERE id=? AND COALESCE(internal_status,'') IN ('','a_relancer','a_venir','en_cours') AND internal_status_manual_at IS NULL");
  for (const x of r.factures) {
    const res = maj.run(x.id);
    if (res.changes) console.log(`[trello] ${x.facture} ${x.client || ''} → Report projet (carte « ${x.carte} » dans Reports projets)`);
  }
  return r;
}
function appliquerLitigeForbes(db) {
  const r = candidatsLitigeForbes(db);
  // Garde-fou : un rapprochement anormalement large (mauvais nom de liste,
  // carte au nom trop court…) ne doit pas basculer des dizaines de factures.
  if (r.factures.length > 10) { console.warn(`[trello] Forbes : ${r.factures.length} factures candidates, au-delà du garde-fou (10) — rien n'est appliqué`); return r; }
  const maj = db.prepare("UPDATE pennylane_invoices SET internal_status='litige' WHERE id=? AND COALESCE(internal_status,'') IN ('','a_relancer','a_venir','en_cours') AND internal_status_manual_at IS NULL");
  for (const x of r.factures) {
    const res = maj.run(x.id);
    if (res.changes) console.log(`[trello] ${x.facture} ${x.client || ''} → Litige (carte « ${x.carte} » dans Clients Forbes - Stand By)`);
  }
  return r;
}

// (10/12/2026, point compta) Sortie automatique du report projet : la carte de la facture n'est plus dans
// « Reports projets », n'a plus l'étiquette « report projet » et aucun report en commentaire n'est en cours
// (ou une reprise a été notée après). Seulement pour un report posé par Trello (jamais un choix fait à la main),
// et jamais si une carte du même client reste dans « Reports projets ».
function appliquerSortiesReport(db) {
  const r = construireRapport(db);
  const sorties = r.sortiesReport || [];
  if (sorties.length > 10) { console.warn(`[trello] sorties de report : ${sorties.length} factures candidates, au-delà du garde-fou (10) — rien n'est appliqué`); return sorties; }
  const enListe = {};
  try {
    enListe.report_projet = new Set(candidatsListeTrello(db, LISTE_REPORTS).cartes.flatMap((c) => c.factures.map((x) => String(x.facture))));
    enListe.litige = new Set(candidatsListeTrello(db, LISTE_FORBES).cartes.flatMap((c) => c.factures.map((x) => String(x.facture))));
  } catch (e) { return sorties; }
  const maj = db.prepare("UPDATE pennylane_invoices SET internal_status='' WHERE id=? AND internal_status=? AND internal_status_manual_at IS NULL");
  for (const x of sorties) {
    const st = x.statutActuel || 'report_projet';
    if (enListe[st] && enListe[st].has(String(x.facture))) continue;
    const res = maj.run(x.id, st);
    if (res.changes) console.log(`[trello] ${x.facture} ${x.client || ''} → sortie ${st === 'litige' ? 'du litige' : 'du report projet'} (${x.raison})`);
  }
  return sorties;
}
let dbTrello = null;
// (10/12/2026) Dates d'échéance changées en commentaire Trello, par facture : Map id → [{ rang, date, le }].
function datesEcheancesTrello() {
  if (!dbTrello || !etat.board) return new Map();
  try { const r = construireRapport(dbTrello); return new Map((r.datesComms || []).map((x) => [String(x.id), x.d])); } catch (e) { return new Map(); }
}
module.exports = function registerTrelloRecouvrement(app, { db, requireFinance }) {
  dbTrello = db;
  pjInit(db);
  setTimeout(() => { chargerLiensAvoirsPennylane(); }, 20000).unref();
  setInterval(() => { chargerLiensAvoirsPennylane(); }, 30 * 60 * 1000).unref();
  if (config()) assurerCharge().catch((e) => console.warn('[trello] chargement initial :', e.message));

  // Mise à jour automatique : nouveautés Trello toutes les 5 minutes (lecture seule).
  if (config()) {
    let occupe = false;
    setInterval(async () => {
      if (occupe) return;
      // 05/11/2026 : si le chargement initial a échoué (ex. Trello HTTP 503 au
      // démarrage), on le relance ici au lieu de rester sans Trello jusqu'au
      // prochain redémarrage.
      if (!etat.board) { assurerCharge().catch((e) => console.warn('[trello] nouvel essai de chargement :', e.message)); return; }
      occupe = true;
      try {
        await rafraichir(); etat.erreur = null;
        try { appliquerDouteuxTrello(db); } catch (e) { console.warn('[trello] douteux :', e.message); }
        try { appliquerLitigeForbes(db); } catch (e) { console.warn('[trello] Forbes :', e.message); } // Forbes remis en Litige (03/11/2026, Lina)
        try { appliquerReportsProjets(db); } catch (e) { console.warn('[trello] Reports projets :', e.message); }
        try { appliquerSortiesReport(db); } catch (e) { console.warn('[trello] sorties de report :', e.message); }
        try { appliquerDecisionsTrello(db); } catch (e) { console.warn('[trello] décisions :', e.message); }
        await lirePiecesJointes();
      } catch (e) { etat.erreur = e.message; } finally { occupe = false; }
    }, 5 * 60 * 1000).unref(); // toutes les 5 min (au lieu de 20 s)
  }

  // Bouton « Synchroniser » du recouvrement : lit les nouveautés Trello maintenant.
  // Contrôle : ce que la règle « Clients Forbes - Stand By » voit et fait passer en Litige.
  // Simulation / contrôle des décisions tirées des étiquettes et mentions Trello.
  app.get('/api/finance/trello/decisions', requireFinance, (req, res) => {
    try { const r = construireRapport(db); res.json({ applique: APPLIQUER_DECISIONS_TRELLO, decisions: r.decisionsTrello || [], aChanger: decisionsAChanger(r) }); } catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.get('/api/finance/trello/reports', requireFinance, (req, res) => {
    try { res.json(candidatsListeTrello(db, LISTE_REPORTS)); } catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.get('/api/finance/trello/forbes', requireFinance, (req, res) => {
    try { res.json(candidatsLitigeForbes(db)); } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/finance/trello/sync', requireFinance, async (req, res) => {
    try {
      if (!config()) return res.status(503).json({ error: 'Trello non configuré' });
      if (!etat.board) { await assurerCharge(); return res.json({ ok: true, nouvellesActions: etat.actions.length, chargeLe: etat.chargeLe }); }
      const n = await rafraichir();
      etat.erreur = null;
      res.json({ ok: true, nouvellesActions: n || 0, chargeLe: etat.chargeLe });
    } catch (e) {
      etat.erreur = e.message;
      res.status(502).json({ error: e.message });
    }
  });

  // Liste « À vérifier » (admin + finance) : une phrase claire par facture.
  app.get('/api/finance/a-verifier', requireFinance, (req, res) => {
    try {
      if (!config() || !etat.board) return res.json({ pret: false, items: [] });
      const r = construireRapport(db);
      const items = [];
      for (const x of r.incoherences) items.push({ id: x.id, facture: x.facture, raison: `${x.raison}.${x.detail ? ' ' + x.detail : ''}`, lien: x.lien });
      // (03/11/2026, Lina) vieilles factures : écart Pennylane / promesse / demande client → plus dans « À vérifier » (Trello prime)
      for (const x of r.anomaliesCalcul || []) items.push({ id: x.id, facture: x.facture, raison: x.raison, lien: x.lien });
      for (const x of r.nouveauxDouteux) items.push({ id: x.id, facture: x.facture, raison: 'Marquée « client douteux » dans Trello mais pas Douteux dans le dashboard.', lien: x.lien });
      // scp : numéros des factures des cartes de la liste Trello « Projets SCP »,
      // retirées du dashboard et des calculs (15/10/2026, demande Lina).
      // Trello prioritaire (02/11/2026) : une facture déjà classée d'après Trello (Soldée, Report
      // projet, reste dû recalculé) ne va plus dans « À vérifier » ; F5885 (avoir de 2022) exclue.
      const decisions = (r.decisionsTrello || []).filter((d) => d.statut === 'solde' || d.statut === 'report_projet' || d.statut === 'litige' || d.resteReel != null)
        .map((d) => ({ id: d.id, statut: d.statut, resteReel: d.resteReel, note: d.note }));
      const classees = new Set(decisions.map((d) => String(d.id)));
      // (03/11/2026) Groupe SCP retiré du dashboard : ses avoirs non plus (ex. F7213).
      const pieceScp = new Set(db.prepare("SELECT i.invoice_number AS n FROM pennylane_invoices i LEFT JOIN pennylane_customers c ON c.id = i.customer_id WHERE c.name LIKE '%SCP%'").all().map((x) => String(x.n)));
      const aVerifier = items.filter((x) => x.facture !== 'F5885' && !pieceScp.has(String(x.facture)) && !classees.has(String(x.id)));
      // (10/12/2026, point compta) commentaires récents non compris : toujours listés, même pour une facture déjà classée
      for (const x of r.nonCompris || []) if (!pieceScp.has(String(x.facture))) aVerifier.push({ id: x.id, facture: x.facture, raison: `Commentaire Trello du ${dateFR(x.date)}${x.auteur ? ' (' + x.auteur + ')' : ''} non compris par le dashboard — ${x.raison} : « ${x.texte} »`, lien: x.lien, type: 'non_compris' });
      res.json({ pret: true, genereLe: r.genereLe, items: aVerifier, decisions, etiquettes: r.etiquettesFactures || [], fatima: r.commentairesFatima || [], gcl: r.gcl || [], paiementsEch: r.paiementsEch || [], annulationsComms: r.annulationsComms || [], soldesComms: r.soldesComms || [], promesses: r.promesses || [], virementsEch: r.virementsEch || [], liens: r.liensTrello || [], listes: r.listesFactures || [], avoirs: r.avoirs || [], partiels: (r.partielsTrello || []).map((x) => ({ id: x.id, montant: x.montantTrello, details: x.details, paiements: x.paiements || [] })), piecesJointes: { lues: pj.lus, erreurs: pj.erreurs, actif: !!pdfParse }, scp: r.scp.map((x) => x.facture) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // État de la connexion (pour le bouton de synchro et l'alerte)
  app.get('/api/finance/trello/etat', requireFinance, (req, res) => {
    res.json({ configure: !!config(), charge: !!etat.board, enCours: !!etat.enCours, chargeLe: etat.chargeLe, cartes: etat.cartes.length, actions: etat.actions.length, erreur: etat.erreur });
  });

  // Rapport d'incohérences (simulation, lecture seule)
  app.get('/api/finance/trello/rapport', requireFinance, async (req, res) => {
    try {
      if (!config()) return res.status(503).json({ error: 'Trello non configuré' });
      if (!etat.board) {
        const fini = await Promise.race([assurerCharge().then(() => true), pause(25000).then(() => false)]);
        if (!fini) return res.status(202).json({ enCours: true, message: 'Chargement Trello en cours (environ 1 minute), réessayer.' });
      } else if (req.query.rafraichir === '1') await rafraichir();
      res.json(construireRapport(db));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
};

module.exports.normNom = normNom;
module.exports.analyserCommentaireGcl = analyserCommentaireGcl;
module.exports.planGcl = planGcl;
module.exports.analyserCommentaireRelance = analyserCommentaireRelance;
module.exports.estVirementRecu = estVirementRecu;
module.exports.paiementsEcheances = paiementsEcheances;
module.exports.annulationsDansCommentaire = annulationsDansCommentaire;
module.exports.datesEcheanceDansCommentaire = datesEcheanceDansCommentaire;
module.exports.datesEcheancesTrello = datesEcheancesTrello;
module.exports.datePaiementDansCommentaire = datePaiementDansCommentaire;
module.exports.numerosDans = numerosDans;
module.exports._etat = etat;
module.exports._construireRapport = construireRapport;
module.exports._viderMemo = () => { memoFactures.ctx = null; memoFactures.m = new Map(); cacheRapport.cle = null; };
