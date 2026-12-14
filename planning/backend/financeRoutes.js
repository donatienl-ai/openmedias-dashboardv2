// Acomptes / échéances lus dans la mention spéciale Pennylane (13/10/2026).
// Chargement protégé : si le module manque, la route marche sans ce champ.
let echeancesPennylane = null;
try { echeancesPennylane = require('./echeancesPennylane'); } catch (e) { console.warn('[finance] echeancesPennylane indisponible :', e.message); }

// (25/11/2026) Dates des échéances Pennylane modifiées dans le dashboard (accord client
// sans nouvelle facture) : r._datesEcheances = Map rang → { due_date, updated_at }.
// La date modifiée remplace celle de la mention spéciale ; l'état (en retard / à venir)
// est recalculé avec la nouvelle date. Rien n'est écrit dans Pennylane.
// (10/12/2026, point compta) + dates changées en commentaire Trello (« Échéance 2 reportée au 15/01/2027 ») : clés
// 'premiere' (prochaine échéance non réglée) et 'solde' (dernière) résolues ici ; la plus récente des deux saisies l'emporte.
function appliquerDatesModifiees(res, dates, aujourdhui, datesTrello) {
  if (!res || !Array.isArray(res.acomptes) || !res.acomptes.length) return res;
  dates = new Map(dates || []);
  if (datesTrello && datesTrello.length) {
    const ouverts = res.acomptes.filter((a) => a.etat !== 'soldee' && a.etat !== 'annulee').sort((x, y) => Number(x.rang) - Number(y.rang));
    const dernier = res.acomptes.reduce((m, a) => Math.max(m, Number(a.rang) || 0), 0);
    for (const x of datesTrello) {
      const rang = x.rang === 'premiere' ? (ouverts[0] && Number(ouverts[0].rang)) : x.rang === 'solde' ? dernier : Number(x.rang);
      if (!rang || !res.acomptes.some((a) => Number(a.rang) === rang)) continue;
      const deja = dates.get(rang);
      if (!deja || String(deja.updated_at || '') < String(x.le || '')) dates.set(rang, { due_date: x.date, updated_at: x.le, trello: true });
    }
  }
  if (!dates.size) return res;
  const acomptes = res.acomptes.map((a) => {
    const d = dates.get(Number(a.rang));
    if (!d || !d.due_date) return a;
    // (08/12/2026, F7458) réglé inconnu (null) : déduit du reste à payer, sinon 0 — l'état doit toujours suivre
    // la nouvelle date (2e acompte reporté au 09/12 affiché « En retard » le 08/12).
    const regle = a.regle != null ? (Number(a.regle) || 0) : (a.montant != null && a.resteAPayer != null ? Math.max(0, Number(a.montant) - Number(a.resteAPayer)) : 0);
    let etat = a.etat;
    if (a.montant != null && a.etat !== 'annulee') {
      if (regle >= a.montant - 0.01) etat = 'soldee';
      else if (d.due_date < aujourdhui) etat = 'en_retard';
      else if (regle > 0) etat = 'partielle';
      else etat = 'a_venir';
    }
    return { ...a, date: d.due_date, dateOrigine: a.date || null, dateModifieeLe: d.updated_at || null, dateTrello: !!d.trello, etat };
  });
  return { ...res, acomptes };
}
function echeancesPennylaneDe(r) {
  if (!echeancesPennylane || !r || !r.special_mention) return { acomptes: [], alertes: [] };
  try {
    const aujourdhui = new Date().toISOString().slice(0, 10);
    return appliquerDatesModifiees(echeancesPennylane.calculerEcheances({
      mention: r.special_mention,
      montantTtc: r.amount,
      restant: r.remaining_amount,
      status: r.status,
      aujourdhui,
    }), r._datesEcheances, aujourdhui, r._datesTrello);
  } catch (e) {
    return { acomptes: [], alertes: ['Lecture des acomptes impossible : ' + e.message] };
  }
}

// 05/11/2026 : liste des factures telle que le dashboard la reçoit (même requête,
// mêmes jours de retard), réutilisée par le mail « Relances du jour » de 8h.
let listeFacturesExport = null;

