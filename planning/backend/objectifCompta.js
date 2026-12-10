// ── OBJECTIF DE LA QUINZAINE = FICHIER DE LA COMPTA (10/12/2026, Marion) ──────
// « L'objectif de la quinzaine doit vraiment être celui qui colle au tableau » : la compta reçoit
// chaque lundi le fichier « Échus clients jusqu'au JJ/MM/AAAA » (onglets Acompte, Solde et/ou acompte
// suivant, Alexis, Upsells + un récap). On l'importe dans le dashboard : l'objectif affiché est alors
// exactement le total du fichier (colonne ÉCHU TTC), ligne par ligne.
//
// Le fichier ne donne pas de numéro de facture : chaque ligne est rattachée à une facture Pennylane
// par le nom du client (« Braitsec - Bradley & Rollins » → Bradley & Rollins), puis, à défaut, par le
// montant restant dû (+ la date d'échéance). Une ligne non rattachée compte dans l'objectif mais on ne
// peut pas suivre ce qui en rentre. Ce qui rentre = baisse du reste dû de la facture depuis l'import,
// plafonnée au montant échu de la ligne.
//
// Rien n'est écrit ailleurs (ni Pennylane ni Trello) ; ré-importer remplace l'import précédent de la
// même quinzaine. Le calcul automatique (mail du lundi) reste disponible pour comparaison.
const { lireClasseur } = require('./creancesDouteuses');

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ajouterJours = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const arrondi = (n) => Math.round((Number(n) || 0) * 100) / 100;