module.exports = function registerFinanceRoutes(app, { db, pennylane, requireFinance, FINANCE_INTERNAL_STATUSES, sansModules = false }) {
  // 05/11/2026 (Lina) : date du dernier changement de statut fait à la main. Un statut choisi par
  // l'équipe passe avant Trello et les règles automatiques (sinon il était aussitôt écrasé).
  try { db.prepare('ALTER TABLE pennylane_invoices ADD COLUMN internal_status_manual_at TEXT').run(); } catch (e) { /* colonne déjà là */ }
  function joursDeRetard(deadline) {
    if (!deadline) return null;
    const d = new Date(`${deadline}T00:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((today - d) / 86400000);
  }

  function isStatusReglee(statusId) {
    if (statusId == null) return false;
    const s = db.prepare('SELECT compte_regle FROM finance_installment_statuses WHERE id=?').get(statusId);
    return !!(s && s.compte_regle);
  }

  function buildEcheanceChain(invoiceRow, installmentItems) {
    const chain = [{
      num: 1,
      due: invoiceRow.deadline,
      statusId: invoiceRow.deadline_status_id !== undefined ? invoiceRow.deadline_status_id : invoiceRow.deadlineStatusId,
    }];
    (installmentItems || []).forEach((inst, i) => {
      chain.push({
        num: i + 2,
        due: inst.due_date !== undefined ? inst.due_date : inst.dueDate,
        statusId: inst.status_id !== undefined ? inst.status_id : inst.statusId,
      });
    });
    return chain;
  }

  function computeEcheanceReference(chain) {
    for (const item of chain) {
      if (!isStatusReglee(item.statusId)) return { due: item.due, num: item.num, allReglees: false };
    }
    const last = chain[chain.length - 1];
    return { due: last.due, num: last.num, allReglees: true };
  }

  function maybeAutoSolde(invoiceId) {
    const invoice = db.prepare('SELECT * FROM pennylane_invoices WHERE id=?').get(invoiceId);
    if (!invoice) return;
    const installments = db.prepare('SELECT * FROM finance_invoice_installments WHERE invoice_id=? ORDER BY due_date ASC').all(invoiceId);
    const ref = computeEcheanceReference(buildEcheanceChain(invoice, installments));
    if (ref.allReglees && !['litige', 'promesse_paiement', 'solde'].includes(invoice.internal_status)) {
      db.prepare("UPDATE pennylane_invoices SET internal_status='solde' WHERE id=?").run(invoiceId);
    }
  }

  app.post('/api/finance/sync', requireFinance, async (req, res) => {
    try {
      const result = await pennylane.syncFinance(db);
      console.log(`[FINANCE] sync Pennylane OK — ${result.invoicesSynced} facture(s), ${result.customersSynced} client(s)`);
      res.json({ ok: true, ...result });
    } catch (e) {
      console.error('[FINANCE] sync Pennylane KO :', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  const PENNYLANE_HORS_RECOUVREMENT = ['draft', 'credit_note', 'cancelled', 'partially_cancelled', 'archived', 'incomplete', 'paid'];
  const HORS_RECOUVREMENT_PLACEHOLDERS = PENNYLANE_HORS_RECOUVREMENT.map(() => '?').join(',');

  // Retire la civilité (M., Mr, Mme, Mlle, Monsieur, Madame…) placée devant les noms/prénoms
  // de contact (demande Lina 29/09/2026). « Mrabet » n'est pas touché : les formes sans point
  // doivent être suivies d'un espace.
  function stripCivility(name) {
    let n = String(name || '').trim();
    const re = /^(?:m\.|(?:mr|mme|mmes|mlle|melle|mm|monsieur|madame|mademoiselle|messieurs)\.?(?=[\s,]))[\s,]*(?:(?:et|&)\s+)?/i;
    let prev;
    do { prev = n; n = n.replace(re, '').trim(); } while (n !== prev && n);
    return n;
  }

  // (25/11/2026) Dates modifiées des échéances Pennylane, par facture puis par rang.
  function datesEcheancesModifiees(invoiceId) {
    const rows = invoiceId == null
      ? db.prepare('SELECT * FROM finance_echeance_dates').all()
      : db.prepare('SELECT * FROM finance_echeance_dates WHERE invoice_id=?').all(invoiceId);
    const out = new Map();
    for (const row of rows) {
      const k = String(row.invoice_id);
      if (!out.has(k)) out.set(k, new Map());
      out.get(k).set(Number(row.rang), { due_date: row.due_date, updated_at: row.updated_at });
    }
    return out;
  }

  // (01/12/2026) Échéances marquées réglées à la main (échéancier Rubypayeur / GCL repris de Trello).
  function echeancesReglees(invoiceId) {
    const rows = invoiceId == null
      ? db.prepare('SELECT * FROM finance_echeance_reglees').all()
      : db.prepare('SELECT * FROM finance_echeance_reglees WHERE invoice_id=?').all(invoiceId);
    const out = new Map();
    for (const row of rows) { const k = String(row.invoice_id); if (!out.has(k)) out.set(k, []); out.get(k).push({ rang: Number(row.rang), regleLe: row.regle_le }); }
    return out;
  }

  function shapeInvoiceRow(r, installments) {
    const echRef = computeEcheanceReference(buildEcheanceChain(r, installments));
    
    let firstName = '';
    let lastName = '';
    const rawContact = stripCivility(r.contact_name);
    
    if (rawContact) {
      const parts = rawContact.split(' ');
      firstName = parts[0] || '';
      lastName = parts.slice(1).join(' ') || '';
    }
    
    const fullName = rawContact || r.customer_name || 'Client inconnu';

    return {
      id: r.id,
      echeancesPennylane: echeancesPennylaneDe(r),
      
      invoiceNumber: r.invoice_number,
      invoice_number: r.invoice_number,
      
      customerId: r.customer_id,
      customer_id: r.customer_id,
      
      customerFirstName: firstName,
      customer_first_name: firstName, 
      
      customerLastName: lastName,
      customer_last_name: lastName,
      
      customerFullName: fullName,
      customer_full_name: fullName,
      
      customerName: r.customer_name || '',
      customer_name: r.customer_name || '',
      
      customerEmail: r.customer_email || '',
      customer_email: r.customer_email || '',
      
      customerPhone: r.customer_phone || '',
      customer_phone: r.customer_phone || '',
      
      contactName: rawContact,
      contact_name: rawContact,
      
      contactEmail: r.contact_email || '',
      contact_email: r.contact_email || '',
      
      contactPhone: r.contact_phone || '',
      contact_phone: r.contact_phone || '',
      
      dateEmission: r.date_emission,
      date_emission: r.date_emission,
      
      deadline: r.deadline,
      
      deadlineManual: !!r.deadline_manual,
      deadline_manual: !!r.deadline_manual,
      deadlineManualAt: r.deadline_manual_at || null,
      deadlineTrello: r._deadlineTrello || null, // (10/12/2026) date changée en commentaire Trello // 25/11/2026 : priorité saisie manuelle / dates GCL Trello

      apporteur: r.apporteur && r.apporteur !== 'aucun' ? r.apporteur : null, // 25/11/2026 : filtre « Alexis » (apporteur d'affaires du client)
      // 01/12/2026 : dates modifiées et échéances réglées, par rang (échéancier repris de Trello)
      datesEcheances: r._datesEcheances ? [...r._datesEcheances].map(([rang, d]) => ({ rang, dueDate: d.due_date, updatedAt: d.updated_at })) : [],
      echeancesReglees: r._reglees || [],
      
      deadlineStatusId: r.deadline_status_id,
      deadline_status_id: r.deadline_status_id,
      
      deadlineStatusLabel: r.deadline_status_label || null,
      deadline_status_label: r.deadline_status_label || null,
      
      deadlineStatusColor: r.deadline_status_color || null,
      deadline_status_color: r.deadline_status_color || null,
      
      amountHt: r.amount_ht,
      amount_ht: r.amount_ht,
      
      amountTtc: r.amount,
      amount: r.amount,
      
      remainingAmountHt: r.remaining_amount_ht,
      remaining_amount_ht: r.remaining_amount_ht,
      
      remainingAmountTtc: r.remaining_amount,
      remaining_amount: r.remaining_amount,
      
      status: r.status,
      
      internalStatus: r.internal_status,
    statutManuelLe: r.internal_status_manual_at || null, // 05/11/2026 : statut choisi à la main
      internal_status: r.internal_status,
      
      daysLate: joursDeRetard(echRef.due),
      days_late: joursDeRetard(echRef.due),
      
      retardEcheanceNum: echRef.num,
      retard_echeance_num: echRef.num,
      
      retardEcheanceDue: echRef.due,
      retard_echeance_due: echRef.due,
      
      allEcheancesReglees: echRef.allReglees,
      all_echeances_reglees: echRef.allReglees,
      
      lastRelanceAt: r.last_relance_at || null,
      last_relance_at: r.last_relance_at || null,
      
      installments,
    };
  }

  function listeFacturesDashboard() {
    const t0 = Date.now();
    try { return listeFacturesDashboardBrute(); } finally { const d = Date.now() - t0; if (d > 800) console.log(`[finance] liste des factures calculée en ${d} ms · mémoire ${Math.round(process.memoryUsage().rss / 1048576)} Mo`); }
  }
  function listeFacturesDashboardBrute() {
    const rows = db.prepare(`
      SELECT i.*, 
        c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
        c.contact_name AS contact_name, c.contact_email AS contact_email, c.contact_phone AS contact_phone,
        lr.last_relance_at AS last_relance_at,
        ds.label AS deadline_status_label, ds.color AS deadline_status_color,
        ap.apporteur AS apporteur
      FROM pennylane_invoices i
      LEFT JOIN pennylane_customers c ON c.id = i.customer_id
      LEFT JOIN finance_apporteurs ap ON ap.customer_id = i.customer_id
      LEFT JOIN (
        SELECT invoice_id, MAX(created_at) AS last_relance_at
        FROM finance_relances
        GROUP BY invoice_id
      ) lr ON lr.invoice_id = i.id
      LEFT JOIN finance_installment_statuses ds ON ds.id = i.deadline_status_id
      WHERE i.date_emission >= '2025-01-01'
    `).all();

    const uniqueInvoices = new Map();
    for (const r of rows) {
      const invNum = String(r.invoice_number || r.id || '').trim();
      if (!uniqueInvoices.has(invNum)) {
        uniqueInvoices.set(invNum, r);
      }
    }
    const deduplicatedRows = Array.from(uniqueInvoices.values());

    const instRows = db.prepare(`
      SELECT fi.*, s.label AS status_label, s.color AS status_color
      FROM finance_invoice_installments fi
      LEFT JOIN finance_installment_statuses s ON s.id = fi.status_id
      ORDER BY fi.invoice_id, fi.due_date ASC
    `).all();
    
    const installmentsByInvoice = {};
    for (const row of instRows) {
      (installmentsByInvoice[row.invoice_id] || (installmentsByInvoice[row.invoice_id] = [])).push({
        id: row.id,
        label: row.label,
        dueDate: row.due_date,
        amount: row.amount,
        paidAmount: row.paid_amount || 0,
        solde: Math.max(0, (row.amount || 0) - (row.paid_amount || 0)),
        statusId: row.status_id,
        statusLabel: row.status_label || null,
        statusColor: row.status_color || null,
        updatedAt: row.updated_at || row.created_at || null,
      });
    }

    const datesParFacture = datesEcheancesModifiees();
    const regleesParFacture = echeancesReglees();
    let datesTrello = new Map(); try { datesTrello = require('./trelloRecouvrement').datesEcheancesTrello(); } catch (e) { /* Trello indisponible */ }
    return deduplicatedRows.map((r) => { r._datesEcheances = datesParFacture.get(String(r.id)); r._reglees = regleesParFacture.get(String(r.id)); r._datesTrello = datesTrello.get(String(r.id)) || null;
      // (10/12/2026) Facture sans échéancier : une nouvelle date en commentaire remplace l'échéance de la facture,
      // sauf si une date a été saisie dans le dashboard après le commentaire.
      if (r._datesTrello && r.deadline) { const ep = echeancesPennylaneDe(r); if (!ep.acomptes.length) { const x = r._datesTrello.filter((y) => y.rang === 'premiere' || y.rang === 'solde' || Number(y.rang) === 1).sort((a, b) => (a.le < b.le ? 1 : -1))[0];
        if (x && x.date !== String(r.deadline).slice(0, 10) && !(r.deadline_manual_at && String(r.deadline_manual_at) > String(x.le))) { r._deadlineTrello = { origine: r.deadline, le: x.le }; r.deadline = x.date; } } }
      return shapeInvoiceRow(r, installmentsByInvoice[r.id] || []); });
  }
  listeFacturesExport = listeFacturesDashboard;

  app.get('/api/finance/invoices', requireFinance, (req, res) => {
    try { appliquerApporteursClients(false); } catch (e) { /* liste Alexis : sans effet sur la réponse */ }
    const { statut, q, retard_only } = req.query;
    const qLower = q ? String(q).trim().toLowerCase() : '';

    let list = listeFacturesDashboard();
    
    if (statut) list = list.filter((r) => r.internalStatus === statut);
    if (retard_only === '1') list = list.filter((r) => (r.daysLate || 0) > 0);
    if (qLower) {
      list = list.filter(
        (r) => (r.invoiceNumber || '').toLowerCase().includes(qLower) || 
               r.customerName.toLowerCase().includes(qLower) ||
               (r.customerFullName || '').toLowerCase().includes(qLower)
      );
    }
    list.sort((a, b) => (b.daysLate ?? -9999) - (a.daysLate ?? -9999));
    res.json(list);
  });

  app.get('/api/finance/invoices/:id', requireFinance, (req, res) => {
    const r = db.prepare(`
      SELECT i.*, 
        c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
        c.contact_name AS contact_name, c.contact_email AS contact_email, c.contact_phone AS contact_phone,
        lr.last_relance_at AS last_relance_at,
        ds.label AS deadline_status_label, ds.color AS deadline_status_color,
        ap.apporteur AS apporteur
      FROM pennylane_invoices i
      LEFT JOIN pennylane_customers c ON c.id = i.customer_id
      LEFT JOIN finance_apporteurs ap ON ap.customer_id = i.customer_id
      LEFT JOIN (
        SELECT invoice_id, MAX(created_at) AS last_relance_at
        FROM finance_relances
        GROUP BY invoice_id
      ) lr ON lr.invoice_id = i.id
      LEFT JOIN finance_installment_statuses ds ON ds.id = i.deadline_status_id
      WHERE i.id = ?
    `).get(req.params.id);

    if (!r) return res.status(404).json({ error: 'Facture introuvable' });

    const instRows = db.prepare(`
      SELECT fi.*, s.label AS status_label, s.color AS status_color
      FROM finance_invoice_installments fi
      LEFT JOIN finance_installment_statuses s ON s.id = fi.status_id
      WHERE fi.invoice_id = ? ORDER BY fi.due_date ASC
    `).all(r.id);
    
    const installments = instRows.map((row) => ({
      id: row.id,
      label: row.label,
      dueDate: row.due_date,
      amount: row.amount,
      paidAmount: row.paid_amount || 0,
      solde: Math.max(0, (row.amount || 0) - (row.paid_amount || 0)),
      statusId: row.status_id,
      statusLabel: row.status_label || null,
      statusColor: row.status_color || null,
      updatedAt: row.updated_at || row.created_at || null,
    }));
    
    r._datesEcheances = datesEcheancesModifiees(r.id).get(String(r.id));
    r._reglees = echeancesReglees(r.id).get(String(r.id));
    res.json(shapeInvoiceRow(r, installments));
  });

  const FINANCE_STATUTS_NON_ACTIONABLES = ['litige', 'report_projet', 'promesse_paiement', 'solde', 'douteux'];

  app.get('/api/finance/kpis', requireFinance, (req, res) => {
    const unpaid = db.prepare(`
      SELECT remaining_amount, deadline, internal_status FROM pennylane_invoices
      WHERE remaining_amount > 0 AND (status IS NULL OR status NOT IN (${HORS_RECOUVREMENT_PLACEHOLDERS}))
      AND date_emission >= '2025-01-01'
    `).all(...PENNYLANE_HORS_RECOUVREMENT);
    let totalEncours = 0;
    let montantEnRetard = 0;
    let nbEnRetard = 0;
    let montantActionable = 0;
    let nbActionable = 0;
    const aging = { j0_30: 0, j31_60: 0, j61_90: 0, j90_plus: 0 };
    const parStatut = {};
    for (const inv of unpaid) {
      totalEncours += inv.remaining_amount;
      const statut = inv.internal_status || 'a_relancer';
      if (!parStatut[statut]) parStatut[statut] = { count: 0, montant: 0 };
      parStatut[statut].count += 1;
      parStatut[statut].montant += inv.remaining_amount;
      const daysLate = joursDeRetard(inv.deadline);
      if (daysLate !== null && daysLate > 0) {
        nbEnRetard += 1;
        montantEnRetard += inv.remaining_amount;
        if (!FINANCE_STATUTS_NON_ACTIONABLES.includes(statut)) {
          nbActionable += 1;
          montantActionable += inv.remaining_amount;
        }
        if (daysLate <= 30) aging.j0_30 += inv.remaining_amount;
        else if (daysLate <= 60) aging.j31_60 += inv.remaining_amount;
        else if (daysLate <= 90) aging.j61_90 += inv.remaining_amount;
        else aging.j90_plus += inv.remaining_amount;
      }
    }
    const PERIOD_DAYS = 90;
    const periodStart = new Date();
    periodStart.setHours(0, 0, 0, 0);
    periodStart.setDate(periodStart.getDate() - PERIOD_DAYS);
    const caPeriode = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM pennylane_invoices WHERE date_emission >= ?')
      .get(periodStart.toISOString().slice(0, 10)).total || 0;
    const dso = caPeriode > 0 ? Math.round((totalEncours / caPeriode) * PERIOD_DAYS) : null;
    const tauxDeRetard = totalEncours > 0 ? Math.round((montantEnRetard / totalEncours) * 1000) / 10 : 0;
    const statusCounts = db.prepare('SELECT status, COUNT(*) AS n FROM pennylane_invoices GROUP BY status').all();
    const syncOverview = { total: 0, byStatus: {} };
    for (const row of statusCounts) {
      const key = row.status || 'inconnu';
      syncOverview.byStatus[key] = row.n;
      syncOverview.total += row.n;
    }
    res.json({
      totalEncours,
      montantEnRetard,
      nbFacturesEnRetard: nbEnRetard,
      nbFacturesTotal: unpaid.length,
      montantActionable,
      nbFacturesActionable: nbActionable,
      tauxDeRetard,
      dso,
      aging,
      parStatut,
      syncOverview,
      periodJours: PERIOD_DAYS,
    });
  });

  app.get('/api/finance/invoices/:id/relances', requireFinance, (req, res) => {
    res.json(db.prepare('SELECT * FROM finance_relances WHERE invoice_id=? ORDER BY created_at DESC').all(req.params.id));
  });

  app.post('/api/finance/invoices/:id/relances', requireFinance, (req, res) => {
    const invoice = db.prepare('SELECT id, internal_status FROM pennylane_invoices WHERE id=?').get(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Facture introuvable' });
    const canal = String(req.body.canal || '').trim();
    if (!canal) return res.status(400).json({ error: 'Canal requis' });
    const note = req.body.note ? String(req.body.note).trim() : null;
    const r = db.prepare('INSERT INTO finance_relances (invoice_id, canal, note, auteur) VALUES (?,?,?,?)')
      .run(req.params.id, canal, note, req.commercial.nom);
    if (invoice.internal_status === 'a_relancer' || invoice.internal_status === 'a_venir') {
      db.prepare("UPDATE pennylane_invoices SET internal_status='en_cours' WHERE id=?").run(req.params.id);
    }
    res.status(201).json(db.prepare('SELECT * FROM finance_relances WHERE id=?').get(r.lastInsertRowid));
  });

  const DEADLINE_RE = /^\d{4}-\d{2}-\d{2}$/;

  app.patch('/api/finance/invoices/:id', requireFinance, (req, res) => {
    const existing = db.prepare('SELECT * FROM pennylane_invoices WHERE id=?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Facture introuvable' });
    const internalStatus = req.body.internalStatus !== undefined ? String(req.body.internalStatus).trim() : existing.internal_status;
    if (!FINANCE_INTERNAL_STATUSES.includes(internalStatus)) {
      return res.status(400).json({ error: `Statut invalide (attendu: ${FINANCE_INTERNAL_STATUSES.join(', ')})` });
    }
    let deadline = existing.deadline;
    let deadlineManual = existing.deadline_manual;
    let deadlineManualAt = existing.deadline_manual_at || null;
    if (req.body.deadline !== undefined) {
      const d = String(req.body.deadline).trim();
      if (!DEADLINE_RE.test(d)) return res.status(400).json({ error: 'Date d\'échéance invalide (attendu AAAA-MM-JJ)' });
      if (d !== existing.deadline) deadlineManualAt = new Date().toISOString();
      deadline = d;
      deadlineManual = 1;
    }
    let deadlineStatusId = resolveStatusId(req.body.deadlineStatusId);
    if (deadlineStatusId === false) return res.status(400).json({ error: 'Statut d\'échéance introuvable' });
    if (deadlineStatusId === null) deadlineStatusId = defaultInstallmentStatusId();
    // (07/12/2026) statutAuto : Situation « Aucune » → la facture repasse en suivi automatique (pas de choix manuel retenu).
    const manuelLe = req.body.statutAuto === true ? null : (req.body.internalStatus !== undefined ? new Date().toISOString() : (existing.internal_status_manual_at || null));
    db.prepare('UPDATE pennylane_invoices SET internal_status=?, deadline=?, deadline_manual=?, deadline_manual_at=?, deadline_status_id=?, internal_status_manual_at=? WHERE id=?')
      .run(internalStatus, deadline, deadlineManual, deadlineManualAt, deadlineStatusId === undefined ? existing.deadline_status_id : deadlineStatusId, manuelLe, req.params.id);
    maybeAutoSolde(req.params.id);
    res.json(db.prepare('SELECT * FROM pennylane_invoices WHERE id=?').get(req.params.id));
  });

  app.get('/api/finance/invoices/:id/pdf', requireFinance, async (req, res) => {
    try {
      const invoice = db.prepare('SELECT id FROM pennylane_invoices WHERE id=?').get(req.params.id);
      if (!invoice) return res.status(404).json({ error: 'Facture introuvable' });
      const pdf = await pennylane.getInvoicePdfUrl(req.params.id);
      res.json(pdf);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/finance/invoices/:id/comments', requireFinance, (req, res) => {
    res.json(db.prepare('SELECT * FROM finance_invoice_comments WHERE invoice_id=? ORDER BY created_at DESC').all(req.params.id));
  });

  app.post('/api/finance/invoices/:id/comments', requireFinance, (req, res) => {
    const invoice = db.prepare('SELECT id FROM pennylane_invoices WHERE id=?').get(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Facture introuvable' });
    const comment = String(req.body.comment || '').trim();
    if (!comment) return res.status(400).json({ error: 'Commentaire vide' });
    const r = db.prepare('INSERT INTO finance_invoice_comments (invoice_id, auteur, comment) VALUES (?,?,?)')
      .run(req.params.id, req.commercial.nom, comment);
    res.status(201).json(db.prepare('SELECT * FROM finance_invoice_comments WHERE id=?').get(r.lastInsertRowid));
  });

  app.patch('/api/finance/invoices/:id/comments/:commentId', requireFinance, (req, res) => {
    const existing = db.prepare('SELECT * FROM finance_invoice_comments WHERE id=? AND invoice_id=?')
      .get(req.params.commentId, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Commentaire introuvable' });
    const comment = String(req.body.comment || '').trim();
    if (!comment) return res.status(400).json({ error: 'Commentaire vide' });
    db.prepare("UPDATE finance_invoice_comments SET comment=?, updated_at=datetime('now') WHERE id=?")
      .run(comment, req.params.commentId);
    res.json(db.prepare('SELECT * FROM finance_invoice_comments WHERE id=?').get(req.params.commentId));
  });

  app.delete('/api/finance/invoices/:id/comments/:commentId', requireFinance, (req, res) => {
    const existing = db.prepare('SELECT id FROM finance_invoice_comments WHERE id=? AND invoice_id=?')
      .get(req.params.commentId, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Commentaire introuvable' });
    db.prepare('DELETE FROM finance_invoice_comments WHERE id=?').run(existing.id);
    res.status(204).end();
  });

  function installmentWithStatus(id) {
    return db.prepare(`
      SELECT fi.*, s.label AS status_label, s.color AS status_color
      FROM finance_invoice_installments fi
      LEFT JOIN finance_installment_statuses s ON s.id = fi.status_id
      WHERE fi.id = ?
    `).get(id);
  }

  function shapeInstallment(row) {
    return {
      id: row.id,
      invoiceId: row.invoice_id,
      label: row.label,
      dueDate: row.due_date,
      amount: row.amount,
      paidAmount: row.paid_amount || 0,
      solde: Math.max(0, (row.amount || 0) - (row.paid_amount || 0)),
      paid: !!row.paid,
      statusId: row.status_id,
      statusLabel: row.status_label || null,
      statusColor: row.status_color || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at || row.created_at || null,
    };
  }

  function resolveStatusId(rawStatusId) {
    if (rawStatusId === undefined) return undefined;
    if (rawStatusId === null || rawStatusId === '') return null;
    const id = Number(rawStatusId);
    const exists = db.prepare('SELECT id FROM finance_installment_statuses WHERE id=?').get(id);
    if (!exists) return false;
    return id;
  }

  function defaultInstallmentStatusId() {
    const row = db.prepare("SELECT id FROM finance_installment_statuses WHERE label='Douteux' ORDER BY sort_order ASC LIMIT 1").get();
    return row ? row.id : null;
  }

  app.get('/api/finance/invoices/:id/installments', requireFinance, (req, res) => {
    const rows = db.prepare(`
      SELECT fi.*, s.label AS status_label, s.color AS status_color
      FROM finance_invoice_installments fi
      LEFT JOIN finance_installment_statuses s ON s.id = fi.status_id
      WHERE fi.invoice_id=? ORDER BY fi.due_date ASC
    `).all(req.params.id);
    res.json(rows.map(shapeInstallment));
  });

  app.post('/api/finance/invoices/:id/installments', requireFinance, (req, res) => {
    const invoice = db.prepare('SELECT id FROM pennylane_invoices WHERE id=?').get(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Facture introuvable' });
    const dueDate = String(req.body.dueDate || '').trim();
    const amount = Number(req.body.amount);
    if (!dueDate) return res.status(400).json({ error: 'Date d\'échéance requise' });
    if (!amount || amount <= 0) return res.status(400).json({ error: 'Montant invalide' });
    let statusId = resolveStatusId(req.body.statusId);
    if (statusId === false) return res.status(400).json({ error: 'Statut d\'échéance introuvable' });
    if (statusId === undefined || statusId === null) statusId = defaultInstallmentStatusId();
    let paidAmount = req.body.paidAmount !== undefined ? Number(req.body.paidAmount) : (isStatusReglee(statusId) ? amount : 0);
    if (Number.isNaN(paidAmount) || paidAmount < 0) return res.status(400).json({ error: 'Montant réglé invalide' });
    const label = req.body.label ? String(req.body.label).trim() : null;
    const paid = paidAmount >= amount ? 1 : 0;
    if (!DEADLINE_RE.test(dueDate)) return res.status(400).json({ error: 'Date d\'échéance invalide (attendu AAAA-MM-JJ)' });
    const r = db.prepare('INSERT INTO finance_invoice_installments (invoice_id, label, due_date, amount, paid, paid_amount, status_id, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(req.params.id, label, dueDate, amount, paid, paidAmount, statusId, new Date().toISOString());
    maybeAutoSolde(req.params.id);
    res.status(201).json(shapeInstallment(installmentWithStatus(r.lastInsertRowid)));
  });

  app.patch('/api/finance/invoices/:id/installments/:installmentId', requireFinance, (req, res) => {
    const existing = db.prepare('SELECT * FROM finance_invoice_installments WHERE id=? AND invoice_id=?')
      .get(req.params.installmentId, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Échéance introuvable' });
    let statusId = resolveStatusId(req.body.statusId);
    if (statusId === false) return res.status(400).json({ error: 'Statut d\'échéance introuvable' });
    if (statusId === null) statusId = defaultInstallmentStatusId();
    let paidAmount = existing.paid_amount || 0;
    if (req.body.paidAmount !== undefined) {
      paidAmount = Number(req.body.paidAmount);
      if (Number.isNaN(paidAmount) || paidAmount < 0) return res.status(400).json({ error: 'Montant réglé invalide' });
    } else if (statusId !== undefined && isStatusReglee(statusId)) {
      paidAmount = existing.amount;
    }
    // (25/11/2026) date de l'échéance modifiable (accord client sans nouvelle facture).
    let dueDate = existing.due_date;
    let majLe = existing.updated_at || null;
    if (req.body.dueDate !== undefined) {
      const d = String(req.body.dueDate).trim();
      if (!DEADLINE_RE.test(d)) return res.status(400).json({ error: 'Date d\'échéance invalide (attendu AAAA-MM-JJ)' });
      if (d !== existing.due_date) majLe = new Date().toISOString();
      dueDate = d;
    }
    const paid = paidAmount >= existing.amount ? 1 : 0;
    db.prepare('UPDATE finance_invoice_installments SET paid=?, paid_amount=?, status_id=?, due_date=?, updated_at=? WHERE id=?')
      .run(paid, paidAmount, statusId === undefined ? existing.status_id : statusId, dueDate, majLe, existing.id);
    maybeAutoSolde(req.params.id);
    res.json(shapeInstallment(installmentWithStatus(existing.id)));
  });

  app.delete('/api/finance/invoices/:id/installments/:installmentId', requireFinance, (req, res) => {
    const existing = db.prepare('SELECT id FROM finance_invoice_installments WHERE id=? AND invoice_id=?')
      .get(req.params.installmentId, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Échéance introuvable' });
    db.prepare('DELETE FROM finance_invoice_installments WHERE id=?').run(existing.id);
    maybeAutoSolde(req.params.id);
    res.status(204).end();
  });

  // (25/11/2026) Date modifiée d'une échéance lue dans Pennylane (mention spéciale) :
  // stockée dans le dashboard, Pennylane n'est pas modifié. Une date vide revient à
  // la date de Pennylane.
  app.put('/api/finance/invoices/:id/echeances-pennylane/:rang', requireFinance, (req, res) => {
    const invoice = db.prepare('SELECT id FROM pennylane_invoices WHERE id=?').get(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Facture introuvable' });
    const rang = Number(req.params.rang);
    if (!Number.isInteger(rang) || rang < 1 || rang > 60) return res.status(400).json({ error: 'Rang d\'échéance invalide' });
    const d = String(req.body.dueDate || '').trim();
    if (!d) {
      db.prepare('DELETE FROM finance_echeance_dates WHERE invoice_id=? AND rang=?').run(req.params.id, rang);
      return res.json({ ok: true, rang, dueDate: null });
    }
    if (!DEADLINE_RE.test(d)) return res.status(400).json({ error: 'Date d\'échéance invalide (attendu AAAA-MM-JJ)' });
    const le = new Date().toISOString();
    db.prepare(`INSERT INTO finance_echeance_dates (invoice_id, rang, due_date, updated_at) VALUES (?,?,?,?)
      ON CONFLICT(invoice_id, rang) DO UPDATE SET due_date=excluded.due_date, updated_at=excluded.updated_at`).run(req.params.id, rang, d, le);
    res.json({ ok: true, rang, dueDate: d, updatedAt: le });
  });

  // (01/12/2026) Échéance de l'échéancier repris de Trello (Rubypayeur, GCL) marquée réglée
  // ou non à la main. Ne touche ni le reste dû ni Pennylane : suivi des échéances seulement.
  app.put('/api/finance/invoices/:id/echeances/:rang/reglement', requireFinance, (req, res) => {
    const invoice = db.prepare('SELECT id FROM pennylane_invoices WHERE id=?').get(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Facture introuvable' });
    const rang = Number(req.params.rang);
    if (!Number.isInteger(rang) || rang < 1 || rang > 60) return res.status(400).json({ error: 'Rang d\'échéance invalide' });
    if (req.body.regle) db.prepare(`INSERT INTO finance_echeance_reglees (invoice_id, rang, regle_le) VALUES (?,?,datetime('now'))
      ON CONFLICT(invoice_id, rang) DO UPDATE SET regle_le=excluded.regle_le`).run(req.params.id, rang);
    else db.prepare('DELETE FROM finance_echeance_reglees WHERE invoice_id=? AND rang=?').run(req.params.id, rang);
    res.json({ ok: true, rang, regle: !!req.body.regle });
  });

  // (25/11/2026) Apporteur d'affaires par CLIENT (filtre « Alexis ») : toutes les
  // factures du client remontent sous le filtre, y compris les futures.
  const APPORTEUR_RE = /^[\p{L}][\p{L}\p{N} '’.-]{0,39}$/u;
  app.put('/api/finance/customers/:customerId/apporteur', requireFinance, (req, res) => {
    const client = db.prepare('SELECT id FROM pennylane_customers WHERE id=?').get(req.params.customerId);
    if (!client) return res.status(404).json({ error: 'Client introuvable' });
    const apporteur = String(req.body.apporteur || '').trim();
    if (!apporteur) {
      // (09/12/2026) Décoché à la main : mémorisé (« aucun ») pour que la liste des clients d'Alexis ne le remette pas.
      db.prepare(`INSERT INTO finance_apporteurs (customer_id, apporteur, updated_at) VALUES (?, 'aucun', datetime('now'))
        ON CONFLICT(customer_id) DO UPDATE SET apporteur='aucun', updated_at=excluded.updated_at`).run(req.params.customerId);
      return res.json({ ok: true, apporteur: null });
    }
    if (!APPORTEUR_RE.test(apporteur)) return res.status(400).json({ error: 'Nom d\'apporteur invalide' });
    db.prepare(`INSERT INTO finance_apporteurs (customer_id, apporteur, updated_at) VALUES (?,?,datetime('now'))
      ON CONFLICT(customer_id) DO UPDATE SET apporteur=excluded.apporteur, updated_at=excluded.updated_at`).run(req.params.customerId, apporteur);
    res.json({ ok: true, apporteur });
  });

  // Import d'une liste de numéros de facture : le client de chaque facture est
  // rattaché à l'apporteur. Renvoie les numéros introuvables, rien n'est supprimé.
  app.post('/api/finance/apporteurs/import', requireFinance, (req, res) => {
    const apporteur = String(req.body.apporteur || '').trim();
    if (!APPORTEUR_RE.test(apporteur)) return res.status(400).json({ error: 'Nom d\'apporteur invalide' });
    const numeros = Array.isArray(req.body.factures) ? req.body.factures.map((x) => String(x || '').toUpperCase().replace(/\s|-/g, '')).filter(Boolean) : [];
    if (!numeros.length) return res.status(400).json({ error: 'Liste de factures vide' });
    res.json(importerApporteur(apporteur, numeros));
  });
  function importerApporteur(apporteur, numeros) {
    const trouver = db.prepare("SELECT customer_id FROM pennylane_invoices WHERE UPPER(REPLACE(REPLACE(invoice_number,' ',''),'-',''))=? AND customer_id IS NOT NULL LIMIT 1");
    const poser = db.prepare(`INSERT INTO finance_apporteurs (customer_id, apporteur, updated_at) VALUES (?,?,datetime('now'))
      ON CONFLICT(customer_id) DO UPDATE SET apporteur=excluded.apporteur, updated_at=excluded.updated_at`);
    const clients = new Set(); const introuvables = [];
    db.transaction(() => {
      for (const n of numeros) {
        const row = trouver.get(n);
        if (!row) { introuvables.push(n); continue; }
        if (!clients.has(row.customer_id)) poser.run(row.customer_id, apporteur);
        clients.add(row.customer_id);
      }
    })();
    return { apporteur, clients: clients.size, factures: numeros.length - introuvables.length, introuvables };
  }
  // (09/12/2026, Marion) Clients d'Alexis par NOM (comme GCL) : toutes leurs factures, actuelles et futures.
  // Rapproché du nom du client Pennylane (sans accents, ponctuation ni forme juridique) : nom identique, ou
  // nom Pennylane qui contient le nom de la liste en mots entiers. Un client décoché à la main (« aucun »)
  // ou rattaché à un autre apporteur n'est pas touché. Réappliqué toutes les 10 min (nouveaux clients).
  const APPORTEURS_CLIENTS = {
    Alexis: ['Arrivelec', 'Concept Habitat Eco Energies', 'Froid 24', 'Futur Home', 'Generation Verte', 'Globe Energy',
      "L'Energie Francaise", 'La Maison Ecologique', 'Prestige Clima Services', 'LMA Conseils', 'Photo Ecologie', 'Solarnity'],
  };
  const normNom = (s) => ' ' + String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\b(sas|sasu|sarl|eurl|sa|sci|snc|ets|ste|societe|groupe|group)\b/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  let apporteursClientsLe = 0;
  function appliquerApporteursClients(forcer) {
    if (!forcer && Date.now() - apporteursClientsLe < 10 * 60 * 1000) return null;
    apporteursClientsLe = Date.now();
    const clients = db.prepare('SELECT id, name FROM pennylane_customers').all().map((c) => ({ ...c, n: normNom(c.name) }));
    const actuel = new Map(db.prepare('SELECT customer_id, apporteur FROM finance_apporteurs').all().map((r) => [String(r.customer_id), r.apporteur]));
    const poser = db.prepare("INSERT OR IGNORE INTO finance_apporteurs (customer_id, apporteur, updated_at) VALUES (?,?,datetime('now'))");
    const rapport = {};
    for (const [apporteur, noms] of Object.entries(APPORTEURS_CLIENTS)) {
      rapport[apporteur] = [];
      for (const nom of [...new Set(noms)]) {
        const q = normNom(nom); if (q.trim().length < 3) continue;
        let trouves = clients.filter((c) => c.n === q);
        if (!trouves.length) trouves = clients.filter((c) => c.n.includes(q));
        if (!trouves.length) { const qc = q.replace(/ /g, ''); trouves = clients.filter((c) => c.n.replace(/ /g, '') === qc); } // « Froid24 »
        for (const c of trouves) if (!actuel.has(String(c.id))) { poser.run(c.id, apporteur); actuel.set(String(c.id), apporteur); }
        rapport[apporteur].push({ nom, clients: trouves.map((c) => c.name) });
      }
      const sans = rapport[apporteur].filter((x) => !x.clients.length).map((x) => x.nom);
      if (forcer) console.log(`[FINANCE] ${apporteur} : ${rapport[apporteur].length - sans.length} nom(s) rapproché(s)${sans.length ? ` ; introuvable(s) : ${sans.join(', ')}` : ''}`);
    }
    return rapport;
  }
  setTimeout(() => { try { appliquerApporteursClients(true); } catch (e) { console.warn('[FINANCE] apporteurs par nom :', e.message); } }, 30 * 1000).unref();
  // Contrôle : quels clients Pennylane chaque nom de la liste a trouvés.
  app.get('/api/finance/apporteurs/clients', requireFinance, (req, res) => {
    try { res.json(appliquerApporteursClients(true)); } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // Liste fournie par la compta (fichier data/apporteurs.json, { "Alexis": ["F1234", …] }) :
  // appliquée au démarrage, sans écraser un client déjà rattaché à la main.
  try {
    const fichier = require('path').join(__dirname, 'data', 'apporteurs.json');
    if (require('fs').existsSync(fichier)) {
      const liste = JSON.parse(require('fs').readFileSync(fichier, 'utf8'));
      const dejaPose = db.prepare('SELECT 1 FROM finance_apporteurs WHERE customer_id=?');
      const trouver = db.prepare("SELECT customer_id FROM pennylane_invoices WHERE UPPER(REPLACE(REPLACE(invoice_number,' ',''),'-',''))=? AND customer_id IS NOT NULL LIMIT 1");
      const poser = db.prepare("INSERT OR IGNORE INTO finance_apporteurs (customer_id, apporteur) VALUES (?,?)");
      for (const [apporteur, numeros] of Object.entries(liste || {})) {
        if (!APPORTEUR_RE.test(apporteur) || !Array.isArray(numeros)) continue;
        let n = 0;
        for (const num of numeros) {
          const row = trouver.get(String(num || '').toUpperCase().replace(/\s|-/g, ''));
          if (row && !dejaPose.get(row.customer_id)) { poser.run(row.customer_id, apporteur); n++; }
        }
        if (n) console.log(`[FINANCE] apporteur ${apporteur} : ${n} client(s) rattaché(s) depuis data/apporteurs.json`);
      }
    }
  } catch (e) { console.warn('[FINANCE] data/apporteurs.json illisible :', e.message); }

  app.get('/api/finance/installment-statuses', requireFinance, (req, res) => {
    res.json(db.prepare('SELECT * FROM finance_installment_statuses ORDER BY sort_order ASC, id ASC').all());
  });

  app.post('/api/finance/installment-statuses', requireFinance, (req, res) => {
    const label = String(req.body.label || '').trim();
    if (!label) return res.status(400).json({ error: 'Libellé requis' });
    const color = /^#[0-9a-fA-F]{6}$/.test(req.body.color || '') ? req.body.color : '#64748b';
    const compteRegle = req.body.compteRegle ? 1 : 0;
    const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order),-1) AS m FROM finance_installment_statuses').get().m;
    const r = db.prepare('INSERT INTO finance_installment_statuses (label, color, sort_order, compte_regle) VALUES (?,?,?,?)')
      .run(label, color, maxOrder + 1, compteRegle);
    res.status(201).json(db.prepare('SELECT * FROM finance_installment_statuses WHERE id=?').get(r.lastInsertRowid));
  });

  app.patch('/api/finance/installment-statuses/:statusId', requireFinance, (req, res) => {
    const existing = db.prepare('SELECT * FROM finance_installment_statuses WHERE id=?').get(req.params.statusId);
    if (!existing) return res.status(404).json({ error: 'Statut introuvable' });
    const label = req.body.label !== undefined ? String(req.body.label).trim() : existing.label;
    if (!label) return res.status(400).json({ error: 'Libellé requis' });
    const color = req.body.color !== undefined
      ? (/^#[0-9a-fA-F]{6}$/.test(req.body.color) ? req.body.color : existing.color)
      : existing.color;
    const sortOrder = req.body.sortOrder !== undefined ? Number(req.body.sortOrder) : existing.sort_order;
    const compteRegle = req.body.compteRegle !== undefined ? (req.body.compteRegle ? 1 : 0) : existing.compte_regle;
    db.prepare('UPDATE finance_installment_statuses SET label=?, color=?, sort_order=?, compte_regle=? WHERE id=?')
      .run(label, color, sortOrder, compteRegle, existing.id);
    res.json(db.prepare('SELECT * FROM finance_installment_statuses WHERE id=?').get(existing.id));
  });

  app.delete('/api/finance/installment-statuses/:statusId', requireFinance, (req, res) => {
    const existing = db.prepare('SELECT id FROM finance_installment_statuses WHERE id=?').get(req.params.statusId);
    if (!existing) return res.status(404).json({ error: 'Statut introuvable' });
    const fallbackId = existing.label === 'Douteux' ? null : defaultInstallmentStatusId();
    db.prepare('UPDATE finance_invoice_installments SET status_id=? WHERE status_id=?').run(fallbackId, existing.id);
    db.prepare('UPDATE pennylane_invoices SET deadline_status_id=? WHERE deadline_status_id=?').run(fallbackId, existing.id);
    db.prepare('DELETE FROM finance_installment_statuses WHERE id=?').run(existing.id);
    res.status(204).end();
  });

  // Import Excel des créances douteuses (29/09/2026)
  // sansModules : utilisé par le test des contrôles d'accès (base factice), qui ne
  // vérifie que les routes ci-dessus. Chargements protégés : un module qui plante
  // n'empêche plus le reste du recouvrement de démarrer (04/11/2026).
  if (sansModules) return;
  try { require('./creancesDouteuses')(app, { db, requireFinance }); } catch (e) { console.warn('[finance] creancesDouteuses indisponible :', e.message); }
  // Diagnostic avoirs / doublons Pennylane (29/09/2026)
  try { require('./financeAvoirs')(app, { db, requireFinance }); } catch (e) { console.warn('[finance] financeAvoirs indisponible :', e.message); }
  // Trello × recouvrement, lecture seule (14/10/2026). Chargement protégé : si le
  // module manque ou plante, le reste du recouvrement fonctionne normalement.
  try { require('./trelloRecouvrement')(app, { db, requireFinance }); } catch (e) { console.warn('[trello] module indisponible :', e.message); }
};

module.exports.listeFacturesDashboard = () => (listeFacturesExport ? listeFacturesExport() : null);