function nombre(v) {
  if (typeof v === 'number') return v;
  if (v == null) return null;
  const t = String(v).replace(/[€\s  ]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}
function dateIso(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000); return d.toISOString().slice(0, 10); }
  const m = String(v || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  let a = Number(m[3]); if (a < 100) a += 2000;
  return `${a}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
}
const txt = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();

function typeFeuille(nom) {
  const n = txt(nom).toLowerCase();
  if (/alexis/.test(n)) return 'alexis';
  if (/upsell/.test(n)) return 'upsell';
  if (/solde/.test(n)) return 'solde';
  if (/acompte|accompte/.test(n)) return 'acompte';
  return 'autre';
}

// Lecture du fichier : lignes des onglets de détail + total et date du récap.
function lireFichierCompta(buf) {
  const feuilles = lireClasseur(buf);
  const lignes = []; let totalRecap = null; let fin = null;
  for (const { nom, rows } of feuilles) {
    const nums = [...rows.keys()].sort((a, b) => a - b);
    // Récap : « Echus clients jusqu'au 20/12/2026 » … « Total TTC | 174 340,49 »
    for (const r of nums) {
      const cells = [...rows.get(r).entries()].sort((a, b) => a[0] - b[0]);
      for (const [c, v] of cells) {
        const t = txt(v);
        const mf = t.match(/jusqu.?\s*au\s+(\d{1,2}\/\d{1,2}\/\d{2,4})/i);
        if (mf && !fin) fin = dateIso(mf[1]);
        if (/^total\s*ttc$/i.test(t)) { const suiv = cells.find(([c2, v2]) => c2 > c && nombre(v2) != null); if (suiv) totalRecap = nombre(suiv[1]); }
      }
    }
    // Onglet de détail : ligne d'en-têtes avec « Entreprise » et « ÉCHU TTC »
    let entete = null; const col = {};
    for (const r of nums) {
      const cells = rows.get(r);
      const cE = [...cells.entries()].find(([, v]) => /^entreprise$/i.test(txt(v)));
      const cU = [...cells.entries()].find(([, v]) => /[ée]chu\s*ttc/i.test(txt(v)));
      if (cE && cU) {
        entete = r; col.entreprise = cE[0]; col.echu = cU[0];
        for (const [c, v] of cells) {
          const t = txt(v).toLowerCase();
          if (/^m[ée]dia$/.test(t)) col.media = c;
          else if (/date d.?[ée]ch[ée]ance\s*$/.test(t)) col.echeance = c;
          else if (/[ée]ch[ée]ance\s+suivante/.test(t)) col.suivante = c;
          else if (/^reste\s*ttc$/.test(t)) col.resteTtc = c;
          else if (/^commentaire/.test(t)) col.commentaire = c;
          else if (/^paiement$/.test(t)) col.paiement = c;
        }
        break;
      }
    }
    if (entete == null) continue;
    const type = typeFeuille(nom);
    for (const r of nums) {
      if (r <= entete) continue;
      const cells = rows.get(r);
      if ([...cells.values()].some((v) => /^total/i.test(txt(v)))) continue;
      const entreprise = txt(cells.get(col.entreprise));
      const echu = nombre(cells.get(col.echu));
      if (!entreprise || echu == null || Math.abs(echu) < 0.005) continue;
      lignes.push({
        ligne: r, feuille: nom, type, entreprise, media: txt(cells.get(col.media)),
        echeance: col.echeance ? dateIso(cells.get(col.echeance)) : null,
        suivante: col.suivante ? dateIso(cells.get(col.suivante)) : null,
        resteTtc: col.resteTtc ? nombre(cells.get(col.resteTtc)) : null,
        echu: arrondi(echu),
        commentaire: col.commentaire ? txt(cells.get(col.commentaire)).slice(0, 300) : '',
      });
    }
  }
  if (!lignes.length) throw new Error('Aucune ligne trouvée : il faut des onglets avec les colonnes « Entreprise » et « ECHU TTC ».');
  return { lignes, totalRecap: totalRecap != null ? arrondi(totalRecap) : null, fin };
}

// ── Rattachement aux factures ──
const MOTS_VIDES = new Set(['sa', 'sas', 'sasu', 'sarl', 'eurl', 'eu', 'bv', 'co', 'cie', 'groupe', 'group', 'the', 'de', 'du', 'des', 'la', 'le', 'les', 'et', 'and', 'france', 'ltd', 'llc', 'inc', 'gmbh', 'compagny', 'company', 'sci', 'agence']);
const sansAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const mots = (s) => sansAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((m) => m.length >= 2 && !MOTS_VIDES.has(m));
const compact = (s) => mots(s).join('');
function scoreNom(entreprise, client) {
  const parts = [entreprise, ...String(entreprise).split(/\s[-–\/|]\s|\s*\/\s*|\(|\)/)].map((x) => x.trim()).filter(Boolean);
  const B = mots(client); const cb = compact(client);
  let best = 0;
  for (const p of parts) {
    const A = mots(p); if (!A.length || !B.length) continue;
    const ca = compact(p);
    if (ca && cb && (ca === cb || (ca.length >= 5 && cb.length >= 5 && (ca.startsWith(cb) || cb.startsWith(ca))))) { best = Math.max(best, 1); continue; }
    const egal = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)));
    const communs = A.filter((a) => B.some((b) => egal(a, b))).length;
    best = Math.max(best, communs / Math.min(A.length, B.length));
  }
  return best;
}
const resteDe = (inv) => {
  if (!inv) return 0;
  if (['cancelled', 'credit_note', 'draft'].includes(inv.status) || inv.status === 'paid' || inv.internalStatus === 'solde') return 0;
  return Number(inv.remainingAmountTtc != null ? inv.remainingAmountTtc : (inv.remainingAmount || 0)) || 0;
};

function rattacher(lignes, factures) {
  const candidates = factures.filter((f) => !['cancelled', 'credit_note', 'draft'].includes(f.status) && resteDe(f) > 0.5);
  const paires = [];
  lignes.forEach((l, i) => {
    for (const f of candidates) {
      const n = scoreNom(l.entreprise, f.customerName || f.customerFullName || '');
      const r = resteDe(f);
      const mReste = l.resteTtc != null && Math.abs(r - l.resteTtc) <= 1;
      const mEchu = Math.abs(r - l.echu) <= 1;
      const mDate = l.echeance && f.deadline && String(f.deadline).slice(0, 10) === l.echeance;
      let mode = null;
      if (n >= 0.6) mode = 'nom';
      else if ((mReste || mEchu) && mDate) mode = 'montant';
      if (!mode) continue;
      paires.push({ i, f, mode, score: (mode === 'nom' ? n : 0.4) + (mReste ? 0.5 : mEchu ? 0.3 : 0) + (mDate ? 0.3 : 0) });
    }
  });
  // Montant seul (sans nom ni date) : seulement si une seule facture a exactement ce reste dû.
  lignes.forEach((l, i) => {
    if (paires.some((p) => p.i === i)) return;
    const cible = l.resteTtc != null ? l.resteTtc : l.echu;
    const memes = candidates.filter((f) => Math.abs(resteDe(f) - cible) <= 0.01);
    if (memes.length === 1) paires.push({ i, f: memes[0], mode: 'montant', score: 0.2 });
  });
  paires.sort((a, b) => b.score - a.score);
  const prisL = new Set(); const prisF = new Set(); const res = lignes.map(() => null);
  for (const p of paires) {
    if (prisL.has(p.i) || prisF.has(String(p.f.id))) continue;
    prisL.add(p.i); prisF.add(String(p.f.id)); res[p.i] = p;
  }
  return lignes.map((l, i) => {
    const p = res[i];
    return p ? { ...l, factureId: String(p.f.id), numero: p.f.invoiceNumber || '', client: p.f.customerName || '', resteImport: arrondi(resteDe(p.f)), mode: p.mode }
      : { ...l, factureId: null, numero: '', client: '', resteImport: null, mode: null };
  });
}

function periodeDe(fin, aujourdhui) {
  if (fin) return { debut: ajouterJours(fin, -13), fin };
  const d = new Date(aujourdhui + 'T12:00:00'); const lundi = ajouterJours(aujourdhui, -((d.getDay() + 6) % 7));
  return { debut: lundi, fin: ajouterJours(lundi, 13) };
}

let instance = null;
module.exports = function registerObjectifCompta(app, { db, requireFinance, listeFactures }) {
  db.exec(`CREATE TABLE IF NOT EXISTS recouvrement_objectif_compta (
    debut TEXT PRIMARY KEY, fin TEXT NOT NULL, importe_le TEXT NOT NULL, fichier TEXT,
    total REAL NOT NULL, total_recap REAL, lignes_json TEXT NOT NULL)`);
  let express = null; try { express = require('express'); } catch (e) { /* tests */ }
  const rawBody = express ? express.raw({ type: () => true, limit: '15mb' }) : (req, res, next) => next();

  function resume(row) {
    if (!row) return null;
    const lignes = JSON.parse(row.lignes_json || '[]');
    const parId = new Map((listeFactures() || []).map((f) => [String(f.id), f]));
    let rentre = 0; let sorti = 0;
    const factures = lignes.map((l) => {
      const f = l.factureId ? parId.get(l.factureId) : null;
      let r = 0; let s = 0; let motif = '';
      if (l.factureId) {
        if (!f || ['cancelled', 'credit_note'].includes(f.status)) { s = l.echu; motif = 'facture annulée'; }
        else r = Math.min(l.echu, Math.max(0, (l.resteImport || 0) - resteDe(f)));
      }
      rentre += r; sorti += s;
      return { numero: l.numero, client: l.client || l.entreprise, entreprise: l.entreprise, type: l.type, feuille: l.feuille, echeance: l.echeance,
        objectif: l.echu, rentre: arrondi(r), sorti: arrondi(s), motif, payeLe: null, ajoute: 0, rattachee: !!l.factureId, mode: l.mode, commentaire: l.commentaire };
    });
    const total = arrondi(row.total);
    return { source: 'compta', debut: row.debut, fin: row.fin, figeLe: String(row.importe_le).slice(0, 10), importeLe: row.importe_le, fichier: row.fichier,
      partiel: 0, montant: total, montantInitial: total, ajoute: 0, nbAjouts: 0, totalRecap: row.total_recap,
      rentre: arrondi(rentre), sorti: arrondi(sorti), reste: arrondi(total - rentre - sorti),
      nbLignes: lignes.length, nbRattachees: lignes.filter((l) => l.factureId).length, factures };
  }
  // Import en cours : le plus récent dont la quinzaine contient aujourd'hui.
  function resumeCourant(jour) {
    const j = jour || iso(new Date());
    return resume(db.prepare('SELECT * FROM recouvrement_objectif_compta WHERE debut<=? AND fin>=? ORDER BY debut DESC LIMIT 1').get(j, j));
  }
  instance = { resumeCourant };

  app.post('/api/finance/recouvrement/objectif-compta', requireFinance, rawBody, (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Aucun fichier reçu' });
      const lu = lireFichierCompta(req.body);
      const aujourdhui = iso(new Date());
      const { debut, fin } = periodeDe(lu.fin, aujourdhui);
      const lignes = rattacher(lu.lignes, listeFactures() || []);
      const total = arrondi(lignes.reduce((s, l) => s + l.echu, 0));
      const maintenant = new Date().toISOString();
      db.prepare(`INSERT INTO recouvrement_objectif_compta (debut,fin,importe_le,fichier,total,total_recap,lignes_json) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(debut) DO UPDATE SET fin=excluded.fin, importe_le=excluded.importe_le, fichier=excluded.fichier, total=excluded.total, total_recap=excluded.total_recap, lignes_json=excluded.lignes_json`)
        .run(debut, fin, maintenant, String(req.query.nom || '').slice(0, 200) || null, total, lu.totalRecap, JSON.stringify(lignes));
      console.log(`[RECOUVREMENT] objectif compta du ${debut} au ${fin} importé : ${total} € (${lignes.length} lignes, ${lignes.filter((l) => l.factureId).length} rattachées)`);
      const ecartRecap = lu.totalRecap != null ? arrondi(total - lu.totalRecap) : null;
      res.json({ ok: true, debut, fin, total, totalRecap: lu.totalRecap, ecartRecap, nbLignes: lignes.length,
        nonRattachees: lignes.filter((l) => !l.factureId).map((l) => ({ entreprise: l.entreprise, type: l.type, echu: l.echu })) });
    } catch (e) {
      console.error('[RECOUVREMENT] import objectif compta KO :', e.message);
      res.status(400).json({ error: e.message });
    }
  });
  // Annuler l'import d'une quinzaine : l'objectif calculé automatiquement reprend.
  app.delete('/api/finance/recouvrement/objectif-compta', requireFinance, (req, res) => {
    const debut = String(req.query.debut || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(debut)) return res.status(400).json({ error: 'debut attendu (AAAA-MM-JJ)' });
    const n = db.prepare('DELETE FROM recouvrement_objectif_compta WHERE debut=?').run(debut).changes;
    res.json({ ok: true, supprime: n });
  });
};
module.exports.resumeCourant = (jour) => (instance ? instance.resumeCourant(jour) : null);
module.exports.lireFichierCompta = lireFichierCompta;
module.exports.rattacher = rattacher;
module.exports.scoreNom = scoreNom;
