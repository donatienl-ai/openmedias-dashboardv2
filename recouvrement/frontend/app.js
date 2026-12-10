const API = 'api'; // relatif : résout vers /recouvrement/api/... une fois servi sous /recouvrement/

// ── SESSION / LOGIN ──────────────────────────────────────────────────────────
// Réutilise le même système de comptes que le planning et le dashboard
// (commercial_users, mêmes clés localStorage commercialId/commercialNom) —
// pas de second système d'auth à maintenir, et la SSO entre les 3 apps
// continue de fonctionner (login une seule fois, quel que soit le point
// d'entrée).
let commercialId = localStorage.getItem('commercialId') || null;
let commercialNom = localStorage.getItem('commercialNom') || '';
let meta = {};
let isAccountAdmin = false;

// Seuls finance et admin ont leur place ici. Un autre rôle est renvoyé vers
// sa vraie page d'accueil — même logique (inversée) que /planning et le
// dashboard React, qui renvoient déjà 'finance' vers /recouvrement.
function redirectAwayIfNotAllowed(accountRole,accountRoles){
  // Rôles multiples (09/2026) : il suffit d'avoir finance ou admin parmi ses rôles.
  const rs=Array.isArray(accountRoles)&&accountRoles.length?accountRoles:[accountRole];
  if(rs.includes('admin')||rs.includes('finance'))return false;
if(accountRole==='edito'||accountRole==='communication'){ window.location.href='/planning'; return true; }
window.location.href='/';
return true;
}
function activateSession(d){
isAccountAdmin = d.accountRole==='admin'||(d.accountRoles||[]).includes('admin');
commercialId=d.commercial_id;
commercialNom=d.nom||'';
localStorage.setItem('commercialId',commercialId);
localStorage.setItem('commercialNom',commercialNom);
document.getElementById('pin-screen').style.display='none';
document.getElementById('app').style.display='flex';
document.getElementById('role-badge').textContent = isAccountAdmin?'Admin':'Finance';
document.getElementById('role-badge').className = `role-badge ${isAccountAdmin?'admin':'finance'}`;
init();
}
// SSO : si un commercialId existe déjà (arrivée depuis le planning ou le
// dashboard, ou onglet précédent), on retente une session silencieuse via
// /api/auth/me plutôt que de redemander les identifiants.
async function tryAutoLogin(){
if(!commercialId)return false;
try{
const r=await fetch(`${API}/auth/me`,{headers:{'x-commercial-id':commercialId}});
if(r.status===401||r.status===403||r.status===404)throw new Error('session invalide');
if(!r.ok)throw new Error('serveur indisponible');
const d=await r.json();
if(redirectAwayIfNotAllowed(d.accountRole,d.accountRoles))return true;
activateSession(d);
return true;
}catch(e){
// (03/11/2026) Serveur en redémarrage (502) ou coupure réseau : on garde la session et on réessaie,
// au lieu de déconnecter la personne (cause des « je n'ai plus accès » après une mise à jour).
if(!e||e.message!=='session invalide'){ setTimeout(()=>location.reload(),8000); return true; }
// Compte supprimé/désactivé depuis, ou rôle non autorisé ici : on nettoie
// pour retomber proprement sur l'écran de connexion.
localStorage.removeItem('commercialId');
localStorage.removeItem('commercialNom');
commercialId=null;
commercialNom='';
return false;
}
}
async function commercialLoginSubmit(){
const email=document.getElementById('commercial-email').value.trim();
const password=document.getElementById('commercial-password').value;
const errEl=document.getElementById('commercial-login-error');
if(!email||!password){errEl.textContent='Email et mot de passe requis.';return;}
try{
const r=await fetch(`${API}/auth/commercial`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
const d=await r.json();
if(r.ok){
if(redirectAwayIfNotAllowed(d.accountRole,d.accountRoles))return;
activateSession(d);
}else{
errEl.textContent=d.error||'Email ou mot de passe incorrect.';
}
}catch{errEl.textContent='Erreur réseau.';}
}
function showForgotPassword(event){
if(event)event.preventDefault();
document.getElementById('pin-card-commercial').style.display='none';
document.getElementById('pin-card-forgot').style.display='';
document.getElementById('forgot-error').textContent='';
document.getElementById('forgot-success').style.display='none';
document.getElementById('forgot-email').value='';
document.getElementById('forgot-email').focus();
}
function hideForgotPassword(event){
if(event)event.preventDefault();
document.getElementById('pin-card-forgot').style.display='none';
document.getElementById('pin-card-commercial').style.display='';
}
async function forgotPasswordSubmit(){
const email=document.getElementById('forgot-email').value.trim();
const errEl=document.getElementById('forgot-error');
const okEl=document.getElementById('forgot-success');
errEl.textContent='';okEl.style.display='none';
if(!email){errEl.textContent='Email requis.';return;}
try{
await fetch(`${API}/auth/forgot-password`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});
okEl.textContent="Si ce compte existe, un email avec un lien de réinitialisation vient d'être envoyé.";
okEl.style.display='';
}catch{errEl.textContent='Erreur réseau.';}
}
function logout(){
localStorage.removeItem('commercialId');
localStorage.removeItem('commercialNom');
commercialId=null;
commercialNom='';
document.getElementById('app').style.display='none';
document.getElementById('pin-screen').style.display='flex';
document.getElementById('pin-card-commercial').style.display='';
document.getElementById('pin-card-forgot').style.display='none';
document.getElementById('pin-card-refused').style.display='none';
document.getElementById('commercial-email').value='';
document.getElementById('commercial-password').value='';
}

// ── THEME (même clé localStorage 'theme' que /planning et le dashboard) ─────
if(localStorage.getItem('theme')==='dark'){
document.documentElement.setAttribute('data-theme','dark');
}
function toggleTheme(){
const dark=document.documentElement.getAttribute('data-theme')==='dark';
if(dark){document.documentElement.removeAttribute('data-theme');document.getElementById('theme-btn').textContent='☀️';localStorage.setItem('theme','light');}
else{document.documentElement.setAttribute('data-theme','dark');document.getElementById('theme-btn').textContent='🌙';localStorage.setItem('theme','dark');}
}
if(localStorage.getItem('theme')==='dark'&&document.getElementById('theme-btn'))document.getElementById('theme-btn').textContent='🌙';

// ── HELPERS PARTAGÉS (mêmes qu'ailleurs dans l'app, copiés ici pour que cette
// page reste autonome sans dépendre du reste du planning) ─────────────────
function closeModal(event){if(event&&event.target!==document.getElementById('modal-overlay'))return;document.getElementById('modal-overlay').style.display='none';}
function showToast(msg,type='success'){const el=document.createElement('div');el.className=`toast ${type}`;el.innerHTML=`<span>${type==='success'?'✅':'⚠️'}</span><span>${msg}</span>`;document.body.appendChild(el);setTimeout(()=>el.remove(),4000);}
function formatDateFR(str){if(!str)return '—';const[y,m,d]=str.split('-');return `${d}/${m}/${y}`;}
// Centimes affichés et pris en compte (demande Lina 24/09/2026) — avant,
// maximumFractionDigits:0 arrondissait tout à l'euro près à l'affichage
// (les montants stockés/calculés, eux, gardaient déjà les centimes partout,
// aussi bien côté Pennylane que sur les échéances locales — seul l'AFFICHAGE
// les cachait).
function fmtCA(v){return new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:2}).format(v||0);}
// (01/12/2026) Indicateurs en montants complets, à l'euro près (plus de « 88,1 k € »).
function fmtCACompact(v){ v=v||0; return new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:0,maximumFractionDigits:0}).format(Math.round(v)); }
// Lecture explicite en UTC d'un timestamp SQLite ("YYYY-MM-DD HH:MM:SS", écrit
// par datetime('now'), donc sans indicateur de fuseau) : new Date(str) tout
// seul l'interprète comme une heure LOCALE, ce qui décale l'affichage de
// l'offset UTC (2h en été/CEST, 1h en hiver/CET) — bug corrigé le 09/2026,
// voir financeCommentsListHtml ci-dessous.
function parseSqliteUtc(str){ if(!str)return null; const d=new Date(String(str).replace(' ','T')+'Z'); return Number.isNaN(d.getTime())?null:d; }

// Statuts d'échéance personnalisables (Paramètres > Recouvrement) — chargés
// une fois au démarrage, indexés par id pour un accès O(1) depuis les
// colonnes Éch. 2/3/4 et les pastilles de statut ci-dessous.
let financeInstallmentStatuses=[];
let financeInstallmentStatusById={};

// ── Pastille de statut cliquable (remplace le <select> natif) ───────────────
// Un <select>/<option> natif ne peut pas afficher la couleur choisie dans
// Paramètres (la plupart des navigateurs ignorent tout style sur <option>),
// ce qui rendait la personnalisation invisible à l'usage. Ce petit composant
// maison affiche la couleur en permanence (pastille + libellé) et ouvre au
// clic une liste d'options elles-mêmes colorées — remplace le select partout
// où un statut d'échéance se choisit (fiche détail, ajout, ajout rapide).
let financeStatusPillCallbacks={};
let financeStatusPillSeq=0;
// "Sans statut" a été retiré des options proposées (09/2026, demande Lina) :
// une échéance a désormais toujours un vrai statut, "Douteux" par défaut
// (voir planning/backend/db.js et financeRoutes.js, defaultInstallmentStatusId)
// — ce composant ne propose donc plus jamais l'option vide.
function financeStatusPillContentHtml(id,statusId){
const cur=statusId!=null?financeInstallmentStatusById[statusId]:null;
const opts=financeInstallmentStatuses.map(s=>`<button type="button" class="finance-status-picker-opt" onclick="selectFinanceStatusPill('${id}',${s.id})"><span class="finance-status-pill-dot" style="background:${s.color}"></span>${s.label}</button>`).join('');
return `<button type="button" class="finance-status-pill" onclick="toggleFinanceStatusPicker('${id}',event)">
<span class="finance-status-pill-dot" style="background:${cur?cur.color:'var(--text-muted)'}"></span>${cur?cur.label:'—'}<span class="finance-status-pill-caret">▾</span>
</button>
<div class="finance-status-picker" style="display:none">${opts}</div>`;
}
// onSelect(statusId) est appelé après la mise à jour visuelle de la pastille —
// à l'appelant de décider quoi en faire (PATCH immédiat sur une échéance
// existante, ou simple mémorisation pour un formulaire d'ajout pas encore
// soumis).
function financeStatusPillHtml(statusId,onSelect){
const id='fsp'+(++financeStatusPillSeq);
financeStatusPillCallbacks[id]=onSelect;
return `<div class="finance-status-pill-wrap" id="${id}">${financeStatusPillContentHtml(id,statusId)}</div>`;
}
function toggleFinanceStatusPicker(id,event){
event.stopPropagation();
const wrap=document.getElementById(id);
if(!wrap)return;
const picker=wrap.querySelector('.finance-status-picker');
const willOpen=picker.style.display==='none';
closeFinanceStatusPickers();
if(willOpen)picker.style.display='';
}
function closeFinanceStatusPickers(){
document.querySelectorAll('.finance-status-picker').forEach(p=>p.style.display='none');
}
function selectFinanceStatusPill(id,statusId){
const wrap=document.getElementById(id);
if(!wrap)return;
wrap.innerHTML=financeStatusPillContentHtml(id,statusId);
closeFinanceStatusPickers();
const cb=financeStatusPillCallbacks[id];
if(cb)cb(statusId);
}
// Ferme picker de statut ET popover d'ajout rapide (cf. plus bas) au clic en
// dehors, ou à l'échap — deux popovers indépendants mais même réflexe de
// fermeture, donc un seul jeu d'écouteurs globaux pour les deux.
document.addEventListener('click',(e)=>{
if(!e.target.closest('.finance-status-pill-wrap'))closeFinanceStatusPickers();
if(!e.target.closest('#finance-quickadd-popover')&&!e.target.closest('.finance-installment-add-btn'))closeFinanceInstallmentQuickAdd();
});
document.addEventListener('keydown',(e)=>{
if(e.key==='Escape'){closeFinanceStatusPickers();closeFinanceInstallmentQuickAdd();}
});

async function init(){
meta=await fetch(`${API}/meta`).then(r=>r.json());
financeInstallmentStatuses=await fetch(`${API}/finance/installment-statuses`,{headers:financeHeaders()}).then(r=>r.json()).catch(()=>[]);
financeInstallmentStatusById=Object.fromEntries(financeInstallmentStatuses.map(s=>[s.id,s]));
await loadFinance();
financeOuvrirFicheDepuisLien();
}
// Lien « ?facture=F7301 » (mails recouvrement, 01/12/2026) : ouvre la fiche de la facture.
// L'adresse est gardée pendant la connexion (même page), puis nettoyée.
function financeOuvrirFicheDepuisLien(){
  let num=null; try{ num=new URLSearchParams(location.search).get('facture'); }catch(e){ return; }
  if(!num)return;
  const n=String(num).trim().toUpperCase();
  const inv=financeInvoicesCache.find((i)=>String(i.invoiceNumber||'').toUpperCase()===n);
  try{ const u=new URL(location.href); u.searchParams.delete('facture'); history.replaceState(null,'',u.pathname+(u.search||'')+u.hash); }catch(e){}
  if(inv)openFinanceInvoiceDetail(inv.id);
  else alert(`Facture ${n} introuvable dans le recouvrement (soldée, ou hors du périmètre suivi).`);
}

// ── RECOUVREMENT (Pennylane) ─────────────────────────────────────────────────
// Pennylane reste la source de vérité facturation (l'app n'y écrit jamais) ;
// cette vue ajoute le suivi de recouvrement par-dessus (statut, historique de
// relances, KPI, commentaires, échéances personnalisées) — remplace l'Excel +
// Trello utilisés jusque-là.
// "En cours" est affiché "Relancé" depuis 09/2026 (demande Lina — ce mot
// parle plus à l'équipe compta) : c'est un renommage d'AFFICHAGE pur, la clé
// technique en_cours ne change pas (base de données, API, filtres, mail
// quotidien) — voir planning/backend/db.js, FINANCE_INTERNAL_STATUSES.
// (25/11/2026) « À venir » (échéance après la quinzaine, calculé) et « Pas de date de tournage ».
const FINANCE_STATUS_LABEL={a_relancer:'À relancer',a_venir:'À venir',en_cours:'Relancé',douteux:'Douteux',litige:'Litige',report_projet:'Report projet',pas_de_date_tournage:'Pas de date de tournage',promesse_paiement:'Promesse de paiement',solde:'Soldée'};
const FINANCE_STATUS_COLOR={a_relancer:'var(--gold)',a_venir:'#64748b',en_cours:'var(--accent)',douteux:'#f97316',litige:'#dc2626',report_projet:'#8b5cf6',pas_de_date_tournage:'#a855f7',promesse_paiement:'#0d9488',solde:'var(--green)'};
const FINANCE_CANAL_LABEL={email:'📧 Email',telephone:'📞 Téléphone',courrier:'✉️ Courrier',sms:'💬 SMS',autre:'Autre'};
let financeInvoicesCache=[];
let financeSelectedInvoiceId=null; // facture ouverte dans le modal de détail
let financeCommentsCache=[]; // commentaires de la facture ouverte dans le modal (pour l'édition inline, cf. financeCommentsListHtml)
let financeNewInstallmentStatusId=null; // statut choisi dans le formulaire "nouvelle échéance" de la fiche
// Filtre actif de la barre d'onglets (façon Pennylane : Toutes/À venir/En
// retard/Encaissée/…) — remplace l'ancien select de statut + case "en retard
// uniquement" par des chips cliquables avec compteur en direct. Multi-sélection :
// plusieurs chips peuvent être actifs à la fois (ex. "À venir" + "En retard"),
// une facture matche dès qu'elle correspond à AU MOINS un des chips actifs.
// "Toutes" est exclusif — le sélectionner désactive tout le reste, et
// désélectionner le dernier chip actif retombe automatiquement sur "Toutes"
// plutôt que de laisser le tableau vide sans filtre visible.
let financeActiveFilters=new Set(['all']); // (07/12/2026) une seule « Étape » à la fois (rangée 1)
// (07/12/2026) Rangée 2 : « Situation » (une à la fois) + GCL / Alexis (cumulables). Combinées avec l'Étape (ET).
let financeSituation='toutes'; let financeGrpGcl=false; let financeGrpAlexis=false;
// Tri du tableau (colonne cliquée + sens) — les en-têtes du tableau n'étaient
// pas triables ici alors que d'autres tableaux de l'app le sont déjà
// (.sortable-th), gênant sur un métier de relance où trier par échéance ou
// montant restant dû est souvent le premier réflexe (relevé dans l'audit UX).
let financeSortKey=null; // 'deadline' | 'retard' | 'montant' | 'priority' | null
let financeSortDir=1; // 1 = croissant, -1 = décroissant
// Direction par défaut au premier clic sur une colonne — pour "priorité", ça
// n'aurait aucun sens de démarrer croissant (le pire cas tout en bas) : on
// veut le plus urgent en premier, donc décroissant par défaut sur ce tri-là.
const FINANCE_SORT_DEFAULT_DIR={priority:-1};
function setFinanceSort(key){
if(financeSortKey===key)financeSortDir=-financeSortDir;
else{financeSortKey=key;financeSortDir=FINANCE_SORT_DEFAULT_DIR[key]||1;}
renderFinanceInvoices();
}
// (07/12/2026) Ordre par défaut de la liste (quand aucune colonne n'est triée) :
// 1. échéance aujourd'hui ; 2. en retard, du plus récent au plus ancien (1 jour, 2 jours…) ;
// 3. échéances à venir, de la plus proche à la plus lointaine ; 4. sans échéance ouverte.
// La date retenue est celle de la 1re échéance non réglée (acompte, échéance ajoutée,
// prélèvement GCL), comme pour le retard et la quinzaine.
// (10/12/2026, Marion) Projection « Calculer au [date] » pour la direction : les étapes sont recalculées comme si on
// était ce jour-là (relances et promesses arrivées au bout de leur durée, retards, quinzaine), avec les données
// d'aujourd'hui. Rien n'est enregistré. null = aujourd'hui.
let financeDateCalcul=null;
function financeMaintenant(){ return financeDateCalcul?new Date(financeDateCalcul+'T10:00:00'):new Date(); }
function setFinanceDateCalcul(v){
  const auj=financeIsoJour(new Date());
  financeDateCalcul=v&&v!==auj?v:null; financeQuinzaineCache=null;
  const inp=document.getElementById('finance-date-calcul'); if(inp&&!financeDateCalcul)inp.value='';
  const r=document.getElementById('finance-date-calcul-reset'); if(r)r.style.display=financeDateCalcul?'':'none';
  const b=document.getElementById('finance-projection-bandeau');
  if(b){ b.style.display=financeDateCalcul?'':'none'; if(financeDateCalcul)b.textContent=`Projection au ${formatDateFR(financeDateCalcul)} : étapes calculées comme si on était ce jour-là, en supposant qu’aucun paiement ni relance n’arrive d’ici là (quinzaine du ${formatDateFR(financeQuinzaine().debut).slice(0,5)} au ${formatDateFR(financeQuinzaine().fin).slice(0,5)}). Rien n’est enregistré.`; }
  financeAppliquerRestesReels();financeAppliquerGcl();financeAppliquerPaiementsEcheances();financeAppliquerRetardAcomptes();financeAppliquerStatutRelance();financeAppliquerStatutAVenir();
  renderFinanceTabs(); renderFinanceInvoices(); renderFinanceKpis(computeFinanceKpisFromCache());
}
function financeDateEcheanceRef(inv){
  const e=financeEcheancesToutes(inv).find((x)=>!x.regle&&x.date); if(e)return e.date;
  return inv.deadline?String(inv.deadline).slice(0,10):null;
}
function financeTriParEcheance(list){
  const auj=financeIsoJour(financeMaintenant());
  const cle=(inv)=>{ const j=inv.daysLate; const d=financeDateEcheanceRef(inv);
    if(j!=null&&j>0)return [1,j,''];
    if(d===auj||j===0)return [0,0,''];
    if(d)return [2,0,d];
    return [3,0,''];
  };
  return list.map((inv)=>({inv,k:cle(inv)})).sort((a,b)=>a.k[0]-b.k[0]||a.k[1]-b.k[1]||a.k[2].localeCompare(b.k[2])||((Number(b.inv.remainingAmountTtc)||0)-(Number(a.inv.remainingAmountTtc)||0))).map((x)=>x.inv);
}
function financeSortArrow(key){
if(financeSortKey!==key)return '';
return `<span class="sort-arrow">${financeSortDir===1?'▲':'▼'}</span>`;
}

// Filtre de période : calendrier personnalisable (Du/Au), sur la date
// d'ÉCHÉANCE de la facture — remplace l'ancien système à granularités fixes
// (Semaine/Mois/Année) par une plage de dates libre. Aucune borne posée (par
// défaut) ne restreint rien : ce filtre est purement un affichage par-dessus
// les données déjà synchronisées, il ne touche jamais à la synchro elle-même
// (on a explicitement retiré tout filtre de date de syncFinance() pour éviter
// que des factures sortent du champ suivi et se figent). Les KPI (cf.
// computeFinanceKpisFromCache) et la barre d'onglets suivent la même plage.
let financePeriodFrom=null; // 'YYYY-MM-DD' ou null
let financePeriodTo=null; // 'YYYY-MM-DD' ou null
// Factorisé pour être réutilisable avec des bornes EXPLICITES (pas seulement
// les globales financePeriodFrom/To) — sert au calcul de la période N-1 pour
// la comparaison affichée sur les KPI (cf. financePreviousPeriodBounds).
// (08/12/2026, demande Marion) Une période = les factures en retard toujours dues, quelle que soit leur
// ancienneté, + les échéances de la période : même périmètre que l'objectif de la quinzaine du mail
// récap (« factures en retard + échéances du … au … »). Une facture soldée ou à échéance antérieure
// mais pas encore en retard reste hors période.
function financeToujoursDue(inv){
const r=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
return r>0&&inv.internalStatus!=='solde'&&(!inv.status||!FINANCE_HORS_RECOUVREMENT.includes(inv.status));
}
function invoiceInRange(inv,from,to){
if(!from&&!to)return true;
if(!inv.deadline)return false; // pas d'échéance (ex. brouillon) : hors période dès qu'une borne est posée
if(to&&inv.deadline>to)return false;
if(from&&inv.deadline<from){
  const auj=financeMaintenant(); const today=`${auj.getFullYear()}-${String(auj.getMonth()+1).padStart(2,'0')}-${String(auj.getDate()).padStart(2,'0')}`;
  return inv.deadline<today&&financeToujoursDue(inv); // retard antérieur à la période, toujours dû
}
return true;
}
function financeDateDansPeriode(d){ return !!d&&(!financePeriodFrom||d>=financePeriodFrom)&&(!financePeriodTo||d<=financePeriodTo); }
function financeMatchesPeriod(inv){ return invoiceInRange(inv,financePeriodFrom,financePeriodTo); }
// (09/12/2026) Pour « Soldées » seulement : une facture entre aussi dans la période quand un de ses acomptes réglés y
// tombe (pas seulement l'échéance de la facture). Les autres filtres et compteurs ne changent pas.
function financeSoldeeHorsPeriodeFacture(inv){ return (financePeriodFrom||financePeriodTo)&&financeMatchesFilterKey(inv,'soldees'); }
// Bornes de la période "précédente" (même durée, juste avant) — sert à
// afficher un delta sur les 2 principales cartes KPI, comme le fait
// Kollekt/LeanPay ("DSO 47j ↑1,8% vs période précédente"). Sans borne Du/Au
// posée, on compare les 30 derniers jours aux 30 précédents par défaut.
function financePreviousPeriodBounds(){
if(financePeriodFrom||financePeriodTo){
if(!financePeriodFrom)return null; // "Au" seul, sans point de départ : durée non définie, pas de comparaison
const from=new Date(`${financePeriodFrom}T00:00:00`);
const to=financePeriodTo?new Date(`${financePeriodTo}T00:00:00`):new Date();
const lengthMs=to-from;
if(lengthMs<0)return null;
const prevTo=new Date(from.getTime()-86400000);
const prevFrom=new Date(prevTo.getTime()-lengthMs);
return {from:prevFrom.toISOString().slice(0,10),to:prevTo.toISOString().slice(0,10)};
}
const today=new Date();
today.setHours(0,0,0,0);
const to=new Date(today.getTime()-86400000);
const from=new Date(today.getTime()-30*86400000);
return {from:from.toISOString().slice(0,10),to:to.toISOString().slice(0,10)};
}
function setFinancePeriodFrom(v){ financePeriodFrom=v||null; onFinancePeriodChange(); }
function setFinancePeriodTo(v){ financePeriodTo=v||null; onFinancePeriodChange(); }
function resetFinancePeriod(){
financePeriodFrom=null;
financePeriodTo=null;
const f=document.getElementById('finance-period-from'), t=document.getElementById('finance-period-to');
if(f)f.value='';
if(t)t.value='';
onFinancePeriodChange();
}
function onFinancePeriodChange(){
const resetBtn=document.getElementById('finance-period-reset');
if(resetBtn)resetBtn.style.display=(financePeriodFrom||financePeriodTo)?'':'none';
renderFinanceTabs();
renderFinanceInvoices();
renderFinanceKpis(computeFinanceKpisFromCache());
}
function financeHeaders(json){ const h={'x-commercial-id':commercialId}; if(json)h['Content-Type']='application/json'; return h; }
// (09/12/2026) Mail recouvrement de test : aperçu dans un nouvel onglet, ou envoi aux destinataires du test.
async function financeMailTest(sel){
const [type,env,dern]=String(sel.value||'').split('|'); sel.value=''; if(!type)return;
const envoyer=env==='1', dernier=dern==='1'; // (09/12/2026) dernier = mail réellement envoyé (chiffres de ce jour-là)
const fen=envoyer?null:window.open('','_blank');
try{
const r=await fetch(`${API}/finance/recouvrement/mail-v2?type=${encodeURIComponent(type)}${envoyer?'&envoyer=1':''}${dernier?'&dernier=1':''}`,{headers:financeHeaders()});
const t=await r.text(); if(!r.ok)throw new Error(t||'Erreur');
if(envoyer){ const d=JSON.parse(t); showToast(`Mail ${d.jour?`du ${String(d.jour).slice(8,10)}/${String(d.jour).slice(5,7)} `:''}envoyé à ${(d.envoyeA||[]).join(', ')}`); }
else if(fen){ fen.location=URL.createObjectURL(new Blob([t],{type:'text/html'})); }
}catch(e){ if(fen)fen.close(); showToast(e.message||'Erreur','error'); }
}
async function loadFinance(){ await refreshFinanceInvoices(); loadFinanceAVerifier(); loadFinanceObjectifs(); }
// (09/12/2026, Marion) Carte « Objectif quinzaine » : mêmes chiffres que le mail du lundi (objectif figé le
// lundi 9 h 05 + ajouts, rentré, sorti), calculés par le serveur. Ne suit pas les filtres de l'écran.
let financeObjectifs=null;
async function loadFinanceObjectifs(){
  try{ const r=await fetch(`${API}/finance/recouvrement/objectifs`,{headers:financeHeaders()}); if(!r.ok)return;
    financeObjectifs=await r.json(); renderFinanceKpis(computeFinanceKpisFromCache()); }catch(e){}
}
// (09/12/2026, Marion) Légendes au survol : la différence entre les deux cartes doit sauter aux yeux.
const FINANCE_LEGENDE_ENCOURS=[
  'Encours total : combien nous doit-on en tout, aujourd’hui ?',
  '• Tout le reste dû de chaque facture, acomptes à venir compris (une facture de 30 000 € en 3 acomptes compte pour 30 000 €).',
  '• Factures en retard (quelle que soit leur ancienneté) + factures à échéance entre les dates Du / Au choisies en haut.',
  '• Mis à jour en continu : une facture payée en sort aussitôt.',
  '• Suit l’onglet, la recherche et les filtres de l’écran.',
  '• Hors litiges, douteux et reports projet (montants sous le total). Les factures « Pas de date de tournage » sont comprises.',
  'À ne pas confondre avec l’Objectif quinzaine, qui ne compte que ce qui doit rentrer d’ici la fin de la quinzaine.'].join('\n');
function financeObjectifCarteHtml(){
  const o=financeObjectifs, q=o&&o.quinzaine, s=o&&o.semaine, jj=(d)=>formatDateFR(d).slice(0,5);
  const per=o&&o.periodeQuinzaine?`du ${jj(o.periodeQuinzaine.debut)} au ${jj(o.periodeQuinzaine.fin)}`:'';
  const eyebrow=(t)=>`<div class="kpi-eyebrow" title="${financeEscHtml(t)}"><span class="dot" style="background:#7c3aed"></span>Objectif quinzaine ⓘ</div>`;
  if(!o)return `<div class="kpi-card">${eyebrow('Chargement…')}<div class="kpi-val" style="color:var(--text-muted)">…</div><div class="kpi-lbl">Chargement</div></div>`;
  if(!q)return `<div class="kpi-card">${eyebrow('Objectif quinzaine : combien doit-on encaisser d’ici la fin de la quinzaine ? Retards + échéances de la quinzaine, figé chaque lundi à 9 h 05 en même temps que le mail du lundi.')}<div class="kpi-val" style="color:var(--text-muted)">—</div><div class="kpi-lbl">${per?per+' · ':''}fixé lundi à 9 h 05</div></div>`;
  const pct=q.montant>0?Math.min(100,Math.round(q.rentre/q.montant*100)):0;
  const t=[`Objectif quinzaine : combien doit-on encaisser d’ici le ${jj(q.fin)} ?`,
    `• Seulement la part due au plus tard le ${jj(q.fin)} : retards + échéances du ${jj(q.debut)} au ${jj(q.fin)} (une facture de 30 000 € en 3 acomptes, dont un seul tombe dans la quinzaine, compte pour 10 000 €).`,
    `• Toujours la quinzaine du ${jj(q.debut)} au ${jj(q.fin)}, quels que soient les dates Du / Au, l’onglet et les filtres de l’écran.`,
    `• Figé le ${jj(q.figeLe)} à ${fmtCA(q.montantInitial)} (même chiffre que le mail du lundi ; c’est lui qu’on compare au fichier de la compta). Il ne baisse pas quand on est payé : ce qui est encaissé s’affiche dans « Rentré ». Il augmente seulement si une nouvelle échéance de la quinzaine apparaît`+(q.ajoute>0.5?` (+ ${fmtCA(q.ajoute)} ajoutés depuis, ${q.nbAjouts} facture${q.nbAjouts>1?'s':''})`:'')+'.',
    q.partiel?'• Figé en cours de quinzaine (pas le lundi) : les paiements reçus avant ce jour ne sont pas comptés.':'',
    '• Hors litiges, douteux, reports projet, « Pas de date de tournage », et promesses de paiement datées après la fin de la quinzaine.',
    `Rentré : ${fmtCA(q.rentre)} (${pct} %) · sorti sans paiement : ${fmtCA(q.sorti)} · reste à faire rentrer : ${fmtCA(q.reste)}.`,
    s?`Semaine du ${jj(s.debut)} au ${jj(s.fin)} : ${fmtCA(s.rentre)} rentrés sur ${fmtCA(s.montant)} (${s.montant>0?Math.round(s.rentre/s.montant*100):0} %).`:'',
    'À ne pas confondre avec l’Encours total, qui compte tout le reste dû des factures, même les acomptes à venir, et suit les filtres.',
    'Cliquer pour voir les factures de l’objectif.'].filter(Boolean).join('\n');
  return `<div class="kpi-card" style="cursor:pointer" onclick="financeAfficherObjectif()" title="${financeEscHtml(t)}">${eyebrow(t)}<div class="kpi-val" title="${fmtCA(q.montant)}">${fmtCACompact(q.montant)}</div><div class="kpi-lbl">Du ${jj(q.debut)} au ${jj(q.fin)} · fixé à ${fmtCACompact(q.montantInitial)} le ${jj(q.figeLe)}</div><div style="height:6px;border-radius:3px;background:var(--surface2);overflow:hidden;margin-top:8px"><div style="width:${pct}%;height:100%;background:#16a34a"></div></div><div class="kpi-lbl" style="margin-top:6px"><strong style="color:#15803d">Rentré ${fmtCACompact(q.rentre)} · ${pct} %</strong> · reste ${fmtCACompact(q.reste)}</div></div>`;
}
function financeAfficherObjectif(){
  const q=financeObjectifs&&financeObjectifs.quinzaine; if(!q)return; const jj=(d)=>formatDateFR(d).slice(0,5);
  const lignes=[...q.factures].map((f)=>({...f,reste:Math.max(0,f.objectif-f.rentre-f.sorti)})).sort((a,b)=>b.reste-a.reste||b.objectif-a.objectif);
  const etat=(f)=>f.sorti>0.5?`Sorti : ${financeEscHtml(f.motif||'')}`:f.reste<=0.5?`Rentré${f.payeLe?' le '+jj(f.payeLe):''}`:f.rentre>0.5?`Rentré en partie${f.payeLe?' le '+jj(f.payeLe):''}`:'À faire rentrer';
  document.getElementById('modal-title').textContent=`Objectif de la quinzaine · du ${jj(q.debut)} au ${jj(q.fin)}`;
  document.getElementById('modal-body').innerHTML=`<p style="margin:0 0 12px;font-size:13px;color:var(--text-dim)">Fixé à <strong>${fmtCA(q.montantInitial)}</strong> le ${jj(q.figeLe)}${q.ajoute>0.5?` + ${fmtCA(q.ajoute)} ajoutés`:''} = <strong>${fmtCA(q.montant)}</strong> · rentré ${fmtCA(q.rentre)} · sorti ${fmtCA(q.sorti)} · reste ${fmtCA(q.reste)}</p>
<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="text-align:left;color:var(--text-dim);font-size:11px;text-transform:uppercase;letter-spacing:.4px"><th style="padding:6px">Facture</th><th style="padding:6px">Client</th><th style="padding:6px;text-align:right">Objectif</th><th style="padding:6px;text-align:right">Rentré</th><th style="padding:6px;text-align:right">Reste</th><th style="padding:6px">État</th></tr></thead><tbody>
${lignes.map((f)=>{ const inv=financeInvoicesCache.find((i)=>String(i.invoiceNumber||'')===String(f.numero));
  return `<tr style="border-top:1px solid var(--border-soft)"><td style="padding:6px">${inv?`<button type="button" class="finance-invoice-link" onclick="closeModal();openFinanceInvoiceDetail('${financeEscHtml(inv.id)}')">${financeEscHtml(f.numero)}</button>`:financeEscHtml(f.numero)}${f.ajoute>0.5?' <span style="font-size:10px;color:var(--text-muted)">ajoutée</span>':''}</td><td style="padding:6px">${financeEscHtml(f.client)}</td><td style="padding:6px;text-align:right">${fmtCA(f.objectif)}</td><td style="padding:6px;text-align:right;color:#15803d">${f.rentre>0.5?fmtCA(f.rentre):'—'}</td><td style="padding:6px;text-align:right;font-weight:700">${f.reste>0.5?fmtCA(f.reste):'—'}</td><td style="padding:6px;color:var(--text-dim)">${etat(f)}</td></tr>`; }).join('')}
</tbody></table></div>`;
  document.getElementById('modal-footer').innerHTML='';
  document.getElementById('modal-overlay').style.display='flex';
}
// « À vérifier » (14/10/2026) : constats calculés côté serveur (lecture seule).
// L'onglet et le bloc « À vérifier » ont été retirés le 25/11/2026 (jugés inutiles
// par la compta) ; ces données servent encore en interne (preuve « Soldée selon
// Trello », paiement partiel affiché sur la fiche).
let financeAVerifier=new Map();
// Factures SCP retirées du dashboard ET des calculs (15/10/2026, demande Lina) :
// client « Groupe SCP » + factures des cartes Trello de la liste « Projets SCP »
// (numéros renvoyés par /finance/a-verifier).
let financeScpNumeros=new Set();
let financeFatima=new Map(); // commentaires Trello de Fatima Louzi par facture (05/11/2026)
let financeVirementsEch=new Map(); // (07/12/2026) « virement reçu » sur facture en plusieurs échéances
let financePromesses=new Map(); // (07/12/2026) dernière promesse de paiement / avis de virement par facture (tous les commentaires Trello)
let financeGclAnnule=new Set(); // (07/12/2026) « GCL annulé » dans Trello : la facture sort du filtre GCL
let financePaiementsEch=new Map(); // (01/12/2026) échéances réglées notées dans Trello, par facture
let financeAnnulCom=new Map(); // (09/12/2026) facture annulée / refaite d'après un commentaire Trello : {date, texte, a}
let financeSoldesCom=new Map(); // (09/12/2026) dates des paiements notés en commentaire (« soldée le », « virement reçu »)
let financeGcl=new Map(); // (25/11/2026) factures des cartes Trello « GCL » : {dates, montants, le, texte, facturesCarte}
let financeLiensTrello=new Map(); // lien de la carte Trello de chaque facture (05/11/2026)
let financeListesTrello=new Map(); // colonne Trello de la carte de chaque facture (05/11/2026)
function financeEstScp(inv){
if(!inv)return false;
if(/groupe\s*scp/i.test(inv.customerName||inv.customer_name||''))return true;
return financeScpNumeros.has(String(inv.invoiceNumber||inv.invoice_number||''));
}
let financeTrelloInfo=null;
let financeDecisionsTrello=new Map();
let financeEtiquettes=new Map(); // (04/11/2026) étiquettes Trello « recouvrement » de chaque facture // statut + reste dû décidés d'après Trello (serveur, Trello prioritaire)
async function loadFinanceAVerifier(){
try{
const r=await fetch(`${API}/finance/a-verifier`,{headers:financeHeaders()});
if(!r.ok)return;
const d=await r.json();
financeTrelloInfo={genereLe:d.genereLe||null,pj:d.piecesJointes||null,etat:null};
fetch(`${API}/finance/trello/etat`,{headers:financeHeaders()}).then(x=>x.ok?x.json():null).then(e=>{ if(financeTrelloInfo)financeTrelloInfo.etat=e; renderFinanceSyncOverview(); }).catch(()=>{});
const m=new Map();
for(const it of (d.items||[])){ if(it.id==null)continue; const k=String(it.id); if(!m.has(k))m.set(k,[]); m.get(k).push(it); }
financeAVerifier=m;
financeDecisionsTrello=new Map((d.decisions||[]).map((x)=>[String(x.id),x]));
financeEtiquettes=new Map((d.etiquettes||[]).map((x)=>[String(x.id),x.e||[]]));
financeFatima=new Map((d.fatima||[]).map((x)=>[String(x.id),x.c||[]]));
financeGcl=new Map((d.gcl||[]).filter((x)=>!x.annule).map((x)=>[String(x.id),x])); financeGclAnnule=new Set((d.gcl||[]).filter((x)=>x.annule).map((x)=>String(x.id))); financePromesses=new Map((d.promesses||[]).map((x)=>[String(x.id),x])); financeVirementsEch=new Map((d.virementsEch||[]).map((x)=>[String(x.id),x.v||[]])); // (25/11/2026) cartes « GCL » + dates de prélèvement
financePaiementsEch=new Map((d.paiementsEch||[]).map((x)=>[String(x.id),x.p||[]])); financeAnnulCom=new Map((d.annulationsComms||[]).map((x)=>[String(x.id),x])); financeSoldesCom=new Map((d.soldesComms||[]).map((x)=>[String(x.id),x.d||[]])); // (01/12/2026) « n/m le JJ/MM/AAAA » notés par la compta
financeLiensTrello=new Map((d.liens||[]).map((x)=>[String(x.id),x.u]));
financeListesTrello=new Map((d.listes||[]).map((x)=>[String(x.id),x.l]));
financePartielsTrello=new Map((d.partiels||[]).map((p)=>[String(p.id),p]));
financeAvoirsParFacture=new Map();financeAvoirsParAvoir=new Map();
for(const a of (d.avoirs||[])){const kf=String(a.factureId),ka=String(a.avoirId);if(!financeAvoirsParFacture.has(kf))financeAvoirsParFacture.set(kf,[]);financeAvoirsParFacture.get(kf).push(a);if(!financeAvoirsParAvoir.has(ka))financeAvoirsParAvoir.set(ka,[]);financeAvoirsParAvoir.get(ka).push(a);}
if(Array.isArray(d.scp)){
financeScpNumeros=new Set(d.scp.map(String));
const avant=financeInvoicesCache.length;
financeInvoicesCache=financeInvoicesCache.filter((inv)=>!financeEstScp(inv));
if(financeInvoicesCache.length!==avant){ renderFinanceInvoices(); renderFinanceKpis(computeFinanceKpisFromCache()); }
}
financeAppliquerRestesReels();financeAppliquerGcl();financeAppliquerPaiementsEcheances();financeAppliquerRetardAcomptes();financeAppliquerStatutRelance();financeAppliquerStatutAVenir();
renderFinanceTabs(); renderFinanceInvoices(); renderFinanceKpis(computeFinanceKpisFromCache());
}catch(e){ /* Trello indisponible : l'onglet reste vide */ }
}

// ── RESTE DÛ RÉEL (20/10/2026, demande Lina : « tout doit être carré ») ─────────
// Pennylane ne déduit un avoir du reste dû qu'une fois l'avoir rapproché. Tant que
// ce n'est pas fait, le dashboard calcule lui-même le reste dû réel :
//   reste réel = reste Pennylane − avoirs liés pas encore déduits par Pennylane.
// Un avoir est « pas encore déduit » quand le reste Pennylane dépasse montant − avoirs.
//  • reste réel ≈ 0 € → la facture est soldée dans le dashboard (affichage seulement,
//    rien n'est écrit en base), avec la mention « avoir à rapprocher dans Pennylane » ;
//  • reste réel < 0 € → trop réglé : à vérifier (paiement ou avoir en trop) ;
//  • reste réel > 0 € → c'est ce montant qui compte dans l'encours et le retard.
// Et l'inverse : une facture marquée Soldée qui garde un reste dû n'est pas soldée —
// elle reste comptée dans l'encours, avec la mention, tant que le reste n'est pas à 0 €.
const FINANCE_STATUTS_SOLDABLES_AUTO=['','a_relancer','en_cours'];
function financeArrondi(v){ return Math.round((Number(v)||0)*100)/100; }
function financeAppliquerRestesReels(){
  financeInvoicesCache=financeInvoicesCache.filter((i)=>i.invoiceNumber!=='F5885'); // avoir de 2022 : exclu du dashboard (Lina)
  // (03/11/2026, Lina) un écart avec Pennylane seul n'est plus « À vérifier » : simple note sur la fiche (Trello prime).
  const ajout=(inv,raison)=>{ inv._notesCalcul=inv._notesCalcul||[]; if(!inv._notesCalcul.includes(raison))inv._notesCalcul.push(raison); };
  for(const [k,l] of financeAVerifier){ const r=l.filter(x=>!x.calcul); if(r.length)financeAVerifier.set(k,r); else financeAVerifier.delete(k); }
  for(const inv of financeInvoicesCache){
    if(inv._restePennylane===undefined)inv._restePennylane=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
    if(inv._statutOrigine===undefined)inv._statutOrigine=inv.internalStatus||'';
    const pl=Number(inv._restePennylane)||0;
    if(inv._resteHtPennylane===undefined)inv._resteHtPennylane=inv.remainingAmountHt;
    inv.remainingAmountTtc=pl; inv.remainingAmountHt=inv._resteHtPennylane; inv.internalStatus=inv._statutOrigine||null; inv._resteReel=null; inv._notesCalcul=[]; if(inv._acomptesPennylane!==undefined)inv.echeancesPennylane=inv._acomptesPennylane;
    // (03/11/2026) une facture = un seul acompte « montant illisible » (ex. CRABINVEST F7457/F7458) : le montant est celui de la facture.
    { const ep=inv.echeancesPennylane; if(ep&&ep.acomptes&&ep.acomptes.length===1&&ep.acomptes[0].montant==null&&Number(inv.amountTtc)>0){ const t=Number(inv.amountTtc)||0, r0=Number(inv._restePennylane)||0; if(inv._acomptesPennylane===undefined)inv._acomptesPennylane=ep; inv.echeancesPennylane=Object.assign({},ep,{acomptes:[Object.assign({},ep.acomptes[0],{montant:t,regle:financeArrondi(t-r0),resteAPayer:r0,etat:r0<=1?'soldee':(t-r0>1?'partielle':(inv.status==='late'?'en_retard':'a_venir')),alerte:null})]}); } }
    const setReste=(v)=>{ inv.remainingAmountTtc=v; const a=Number(inv.amountTtc)||0, h=Number(inv.amountHt)||0; inv.remainingAmountHt=financeArrondi(v*(a?h/a:1/1.2)); };
    const ttc=Number(inv.amountTtc!=null?inv.amountTtc:inv.amount)||0;
    // Factures annulées / archivées : hors recouvrement, Pennylane y laisse parfois un reste.
    { const d0=financeDecisionsTrello.get(String(inv.id)); if(d0&&d0.statut==='solde'&&(ttc<=0||(inv.status&&FINANCE_HORS_RECOUVREMENT.includes(inv.status)))){ inv.internalStatus='solde'; inv._noteTrello=d0.note||''; if(pl>0.5)setReste(0); continue; } }
    if(ttc<=0||(inv.status&&FINANCE_HORS_RECOUVREMENT.includes(inv.status)))continue;
    const lies=(financeAvoirsParFacture.get(String(inv.id))||[]).filter(a=>a.type!=='annule_avoir');
    const totAv=financeArrondi(lies.reduce((s,a)=>s+(Number(a.montant)||0),0));
    const nums=lies.map(a=>a.avoirNumero).join(', ');
    // Trello prioritaire : statut et reste dû décidés côté serveur (étiquettes, « soldée », paiements, fractions).
    // (10/12/2026, point compta) « Pas de date de tournage » supprimé : ces factures reprennent le suivi normal (étapes, objectif).
    if(inv.internalStatus==='pas_de_date_tournage')inv.internalStatus='';
    const dec=financeDecisionsTrello.get(String(inv.id));
    inv._noteTrello=dec&&dec.note?dec.note:'';
    // (07/12/2026) étiquette « Pas de date de tournage » retirée : la facture reprend son état réel (report projet, ou suivi des échéances)
    if(dec&&dec.finPasDeDate&&inv.internalStatus==='pas_de_date_tournage'&&(!inv.statutManuelLe||String(inv.statutManuelLe)<String(dec.finPasDeDate)))inv.internalStatus=dec.statutCarte==='report_projet'?'report_projet':'';
    if(dec&&(dec.statut==='solde'||dec.statut==='report_projet'||dec.statut==='litige'||dec.resteReel!=null)){
      if(!inv.statutManuelLe&&(dec.statut==='solde'||dec.statut==='report_projet'||dec.statut==='litige'))inv.internalStatus=dec.statut; // statut choisi à la main : il prime sur Trello (05/11/2026)
      let rr=dec.statut==='solde'?(inv.statutManuelLe&&inv.internalStatus!=='solde'?pl:0):(dec.resteReel!=null?Number(dec.resteReel):pl);
      if(dec.statut!=='solde'&&totAv>0&&pl>ttc-totAv+1)rr=Math.min(rr,financeArrondi(pl-totAv));
      // (08/12/2026, F1111) virements notés un à un dans Trello : plus précis qu'une étiquette « règlement 70 % »
      // (calculée sur le total de la carte : 2 512,80 € au lieu de 2 376 €). Ils l'emportent.
      { const ppD=dec.statut!=='solde'?financePaiementPartiel(inv):null; if(ppD&&Math.abs(ppD.reste-rr)>0.5){ rr=ppD.reste; ajout(inv,`Reste dû : ${fmtCA(ppD.reste)} d'après les virements notés dans Trello (${fmtCA(ppD.regle)} payés sur ${fmtCA(ppD.ttc)})${Math.abs(pl-ppD.reste)>0.5?` ; Pennylane affiche ${fmtCA(pl)}`:''}.`); } }
      if(Math.abs(rr-pl)>0.5){ inv._resteReel={pennylane:pl,avoirs:totAv,reel:rr,nums,trello:true}; setReste(Math.max(0,rr)); }
      // (03/11/2026, Lina) part payée d'après Trello (« 1/2 payé »…) → affichée comme acompte de la facture.
      if(inv._acomptesPennylane===undefined)inv._acomptesPennylane=inv.echeancesPennylane||null;
      const payeTrello=financeArrondi(ttc-Math.max(0,rr));
      const acPl=((inv._acomptesPennylane&&inv._acomptesPennylane.acomptes)||[]);
      if(dec.statut!=='solde'&&payeTrello>0.5&&rr>0.5&&acPl.length&&/pay[ée]|r[èe]glement\s*\d/i.test(dec.note||'')){
        // Échéancier Pennylane existant : les échéances sont marquées réglées dans l'ordre, à hauteur de la part payée d'après Trello.
        let resteP=payeTrello;
        inv.echeancesPennylane=Object.assign({},inv._acomptesPennylane,{acomptes:acPl.map((a)=>{ const m=Number(a.montant)||0; if(resteP>0.5&&m>0){ const r=Math.min(m,resteP); resteP-=r; return Object.assign({},a,{etat:r>=m-0.5?'soldee':'partielle',regle:financeArrondi(r),resteAPayer:financeArrondi(m-r),trello:true}); } return a; })});
      }else if(dec.statut!=='solde'&&payeTrello>0.5&&rr>0.5&&/pay[ée]|r[èe]glement\s*\d/i.test(dec.note||'')){
        // (05/11/2026, Lina) fraction « a/b payé » : b échéances égales, les a premières réglées.
        // Pas de date inventée : seule la dernière porte l'échéance de la facture.
        const fr=String(dec.note||'').match(/(\d+)\s*\/\s*(\d+)\s*pay/i); const fa=fr?Number(fr[1]):0, fb=fr?Number(fr[2]):0;
        if(fb>1&&fb<=12&&fa>=1&&fa<fb&&Math.abs(payeTrello-ttc*fa/fb)<1){
          const part=financeArrondi(ttc/fb); const lignes=[];
          for(let n=1;n<=fb;n++){ const m=n===fb?financeArrondi(ttc-part*(fb-1)):part; const paye=n<=fa; lignes.push({type:n===fb?'solde':'acompte',rang:n,etat:paye?'soldee':(inv.status==='late'?'en_retard':'a_venir'),date:n===fb?(inv.deadline||null):null,montant:m,regle:paye?m:0,resteAPayer:paye?0:m,trello:true}); }
          inv.echeancesPennylane=Object.assign({},inv._acomptesPennylane||{},{acomptes:lignes});
        }else{
        inv.echeancesPennylane=Object.assign({},inv._acomptesPennylane||{},{acomptes:[
          {type:'acompte',rang:1,etat:'soldee',date:null,montant:payeTrello,regle:payeTrello,resteAPayer:0,trello:true},
          {type:'solde',rang:2,etat:inv.status==='late'?'en_retard':'a_venir',date:inv.deadline||null,montant:financeArrondi(rr),regle:0,resteAPayer:financeArrondi(rr),trello:true}]});
        }
      }
      continue;
    }
    if(totAv>0 && pl>ttc-totAv+1){
      const reel=financeArrondi(pl-totAv);
      inv._resteReel={pennylane:pl,avoirs:totAv,reel,nums};
      setReste(Math.max(0,reel));
      if(Math.abs(reel)<=1){
        if(FINANCE_STATUTS_SOLDABLES_AUTO.includes(inv._statutOrigine||''))inv.internalStatus='solde';
        ajout(inv,`Reste dû réel : 0 € — Pennylane affiche ${fmtCA(pl)} mais l'avoir ${nums} (${fmtCA(totAv)}) n'y est pas encore rapproché. Soldée dans le dashboard ; avoir à rapprocher dans Pennylane.`);
      }else if(reel<-1){
        ajout(inv,`Trop réglé de ${fmtCA(-reel)} : Pennylane affiche ${fmtCA(pl)} encore dû, mais l'avoir ${nums} (${fmtCA(totAv)}) dépasse ce reste — paiement ou avoir en trop, à vérifier dans Pennylane.`);
      }else{
        ajout(inv,`Reste dû réel : ${fmtCA(reel)} (Pennylane ${fmtCA(pl)} − avoir ${nums} ${fmtCA(totAv)} pas encore rapproché dans Pennylane).`);
      }
    }
    // (08/12/2026) Paiements partiels notés dans Trello (virements reçus pas encore rapprochés dans Pennylane) :
    // le restant dû affiché (liste, fiche, encours) est mis à jour, Pennylane reste noté sur la fiche.
    { const pp=financePaiementPartiel(inv); const cur=Number(inv.remainingAmountTtc)||0;
      if(pp&&pp.reste<cur-0.5){ inv._resteReel={pennylane:pl,avoirs:totAv,reel:pp.reste,nums,trello:true}; setReste(pp.reste);
        ajout(inv,`Reste dû : ${fmtCA(pp.reste)} d'après les virements notés dans Trello (${fmtCA(pp.regle)} payés sur ${fmtCA(pp.ttc)}) ; Pennylane affiche encore ${fmtCA(pl)} : paiements à rapprocher dans Pennylane.`); } }
    if((inv.internalStatus||'')==='solde' && (Number(inv.remainingAmountTtc)||0)>1){
      // Soldée d'après Trello (paiement / avoir / clôture notés sur la carte, plus récents
      // que Pennylane) : la mise à jour la plus récente l'emporte → reste dû réel 0 €, et
      // Pennylane est signalé comme pas encore rapproché. Sans preuve Trello : pas soldée.
      const preuveTrello=(financeAVerifier.get(String(inv.id))||[]).find(x=>!x.calcul&&/^Soldée selon Trello/.test(x.raison||''));
      if(preuveTrello){
        inv._resteReel={pennylane:Number(inv.remainingAmountTtc)||0,avoirs:totAv,reel:0,nums,trello:true};
        ajout(inv,`Reste dû réel : 0 € — soldée d'après Trello ; Pennylane affiche encore ${fmtCA(inv.remainingAmountTtc)} : paiement saisi mais pas rapproché (lettré) sur cette facture dans Pennylane.`);
        setReste(0);
        continue;
      }
      inv.internalStatus='a_relancer';
      ajout(inv,`Marquée Soldée mais il reste ${fmtCA(inv.remainingAmountTtc)} dû${totAv?` (avoir ${nums} de ${fmtCA(totAv)} déjà déduit par Pennylane)`:''} : comptée dans l'encours tant que le reste n'est pas à 0 €. Paiement à rapprocher dans Pennylane ou statut à corriger.`);
    }
  }
}
// Paiements partiels (15/10/2026, Lina : « impossible qu'il n'y ait que 2 partiellement réglées ») :
// Pennylane (reste < montant), acomptes en partie réglés, ou paiement partiel lu dans Trello
// (commentaires et pièces jointes, cf. trelloRecouvrement.js section G).
let financePartielsTrello=new Map();
// Avoirs reliés à leur facture (15/10/2026 : plus d'onglet Avoir, l'avoir se voit sur la facture).
let financeAvoirsParFacture=new Map(),financeAvoirsParAvoir=new Map();
function financeAvoirsHtml(inv){
if(!inv)return '';
const fr=(n)=>Number(n||0).toLocaleString('fr-FR',{minimumFractionDigits:0,maximumFractionDigits:2})+' €';
const dfr=(s)=>s?String(s).slice(8,10)+'/'+String(s).slice(5,7)+'/'+String(s).slice(0,4):'';
const lignes=[];
for(const a of financeAvoirsParFacture.get(String(inv.id))||[]){
lignes.push(a.type==='annule_avoir'?`Cette facture annule l'avoir ${a.avoirNumero} (${fr(a.montant)}).`:`Avoir ${a.avoirNumero} du ${dfr(a.date)} : ${fr(a.montant)} déduits.`);
}
for(const a of financeAvoirsParAvoir.get(String(inv.id))||[]){
lignes.push(a.type==='annule_avoir'?`Avoir annulé par la facture ${a.factureNumero} du ${dfr(a.date)}.`:`Avoir de la facture ${a.factureNumero} (${fr(a.montant)}).`);
}
if(!lignes.length)return '';
return '<div class="finance-detail-section" style="border-left:3px solid var(--accent);padding-left:10px"><div class="form-label">Avoir lié</div>'+lignes.map((l)=>'<div style="font-size:12px;margin:2px 0">'+l+'</div>').join('')+'</div>';
}
function financeEstPartielle(inv){
if(!inv||['cancelled','draft','credit_note','archived','paid'].includes(inv.status)||inv.internalStatus==='solde')return false;
const reste=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
const total=inv.amountTtc!=null?inv.amountTtc:(inv.amount||0);
if(reste>1&&total-reste>1)return true;
const ac=(inv.echeancesPennylane&&inv.echeancesPennylane.acomptes)||[];
if(ac.some((a)=>(a.regle||0)>0)&&ac.some((a)=>(a.resteAPayer||0)>0))return true;
return financePartielsTrello.has(String(inv.id));
}
function financeAVerifierHtml(inv){
const items=(financeAVerifier.get(String(inv&&inv.id))||[]).slice();
const partiel=financePartielsTrello.get(String(inv&&inv.id));
if(partiel)items.unshift({raison:`Paiement partiel selon Trello : ${(partiel.details||[]).join(', ')} (total ${Number(partiel.montant).toLocaleString('fr-FR')} €), pas encore rapproché dans Pennylane.`});
const invC=(inv&&inv._notesCalcul)?inv:(financeInvoicesCache.find((i)=>String(i.id)===String(inv&&inv.id))||inv||{});
const noteTrello=[invC._noteTrello||(inv&&inv._noteTrello)||'',...(invC._notesCalcul||[])].filter(Boolean).join(' · ');
const infoTrello=financeFatimaHtml(invC)+(noteTrello?'<div class="finance-detail-section" style="border-left:3px solid #94a3b8;padding-left:10px"><div class="form-label">D\'après Trello</div><div style="font-size:12px;margin:2px 0">'+financeNotesPilulesHtml(noteTrello,invC)+'</div></div>':'');
// (25/11/2026) Bloc « À vérifier » retiré (jugé inutile par la compta) : seul le paiement
// partiel lu dans Trello reste affiché, avec les autres informations Trello.
const partielHtml=partiel?'<div class="finance-detail-section" style="border-left:3px solid #94a3b8;padding-left:10px"><div class="form-label">Paiement partiel</div><div style="font-size:12px;margin:2px 0">'+financeEscHtml(items[0].raison)+'</div></div>':'';
return infoTrello+(financePaiementPartiel(invC)?'':partielHtml)+financeGclFicheHtml(invC); // (07/12/2026) déjà en tête du bloc Échéances
}
async function refreshFinanceInvoices(){
const [kpis,invoices]=await Promise.all([
fetch(`${API}/finance/kpis`,{headers:financeHeaders()}).then(r=>r.json()),
fetch(`${API}/finance/invoices`,{headers:financeHeaders()}).then(r=>r.json()),
]);
financeInvoicesCache=(Array.isArray(invoices)?invoices:[]).filter((inv)=>!financeEstScp(inv)); // SCP retirés (15/10/2026)
financeAppliquerRestesReels();financeAppliquerGcl();financeAppliquerPaiementsEcheances();financeAppliquerRetardAcomptes();financeAppliquerStatutRelance();financeAppliquerStatutAVenir();
// La syncOverview (répartition brute Pennylane, tous statuts confondus) est
// la seule chose qu'on garde du backend telle quelle : c'est un repère de
// cohérence de synchro globale, jamais borné à une période. Les KPI
// affichés, eux, sont recalculés côté front à partir du cache, filtrés par
// la période sélectionnée (cf. computeFinanceKpisFromCache).
renderFinanceSyncOverview(kpis);
renderFinanceKpis(computeFinanceKpisFromCache());
renderFinanceTabs();
renderFinanceInvoices();
}
// Rafraîchit UNE SEULE facture après une édition qui ne concerne qu'elle
// (changement de statut, ajout/édition/suppression d'échéance) — évite de
// refetch les ~2000 factures + recalculer les KPI backend à chaque clic
// (cf. audit perf 09/2026, "trop trop long" à l'enregistrement). Un vrai
// syncFinance() (potentiellement des centaines de lignes touchées) continue
// lui d'utiliser refreshFinanceInvoices() ci-dessus.
async function refreshOneFinanceInvoice(id){
const r=await fetch(`${API}/finance/invoices/${id}`,{headers:financeHeaders()});
if(!r.ok)return;
const updated=await r.json();
const idx=financeInvoicesCache.findIndex(i=>i.id===updated.id);
if(idx>=0)financeInvoicesCache[idx]=updated; else financeInvoicesCache.push(updated);
financeAppliquerRestesReels();financeAppliquerGcl();financeAppliquerPaiementsEcheances();financeAppliquerRetardAcomptes();financeAppliquerStatutRelance();financeAppliquerStatutAVenir();
renderFinanceTabs();
renderFinanceInvoices();
renderFinanceKpis(computeFinanceKpisFromCache());
}
// Statuts Pennylane exclus de l'encours de recouvrement (mêmes exclusions que
// /api/finance/kpis côté back : un brouillon, un avoir, une annulation... ne
// représentent pas une dette à recouvrer). `paid` en fait partie : certaines
// factures encaissées gardent un remaining_amount non nul côté Pennylane (le
// champ ne retombe pas toujours à 0 à l'encaissement — cf. l'onglet Encaissée
// où on voyait un "Xj de retard" rouge sur des factures pourtant soldées),
// donc on exclut par STATUT plutôt que de se fier uniquement à remaining>0.
const FINANCE_HORS_RECOUVREMENT=['draft','credit_note','cancelled','partially_cancelled','archived','incomplete','paid'];
// Sous-ensemble "définitivement soldé" (utilisé pour l'affichage retard, pas
// seulement l'exclusion d'encours) — mêmes valeurs que PENNYLANE_STATUSES_SOLDEES
// côté pennylane.js, qui pilote déjà l'alignement de internalStatus='solde'.
const FINANCE_STATUSES_SOLDEES=['paid','cancelled','partially_cancelled','credit_note'];
// Petit repère visuel sur le Montant TTC quand le reste-dû Pennylane est non
// nul MAIS que la facture est déjà exclue de l'encours par son statut brut
// (typiquement `paid` — cf. commentaire ci-dessus) : sans ça, le montant
// affiché en colonne donne l'impression d'être compté dans les KPI/la barre
// de répartition alors qu'il ne l'est jamais, ce qui n'est pas visible tant
// qu'on ne compare pas au total (source de confusion remontée par Donatien
// sur le donut/la barre "répartition par statut").
function financeExclusEncoursBadge(inv){
if(!inv.status||!FINANCE_HORS_RECOUVREMENT.includes(inv.status))return '';
const remaining=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
if(!(remaining>0))return '';
const label=PENNYLANE_STATUS_LABEL[inv.status]||inv.status;
return `<span class="finance-hors-encours-badge" title="Reste-dû Pennylane non nul, mais statut « ${label} » — cette facture n'est jamais comptée dans l'encours ni dans la répartition par statut">ⓘ</span>`;
}
// Statuts internes déjà "pris en charge" autrement qu'en relance active (même
// exclusion que côté back et que le digest mail quotidien) — un litige en
// cours ou une promesse de paiement obtenue n'attend pas une relance du jour.
// 'douteux' ajouté le 24/09/2026 (demande Lina) — même liste que côté back
// (financeRoutes.js), à garder synchronisée.
const FINANCE_STATUTS_NON_ACTIONABLES=['litige','solde','douteux','pas_de_date_tournage']; // pas de date de tournage : neutralisé comme un report (25/11/2026) // promesse de paiement : traitée comme une relance (05/11/2026) // report projet compté dans « À relancer » (02/11/2026)
// Recalcule les KPI de recouvrement (encours, montant actionable, taux de
// retard, aging, répartition par statut, DSO) côté front, à partir du cache
// local déjà filtré par la période ET les chips de filtre actifs — reproduit
// exactement le calcul de /api/finance/kpis (même exclusions, même définition
// d'actionable) mais borné à la plage Du/Au et au(x) filtre(s) en cours, ce
// que l'endpoint back ne fait pas. Permet aussi aux cartes KPI de réagir
// immédiatement à un changement de statut interne, de période, ou de filtre,
// sans réappeler le serveur.
function computeFinanceKpisFromCache(boundsOverride,filtersOverride){
const from=boundsOverride?boundsOverride.from:financePeriodFrom;
const to=boundsOverride?boundsOverride.to:financePeriodTo;
const filters=filtersOverride||financeActiveFilters;
// Les KPI suivent exactement ce qui est affiché : période + onglet + recherche (20/10/2026).
const qnK=filtersOverride?'':financeNormTxt(document.getElementById('finance-search')?.value||'');
const statutsK=financeStatutsPourRecherche(qnK);
const list=financeInvoicesCache.filter(inv=>{
  if(!invoiceInRange(inv,from,to))return false;
  if(!qnK)return financeMatchesFilters(inv,filters);
  return financeNormTxt([inv.invoiceNumber,inv.customerName,inv.contactName,...(financeEtiquettes.get(String(inv.id))||[]).map((e)=>e.n)].join(' ')).includes(qnK)||statutsK.some(k=>financeMatchesFilterKey(inv,k));
});
const unpaid=list.filter(inv=>{
const remaining=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
// Une facture Soldée (statut interne) ne compte plus dans l'encours, même si
// Pennylane affiche encore un reste (paiement non rapproché) — 14/10/2026.
// Douteux : suivis dans l'onglet Douteux, hors encours/DSO/retard sauf quand
// cet onglet est sélectionné (15/10/2026, demande Lina).
if(inv.internalStatus==='douteux' && !(filters && filters.has('douteux_manuel')) && financeSituation!=='douteux' && !statutsK.includes('douteux_manuel'))return false;
return remaining>0 && inv.internalStatus!=='solde' && (!inv.status||!FINANCE_HORS_RECOUVREMENT.includes(inv.status));
});
let nbARelancer=0,montantARelancer=0,nbARelancerRetard=0,nbARelancerQuinzaine=0;
let nbRelancees=0,montantRelancees=0,totalEncours=0,montantEnRetard=0,nbEnRetard=0,montantActionable=0,nbActionable=0,montantLitige=0,nbLitige=0,nbHorsLitige=0;
// (03/11/2026, Lina) litige hors encours total, sauf quand on ne regarde que des litiges (onglet / recherche).
const vueLitige=unpaid.length>0&&unpaid.every((i)=>i.internalStatus==='litige');
// (08/12/2026) Reports projet aussi hors encours total, comme dans le mail récap (« hors litiges, reports
// projet et douteux »), sauf quand on ne regarde que des reports projet.
const vueReport=unpaid.length>0&&unpaid.every((i)=>i.internalStatus==='report_projet');
let montantReport=0,nbReport=0;
const aging={j0_30:0,j31_60:0,j61_90:0,j90_plus:0};
const parStatut={}; const retardParStatut={}; // vue "pipeline" : répartition de l'encours par statut interne, retard ou pas
for(const inv of unpaid){
const remaining=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
// (09/12/2026, compta) Reports projet HORS encours total (hors litiges, douteux et reports projet), sauf quand on
// ne regarde que des reports projet ; leur montant reste affiché à part. (Du 08/12 au 09/12 : dans l'encours.)
if((inv.internalStatus||'')==='report_projet'&&!vueReport){ montantReport+=remaining; nbReport++; }
else if(vueLitige||(inv.internalStatus||'')!=='litige'){ totalEncours+=remaining; nbHorsLitige++; } else { montantLitige+=remaining; nbLitige++; }
const statut=(['en_cours','promesse_paiement','a_venir'].includes(inv.internalStatus)?'a_relancer':inv.internalStatus)||'a_relancer'; // « Relancé » (en_cours) et « À venir » comptés avec « À relancer » (05/11 et 25/11/2026)
// Liste « À relancer » : retards + échéances de la quinzaine ; les factures déjà relancées pour leur échéance sont comptées à part (« déjà relancées »).
if(financeDansListeARelancer(inv)){ if(!financeEstARelancer(inv)){ nbRelancees+=1; montantRelancees+=remaining; } else { nbARelancer+=1; montantARelancer+=remaining; if((inv.daysLate||0)>0)nbARelancerRetard+=1; else nbARelancerQuinzaine+=1; } }
if(!parStatut[statut])parStatut[statut]={count:0,montant:0};
parStatut[statut].count+=1;
parStatut[statut].montant+=remaining;
const daysLate=inv.daysLate;
if(daysLate!=null&&daysLate>0&&(vueLitige||statut!=='litige')&&statut!=='pas_de_date_tournage'&&(vueReport||statut!=='report_projet')){ // (08/12/2026) reports projet hors retard comme hors encours : le taux porte sur ce qu'on relance // litiges hors retard et hors taux (05/11/2026) ; pas de date de tournage aussi (25/11/2026)
nbEnRetard+=1;
montantEnRetard+=remaining;
if(!retardParStatut[statut])retardParStatut[statut]={count:0,montant:0};
retardParStatut[statut].count+=1; retardParStatut[statut].montant+=remaining;
if(!FINANCE_STATUTS_NON_ACTIONABLES.includes(statut)){
nbActionable+=1;
montantActionable+=remaining;
}
if(daysLate<=30)aging.j0_30+=remaining;
else if(daysLate<=60)aging.j31_60+=remaining;
else if(daysLate<=90)aging.j61_90+=remaining;
else aging.j90_plus+=remaining;
}
}
// DSO : CA facturé sur la période sélectionnée (ou 90j glissants par défaut
// quand aucune borne Du/Au n'est posée), rapporté à l'encours de cette même
// période — une approximation cohérente avec la formule back, mais bornée
// à la période choisie plutôt que toujours glissante sur 90j.
let periodStartStr,periodDays=90;
if(from||to){
periodStartStr=from||null;
if(from){
const fromD=new Date(`${from}T00:00:00`);
const toD=to?new Date(`${to}T00:00:00`):new Date();
periodDays=Math.max(1,Math.round((toD-fromD)/86400000)+1);
}
}else{
const d=new Date();
d.setHours(0,0,0,0);
d.setDate(d.getDate()-90);
periodStartStr=d.toISOString().slice(0,10);
}
const caPeriode=financeInvoicesCache.reduce((sum,inv)=>{
if(!financeMatchesFilters(inv,filters))return sum;
if(!inv.dateEmission)return sum;
if(periodStartStr&&inv.dateEmission<periodStartStr)return sum;
if(to&&inv.dateEmission>to)return sum;
return sum+(inv.amountTtc!=null?inv.amountTtc:(inv.amount||0));
},0);
const dso=caPeriode>0?Math.round((totalEncours/caPeriode)*periodDays):null;
const encoursRelancable=totalEncours; // (09/12/2026) l'encours total est déjà hors reports projet
const tauxDeRetard=encoursRelancable>0?Math.round((montantEnRetard/encoursRelancable)*1000)/10:0;
// Douteux : hors encours/DSO, mais leur montant reste affiché en haut
// (sous « Encours total ») — 15/10/2026, demande Lina. Bornés à la période,
// indépendants de l'onglet sélectionné.
const financeResteDe=(inv)=>inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
const douteuxListe=financeInvoicesCache.filter(inv=>inv.internalStatus==='douteux' && invoiceInRange(inv,from,to) && financeResteDe(inv)>0 && (!inv.status||!FINANCE_HORS_RECOUVREMENT.includes(inv.status)));
const montantDouteux=douteuxListe.reduce((s,inv)=>s+financeResteDe(inv),0);
return {
totalEncours,
montantReport,
nbReport,
montantDouteux,
nbDouteux:douteuxListe.length,
montantEnRetard,
nbFacturesEnRetard:nbEnRetard,
nbFacturesTotal:nbHorsLitige,
montantLitige,
nbLitige,
montantActionable,
nbFacturesActionable:nbActionable,
tauxDeRetard,
dso,
aging,
parStatut,
nbRelancees,montantRelancees,
nbARelancer,montantARelancer,nbARelancerRetard,nbARelancerQuinzaine,
retardParStatut,
periodJours:periodDays,
};
}
// Statuts bruts Pennylane (champ status de l'API) -> libellé FR, pour le
// repère de cohérence de synchro. Couvre tout ce qu'on a vu dans la doc
// Pennylane, y compris les statuts qu'on exclut du recouvrement (brouillon,
// avoir, annulée...) puisque le but ici est justement de vérifier qu'ils ont
// bien été ramenés par la synchro, pas de les filtrer.
const PENNYLANE_STATUS_LABEL={
draft:'Brouillon', incomplete:'Incomplète', cancelled:'Annulée', partially_cancelled:'Partiellement annulée',
paid:'Encaissée', partially_paid:'Partiellement encaissée', upcoming:'À venir', late:'En retard',
credit_note:'Avoir', archived:'Archivée', proforma:'Proforma', shipping_order:'Bon de livraison',
purchasing_order:'Bon de commande', estimate_pending:'Devis en attente', estimate_accepted:'Devis accepté',
estimate_invoiced:'Devis facturé', estimate_denied:'Devis refusé', inconnu:'Sans statut',
};
let financeSyncOverviewOpen=false;
let financeKpisCache=null;
function toggleFinanceSyncOverview(){ financeSyncOverviewOpen=!financeSyncOverviewOpen; renderFinanceSyncOverview(financeKpisCache); }
function renderFinanceSyncOverview(k){
const wrap=document.getElementById('finance-sync-overview');
const toggle=document.getElementById('finance-sync-detail-toggle');
if(!wrap)return;
if(k)financeKpisCache=k;
const overview=financeKpisCache&&financeKpisCache.syncOverview;
if(toggle)toggle.textContent=financeSyncOverviewOpen?'Masquer le détail':'Détail de la synchro';
if(!financeSyncOverviewOpen||!overview||!overview.total){wrap.style.display='none';wrap.innerHTML='';return;}
const parts=Object.entries(overview.byStatus||{})
.sort((a,b)=>b[1]-a[1])
.map(([status,n])=>`${PENNYLANE_STATUS_LABEL[status]||status} ${n}`)
.join(' · ');
wrap.style.display='';
const tri=financeTrelloInfo, et=tri&&tri.etat;
const heureTr=et&&et.chargeLe?new Date(et.chargeLe).toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):null;
const ligneTrello=tri?`Synchro Trello — ${et&&et.erreur?`⚠️ erreur : ${et.erreur}`:(heureTr?`dernière lecture ${heureTr}`:'lecture en cours')}${et&&et.cartes?` · ${et.cartes} cartes`:''}${et&&et.actions?` · ${et.actions} actions d'historique`:''}${tri.pj?` · ${tri.pj.lues} PDF lus depuis le dernier redémarrage${tri.pj.erreurs?` (${tri.pj.erreurs} illisibles)`:''}`:''}`:'Synchro Trello — pas encore chargée';
wrap.innerHTML=`Synchro Pennylane — Toutes ${overview.total} · ${parts}<br>${ligneTrello}`;
}
// Barre de répartition empilée (remplace l'ancien donut SVG, jugé "pas
// terrible" à l'usage) — chaque statut est un segment coloré dont la largeur
// est sa part de l'encours total, dans l'ordre de FINANCE_STATUS_LABEL.
function financeStatutBarHtml(segs){
const parts=segs.filter(s=>s.pct>0)
.map(s=>`<div class="finance-statut-bar-seg" style="width:${s.pct}%;background:${s.color}" title="${s.label} — ${Math.round(s.pct*10)/10}%"></div>`)
.join('');
return `<div class="finance-statut-bar">${parts||'<div class="finance-statut-bar-empty"></div>'}</div>`;
}
// Delta vs période précédente (même durée, juste avant) — affiché en petit
// sous le chiffre principal, comme "DSO 47j ↑1,8% vs période précédente" chez
// Kollekt. Une hausse d'encours/montant actionable est présentée en rouge
// (ça se dégrade), une baisse en vert (ça s'améliore) — l'inverse du sens
// "hausse = bon" qu'on utiliserait pour un CA par exemple.
function financeKpiDeltaHtml(curVal,prevVal){
if(prevVal==null)return '';
if(!prevVal)return curVal>0?'<span class="finance-kpi-delta up">▲ nouveau</span>':'';
const pct=Math.round(((curVal-prevVal)/prevVal)*100);
if(pct===0)return '<span class="finance-kpi-delta flat">= vs période préc.</span>';
const up=pct>0;
return `<span class="finance-kpi-delta ${up?'up':'down'}">${up?'▲':'▼'} ${Math.abs(pct)}% vs préc.</span>`;
}
// (04/11/2026) Clic sur la légende de répartition : affiche les factures du statut.
function financeFiltrerParStatut(key){
  const onglet={a_relancer:'all',litige:'litige_manuel',report_projet:'report_projet',pas_de_date_tournage:'pas_de_date_tournage'}[key];
  const cle=onglet||{douteux:'douteux_manuel',solde:'soldees'}[key]; if(!cle)return;
  const inp=document.getElementById('finance-search'); if(inp)inp.value='';
  financeActiveFilters=new Set(['all']); financeSituation='toutes'; financeGrpGcl=false; financeGrpAlexis=false;
  if(FINANCE_CLE_SITUATION[cle])financeSituation=FINANCE_CLE_SITUATION[cle]; else financeActiveFilters=new Set([cle]);
  financeRafraichirVues();
}
// (25/11/2026) Clic sur la carte « À relancer » : affiche la liste correspondante.
function financeAfficherARelancer(){ const inp=document.getElementById('finance-search'); if(inp)inp.value=''; financeActiveFilters=new Set(['a_relancer_onglet']); financeSituation='toutes'; financeGrpGcl=false; financeGrpAlexis=false; renderFinanceTabs(); renderFinanceInvoices(); renderFinanceKpis(computeFinanceKpisFromCache()); }
function financeChercher(mot){ const inp=document.getElementById('finance-search'); if(!inp)return; inp.value=mot; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.focus(); }
function renderFinanceKpis(k){
const wrap=document.getElementById('finance-kpis');
if(!wrap||!k)return;
const statutSegs=Object.keys(FINANCE_STATUS_LABEL).map(key=>({key,label:FINANCE_STATUS_LABEL[key],color:FINANCE_STATUS_COLOR[key]}));
const parStatut=Object.fromEntries(Object.entries(k.parStatut||{}).filter(([key])=>key!=='litige'||!k.nbLitige)); // (04/11/2026) même périmètre que l'encours total
// Filet de sécurité : une facture dont internalStatus ne correspond à aucun
// des 5 statuts connus (donnée invalide/orpheline) ne doit pas silencieusement
// disparaître de la barre — elle tombe dans un segment "Autre" visible plutôt
// que de fausser le total sans qu'on puisse le voir.
const knownKeys=new Set(statutSegs.map(s=>s.key));
let autreMontant=0,autreCount=0;
for(const [key,v] of Object.entries(parStatut)){
if(!knownKeys.has(key)){ autreMontant+=v.montant||0; autreCount+=v.count||0; }
}
if(autreCount>0)statutSegs.push({key:'__autre',label:'Autre',color:'var(--text-muted)'});
const statutTotal=Object.values(parStatut).reduce((s,v)=>s+(v.montant||0),0);
const nonActionable=(k.montantEnRetard||0)-(k.montantActionable||0);
// Design 02/11/2026 : comparaisons, taux de retard et douteux n'ont de sens que sur
// l'ensemble (onglet Toutes, sans recherche) — sur un onglet filtré ils affolaient
// (« ▲ 2155 % », « 100 % »).
const vueGlobale=financeVueGlobale();
const prevBounds=financePreviousPeriodBounds();
const prevK=prevBounds?computeFinanceKpisFromCache(prevBounds):null;
const parStatutForSegs={...parStatut,__autre:{count:autreCount,montant:autreMontant}};
const barSegs=statutSegs.map(s=>({label:s.label,pct:statutTotal?((parStatutForSegs[s.key]||{}).montant||0)/statutTotal*100:0,color:s.color}));
const rpC=((k.retardParStatut||{}).report_projet||{}).count||0, rpM=((k.retardParStatut||{}).report_projet||{}).montant||0, litC=((k.retardParStatut||{}).litige||{}).count||0, litM=((k.retardParStatut||{}).litige||{}).montant||0;
wrap.innerHTML=`
<div class="kpi-card"><div class="kpi-eyebrow" title="${financeEscHtml(FINANCE_LEGENDE_ENCOURS)}"><span class="dot" style="background:var(--accent)"></span>Encours total ⓘ</div><div class="kpi-val" title="${fmtCA(k.totalEncours)}">${fmtCACompact(k.totalEncours)}</div><div class="kpi-lbl">${k.nbFacturesTotal} factures</div>${(()=>{ /* (09/12/2026, Marion) petites lignes : ce qui est sorti de l'encours. Seulement sur « À recouvrer » et « Tout » : sur un onglet filtré, on se concentre sur l'élément choisi. */ const vueEnsemble=vueGlobale||(financeActiveFilters.has('tout')&&financeSituation==='toutes'&&!financeGrpGcl&&!financeGrpAlexis&&!(document.getElementById('finance-search')?.value||'').trim()); if(!vueEnsemble)return ''; const h=[k.nbReport>0?`hors reports projet ${fmtCACompact(k.montantReport)}`:'',k.nbLitige>0?`hors litiges ${fmtCACompact(k.montantLitige)}`:'',k.nbDouteux>0?`hors douteux ${fmtCACompact(k.montantDouteux)}`:''].filter(Boolean); return h.length?`<div class="kpi-lbl" style="color:var(--text-muted)" title="Situation Report projet, Litige ou Douteux pour voir ces factures">${h.join(' · ')}</div>`:''; })()}</div>
${financeObjectifCarteHtml()}
<div class="kpi-card" style="cursor:pointer" onclick="financeAfficherARelancer()" title="Factures en retard + factures dont une échéance tombe dans la quinzaine de travail (${financeQuinzaineTexte()}), pas encore relancées pour leur échéance. Hors soldées, litige, douteux, report projet, pas de date de tournage. Cliquer pour afficher la liste."><div class="kpi-eyebrow"><span class="dot" style="background:#dc2626"></span>${financeDateCalcul?`À relancer le ${formatDateFR(financeDateCalcul).slice(0,5)}`:'À relancer aujourd’hui'} ⓘ</div><div class="kpi-val" style="color:${(k.montantARelancer||0)>0?'#dc2626':'var(--text-muted)'}" title="${fmtCA(k.montantARelancer)}">${fmtCACompact(k.montantARelancer)}</div><div class="kpi-lbl" style="color:var(--text-muted)">Factures en retard ou à échéance d'ici le ${formatDateFR(financeQuinzaine().fin).slice(0,5)}, pas encore relancées</div><div class="kpi-lbl"><strong>${k.nbARelancer} à relancer</strong> · ${k.nbARelancerRetard} en retard · ${k.nbARelancerQuinzaine} à échéance d'ici le ${formatDateFR(financeQuinzaine().fin).slice(0,5)}</div>${k.nbRelancees?`<div class="kpi-lbl" style="color:var(--text-muted)">+ ${k.nbRelancees} déjà relancée${k.nbRelancees>1?'s':''}, en attente de paiement · ${fmtCACompact(k.montantRelancees)} (non comptées ci-dessus)</div>`:''}${rpC?`<div class="kpi-lbl" style="color:var(--text-muted)">${rpC} en report projet · ${fmtCACompact(rpM)}`:'<div>'}</div></div>
<div class="kpi-card" title="Montant en retard ÷ encours, sur les factures qu'on relance (hors reports projet) : ${k.nbFacturesEnRetard} factures en retard. Hors soldées, annulées, douteux, litiges, reports projet et pas de date de tournage."><div class="kpi-eyebrow"><span class="dot" style="background:var(--gold)"></span>Taux de retard ⓘ</div><div class="kpi-val" style="color:var(--gold)">${vueGlobale?k.tauxDeRetard+'%':'—'}</div><div class="kpi-lbl">${vueGlobale?'':'Onglet À recouvrer uniquement · '}${k.nbFacturesEnRetard} factures en retard</div></div>
<div class="kpi-card"><div class="kpi-eyebrow"><span class="dot" style="background:#14b8a6"></span>DSO</div><div class="kpi-val" style="color:#14b8a6">${(k.dso!=null&&financeVueGlobale())?k.dso+'j':'—'}</div><div class="kpi-lbl">${financeVueGlobale()?'':'Calculé sur l\'onglet Toutes uniquement · '}Délai moyen de paiement (${(financePeriodFrom||financePeriodTo)?`période sélectionnée, ${k.periodJours}j`:`${k.periodJours}j glissants`})</div></div>
<div class="kpi-card" style="grid-column:1/-1">
<div class="kpi-eyebrow"><span class="dot" style="background:var(--text-muted)"></span>Répartition de l'encours</div>
<div class="finance-statut-bar-row">
${financeStatutBarHtml(barSegs)}
<div class="finance-statut-bar-total">${fmtCACompact(statutTotal)}<span>encours</span></div>
</div>
<div class="finance-aging-legend">${statutSegs.filter(s=>(parStatutForSegs[s.key]||{}).count).map(s=>`<span style="cursor:pointer" title="${(parStatutForSegs[s.key]||{}).count} factures · ${fmtCA((parStatutForSegs[s.key]||{}).montant||0)} — cliquer pour afficher" onclick="financeFiltrerParStatut('${s.key}')"><span class="dot" style="background:${s.color}"></span>${s.key==='a_relancer'?'À relancer ou à venir':s.label} · ${(parStatutForSegs[s.key]||{}).count}</span>`).join('')}</div>
</div>
`;
}
// Barre de progression du retard : avant échéance, progression entre la date
// d'émission et l'échéance (repère visuel de "combien de temps il reste") ;
// après échéance, barre rouge dont la longueur croît avec le nombre de jours
// de retard (plafonnée à 90j de retard pour rester lisible au-delà).
// Depuis que le tableau affiche AUSSI les factures encaissées/annulées/avoirs
// (barre d'onglets calquée sur Pennylane, plus seulement les impayées), une
// vieille facture payée dont l'échéance est passée depuis longtemps ne doit
// plus s'afficher comme "en retard" en rouge — elle est réglée, ça n'a pas de
// sens. On neutralise la barre dès que le reste dû est nul/négatif.
// Ancien badge "Dernière relance il y a Xj" — laissé défini mais plus appelé
// nulle part depuis 09/2026 : remplacé dans le tableau par la date d'émission
// (cf. renderFinanceInvoices ci-dessous, demande Lina). Conservé au cas où.
function financeLastRelanceBadge(inv){
const resolved=inv.internalStatus==='solde'||FINANCE_STATUSES_SOLDEES.includes(inv.status);
if(resolved)return '';
if(!inv.lastRelanceAt)return '<div class="finance-relance-badge never">Jamais relancée</div>';
const days=Math.floor((financeMaintenant().getTime()-new Date(inv.lastRelanceAt).getTime())/86400000);
if(days<=0)return '<div class="finance-relance-badge recent">Relancée aujourd\'hui</div>';
return `<div class="finance-relance-badge${days>14?' stale':''}">Relancée il y a ${days}j</div>`;
}
// Date d'émission affichée sous le n° de facture (09/2026, remplace le badge
// "dernière relance" ci-dessus) — réutilise la même classe .finance-relance-badge
// que le badge précédent pour garder exactement le même gabarit visuel.
function financeEmissionDateHtml(inv){
return `<div class="finance-relance-badge">Émise le ${formatDateFR(inv.dateEmission)}</div>`;
}
function financeRetardBarHtml(inv){
const daysLate=inv.daysLate;
const remaining=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:inv.remainingAmount;
// Priorité au statut (interne 'solde', ou Pennylane paid/annulée/avoir) sur
// le montant restant : une facture encaissée peut garder un remaining_amount
// non nul côté Pennylane, et afficher "Xj de retard" en rouge sur une
// facture déjà marquée Soldée à côté serait contradictoire.
const resolved=inv.internalStatus==='solde'||inv.allEcheancesReglees||FINANCE_STATUSES_SOLDEES.includes(inv.status);
if(resolved||(remaining||0)<=0)return ''; // « Soldée » déjà indiqué dans la colonne Statut
if(daysLate==null)return '<span style="font-size:11px;color:var(--text-muted)">—</span>';
// Une fois l'échéance 1 validée réglée, la référence de retard glisse sur
// l'échéance 2 (puis 3, 4...) — on le précise ici plutôt que de laisser le
// nombre de jours changer sans que la date affichée en colonne Échéance
// n'ait bougé, ce qui serait déroutant.
const echPrefix=(inv.retardEcheanceNum&&inv.retardEcheanceNum>1)?`Éch. ${inv.retardEcheanceNum} — `:'';
if(daysLate<=0){
const emission=inv.dateEmission?new Date(`${inv.dateEmission}T00:00:00`):null;
const refDue=inv.retardEcheanceDue||inv.deadline;
const deadline=refDue?new Date(`${refDue}T00:00:00`):null;
let pct=0;
if(emission&&deadline&&deadline>emission){
pct=Math.max(0,Math.min(100,((financeMaintenant().getTime()-emission)/(deadline-emission))*100));
}
return `<div class="finance-retard-wrap"><div class="finance-retard-bar"><div class="finance-retard-fill" style="width:${pct}%;background:var(--accent)"></div></div><div class="finance-retard-label">${echPrefix}${-daysLate}j avant échéance</div></div>`;
}
const pct=Math.max(6,Math.min(100,(daysLate/365)*100));
const coulRetard=daysLate<=30?'#f59e0b':daysLate<=90?'#f97316':'#dc2626';
return `<div class="finance-retard-wrap" title="Barre pleine = 1 an de retard · orange clair ≤ 30 j, orange ≤ 90 j, rouge au-delà"><div class="finance-retard-bar"><div class="finance-retard-fill" style="width:${pct}%;background:${coulRetard}"></div></div><div class="finance-retard-label" style="color:${coulRetard};font-weight:700">${echPrefix}${daysLate}j de retard</div></div>`;
}
// Barre d'onglets = calque du classement Pennylane, chaque onglet testant le
// champ `status` BRUT tel que renvoyé par Pennylane sur la facture (pas notre
// internalStatus interne, qui reste un attribut séparé éditable dans le
// tableau ci-dessous pour le suivi de relance). "Brouillon" et "À traiter"
// (incomplete) ont été retirés de la barre : ce ne sont pas des statuts sur
// lesquels le recouvrement agit, ils encombraient la barre pour rien.
// "Annulée" regroupe cancelled ET partially_cancelled (Pennylane n'affiche
// qu'une seule case Annulée, pas de case séparée pour l'annulation partielle).
const PENNYLANE_TAB_STATUSES={
upcoming:['upcoming'],
late:['late'],
paid:['paid'],
partially_paid:['partially_paid'],
cancelled:['cancelled','partially_cancelled'],
credit_note:['credit_note'],
archived:['archived'],
};
// Couleur par statut brut Pennylane, appliquée à l'onglet quand il est actif —
// avant, tous les onglets passaient au même bleu "accent" une fois cliqués,
// qu'il s'agisse d'un statut critique (En retard) ou neutre (Annulée),
// obligeant à lire le texte pour juger de la gravité (relevé dans l'audit UX).
const FINANCE_TAB_COLOR={
all: {bg:'var(--accent-dim)', fg:'var(--accent)'},
pas_de_date_tournage: {bg:'rgba(168,85,247,0.14)', fg:'#a855f7'},
gcl: {bg:'rgba(14,165,233,0.14)', fg:'#0284c7'},
promesse: {bg:'rgba(13,148,136,0.14)', fg:'#0d9488'},
alexis: {bg:'rgba(20,184,166,0.14)', fg:'#0d9488'},
upcoming: {bg:'var(--accent-dim)', fg:'var(--accent)'},
late: {bg:'var(--red-dim)', fg:'#dc2626'},
douteux_manuel: {bg:'rgba(249,115,22,0.14)', fg:'#f97316'},
litige_manuel: {bg:'var(--red-dim)', fg:'#dc2626'},
report_projet: {bg:'rgba(139,92,246,0.14)', fg:'#8b5cf6'},
paid: {bg:'var(--green-dim)', fg:'var(--green)'},
partially_paid: {bg:'rgba(13,148,136,0.12)', fg:'#0d9488'},
a_relancer_onglet: {bg:'rgba(202,138,4,0.14)', fg:'var(--gold)'}, // couleur du statut « À relancer » (05/11/2026)
relancee: {bg:'var(--accent-dim)', fg:'var(--accent)'}, // couleur de l'ancien statut « Relancé »
cancelled: {bg:'var(--surface2)', fg:'var(--text-dim)'},
credit_note: {bg:'rgba(139,92,246,0.14)', fg:'#8b5cf6'},
archived: {bg:'var(--surface2)', fg:'var(--text-muted)'},
};
// Statuts internes déjà "pris en charge" autrement (litige, promesse de
// paiement, soldée, ou "Relancé" = en_cours) qui, depuis 09/2026 (demande
// Lina, hypothèse à valider visuellement — cf. le prompt de dev), sortent des
// onglets "À venir" et "En retard" : une facture déjà suivie autrement que
// par une relance active n'a plus besoin d'apparaître dans ces deux vues-là.
// Mêmes valeurs que FINANCE_STATUTS_NON_ACTIONABLES ci-dessus, + en_cours.
const FINANCE_TAB_EXCLURE_DEJA_PRISE_EN_CHARGE=['litige','promesse_paiement','solde','en_cours','douteux'];
// Test d'UNE facture contre UN chip donné (utilisé pour les compteurs par
// chip, et comme brique de financeMatchesFilters ci-dessous).
function financeMatchesFilterKey(inv,key){
if(key==='all')return true;
// Onglet "Douteux" manuel (nouveau, 09/2026) : PAS un statut brut Pennylane
// (contrairement aux autres onglets ci-dessous) — filtre sur le champ
// internalStatus, coché à la main par l'équipe, distinct du statut Pennylane
// "upcoming" (qui reste "À venir" dans PENNYLANE_STATUS_LABEL) et distinct
// aussi du statut "Douteux" des échéances (finance_installment_statuses,
// autre système, non lié).
if(key==='douteux_manuel')return inv.internalStatus==='douteux';
if(key==='pas_de_date_tournage')return inv.internalStatus==='pas_de_date_tournage'; // (25/11/2026)
if(key==='gcl')return financeEstGcl(inv)&&financeResteOuvert(inv)&&!FINANCE_HORS_PROMESSE.includes(inv.internalStatus); // (07/12/2026) hors litige, douteux, report projet // (01/12/2026) GCL / échéancier Rubypayeur pas encore soldés à 100 %
if(key==='promesse')return financeEnPromesse(inv); // (07/12/2026) promesses + avis de virement, jusqu'à « Soldée le » / « virement reçu »
if(key==='alexis')return financeApporteur(inv)==='alexis'&&!financeMatchesFilterKey(inv,'soldees'); // (01/12/2026) clients d'Alexis ; (10/12/2026) sans les soldées
if(key==='litige_manuel')return inv.internalStatus==='litige';
if(key==='report_projet')return inv.internalStatus==='report_projet';
// En retard / À venir (05/11/2026, Lina) : même règle que le reste du dashboard — échéance calculée avec
// l'échéancier Pennylane corrigé par Trello (parts payées, acomptes) ; les reports projet ont leur onglet.
if(key==='late')return financeEnRetardARelancer(inv);
// (25/11/2026) À venir : pas en retard ET aucune échéance dans la quinzaine de travail ; + « Pas de date de tournage ».
if(key==='upcoming'){ const m=financeEtapeManuelle(inv); if(m&&financeEstARecouvrer(inv))return m==='a_venir'; } if(key==='upcoming')return financeEstARecouvrer(inv)&&((FINANCE_STATUTS_PHASE.includes(inv.internalStatus||'')&&!((inv.daysLate||0)>0)&&!financeDansQuinzaine(inv)&&!financePromesseDansQuinzaine(inv))); // (07/12/2026) « Pas de date de tournage » = en pause : plus dans À venir
if(key==='a_relancer_onglet')return financeEstARelancer(inv); // (05/11/2026)
if(key==='relancee')return financeEstRelancee(inv); // (05/11/2026)
if(key==='soldees'){ // (04/11/2026 ; 07/12/2026 : avoir partiel qui clôture un dossier payé = soldée ; 09/12/2026 : jamais une annulée / refaite)
  if(financeEstAnnulee(inv))return false;
  const soldee=inv.internalStatus==='solde'||inv.status==='paid'||(inv.status==='partially_cancelled'&&financeResteDuInv(inv)<=1);
  if(!financePeriodFrom&&!financePeriodTo)return soldee;
  // (09/12/2026, Marion) Avec une période : l'acompte (ou l'échéance) daté dans la période est réglé, ou la facture est
  // soldée avec son échéance dans la période. Le dashboard ne connaît pas la date du virement : c'est la date d'échéance qui compte.
  // Commentaires Trello : un paiement noté (« soldée le 08/12 », « virement reçu », « 1/3 le 08/12/2026 ») daté dans la période compte aussi.
  return financeEcheancesToutes(inv).some((e)=>e.regle&&financeDateDansPeriode(e.date))||(soldee&&financeDateDansPeriode(inv.deadline&&String(inv.deadline).slice(0,10)))||financeDatesPaiementTrello(inv).some(financeDateDansPeriode);
} // (04/11/2026 ; 07/12/2026 : avoir partiel qui clôture un dossier payé = soldée, liste ANNULATIONS = annulée)
if(key==='cancelled')return financeEstAnnulee(inv); // (07/12/2026) liste Trello ANNULATIONS + annulées Pennylane
if(key==='partially_paid'&&financeEstPartielle(inv))return true;
const statuses=PENNYLANE_TAB_STATUSES[key];
if(!statuses||!statuses.includes(inv.status))return false;
if((key==='upcoming'||key==='late')&&FINANCE_TAB_EXCLURE_DEJA_PRISE_EN_CHARGE.includes(inv.internalStatus))return false;
return true;
}
// Test contre l'ENSEMBLE des chips actuellement sélectionnés (multi-sélection) —
// une facture matche dès qu'elle correspond à au moins un chip actif.
// ── Étape / Situation (07/12/2026) ─────────────────────────────────────────────
// Mêmes statuts et mêmes calculs qu'avant, rangés en deux niveaux :
//  · Étape (automatique) : À venir, À relancer, Relancé (+ Soldée, Annulée, Avoir) ;
//  · Situation : Promesse de paiement, ou une pause (Report projet, Pas de date de tournage,
//    Litige, Douteux). En pause, la facture n'a plus d'étape (hors À relancer / À venir / retard).
const FINANCE_PAUSES=['report','pdt','litige','douteux'];
const FINANCE_SITUATIONS=[['promesse','Promesse de paiement','promesse'],['report','Report projet','report_projet'],['pdt','Pas de date de tournage','pas_de_date_tournage'],['litige','Litige','litige_manuel'],['douteux','Douteux','douteux_manuel']];
function financeSituationDe(inv){
  const st=inv.internalStatus;
  if(st==='litige')return 'litige'; if(st==='douteux')return 'douteux';
  if(st==='report_projet')return 'report'; if(st==='pas_de_date_tournage')return 'pdt';
  if(st==='solde'||inv.status==='paid')return null;
  return financeEnPromesse(inv)?'promesse':null;
}
function financeEnPause(inv){ return FINANCE_PAUSES.includes(financeSituationDe(inv)); }
function financeEtapeDe(inv){
  if(inv.status==='cancelled')return 'annule'; // (07/12/2026) annulée par avoir, même si Trello la dit « soldée »
  if(financeCarteAnnulations(inv)&&financeResteDuInv(inv)<=1)return 'annule'; // projet annulé, rien à encaisser
  if(inv.internalStatus==='solde'||inv.status==='paid')return 'solde';
  if(inv.status==='partially_cancelled')return financeResteDuInv(inv)<=1?'solde':'annule';
  if(inv.status==='credit_note')return 'avoir';
  if(financeEnPause(inv))return null;
  if(financeEstRelancee(inv))return 'relance';
  if(financeEstARelancer(inv))return 'a_relancer';
  return financeEstARecouvrer(inv)?'a_venir':null;
}
function financeMatchesSituation(inv,sit){ sit=sit||financeSituation; if(sit==='toutes')return true; const x=financeSituationDe(inv); return sit==='aucune'?!x:x===sit; }
// (10/12/2026, point compta) GCL et Alexis : sans les factures soldées (sauf si l'étape choisie est « Soldées »).
function financeMatchesGroupes(inv,g,a){ if(g===undefined)g=financeGrpGcl; if(a===undefined)a=financeGrpAlexis;
  if((g||a)&&!financeActiveFilters.has('soldees')&&financeMatchesFilterKey(inv,'soldees'))return false;
  return (!g||financeEstGcl(inv))&&(!a||financeApporteur(inv)==='alexis'); }
// « À recouvrer » exclut litiges et douteux de l'encours ; quand on choisit la situation Litige ou
// Douteux, on les montre quand même (sinon la vue serait toujours vide).
function financeMatchesEtape(inv,key,sit){
  sit=sit||financeSituation;
  if(key==='tout')return true;
  // (09/12/2026, compta) « À recouvrer » = À relancer + Relancé + En retard (pas « À venir », échéances au-delà de
  // la quinzaine). Avec une situation choisie (Promesse, Report projet, Pas de date de tournage, Litige, Douteux),
  // on garde tout le reste dû de cette situation, sinon la vue serait vide.
  if(key==='all'&&(sit==='toutes'||sit==='aucune'))return financeEstARelancer(inv)||financeEstRelancee(inv)||financeEnRetardARelancer(inv);
  if(key==='all')return financeEstARecouvrer(inv)||((sit==='litige'||sit==='douteux')&&financeResteOuvert(inv)&&inv.internalStatus!=='solde'&&(!inv.status||!FINANCE_HORS_RECOUVREMENT.includes(inv.status)));
  return financeMatchesFilterKey(inv,key);
}
function financeVueGlobale(){ return financeActiveFilters.has('all')&&financeSituation==='toutes'&&!financeGrpGcl&&!financeGrpAlexis&&!(document.getElementById('finance-search')?.value||'').trim(); }
function financeMatchesFilters(inv,filters){
const glob=!filters||filters===financeActiveFilters;
if(filters&&!filters.has('all')&&!filters.has('tout')){ let ok=false; for(const key of filters){ if(financeMatchesFilterKey(inv,key)){ ok=true; break; } } if(!ok)return false; }
return glob?(financeMatchesSituation(inv)&&financeMatchesGroupes(inv)):true;
}
// (07/12/2026) Rangée Étape : une seule à la fois. Les anciennes clés de situation (Litige, Report projet…)
// et GCL / Alexis, encore utilisées par les clics sur les indicateurs, passent par la rangée Situation.
const FINANCE_CLE_SITUATION={litige_manuel:'litige',report_projet:'report',pas_de_date_tournage:'pdt',douteux_manuel:'douteux',promesse:'promesse'};
function financeRafraichirVues(){ renderFinanceTabs(); renderFinanceInvoices(); renderFinanceKpis(computeFinanceKpisFromCache()); }
function setFinanceFilter(key){
if(!key)return;
if(FINANCE_CLE_SITUATION[key]){ const x=FINANCE_CLE_SITUATION[key]; financeSituation=financeSituation===x?'toutes':x; }
else if(key==='gcl')financeGrpGcl=!financeGrpGcl;
else if(key==='alexis')financeGrpAlexis=!financeGrpAlexis;
else financeActiveFilters=new Set([key]);
financeRafraichirVues();
}
function setFinanceSituation(x){ financeSituation=x||'toutes'; financeRafraichirVues(); }
// Barre d'onglets avec compteur en direct depuis le cache local — le compteur
// "Toutes" sert aussi de repère rapide pour vérifier que la dernière synchro
// a bien ramené le nombre de factures attendu (à comparer avec le total
// affiché côté Pennylane).
// (08/12/2026) Survol de l'onglet « Annulées » : ce qu'il contient, compté par motif (période et filtres en cours).
function financeAnnuleesTitre(liste){
  const n={refaite:0,projet:0,cloture:0,avoir:0,partiel:0,autre:0}; let aVerifier=0;
  for(const inv of liste){ const m=financeAnnulationMotif(inv); if(m&&m.aVerifier)aVerifier++;
    if(m&&m.type==='projet'&&financeClotureDossier(inv))n.cloture++; else if(m&&n[m.type]!=null)n[m.type]++; else n.autre++; }
  const l=['Factures annulées ou abandonnées, par motif :',
    `• Annulées par avoir et refaites : ${n.refaite}`,
    `• Projet annulé (liste Trello ANNULATIONS ou étiquette annulation) : ${n.projet}`,
    `• Dossier clôturé (étiquette « clôture dossier ») : ${n.cloture}`,
    `• Annulées par avoir dans Pennylane : ${n.avoir}`,
    `• Avoir partiel, reste dû : ${n.partiel}`];
  if(n.autre)l.push(`• Autres : ${n.autre}`);
  if(aVerifier)l.push(`dont ${aVerifier} à vérifier (carte dans ANNULATIONS mais aucun avoir)`);
  l.push('Le total suit la période choisie en haut.');
  return financeEscHtml(l.join('\n')).replace(/\n/g,'&#10;');
}
// (10/12/2026, point compta) Chaque personne choisit les filtres affichés (mémorisé dans ce navigateur, par utilisateur).
const FINANCE_FILTRES_CHOIX=[['tout','Étape · Tout'],['all','Étape · À recouvrer'],['upcoming','Étape · À venir'],['a_relancer_onglet','Étape · À relancer'],['relancee','Étape · Relancé'],['late','Étape · En retard'],['partially_paid','Étape · Partiellement réglées'],['fin','Étape · Soldées / Annulées / Avoirs'],
  ['sit:promesse','Situation · Promesse de paiement'],['sit:report','Situation · Report projet'],['sit:litige','Situation · Litige'],['sit:douteux','Situation · Douteux'],['gcl','GCL'],['alexis','Alexis']];
const financeCleFiltresMasques=()=>`financeFiltresMasques:${commercialId||'anonyme'}`;
function financeFiltresMasques(){ try{ return new Set(JSON.parse(localStorage.getItem(financeCleFiltresMasques())||'[]')); }catch(e){ return new Set(); } }
function financeChoisirFiltres(){
  const m=financeFiltresMasques();
  document.getElementById('modal-title').textContent='Filtres affichés';
  document.getElementById('modal-body').innerHTML=`<p style="margin:0 0 10px;font-size:13px;color:var(--text-dim)">Coche les filtres que tu veux voir. Ce choix est mémorisé pour toi, sur ce navigateur. Un filtre masqué reste visible tant qu’il est sélectionné.</p>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 16px">${FINANCE_FILTRES_CHOIX.map(([k,l])=>`<label style="display:flex;gap:8px;align-items:center;font-size:13px;cursor:pointer"><input type="checkbox" data-filtre="${k}"${m.has(k)?'':' checked'}> ${l}</label>`).join('')}</div>`;
  document.getElementById('modal-footer').innerHTML=`<button type="button" class="btn-secondary" onclick="closeModal()">Annuler</button><button type="button" class="btn-primary" onclick="financeEnregistrerFiltres()">Enregistrer</button>`;
  document.getElementById('modal-overlay').style.display='flex';
}
function financeEnregistrerFiltres(){
  const masques=[...document.querySelectorAll('#modal-body input[data-filtre]')].filter((c)=>!c.checked).map((c)=>c.dataset.filtre);
  try{ localStorage.setItem(financeCleFiltresMasques(),JSON.stringify(masques)); }catch(e){}
  closeModal(); renderFinanceTabs();
}
function renderFinanceTabs(){
const masques=financeFiltresMasques();
const wrap=document.getElementById('finance-tabs');
if(!wrap)return;
const list=financeInvoicesCache.filter(financeMatchesPeriod);
const counts={all:list.filter(financeEstARecouvrer).length};
for(const key of Object.keys(PENNYLANE_TAB_STATUSES)){
counts[key]=list.filter((i)=>financeMatchesFilterKey(i,key)).length;
}
counts.douteux_manuel=list.filter((i)=>financeMatchesFilterKey(i,'douteux_manuel')).length;
counts.litige_manuel=list.filter((i)=>financeMatchesFilterKey(i,'litige_manuel')).length;
counts.report_projet=list.filter((i)=>financeMatchesFilterKey(i,'report_projet')).length;
for(const k of ['pas_de_date_tournage','gcl','promesse','alexis'])counts[k]=list.filter((i)=>financeMatchesFilterKey(i,k)).length;
counts.soldees=financeInvoicesCache.filter((i)=>(financeMatchesPeriod(i)||financeSoldeeHorsPeriodeFacture(i))&&financeMatchesFilterKey(i,'soldees')).length;
counts.a_relancer_onglet=list.filter((i)=>financeMatchesFilterKey(i,'a_relancer_onglet')).length;
counts.relancee=list.filter((i)=>financeMatchesFilterKey(i,'relancee')).length;
const etapeCle=[...financeActiveFilters][0]||'all';
const nEt=(k)=>list.filter((i)=>financeMatchesEtape(i,k)&&financeMatchesSituation(i)&&financeMatchesGroupes(i)).length;
const nSit=(x)=>list.filter((i)=>financeMatchesEtape(i,etapeCle,x)&&financeMatchesSituation(i,x)&&financeMatchesGroupes(i)).length;
const nGrp=(g,a)=>list.filter((i)=>financeMatchesEtape(i,etapeCle)&&financeMatchesSituation(i)&&financeMatchesGroupes(i,g,a)).length;
const bouton=(active,colKey,onclick,label,n,title,pressed)=>{
const c=FINANCE_TAB_COLOR[colKey]||FINANCE_TAB_COLOR.all;
const style=active?` style="background:${c.bg};color:${c.fg}"`:'';
const countStyle=active?` style="background:${c.fg};color:#fff"`:'';
return `<button type="button" class="finance-tab ${active?'active':''}"${style} onclick="${onclick}"${title?` title="${title}"`:''}${pressed!=null?` aria-pressed="${pressed}"`:''}>${label} <span class="finance-tab-count"${countStyle}>${n}</span></button>`;
};
const et=(k,l,t)=>(masques.has(k)&&etapeCle!==k)?'':bouton(etapeCle===k,k==='tout'?'all':k,`setFinanceFilter('${k}')`,l,nEt(k),t);
const sit=(x,l,colKey,t)=>(masques.has('sit:'+x)&&financeSituation!==x)?'':bouton(financeSituation===x,colKey,`setFinanceSituation('${x}')`,l,nSit(x),t);
const titreRangee=(t,sous)=>`<div style="width:118px;flex-shrink:0;padding-left:6px;padding-top:6px"><div style="font-size:9px;letter-spacing:1.4px;text-transform:uppercase;font-weight:700;color:var(--text-dim)">${t}</div><div style="font-size:10px;color:var(--text-muted)">${sous}</div></div>`;
const rangee='display:flex;align-items:flex-start;gap:4px;width:100%'; const boutons='display:flex;align-items:center;gap:4px;flex-wrap:wrap;flex:1 1 0;min-width:0'; // (07/12/2026) 2e ligne alignée sous les boutons
wrap.innerHTML=`
<div style="${rangee}">${titreRangee('Étape','automatique')}<div style="${boutons}">
${et('tout','Tout','Toutes les factures, soldées, annulées et avoirs compris')}
${et('all','À recouvrer',`À relancer + Relancé + En retard : factures en retard ou avec une échéance dans la quinzaine (${financeQuinzaineTexte()}). Hors « À venir » et hors factures en pause.`)}
${et('upcoming','À venir','Prochaine échéance après la quinzaine de travail (et promesses datées après la quinzaine)')}
${et('a_relancer_onglet','À relancer',`En retard, ou avec une échéance dans la quinzaine de travail (${financeQuinzaineTexte()}), et pas encore relancées pour leur échéance. Hors factures en pause.`)}
${et('relancee','Relancé','Relancées pour leur échéance en cours. Relance avant l’échéance (J-7, J-3) : jusqu’au jour de l’échéance. Facture en retard : de nouveau « À relancer » tous les 7 jours de retard (J+7, J+14…) tant que rien n’est payé. Promesse : jusqu’à 3 jours après la date promise. Hors factures en pause.')}
${et('late','En retard','Échéance dépassée, hors factures en pause')}
${et('partially_paid','Partiellement réglées','Une partie est payée, il reste un montant dû')}
${(()=>{ // (10/12/2026, point compta) Soldées, Annulées et Avoirs regroupés dans un menu déroulant
  const fin=[['soldees','Soldées',"Payées en totalité, ou notées soldées dans Trello (jamais les factures annulées ou refaites). Avec une période : l’acompte ou l’échéance daté dans la période est réglé, la facture est soldée avec son échéance dans la période, ou un paiement noté en commentaire Trello tombe dans la période. Une facture notée annulée ou refaite en commentaire va dans Annulées."],['cancelled','Annulées',financeAnnuleesTitre(list.filter((i)=>financeMatchesEtape(i,'cancelled')&&financeMatchesSituation(i)&&financeMatchesGroupes(i)))],['credit_note','Avoirs','Les avoirs eux-mêmes (documents Pennylane), pas les factures annulées']];
  const act=fin.find((x)=>x[0]===etapeCle); if(masques.has('fin')&&!act)return ''; const c=act?(FINANCE_TAB_COLOR[act[0]]||FINANCE_TAB_COLOR.all):null;
  return `<select class="finance-tab ${act?'active':''}" style="cursor:pointer;${act?`background:${c.bg};color:${c.fg};`:''}" onchange="if(this.value)setFinanceFilter(this.value)" title="${act?financeEscHtml(act[2]):'Factures soldées, annulées et avoirs'}"><option value="">${act?'':'Soldées · Annulées · Avoirs'}</option>${fin.map(([k,l,t])=>`<option value="${k}" title="${financeEscHtml(t)}"${etapeCle===k?' selected':''}>${l} (${nEt(k)})</option>`).join('')}</select>`; })()}
</div></div>
<div style="height:1px;background:var(--border-soft);width:100%;margin:2px 0"></div>
<div style="${rangee}">${titreRangee('Situation','Trello ou choix manuel')}<div style="${boutons}">
${sit('toutes','Toutes','all')}
${sit('promesse','Promesse de paiement','promesse','Promesse de paiement ou avis de virement reçu dans Trello, tant qu\'elle est d\'actualité. Ne met pas la facture en pause.')}
${sit('report','Report projet','report_projet','En pause : hors À relancer / À venir / retard, compté dans l\'encours')}
${sit('litige','Litige','litige_manuel','En pause, hors encours total')}
${sit('douteux','Douteux','douteux_manuel','En pause, hors encours total')}
<span style="width:1px;align-self:stretch;background:var(--border);margin:4px 6px"></span>
${masques.has('gcl')&&!financeGrpGcl?'':bouton(financeGrpGcl,'gcl','setFinanceFilter(\'gcl\')','GCL',nGrp(true,financeGrpAlexis),'Prélèvement GoCardless (étiquette GCL) ou échéancier Rubypayeur, hors soldées. Se cumule avec le reste.',financeGrpGcl)}
${masques.has('alexis')&&!financeGrpAlexis?'':bouton(financeGrpAlexis,'alexis','setFinanceFilter(\'alexis\')','Alexis',nGrp(financeGrpGcl,true),'Clients apportés par Alexis, hors soldées. Se cumule avec le reste.',financeGrpAlexis)}
${(etapeCle!=='all'||financeSituation!=='toutes'||financeGrpGcl||financeGrpAlexis)?`<button type="button" class="finance-tab" style="opacity:.7;margin-left:auto" onclick="financeReinitFiltres()" title="Revenir à « À recouvrer », toutes situations">Réinitialiser</button>`:''}
<button type="button" class="finance-tab" style="opacity:.7;${(etapeCle!=='all'||financeSituation!=='toutes'||financeGrpGcl||financeGrpAlexis)?'':'margin-left:auto'}" onclick="financeChoisirFiltres()" title="Choisir les filtres affichés (mémorisé pour toi)">⚙ Filtres</button>
</div></div>
`;
{ const inp=document.getElementById('finance-search'); if(inp&&!document.getElementById('finance-search-suggestions')){ const dl=document.createElement('datalist'); dl.id='finance-search-suggestions'; dl.innerHTML=['soldée','annulée','douteux','litige','report projet','gcl','alexis','partiel','avoir','à venir','en retard','1/2 payé','1/4 payé','upsell à régler'].map((m)=>`<option value="${m}">`).join(''); document.body.appendChild(dl); inp.setAttribute('list',dl.id); inp.type='search'; } }
}
// Filtrage complet (période + onglets + recherche) — factorisé pour être
// partagé entre l'affichage du tableau (renderFinanceInvoices) et l'export
// CSV (exportFinanceCsv, 09/2026) : l'export doit exporter exactement ce qui
// est affiché à l'écran au moment du clic, pas tout l'historique brut.
// Recherche globale (20/10/2026, demande Lina) : nom du client, n° de facture,
// contact OU statut. Les statuts retirés des onglets (Encaissée, Part. encaissée,
// Douteux, Annulée, Archivée, À vérifier) restent trouvables ici en tapant leur
// nom. Quand une recherche est saisie, elle porte sur TOUTES les factures de la
// période, quel que soit l'onglet actif (aucune donnée n'est masquée ni supprimée).
function financeNormTxt(s){ return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); }
const FINANCE_STATUTS_RECHERCHABLES=[
  {key:'paid', mots:['encaissee','soldee','payee','reglee']},
  {key:'partially_paid', mots:['partiellement encaissee','part. encaissee','part encaissee','partielle','partiel']},
  {key:'douteux_manuel', mots:['douteux','douteuse']},
  {key:'cancelled', mots:['annulee','annule']},
  {key:'archived', mots:['archivee','archive']},
  {key:'gcl', mots:['gcl','gocardless','prelevement']},
  {key:'promesse', mots:['promesse de paiement','promesse','avis de virement']},
  {key:'alexis', mots:['alexis']},
  {key:'litige_manuel', mots:['litige']},
  {key:'report_projet', mots:['report projet','report de projet','report']},
  {key:'late', mots:['en retard','retard']},
  {key:'upcoming', mots:['a venir']},
  {key:'credit_note', mots:['avoir']},
];
function financeStatutsPourRecherche(qn){
  if(qn.length<3)return [];
  return FINANCE_STATUTS_RECHERCHABLES.filter(s=>s.mots.some(m=>m.startsWith(qn))).map(s=>s.key);
}
// Onglets actifs (OU) : « À recouvrer » = À relancer + Relancé + En retard (09/12/2026).
function financeMatchesOnglets(inv){ let ok=false; for(const k of financeActiveFilters){ if(financeMatchesEtape(inv,k)){ ok=true; break; } } return ok&&financeMatchesSituation(inv)&&financeMatchesGroupes(inv); }
function financeAjouterFiltre(key){ if(key)setFinanceFilter(key); }
function financeReinitFiltres(){ financeActiveFilters=new Set(['all']); financeSituation='toutes'; financeGrpGcl=false; financeGrpAlexis=false; const inp=document.getElementById('finance-search'); if(inp)inp.value=''; renderFinanceTabs(); renderFinanceInvoices(); renderFinanceKpis(computeFinanceKpisFromCache()); }
function currentFilteredFinanceInvoices(){
  const qn=financeNormTxt(document.getElementById('finance-search')?.value||'');
  const statutsQ=financeStatutsPourRecherche(qn);
  return financeInvoicesCache.filter(inv=>{
    if(!financeMatchesPeriod(inv)&&!(financeActiveFilters.has('soldees')&&financeSoldeeHorsPeriodeFacture(inv)))return false;
    if(!qn)return financeMatchesOnglets(inv);
    if(!statutsQ.length)return financeMatchesOnglets(inv)&&financeNormTxt([inv.invoiceNumber,inv.customerName,inv.contactName,...(financeEtiquettes.get(String(inv.id))||[]).map((e)=>e.n)].join(' ')).includes(qn); // (04/11/2026) la recherche affine les onglets
    const texte=financeNormTxt([inv.invoiceNumber,inv.customerName,inv.contactName,...(financeEtiquettes.get(String(inv.id))||[]).map((e)=>e.n)].join(' ')).includes(qn);
    return texte||statutsQ.some(k=>financeMatchesFilterKey(inv,k));
  });
}
function renderFinanceInvoices(){
const wrap=document.getElementById('finance-invoices-table');
if(!wrap)return;
const priorityBtn=document.getElementById('finance-priority-btn');
if(priorityBtn){
const active=financeSortKey==='priority';
priorityBtn.classList.toggle('active',active);
document.getElementById('finance-priority-arrow').textContent=active?(financeSortDir===1?' ▲':' ▼'):'';
}
let list=currentFilteredFinanceInvoices();
if(!list.length){
wrap.innerHTML='<div class="idea-box-empty" style="padding:24px 0">Aucune facture à afficher — synchronisez Pennylane, ou ajustez les filtres.</div>';
return;
}
if(financeSortKey){
const dir=financeSortDir;
const sortVal=(inv)=>{
if(financeSortKey==='deadline')return inv.deadline||'';
if(financeSortKey==='retard')return inv.daysLate!=null?inv.daysLate:-Infinity;
if(financeSortKey==='montant')return inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
if(financeSortKey==='priority'){
// Score simple = montant restant dû × jours de retard — répond à
// "qu'est-ce que je traite en premier aujourd'hui", ce que le tri
// colonne par colonne ne peut pas faire (relevé dans l'audit UX v2) :
// une petite facture en retard depuis peu ne doit pas passer avant une
// grosse facture en retard depuis presque aussi longtemps. Les
// factures non en retard ou déjà soldées/en litige-suivi-à-part
// tombent en fin de liste (score -1) plutôt que de fausser le tri.
const resolved=inv.internalStatus==='solde'||FINANCE_STATUSES_SOLDEES.includes(inv.status);
if(resolved||inv.daysLate==null||inv.daysLate<=0)return -1;
const remaining=inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0);
return remaining*inv.daysLate;
}
return 0;
};
list=[...list].sort((a,b)=>{
const va=sortVal(a),vb=sortVal(b);
if(va<vb)return -1*dir;
if(va>vb)return 1*dir;
return 0;
});
}
else list=financeTriParEcheance(list); // (07/12/2026) ordre par défaut : échéance du jour, retards, puis prochaines échéances
wrap.innerHTML=`<table>
<thead><tr><th>Facture</th><th>Entreprise</th><th>Contact</th><th>Étape</th><th>Situation</th><th class="sortable-th" onclick="setFinanceSort('deadline')" title="Un point par échéance : vert réglée, rouge en retard, orange partielle, gris à venir. Détail et modification de la date dans la fiche.">Échéances${financeSortArrow('deadline')}</th><th class="sortable-th" onclick="setFinanceSort('retard')">Retard${financeSortArrow('retard')}</th><th class="sortable-th" onclick="setFinanceSort('montant')" title="Ce qu'il reste à payer sur la facture (le montant total est dans la fiche)">Reste dû TTC${financeSortArrow('montant')}</th></tr></thead>
<tbody>${list.map(inv=>`<tr class="finance-invoice-row" onclick="financeRowClick(event,'${inv.id}')">
<td><button type="button" class="finance-invoice-link" onclick="openFinanceInvoiceDetail('${inv.id}')">${inv.invoiceNumber||inv.id}</button>${financeLienTrelloHtml(inv)}${financeEmissionDateHtml(inv)}${financeEtiquettesInfoHtml(inv)}</td>
<td>${inv.customerName||'—'}${financeBadgesGroupeHtml(inv)}</td>
<td>${financeContactHtml(inv)}</td>
<td>${financeEtapeSelectHtml(inv)}${(()=>{ const m=financeAnnulationMotif(inv); return m?`<div style="font-size:11px;color:var(--text-dim);margin-top:2px">${financeEscHtml(m.court)}${m.aVerifier?`<span style=\"display:inline-block;margin-left:4px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;color:#c2410c;background:rgba(249,115,22,0.12)\">à vérifier : pas d'avoir</span>`:''}</div>`:''; })()}${financeDerniereRelanceHtml(inv)}${financeDernierCommentaireHtml(inv)}</td>
<td>${financeSituationSelectHtml(inv)}${financePromesseHtml(inv)}</td>
<td>${financeEcheancesResumeHtml(inv)}</td>
<td>${financeRetardBarHtml(inv)}</td>
<td style="font-weight:600;color:var(--accent)">${fmtCA(inv.remainingAmountTtc!=null?inv.remainingAmountTtc:inv.remainingAmount)}${financeExclusEncoursBadge(inv)}</td>
</tr>`).join('')}</tbody>
</table>`;
}
// Clic n'importe où sur la ligne = ouvre la fiche facture (avant : seul le
// n° de facture l'ouvrait). Les contrôles interactifs de la ligne (date,
// select de statut, pastilles d'échéance, bouton "+") gardent leur propre
// action et ne doivent PAS en plus ouvrir la fiche — d'où ce garde-fou sur
// l'élément cliqué plutôt qu'un stopPropagation sur chacun d'eux.
// (07/12/2026) Colonnes Étape (automatique) et Situation (menu : même enregistrement du statut qu'avant).
const FINANCE_ETAPE_AFF={a_venir:['À venir','#475569','#F1F5F9'],a_relancer:['À relancer','#b45309','var(--gold-dim)'],relance:['Relancé','var(--accent)','var(--accent-dim)'],solde:['Soldée','#15803d','var(--green-dim)'],annule:['Annulée','var(--text-dim)','var(--surface2)'],avoir:['Avoir','var(--text-dim)','var(--surface2)']};
function financeEtapeSelectHtml(inv,large){
  const e=financeEtapeDe(inv); const w=large?'max-width:200px':'min-width:110px';
  if(!e)return `<select class="form-select${large?'':' finance-inline-select'}" disabled style="${w};font-style:italic" title="Facture en pause : remettez la Situation sur « Aucune » pour changer l'étape"><option>En pause</option></select>`;
  if(e==='annule'||e==='avoir')return `<select class="form-select${large?'':' finance-inline-select'}" disabled style="${w}" title="Vient de Pennylane"><option>${FINANCE_ETAPE_AFF[e][0]}</option></select>`;
  const val={a_venir:'a_venir',a_relancer:'a_relancer',relance:'en_cours',solde:'solde'}[e];
  const opts=[['a_venir','À venir'],['a_relancer','À relancer'],['en_cours','Relancé'],['solde','Soldée']];
  const a=FINANCE_ETAPE_AFF[e];
  return `<select class="form-select${large?'':' finance-inline-select'}" style="${w};color:${a[1]};font-weight:700" title="Calculée automatiquement ; un choix à la main tient jusqu'à la prochaine relance notée dans Trello" onchange="patchFinanceInvoice('${inv.id}',{internalStatus:this.value})">${opts.map(([v,l])=>`<option value="${v}" ${v===val?'selected':''}>${l}</option>`).join('')}</select>`;
}
function financeEtapeBadgeHtml(inv){
  const e=financeEtapeDe(inv);
  if(!e)return `<span style="font-size:12px;color:var(--text-muted);font-style:italic" title="Situation en pause : hors À relancer, À venir et retard">En pause</span>`;
  const a=FINANCE_ETAPE_AFF[e]; return `<span style="display:inline-block;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:700;color:${a[1]};background:${a[2]};white-space:nowrap">${a[0]}</span>`;
}
function financeSituationSelectHtml(inv,large){
  const x=financeSituationDe(inv); const e=financeEtapeDe(inv); const w=large?'max-width:220px':'min-width:120px';
  if(e==='solde'||e==='annule'||e==='avoir')return `<select class="form-select${large?'':' finance-inline-select'}" disabled style="${w};color:var(--text-muted)" title="Facture soldée, annulée ou avoir"><option>—</option></select>`;
  const val={promesse:'promesse_paiement',report:'report_projet',pdt:'pas_de_date_tournage',litige:'litige',douteux:'douteux'}[x]||'aucune';
  const opts=[['aucune','Aucune'],['promesse_paiement','Promesse de paiement'],['report_projet','Report projet'],['litige','Litige'],['douteux','Douteux']];
  // « Aucune » : la facture reprend son étape automatique (statut de phase « À relancer », recalculé tout de suite).
  return `<select class="form-select${large?'':' finance-inline-select'}" style="color:${val==='aucune'?'var(--text-dim)':(FINANCE_STATUS_COLOR[val]||'inherit')};${w}" title="« Aucune » : la facture suit son étape" onchange="patchFinanceInvoice('${inv.id}',this.value==='aucune'?{internalStatus:'a_relancer',statutAuto:true}:{internalStatus:this.value})">${opts.map(([v,l])=>`<option value="${v}" ${v===val?'selected':''}>${l}</option>`).join('')}</select>`;
}
function financeBadgesGroupeHtml(inv){
  const b=[]; if(financeEstGcl(inv))b.push(['GCL','#0284c7','rgba(14,165,233,0.12)']); if(financeApporteur(inv)==='alexis')b.push(['Alexis','#0d9488','rgba(20,184,166,0.12)']);
  return b.map(([l,c,bg])=>` <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;color:${c};background:${bg};white-space:nowrap">${l}</span>`).join('');
}
function financeRowClick(event,invId){
if(event.target.closest('button,select,input,a,label'))return;
openFinanceInvoiceDetail(invId);
}
// Colonnes Éch. 2/3/4 : une pastille de couleur (statut d'échéance, cf.
// Paramètres > Recouvrement) plutôt que date+montant en clair — reste léger
// visuellement même pour les factures qui n'ont que 2 ou 3 tranches (la
// majorité). Le détail complet (date, montant, solde) est dans le title au
// survol, et l'édition reste dans la fiche facture (clic = ouvre la fiche).
// Depuis 09/2026, la date est aussi affichée en petit sous la pastille
// (demande Lina, notes manuscrites) — texte discret, même gabarit que
// financeEmissionDateHtml ci-dessus, pour ne pas surcharger le tableau.
// idx 0/1/2 = échéance 2/3/4 (l'échéance 1 reste la colonne "Éch. 1" ci-
// dessus, c'est la deadline Pennylane) ; une 5e tranche éventuelle (rare)
// n'est pas cachée silencieusement : elle apparaît en badge "+N" sur la
// dernière colonne plutôt que de rajouter une colonne par tranche possible.
// Case vide (pas encore de tranche à ce rang) : bouton "+" qui ouvre le
// popover d'ajout rapide (cf. openFinanceInstallmentQuickAdd) directement
// depuis le tableau, sans passer par la fiche facture complète.
// Pastille de statut de l'échéance 1 (= la deadline principale), affichée à
// côté de la date dans le tableau — même logique que financeInstallmentCellHtml
// ci-dessous pour 2/3/4, mais toujours visible (l'échéance 1 existe toujours,
// pas de bouton "+" nécessaire) : ouvre la fiche pour l'éditer, comme les
// autres pastilles, la modification en direct se fait via la pastille complète
// dans la fiche détail.
function financeDeadlineDotHtml(inv){
{ const a1=financeAcomptesAuto(inv)[0]; if(a1&&!inv.deadlineStatusColor&&(financeAcomptesAuto(inv).length>1||a1.trello))return financeAcompteDotHtml(inv,a1,false); }
const color=inv.deadlineStatusColor||'var(--text-muted)';
const label=inv.deadlineStatusLabel||'—';
const title=`${label} — échéance 1`.replace(/"/g,'&quot;');
return `<button type="button" class="finance-installment-dot" style="background:${color}" title="${title}" onclick="openFinanceInvoiceDetail('${inv.id}')"></button>`;
}
// (03/11/2026, Lina) Échéancier lu dans Pennylane (mention de la facture), complété par Trello (« 1/2 payé »…) :
// affiché dans les colonnes Éch. 1 à 4 quand aucune échéance n'a été saisie à la main (ex. F7479).
const FINANCE_ACOMPTE_ETAT={annulee:['Annulée (avoir)','#9ca3af'],soldee:['Réglé','#16a34a'],partielle:['Partiellement réglé','#d97706'],en_retard:['En retard','#dc2626'],a_venir:['À venir','#64748b'],inconnu:['État inconnu','#64748b']};
// ── Relances (05/11/2026, Lina) ──
// Commentaires Trello de Fatima Louzi par facture (renvoyés par /finance/a-verifier).
// Une relance de moins de 7 jours (commentaire de Fatima ou relance saisie au dashboard)
// met la facture dans l'onglet « Relancé » ; passé 7 jours sans paiement, elle revient
// dans « À relancer ». Les commentaires ne changent jamais le statut de la facture.
const FINANCE_DELAI_RELANCE_JOURS=7;
function financeEscHtml(s){ return String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function financeCommentairesFatima(inv){ return financeFatima.get(String(inv&&inv.id))||[]; }
function financeDerniereRelance(inv){
  let best=null;
  for(const c of financeCommentairesFatima(inv)){ if(c.promesse&&!c.relance&&c.date&&financePromesseTenue(inv,c.date))continue; /* (07/12/2026) promesse tenue : on passe à l'échéance suivante */ if((c.relance||c.promesse)&&c.date&&(!best||c.date>best.date))best={date:c.date,canal:c.canal||null,a:c.a||null,promesse:!!c.promesse&&!c.relance,dp:c.dp||null}; }
  if(inv&&inv.lastRelanceAt&&(!best||String(inv.lastRelanceAt)>best.date))best={date:String(inv.lastRelanceAt),canal:null};
  return best;
}
// Relance « récente » (règles du point compta du 10/12/2026, détail dans la fonction).
function financeRelanceRecente(inv){ const d=financeDerniereRelance(inv); if(!d)return false; const t=new Date(d.date).getTime(); if(isNaN(t))return false;
  const auj=financeIsoJour(financeMaintenant()), jourRel=financeIsoJour(new Date(t));
  if(jourRel<FINANCE_DEBUT_REGLES){ // règles d'avant le 11/12/2026
    if(d.promesse){ if(d.dp)return financeMaintenant().getTime()<new Date(String(d.dp).slice(0,10)+'T23:59:59').getTime()+86400000; return financeMaintenant().getTime()-t<FINANCE_DELAI_RELANCE_JOURS*86400000; }
    const r0=financeDateEcheanceRef(inv); return !r0||jourRel>=financeJourPlus(r0,-14); }
  // Promesse : jusqu'à 3 jours après la date annoncée (sans date : 3 jours après la promesse).
  if(d.promesse)return auj<financeJourPlus(d.dp?String(d.dp).slice(0,10):jourRel,FINANCE_DELAI_PROMESSE_JOURS);
  const ref=financeDateEcheanceRef(inv);
  if(ref&&jourRel<financeJourPlus(ref,-14))return false; // relance trop ancienne pour cette échéance
  // (10/12/2026, point compta) Relance AVANT l'échéance (J-7, J-3) : « Relancé » jusqu'au jour de l'échéance ; non réglée
  // ce jour-là → « À relancer ». Échéance déjà passée : « À relancer » tous les 7 jours de retard (J+7, J+14, J+21…) ;
  // une relance vaut jusqu'au palier suivant (échéance le 01/12, relance le 04/12 → « À relancer » le 08/12).
  if(!ref)return auj<financeJourPlus(jourRel,FINANCE_DELAI_RELANCE_JOURS);
  if(jourRel<ref)return auj<ref;
  const ecart=Math.round((new Date(jourRel+'T12:00:00')-new Date(ref+'T12:00:00'))/86400000);
  return auj<financeJourPlus(ref,FINANCE_DELAI_RELANCE_JOURS*(Math.floor(ecart/FINANCE_DELAI_RELANCE_JOURS)+1)); }
// Statuts « de phase » (25/11/2026) : la facture suit la quinzaine et les relances.
const FINANCE_STATUTS_PHASE=['','a_relancer','a_venir','en_cours','promesse_paiement'];
function financeEnRetardARelancer(inv){ return financeEstARecouvrer(inv)&&FINANCE_STATUTS_PHASE.includes(inv.internalStatus||'')&&(inv.daysLate||0)>0; }
// Pas encore en retard, mais une échéance non réglée tombe dans la quinzaine de travail.
function financeAEcheanceQuinzaine(inv){ return financeEstARecouvrer(inv)&&FINANCE_STATUTS_PHASE.includes(inv.internalStatus||'')&&!((inv.daysLate||0)>0)&&financeDansQuinzaine(inv); }
// (01/12/2026) Promesse de paiement datée : promesse après la quinzaine → « À venir », même si
// la facture est en retard ; promesse dans la quinzaine (ou dépassée) → « À relancer ».
// Date lue dans le commentaire Trello de la promesse. Sans date : règle habituelle.
function financeDatePromesse(inv){ if(!inv||inv.internalStatus!=='promesse_paiement')return null; { const p=financePromesseActive(inv); if(p&&p.dp)return String(p.dp).slice(0,10); } const d=financeDerniereRelance(inv); return d&&d.promesse&&d.dp?String(d.dp).slice(0,10):null; }
function financePromesseApresQuinzaine(inv){ const dp=financeDatePromesse(inv); return !!dp&&dp>financeQuinzaine().fin; }
function financePromesseDansQuinzaine(inv){ const dp=financeDatePromesse(inv); return !!dp&&dp<=financeQuinzaine().fin; }
function financeDansListeARelancer(inv){ { const m=financeEtapeManuelle(inv); if(m&&financeEstARecouvrer(inv))return m!=='a_venir'; } if(financePromesseApresQuinzaine(inv))return false; return financeEnRetardARelancer(inv)||financeAEcheanceQuinzaine(inv)||(financeEstARecouvrer(inv)&&financePromesseDansQuinzaine(inv)); }
// (07/12/2026) Étape choisie à la main dans le menu « Étape » : elle tient jusqu'à ce qu'une relance plus
// récente soit notée dans Trello (ou qu'on la change). Seuls les choix faits à partir de cette version
// comptent, pour ne pas figer les anciens statuts posés à la main avant les deux colonnes.
const FINANCE_ETAPE_MANUELLE_DEPUIS='2026-12-07T13:30:00Z';
function financeEtapeManuelle(inv){
  if(!inv||!inv.statutManuelLe||String(inv.statutManuelLe)<FINANCE_ETAPE_MANUELLE_DEPUIS)return null;
  const m={a_relancer:'a_relancer',a_venir:'a_venir',en_cours:'relance'}[inv._statutOrigine!==undefined?inv._statutOrigine:inv.internalStatus]; if(!m)return null;
  const d=financeDerniereRelance(inv); if(d&&String(d.date)>String(inv.statutManuelLe))return null;
  return m;
}
function financeEstARelancer(inv){ { const m=financeEtapeManuelle(inv); if(m&&financeEstARecouvrer(inv))return m==='a_relancer'; } if(financePromesseAncienne(inv))return financeDansListeARelancer(inv)&&(!financeRelanceRecente(inv)||financePromesseDansQuinzaine(inv))&&(inv.internalStatus!=='promesse_paiement'||financePromesseDansQuinzaine(inv)); // règle du 01/12 pour les promesses d'avant le 11/12
  return financeDansListeARelancer(inv)&&!financeRelanceRecente(inv)&&!financePromesseActive(inv)&&inv.internalStatus!=='promesse_paiement'; } // (10/12/2026, Marion) promesse en cours : pas « À relancer » ; à J+2 de la date promise sans paiement → « À relancer » (remplace la règle compta du 01/12 « promesse dans la quinzaine → À relancer ») // (07/12/2026) promesse d'actualité : seulement dans « Promesse », sauf date promise dans la quinzaine (règle compta du 01/12)
// Onglet « Relancé » (05/11/2026, Lina) : toute facture à recouvrer relancée il y a moins de 7 jours,
// quel que soit son statut (report projet, pas encore échue…).
function financeEstRelancee(inv){ { const m=financeEtapeManuelle(inv); if(m&&financeEstARecouvrer(inv))return m==='relance'; } return financeEstARecouvrer(inv)&&inv.internalStatus!=='report_projet'&&inv.internalStatus!=='pas_de_date_tournage'&&financeRelanceRecente(inv)&&!(financePromesseAncienne(inv)&&financePromesseDansQuinzaine(inv))&&financeDansListeARelancer(inv); } // (10/12/2026) promesse en cours : « Relancé » jusqu'à J+1 de la date promise // (08/12/2026, Biomunex) échéance relancée puis réglée, prochaine après la quinzaine : « À venir », plus « Relancé » // promesse dans la quinzaine : dans « À relancer » (01/12/2026)
function financeDerniereRelanceHtml(inv){ const d=financeDerniereRelance(inv); if(!d)return ''; if(d.promesse&&financePromesseActive(inv))return ''; /* (07/12/2026) déjà affichée par financePromesseHtml */ return `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">${d.promesse?'Promesse':'Relancé'} le ${formatDateFR(String(d.date).slice(0,10))}${d.promesse&&d.dp?' (paiement annoncé le '+formatDateFR(String(d.dp))+')':''}${d.canal?' ('+financeEscHtml(d.canal)+')':''}${d.a?' · '+financeEscHtml(d.a):''}</div>`; }
// Dernier commentaire utile de la carte Trello, avec son auteur (05/11/2026, Lina) — sauf si c'est la relance déjà affichée.
function financeDernierCommentaireHtml(inv){ const c=financeCommentairesFatima(inv)[0]; if(!c||!c.date)return ''; const d=financeDerniereRelance(inv); if(d&&d.date===c.date)return ''; const t=String(c.texte||''); return `<div title="${financeEscHtml(t)}" style="font-size:11px;color:var(--text-muted);margin-top:2px;max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Dernier com. ${formatDateFR(String(c.date).slice(0,10)).slice(0,5)} · ${financeEscHtml(c.a||'Trello')} : ${financeEscHtml(t)}</div>`; }
function financeFatimaHtml(inv){
  if(!inv)return '';
  const cs=financeCommentairesFatima(inv).slice(0,3); const ra=inv._retardAcompte; const d=financeDerniereRelance(inv);
  if(!ra)return '';
  let h='<div class="finance-detail-section" style="border-left:3px solid #0d9488;padding-left:10px"><div class="form-label">Relances</div>';
  if(ra)h+=`<div style="font-size:12px;margin:2px 0"><strong>Échéance n°${ra.rang||'?'} échue le ${formatDateFR(String(ra.date).slice(0,10))}</strong> · ${d&&String(d.date).slice(0,10)>=String(ra.date).slice(0,10)?'relancée le '+formatDateFR(String(d.date).slice(0,10)):'pas encore relancée'}</div>`;
  return h+'</div>';
}
// Acompte échu et non payé : la facture est en retard (à relancer), même si l'échéance
// finale n'est pas passée (05/11/2026, Lina). La première échéance non réglée datée fait foi.
function financeAppliquerRetardAcomptes(){
  const auj=financeMaintenant(); auj.setHours(0,0,0,0);
  for(const inv of financeInvoicesCache){
    if(inv._daysLateOrigine===undefined)inv._daysLateOrigine=inv.daysLate;
    inv.daysLate=inv._daysLateOrigine; inv._retardAcompte=null;
    if(financeDateCalcul&&inv.deadline){ const j=Math.floor((auj-new Date(String(inv.deadline).slice(0,10)+'T00:00:00'))/86400000); inv.daysLate=j>0?j:0; } // projection : retard recalculé au jour choisi
    if(!(Number(inv.remainingAmountTtc)>0.5))continue;
    // (07/12/2026, F1111) Paiement partiel d'après Trello : le retard part de la 1re échéance prévue que les
    // paiements reçus ne couvrent pas entièrement (date dépassée = argent manquant = retard).
    { const sp=financeSituerPartiel(inv); if(sp&&sp.sit.length){ const prem=sp.sit.find((x)=>x.du>0.01);
        if(prem&&prem.a.date){ const j=Math.floor((auj-new Date(String(prem.a.date).slice(0,10)+'T00:00:00'))/86400000); inv.daysLate=j; inv.retardEcheanceDue=String(prem.a.date).slice(0,10); if(j>0)inv._retardAcompte={rang:prem.a.rang||null,date:prem.a.date}; continue; } } }
    // (01/12/2026, F7542) Échéancier entièrement daté : le retard se calcule sur la 1re
    // échéance non réglée, et plus sur la date d'échéance de la facture dans Pennylane
    // (souvent celle du 1er acompte). Ex. 1er acompte réglé (« 1/2 payé »), 2e acompte au
    // 30/12 : la facture n'est pas en retard.
    { const ac=financeAcomptesAuto(inv); const prem=ac.find((a)=>a.etat!=='soldee');
      if(ac.length&&prem&&prem.date&&ac.every((a)=>a.date||a.etat==='soldee')){
        const j=Math.floor((auj-new Date(String(prem.date).slice(0,10)+'T00:00:00'))/86400000);
        inv.daysLate=j; inv.retardEcheanceDue=String(prem.date).slice(0,10); if(j>0)inv._retardAcompte={rang:prem.rang||null,date:prem.date};
        continue; } }
    for(const a of financeAcomptesAuto(inv)){
      if(a.etat==='soldee'||!a.date)continue;
      const j=Math.floor((auj-new Date(String(a.date).slice(0,10)+'T00:00:00'))/86400000);
      if(j>0&&j>(inv.daysLate||0)){ inv.daysLate=j; inv._retardAcompte={rang:a.rang||null,date:a.date}; }
      break;
    }
  }
}
// Statut « Relancé » (05/11/2026, Lina) : une facture relancée il y a moins de 7 jours
// (commentaire de Fatima dans Trello ou relance saisie) passe « Relancé » ; sans paiement,
// elle repasse « À relancer » au bout de 7 jours. Affichage seulement, rien n'est écrit en base.
function financeAppliquerStatutRelance(){
  for(const inv of financeInvoicesCache){
    const st=inv.internalStatus||'';
    if(st!==''&&st!=='a_relancer'&&st!=='a_venir'&&st!=='en_cours'&&st!=='promesse_paiement')continue;
    if(inv.statutManuelLe){ const dm=financeDerniereRelance(inv); if(!dm||String(dm.date)<=String(inv.statutManuelLe))continue; } // statut choisi à la main : seule une relance plus récente le fait bouger
    if(!(Number(inv.remainingAmountTtc)>0.5))continue;
    // (07/12/2026) Le statut affiché = le filtre : « Promesse de paiement » tant que la promesse est d'actualité.
    if(financePromesseActive(inv)){ if(st!=='promesse_paiement'){ inv.internalStatus='promesse_paiement'; inv._statutRelanceAuto=true; } continue; }
    if(financeRelanceRecente(inv)&&financeDansListeARelancer(inv)){ const d=financeDerniereRelance(inv); const cible=d&&d.promesse?'':'en_cours'; if(st!==cible){ inv.internalStatus=cible; inv._statutRelanceAuto=true; } }
    else if(st==='promesse_paiement'||(st==='en_cours'&&((inv.daysLate||0)>0||!financeDansListeARelancer(inv)))){ inv.internalStatus=''; inv._statutRelanceAuto=true; } // promesse dépassée / relance ancienne : suivi normal (À relancer / À venir)
  }
}
// ── QUINZAINE DE TRAVAIL (25/11/2026, stabilisation ; 09/12/2026 : chaque lundi) ──────
// La compta reçoit CHAQUE LUNDI le fichier de ce qui est à recouvrer sur les 15 prochains
// jours : la quinzaine va du lundi au dimanche de la semaine suivante et repart chaque
// lundi (glissante). Ex. : lundi 07/12 → du 07/12 au 20/12 ; lundi 14/12 → du 14/12 au 27/12.
// (Avant le 09/12/2026 : seulement les lundis de semaine ISO impaire.)
function financeIsoJour(d){ return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function financeSemaineIso(d){ const t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())); const j=t.getUTCDay()||7; t.setUTCDate(t.getUTCDate()+4-j); const an=new Date(Date.UTC(t.getUTCFullYear(),0,1)); return Math.ceil(((t-an)/86400000+1)/7); }
let financeQuinzaineCache=null;
function financeQuinzaine(ref){
  const d=ref?new Date(ref):financeMaintenant(); d.setHours(0,0,0,0);
  const cle=financeIsoJour(d);
  if(!ref&&financeQuinzaineCache&&financeQuinzaineCache.cle===cle)return financeQuinzaineCache.q;
  const lundi=new Date(d); lundi.setDate(d.getDate()-((d.getDay()+6)%7));
  const fin=new Date(lundi); fin.setDate(lundi.getDate()+13);
  const q={debut:financeIsoJour(lundi),fin:financeIsoJour(fin)};
  if(!ref)financeQuinzaineCache={cle,q};
  return q;
}
function financeQuinzaineTexte(){ const q=financeQuinzaine(); return `du ${formatDateFR(q.debut).slice(0,5)} au ${formatDateFR(q.fin).slice(0,5)}`; }
// Reste dû non soldé (filtres GCL et Alexis).
function financeResteOuvert(inv){ const r=Number(inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0))||0; return r>1&&inv.internalStatus!=='solde'&&!(inv.status&&FINANCE_HORS_RECOUVREMENT.includes(inv.status)); }
// Prélèvement GoCardless : étiquette « GCL » (ou « CGL ») sur la carte Trello.
// ── Promesse de paiement (07/12/2026) ─────────────────────────────────────────
// Dernière promesse (« va régler le 15/12 », « virement sera effectué vendredi 4 décembre ») ou
// avis de virement reçu, lue dans tous les commentaires de la carte. La facture reste dans le filtre
// tant qu'elle n'est pas soldée (« Soldée le … » ou « virement reçu » dans Trello).
// (07/12/2026) Factures en plusieurs échéances : une promesse vaut pour l'échéance qui était due
// quand elle a été faite (la première pas encore réglée à cette date). Quand CETTE échéance est
// réglée, la promesse est tenue et ne s'affiche plus : on suit l'échéance suivante normalement
// (relance, quinzaine, nouvelle promesse…). Échéance réglée sans date connue = réglée avant.
// (08/12/2026) L'échéance visée se lit d'abord dans la promesse : numéro cité (« avis de virement 2/4 »), sinon
// montant annoncé égal à une échéance encore due à cette date ; à défaut, la première échéance due à cette date.
function financeRangPromesse(inv,dateCom,p){
  const ac=financeAcomptesAuto(inv).filter((a)=>a.type!=='reste'); if(ac.length<2)return null;
  const jour=String(dateCom||'').slice(0,10);
  const due=(a)=>!(a.etat==='soldee'&&(!a.payeLe||String(a.payeLe).slice(0,10)<jour));
  let i=-1;
  if(p&&Array.isArray(p.rang)&&Number(p.rang[1])===ac.length&&ac[Number(p.rang[0])-1])i=Number(p.rang[0])-1;
  if(i<0&&p&&p.montant>0)i=ac.findIndex((a)=>due(a)&&Math.abs((Number(a.montant)||0)-p.montant)<=1);
  if(i<0)i=ac.findIndex(due);
  if(i<0)return {rang:null,total:ac.length,tenue:true};
  return {rang:i+1,total:ac.length,tenue:ac[i].etat==='soldee'};
}
function financePromesseTenue(inv,dateCom,p){ const r=financeRangPromesse(inv,dateCom,p); return !!(r&&r.tenue); }
// (07/12/2026) Litiges (stand-by Forbes) et douteux (procédures) : jamais dans « Promesse de paiement ».
const FINANCE_HORS_PROMESSE=['litige','douteux','report_projet','pas_de_date_tournage']; // (07/12/2026) pauses : la pause l'emporte sur la promesse // report projet aussi ; « Pas de date de tournage » reste dans le filtre
// Promesse « courante » : la dernière, pas encore tenue (sert aussi au badge « Promesse non tenue »).
function financePromesseCourante(inv){ if(!inv||!financeResteOuvert(inv)||FINANCE_HORS_PROMESSE.includes(inv.internalStatus))return null; const p=financePromesses.get(String(inv.id)); if(!p||financePromesseTenue(inv,p.date,p))return null; if(inv.statutManuelLe&&inv._statutOrigine!=='promesse_paiement'&&String(inv.statutManuelLe)>String(p.date))return null; /* situation changée à la main après la promesse */ return p; }
// (08/12/2026) Promesse « d'actualité » : elle reste dans « Promesse de paiement » jusqu'à la mise à jour du solde —
// « virement reçu », « Soldée le », « n/m le JJ/MM » pour l'échéance visée, échéance réglée dans Pennylane —
// ou jusqu'à une nouvelle relance (la promesse n'a pas été tenue, côté serveur). Promesse datée : jusqu'à sa
// date, puis « Promesse non tenue » et retour au suivi normal.
// (10/12/2026, point compta) Une promesse tient 3 jours après la date annoncée (le virement met quelques jours à
// arriver) : virement promis le 15 → « Promesse non tenue » et retour en « À relancer » le 18 sans paiement.
// Sans date : 3 jours après la promesse.
const FINANCE_DELAI_PROMESSE_JOURS=3;
// (10/12/2026, Marion) Les nouvelles règles (point compta du 10/12) ne valent que pour les relances et promesses notées
// à partir du 11/12/2026. Les plus anciennes gardent les règles d'avant : « Relancé » jusqu'au paiement, promesse
// datée jusqu'à sa date, promesse sans date sans limite, promesse dans la quinzaine → « À relancer » (01/12).
const FINANCE_DEBUT_REGLES='2026-12-11';
const financeAvantRegles=(d)=>!!d&&String(d).slice(0,10)<FINANCE_DEBUT_REGLES;
function financePromesseAncienne(inv){ const p=financePromesseCourante(inv); return !!p&&financeAvantRegles(p.date); }
function financeJourPlus(d,n){ const x=new Date(String(d).slice(0,10)+'T12:00:00'); x.setDate(x.getDate()+n); return financeIsoJour(x); }
function financePromesseActive(inv){ const p=financePromesseCourante(inv); if(!p)return null; if(p.avis)return p;
  if(financeAvantRegles(p.date))return !p.dp||String(p.dp).slice(0,10)>=financeIsoJour(financeMaintenant())?p:null; // règle d'avant le 11/12
  if(!p.dp)return p.date&&financeJourPlus(p.date,FINANCE_DELAI_PROMESSE_JOURS)>financeIsoJour(financeMaintenant())?p:null;
  return financeJourPlus(p.dp,FINANCE_DELAI_PROMESSE_JOURS)>financeIsoJour(financeMaintenant())?p:null; }
function financeEnPromesse(inv){ return !!financePromesseActive(inv)||(financeResteOuvert(inv)&&inv.internalStatus==='promesse_paiement'&&!FINANCE_HORS_PROMESSE.includes(inv.internalStatus)); }
function financePromesseNonTenue(inv){ const p=financePromesseCourante(inv); if(!p||p.avis||!p.dp)return false; if(financeAvantRegles(p.date))return String(p.dp).slice(0,10)<financeIsoJour(financeMaintenant()); return financeJourPlus(p.dp,FINANCE_DELAI_PROMESSE_JOURS)<=financeIsoJour(financeMaintenant()); }
function financePromesseHtml(inv){
  const p=financePromesseCourante(inv); if(!p)return ''; if(!financePromesseActive(inv)&&!financePromesseNonTenue(inv))return ''; // promesse sans date expirée : plus affichée
  const le=formatDateFR(String(p.date).slice(0,10)); const qui=p.a?' · '+financeEscHtml(p.a):''; const titre=financeEscHtml(p.texte||'');
  const r=financeRangPromesse(inv,p.date,p); const ech=(p.montant>0?` · ${fmtCA(p.montant)}`:'')+(r&&r.rang?` · échéance ${r.rang}/${r.total}`:'');
  if(p.avis)return `<div title="${titre}" style="font-size:11px;color:#0d9488;margin-top:2px">Avis de virement reçu le ${le}${ech} · en attente de confirmation${qui}</div>`;
  if(financePromesseNonTenue(inv))return `<div title="${titre}" style="font-size:11px;margin-top:2px"><span style="display:inline-block;padding:1px 6px;border-radius:999px;background:var(--red-dim);color:#dc2626;font-weight:600">Promesse non tenue</span> <span style="color:var(--text-muted)">paiement annoncé le ${formatDateFR(String(p.dp).slice(0,10))} (promesse du ${le}${ech})${qui}</span></div>`;
  return `<div title="${titre}" style="font-size:11px;color:#0d9488;margin-top:2px">Promesse du ${le}${ech}${p.dp?' · paiement annoncé le '+formatDateFR(String(p.dp).slice(0,10)):''}${qui}</div>`;
}
function financeEstGcl(inv){ const k=String(inv.id); if(financeGclAnnule.has(k))return false; return financeGcl.has(k)||(financeEtiquettes.get(k)||[]).some((e)=>/^\s*(gcl|cgl)\b/i.test(e.n||'')); }
function financeApporteur(inv){ return financeNormTxt(inv&&inv.apporteur||''); }
// Toutes les échéances d'une facture, dans l'ordre : échéancier Pennylane (mention
// spéciale) s'il existe, sinon échéance de la facture puis échéances ajoutées.
function financeEcheancesToutes(inv){
  const ac=financeAcomptesAuto(inv);
  if(ac.length)return ac.map((a)=>({src:'pennylane',rang:a.rang,regle:a.etat==='soldee',date:a.date?String(a.date).slice(0,10):null,manuelLe:a.dateModifieeLe||null}));
  const reste=Number(inv.remainingAmountTtc)||0;
  const its=(inv.installments||[]).slice().sort((x,y)=>String(x.dueDate||'').localeCompare(String(y.dueDate||'')));
  const regleLib=(l)=>/r[ée]gl|sold/i.test(l||'');
  const out=[{src:'facture',regle:reste<=1||(its.length>0&&regleLib(inv.deadlineStatusLabel)),date:inv.deadline?String(inv.deadline).slice(0,10):null,manuelLe:inv.deadlineManualAt||null}];
  for(const it of its)out.push({src:'echeance',id:it.id,regle:reste<=1||!(Number(it.solde)>0.5)||regleLib(it.statusLabel),date:it.dueDate?String(it.dueDate).slice(0,10):null,manuelLe:it.updatedAt||null});
  return out;
}
// Une échéance non réglée tombe dans la quinzaine en cours (ou une date de prélèvement
// GCL qui n'a pas pu être reportée sur une échéance précise).
function financeDansQuinzaine(inv){
  const q=financeQuinzaine(); const dans=(d)=>!!d&&d>=q.debut&&d<=q.fin;
  if(financeEcheancesToutes(inv).some((e)=>!e.regle&&dans(e.date)))return true;
  const g=inv._gcl; return !!(g&&!g.applique&&(g.dates||[]).some(dans));
}
// Dates de prélèvement GCL lues dans Trello (25/11/2026) : la 1re date va sur la
// 1re échéance, la 2e sur la 2e… quand il y a autant de dates que d'échéances et une
// seule facture due sur la carte. Sinon rien n'est modifié : les dates sont affichées
// sur la fiche. Une date saisie à la main APRÈS le commentaire GCL reste prioritaire.
// Affichage seulement : rien n'est écrit en base, ni dans Trello, ni dans Pennylane.
function financeAppliquerGcl(){
  const auj=financeIsoJour(financeMaintenant());
  for(const inv of financeInvoicesCache){
    if(inv._deadlineOrigine!==undefined)inv.deadline=inv._deadlineOrigine;
    for(const it of (inv.installments||[]))if(it._dueOrigine!==undefined)it.dueDate=it._dueOrigine;
    if(inv._daysLateServeur===undefined){ inv._daysLateServeur=inv.daysLate; inv._retardDueServeur=inv.retardEcheanceDue; inv._retardNumServeur=inv.retardEcheanceNum; }
    inv.daysLate=inv._daysLateServeur; inv._daysLateOrigine=inv._daysLateServeur; inv.retardEcheanceDue=inv._retardDueServeur; inv.retardEcheanceNum=inv._retardNumServeur;
    inv._gcl=null; inv._deadlineGcl=false;
    const g=financeGcl.get(String(inv.id)); if(!g)continue;
    const dates=(g.dates||[]).filter(Boolean);
    inv._gcl={dates,montants:g.montants||[],le:g.le||null,texte:g.texte||'',source:g.source||'gcl',applique:false,mode:null,raison:''};
    if(!dates.length){ inv._gcl.raison='aucun commentaire « GCL » avec des dates sur la carte'; continue; }
    if(!financeResteOuvert(inv))continue;
    if((g.facturesCarte||1)>1){ inv._gcl.raison='plusieurs factures à régler sur la même carte Trello'; continue; }
    // (01/12/2026, Consult'OP) Échéancier complet avec montants (Rubypayeur, « GCL de 100 € le … ») :
    // il DEVIENT l'échéancier de la facture (à la place des acomptes de la mention Pennylane),
    // une ligne par échéance, suivie une à une (réglée à la main, ou « Payé » dans Rubypayeur).
    { const ms=(g.montants||[]).map(Number);
      if(dates.length>=2&&ms.length===dates.length&&ms.every((m)=>m>0)&&!(inv.installments||[]).length){
        if(inv._acomptesPennylane===undefined)inv._acomptesPennylane=inv.echeancesPennylane||null;
        const dm=new Map((inv.datesEcheances||[]).map((x)=>[Number(x.rang),x]));
        const rg=new Map((inv.echeancesReglees||[]).map((x)=>[Number(x.rang),x]));
        const sts=g.statuts||[]; let duPlan=0;
        // Paiements enregistrés dans Pennylane DEPUIS l'échéancier (couvert actuel − couvert au
        // moment où l'échéancier est apparu) : imputés aux échéances dans l'ordre.
        const restePl=Number(inv._restePennylane!=null?inv._restePennylane:inv.remainingAmountTtc)||0;
        let dispo=g.couvertInitial!=null?Math.max(0,financeArrondi((Number(inv.amountTtc)||0)-restePl-Number(g.couvertInitial))):0;
        const lignes=dates.map((d,i)=>{ const rang=i+1, m=ms[i], ov=dm.get(rang), date=ov?String(ov.dueDate).slice(0,10):d;
          const manuel=rg.get(rang), payeTrello=/pay|r[ée]gl|encaiss/i.test(sts[i]||'');
          let regle=0, par=null;
          if(manuel||payeTrello){ regle=m; par=manuel?'manuel':'trello'; dispo=Math.max(0,financeArrondi(dispo-m)); }
          else if(dispo>0.01){ regle=Math.min(m,dispo); dispo=financeArrondi(dispo-regle); par='pennylane'; }
          regle=financeArrondi(regle); const reste=financeArrondi(m-regle); duPlan+=reste;
          const etat=reste<=0.01?'soldee':(date<auj?'en_retard':(regle>0?'partielle':'a_venir'));
          return {rang,type:'echeance',montant:m,date,regle,resteAPayer:reste,etat,trelloPlan:true,reglePar:par,statutTrello:sts[i]||null,dateOrigine:ov?d:undefined,dateModifieeLe:ov?ov.updatedAt:null}; });
        const alertes=[]; const somme=financeArrondi(ms.reduce((s,x)=>s+x,0)); const ttcI=Number(inv.amountTtc)||0; const resteI=Number(inv.remainingAmountTtc)||0;
        if(somme>ttcI+1)alertes.push(`Échéancier de ${fmtCA(somme)} pour une facture de ${fmtCA(ttcI)} TTC : l'écart correspond aux pénalités et frais de recouvrement`);
        else if(resteI-duPlan>1)lignes.push({rang:null,type:'reste',montant:financeArrondi(resteI-duPlan),date:null,regle:0,resteAPayer:financeArrondi(resteI-duPlan),etat:'a_venir',trelloPlan:true});
        inv.echeancesPennylane=Object.assign({},inv._acomptesPennylane||{},{acomptes:lignes,alertes,source:g.source||'gcl'});
        inv._gcl.applique=true; inv._gcl.mode='echeancier'; continue;
      } }
    const toutes=financeEcheancesToutes(inv);
    if(toutes.length!==dates.length){ inv._gcl.raison=`${dates.length} date${dates.length>1?'s':''} de prélèvement pour ${toutes.length} échéance${toutes.length>1?'s':''}`; continue; }
    const le=String(g.le||''); let acomptes=null, chaine=false;
    toutes.forEach((e,i)=>{
      const d=dates[i]; if(e.regle||!d||d===e.date)return;
      if(e.manuelLe&&String(e.manuelLe)>le)return;
      if(e.src==='pennylane'){
        if(!acomptes)acomptes=inv.echeancesPennylane.acomptes.map((a)=>Object.assign({},a));
        const a=acomptes.find((x)=>x.rang===e.rang); if(!a)return;
        if(a.dateOrigine===undefined)a.dateOrigine=a.date||null;
        a.date=d; a.dateGcl=true;
        if(a.etat!=='soldee')a.etat=d<auj?'en_retard':((Number(a.regle)||0)>0?'partielle':'a_venir');
      }else if(e.src==='facture'){ if(inv._deadlineOrigine===undefined)inv._deadlineOrigine=inv.deadline; inv.deadline=d; inv._deadlineGcl=true; chaine=true; }
      else{ const it=(inv.installments||[]).find((x)=>x.id===e.id); if(!it)return; if(it._dueOrigine===undefined)it._dueOrigine=it.dueDate; it.dueDate=d; chaine=true; }
    });
    inv._gcl.applique=true;
    if(acomptes)inv.echeancesPennylane=Object.assign({},inv.echeancesPennylane,{acomptes});
    if(chaine){
      const ref=financeEcheancesToutes(inv).find((e)=>!e.regle&&e.date);
      if(ref){ const j=Math.floor((new Date(auj+'T00:00:00')-new Date(ref.date+'T00:00:00'))/86400000); inv.daysLate=j; inv._daysLateOrigine=j; inv.retardEcheanceDue=ref.date; }
    }
  }
}
// (01/12/2026) Échéance réglée notée par la compta dans Trello (« 1/3 le 02/11/2026 ») : l'échéance
// n de la facture (qui en a m) passe réglée, avec sa date de paiement. Pennylane reste la
// référence du reste dû de la facture ; ceci ne sert qu'au suivi des échéances.
function financeAppliquerPaiementsEcheances(){
  for(const inv of financeInvoicesCache){
    const ps=financePaiementsEch.get(String(inv.id))||[]; const vs=financePartielsTrello.has(String(inv.id))?[]:(financeVirementsEch.get(String(inv.id))||[]); // (07/12/2026, F1111) paiement partiel Trello : il fait foi if(!ps.length&&!vs.length)continue;
    const ac=financeAcomptesAuto(inv); if(!ac.length)continue;
    const nv=ac.map((a)=>Object.assign({},a)); let change=false;
    for(const p of ps){ if(p.m!==nv.filter((a)=>a.type!=='reste').length)continue; const a=nv[p.n-1]; if(!a||a.type==='reste')continue; // « 1/4 » ne vaut que si la facture a bien 4 échéances
      a.payeLe=p.date; change=true;
      if(a.etat!=='soldee'){ a.regle=a.montant; a.resteAPayer=0; a.etat='soldee'; a.reglePar='trello-commentaire'; } }
    // (07/12/2026) « virement reçu » : solde l'échéance en cours (la première pas encore réglée), pas la facture.
    // (07/12/2026, F1111 Richard Avocat) « virement reçu » : les montants écrits dans Trello sont comparés à ce que
    // Pennylane a déjà enregistré. Seul l'excédent (paiements pas encore rapprochés) est réparti sur les échéances,
    // dans l'ordre, en soldant ou en réglant partiellement. Un virement sans montant solde l'échéance en cours.
    { const avecMontant=vs.filter((v)=>v.montant!=null), sansMontant=vs.filter((v)=>v.montant==null);
      const dejaPl=nv.filter((x)=>x.type!=='reste').reduce((t,x)=>t+(Number(x.regle)||0),0);
      let exces=Math.round((avecMontant.reduce((t,v)=>t+v.montant,0)-dejaPl)*100)/100;
      const dernier=avecMontant.length?avecMontant[avecMontant.length-1].date:null;
      for(const a of nv){ if(exces<=0.5)break; if(a.type==='reste'||a.etat==='soldee')continue;
        const du=Number(a.resteAPayer!=null?a.resteAPayer:a.montant)||0; const pris=Math.min(du,exces); exces=Math.round((exces-pris)*100)/100;
        a.regle=(Number(a.regle)||0)+pris; a.resteAPayer=Math.round((du-pris)*100)/100; a.etat=a.resteAPayer<=0.01?'soldee':'partielle'; if(a.etat==='soldee')a.payeLe=dernier; a.reglePar='trello-virement'; change=true; }
      for(const v of sansMontant){ const a=nv.find((x)=>x.type!=='reste'&&x.etat!=='soldee'); if(!a)break;
        a.regle=a.montant; a.resteAPayer=0; a.etat='soldee'; a.payeLe=v.date; a.reglePar='trello-virement'; change=true; } }
    if(!change)continue;
    if(inv._acomptesPennylane===undefined)inv._acomptesPennylane=inv.echeancesPennylane||null;
    inv.echeancesPennylane=Object.assign({},inv.echeancesPennylane,{acomptes:nv});
  }
}
// Statut « À venir » automatique (25/11/2026) : une facture à recouvrer sans retard et
// sans échéance dans la quinzaine passe « À venir » ; elle revient seule « À relancer »
// quand une échéance entre dans la quinzaine. Comme « Relancé » : affichage seulement.
function financeAppliquerStatutAVenir(){
  for(const inv of financeInvoicesCache){
    const st=inv.internalStatus||'';
    if(st!==''&&st!=='a_relancer'&&st!=='a_venir')continue;
    if(!financeEstARecouvrer(inv))continue;
    { const m=financeEtapeManuelle(inv); if(m){ const c={a_relancer:'a_relancer',a_venir:'a_venir',relance:'en_cours'}[m]; if(st!==c)inv.internalStatus=c; continue; } } // étape choisie à la main
    const cible=((inv.daysLate||0)>0||financeDansQuinzaine(inv))?'a_relancer':'a_venir';
    if(st!==cible){ inv.internalStatus=cible; inv._statutPhaseAuto=true; }
  }
}
// Bloc « Prélèvements GoCardless » de la fiche (25/11/2026).
function financeGclFicheHtml(inv){
  const g=inv&&inv._gcl; if(!g)return '';
  const lignes=g.dates.length?g.dates.map((d,i)=>formatDateFR(d)+(g.montants[i]?' ('+fmtCA(g.montants[i])+')':'')).join(' · '):'aucune date notée';
  const etat=g.mode==='echeancier'?`Repris tel quel comme échéancier de la facture (${g.dates.length} échéances, ci-dessous) : chaque échéance se marque réglée une à une.`:g.applique?'Dates reportées sur les échéances ci-dessous. Une date modifiée à la main après ce commentaire reste prioritaire.':(g.raison?`Dates non reportées sur les échéances (${financeEscHtml(g.raison)}) : modifiez la date de l'échéance à la main si besoin.`:'');
  return '<div class="finance-detail-section" style="border-left:3px solid #0284c7;padding-left:10px"><div class="form-label">'+(g.source==='rubypayeur'?'Échéancier Rubypayeur (Trello)':'Prélèvements GoCardless prévus (Trello)')+'</div>'
    +`<div style="font-size:12px;margin:2px 0"><strong>${lignes}</strong></div>`
    +(g.texte?`<div style="font-size:11px;color:var(--text-muted);margin:2px 0">« ${financeEscHtml(g.texte)} »${g.le?' · '+formatDateFR(String(g.le).slice(0,10)):''}</div>`:'')
    +(etat?`<div style="font-size:11px;color:var(--text-muted);margin:2px 0">${etat}</div>`:'')+'</div>';
}
// « D'après Trello » en pilules (05/11/2026, Lina) : une pilule par information, sans doublon,
// colorée selon le sens (soldée, report, part payée, litige…) ; le texte complet reste au survol.
// (10/12/2026, Marion, F7111) Quand des virements sont notés un à un dans Trello, la pilule « règlement X % · reste … »
// affiche le reste retenu par le dashboard (d'après les virements), pas le reste recalculé depuis le pourcentage.
function financeNotesPilulesHtml(txt,inv){
  const vus=new Set(); const out=[]; const pp=inv?financePaiementPartiel(inv):null;
  for(const brut of String(txt||'').split(/\s+·\s+/)){
    const t=brut.replace(/^Trello\s*:\s*/i,'').trim(); if(!t)continue;
    const etq=(t.match(/«\s*([^»]+?)\s*»/)||[])[1]; const reste=(t.match(/reste d[ûu] ([\d\s.,]+)\s*€/i)||[])[1];
    let label=etq?etq:t.replace(/\(.*?\)/g,'').split('→')[0].trim();
    if(/annul[ée]e dans pennylane/i.test(t))label='Annulée dans Pennylane';
    if(reste)label+=' · reste '+Number(pp&&/r[èe]glement\s*\d/i.test(label)?pp.reste:String(reste).replace(/\s/g,'')).toLocaleString('fr-FR',{maximumFractionDigits:0})+' €';
    const cle=label.toLowerCase(); if(vus.has(cle))continue; vus.add(cle);
    const b=label.toLowerCase(); const col=/sold|cl[oô]ture|annul/.test(b)?['var(--green-dim)','var(--green)']:/report/.test(b)?['rgba(139,92,246,0.14)','#8b5cf6']:/litige|forbes/.test(b)?['var(--red-dim)','#dc2626']:/douteux/.test(b)?['rgba(249,115,22,0.14)','#f97316']:/pay|r[èe]glement|acompte|%/.test(b)?['rgba(202,138,4,0.14)','var(--gold)']:['var(--surface2)','var(--text-dim)'];
    out.push(`<span title="${financeEscHtml(t)}" style="display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;margin:2px 4px 2px 0;background:${col[0]};color:${col[1]}">${financeEscHtml(label)}</span>`);
  }
  return out.join('');
}
function financeAcomptesAuto(inv){ const ac=(!(inv.installments||[]).length&&inv.echeancesPennylane&&inv.echeancesPennylane.acomptes)||[]; return inv.status==='cancelled'?ac.map((a)=>({...a,etat:'annulee',regle:0,resteAPayer:0})):ac; }
// (07/12/2026) Pourquoi une facture est annulée, d'après Trello : refaite (une autre facture de la même carte,
// émise ensuite, la remplace), projet annulé (étiquette « annulation »), sinon simple avoir.
// (07/12/2026) Facture refaite : sur la NOUVELLE facture, rappel de la ou des factures annulées qu'elle remplace.
function financeRemplaceHtml(inv){
  if(!inv||['cancelled','draft','credit_note'].includes(inv.status))return '';
  const u=financeLiensTrello.get(String(inv.id)); if(!u)return '';
  const anc=financeInvoicesCache.filter((i)=>String(i.id)!==String(inv.id)&&i.status==='cancelled'&&financeLiensTrello.get(String(i.id))===u&&String(i.dateEmission||'')<=String(inv.dateEmission||''));
  if(!anc.length)return '';
  return `<div style="font-size:12px;color:var(--text-dim);margin:2px 0 8px">Remplace ${anc.map((i)=>`<a href="#" onclick="event.preventDefault();openFinanceInvoiceDetail('${financeEscHtml(i.id)}')" style="font-weight:700">${financeEscHtml(i.invoiceNumber)}</a>`).join(', ')} (annulée${anc.length>1?'s':''} par avoir)</div>`;
}
// (07/12/2026) « Annulées » = décision de l'équipe : carte dans la liste Trello « ANNULATIONS », plus les factures
// annulées par avoir dans Pennylane (dont les factures refaites) et les avoirs partiels qui laissent un reste dû.
// Un avoir partiel qui clôture un dossier payé (Once Upon) va dans « Soldées ».
function financeCarteAnnulations(inv){ return /^\s*annulations?\s*$/i.test(String(financeListesTrello.get(String(inv&&inv.id))||''))||financeClotureDossier(inv); }
// (07/12/2026) Étiquette Trello « clôture dossier » (dossier fermé par avoir après recouvrement, souvent dans
// RECOUVREMENT ou STAND BY TRESORERIE) : rangée dans « Annulées » comme la liste ANNULATIONS.
function financeClotureDossier(inv){ return (financeEtiquettes.get(String(inv&&inv.id))||[]).some((e)=>/cl[oô]ture\s+dossier/i.test(e.n||'')); }
function financeResteDuInv(inv){ return Number(inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0))||0; }
// (09/12/2026, Marion) Facture annulée par avoir (ou refaite) même quand Pennylane la dit « payée » : les avoirs liés
// couvrent tout le TTC. Elle va dans « Annulées », jamais dans « Soldées ». (Le lien « annule_avoir » est l'inverse :
// c'est la nouvelle facture qui annule un avoir ; il n'en fait pas une facture annulée.)
function financeAnnuleeParAvoir(inv){
  const av=(financeAvoirsParFacture.get(String(inv.id))||[]).filter((a)=>a.type!=='annule_avoir'); if(!av.length)return false;
  const ttc=Math.abs(Number(inv.amountTtc!=null?inv.amountTtc:inv.amount)||0), tot=av.reduce((x,a)=>x+Math.abs(Number(a.montant)||0),0);
  return ttc>0&&tot>=ttc-1;
}
// (09/12/2026, Marion) Commentaire Trello « annulée », « refaite », « remplacée par F… » sur une facture qui ne doit plus rien :
// elle est annulée, pas soldée. Tant qu'il reste un montant dû dans Pennylane, elle reste suivie normalement.
function financeAnnuleeParCommentaire(inv){ return financeAnnulCom.has(String(inv.id))&&financeResteDuInv(inv)<=1; }
// Dates de paiement notées dans Trello pour une facture (commentaires « soldée le », « virement reçu », « n/m le JJ/MM/AAAA », virements partiels).
function financeDatesPaiementTrello(inv){ const k=String(inv.id); return [...(financeSoldesCom.get(k)||[]),...(financePaiementsEch.get(k)||[]).map((p)=>p.date),...(financeVirementsEch.get(k)||[]).map((v)=>v.date),...((financePartielsTrello.get(k)||{}).paiements||[]).map((p)=>p.date)].filter(Boolean); }
function financeEstAnnulee(inv){ if(!inv||inv.status==='credit_note'||inv.status==='draft')return false; if(financeCarteAnnulations(inv))return true; if(inv.status==='cancelled')return true; if(financeAnnuleeParAvoir(inv)||financeAnnuleeParCommentaire(inv))return true; return inv.status==='partially_cancelled'&&financeResteDuInv(inv)>1; }
function financeAnnulationMotif(inv){
  if(!inv)return null;
  if(financeCarteAnnulations(inv)){ const r=financeResteDuInv(inv); const et=(financeEtiquettes.get(String(inv.id))||[]).map((e)=>e.n).find((n)=>/annul|cl[oô]ture|rembours|doublon/i.test(n));
    const avoir=['cancelled','partially_cancelled'].includes(inv.status); const payee=!avoir&&(inv.status==='paid'||r<=1);
    // (07/12/2026) Carte dans ANNULATIONS mais facture encore due sans avoir : incohérence à corriger dans Trello / Pennylane.
    const aVerifier=r>1&&!avoir&&inv.internalStatus!=='douteux'&&!(financeEtiquettes.get(String(inv.id))||[]).some((e)=>/douteux/i.test(e.n||'')); // douteux : écriture comptable, pas d'avoir
    let court=`Projet annulé${et?' ('+et+')':''}${r>1?' · reste dû '+fmtCA(r):(payee?' · payée':'')}`;
    if(financeClotureDossier(inv)){ court=inv.status==='cancelled'?'Dossier clôturé · recouvrement abandonné':(inv.status==='partially_cancelled'&&r<=1?'Dossier clôturé · payé en partie, solde passé en avoir':(r>1?`Dossier clôturé · reste ${fmtCA(r)} sans avoir`:'Dossier clôturé')); }
    return {type:'projet',aVerifier,court,long:`${financeClotureDossier(inv)?`${financeEscHtml(court)} (étiquette Trello « clôture dossier »)`:`Projet annulé (liste Trello « ANNULATIONS »${et?`, étiquette « ${financeEscHtml(et)} »`:''})`}${r>1?` : il reste ${fmtCA(r)} à encaisser, la facture reste suivie dans « À recouvrer ».`:(payee?' : facture payée.':' : rien à encaisser.')}${aVerifier?' <strong style="color:#c2410c">À vérifier : aucun avoir dans Pennylane.</strong> Faire l\'avoir, ou remettre la carte dans la bonne liste si le projet n\'est pas annulé.':''}`}; }
  if(inv.status==='partially_cancelled'&&financeResteDuInv(inv)>1)return {type:'partiel',court:`Avoir partiel · reste dû ${fmtCA(financeResteDuInv(inv))}`,long:`Avoir partiel : il reste ${fmtCA(financeResteDuInv(inv))} à encaisser.`};
  if(inv.status!=='cancelled')return null;
  const u=financeLiensTrello.get(String(inv.id));
  const remp=u?financeInvoicesCache.filter((i)=>String(i.id)!==String(inv.id)&&financeLiensTrello.get(String(i.id))===u&&!['cancelled','draft','credit_note'].includes(i.status)&&Number(i.amountTtc)>0&&String(i.dateEmission||'')>=String(inv.dateEmission||'')).sort((a,b)=>String(a.dateEmission||'').localeCompare(String(b.dateEmission||''))):[];
  if(remp.length)return {type:'refaite',court:`Refaite → ${remp.map((i)=>i.invoiceNumber).join(', ')}`,long:`Annulée par un avoir et refaite : remplacée par ${remp.map((i)=>`<a href="#" onclick="event.preventDefault();openFinanceInvoiceDetail('${financeEscHtml(i.id)}')" style="font-weight:700">${financeEscHtml(i.invoiceNumber)}</a>`).join(', ')}. Les échéances à suivre sont sur la nouvelle facture.`};
  const et=(financeEtiquettes.get(String(inv.id))||[]).map((e)=>e.n).find((n)=>/annul/i.test(n));
  if(et)return {type:'projet',court:'Projet annulé',long:`Projet annulé (étiquette Trello « ${financeEscHtml(et)} ») : avoir fait, rien à encaisser.`};
  return {type:'avoir',court:'Annulée par avoir',long:'Annulée par un avoir : rien à encaisser.'};
}
function financeAcompteDotHtml(inv,a,avecDate){
const e=FINANCE_ACOMPTE_ETAT[a.etat]||FINANCE_ACOMPTE_ETAT.inconnu;
const title=`${e[0]}${a.trello?' (d’après Trello)':''} — ${a.date?formatDateFR(a.date):'date ?'} · ${a.montant!=null?fmtCA(a.montant):'montant ?'}${a.regle?' · réglé '+fmtCA(a.regle):''}`.replace(/"/g,'&quot;');
return `<button type="button" class="finance-installment-dot" style="background:${e[1]}" title="${title}" onclick="openFinanceInvoiceDetail('${inv.id}')"></button>`+(avecDate?`<div class="finance-relance-badge" style="margin-top:2px">${a.date?formatDateFR(a.date):''}</div>`:'');
}
// (04/11/2026) Étiquettes Trello sous le n° de facture : mêmes noms et couleurs que Trello, 2 au plus (+n).
const TRELLO_COULEURS={green:'#4bce97',yellow:'#e2b203',orange:'#fea362',red:'#f87168',purple:'#9f8fef',blue:'#579dff',sky:'#6cc3e0',lime:'#94c748',pink:'#e774bb',black:'#8590a2'};
function financeEtiquettesHtml(inv){
  const e=financeEtiquettes.get(String(inv.id))||[]; if(!e.length)return '';
  if(!document.getElementById('fin-etq-style')){ const st=document.createElement('style'); st.id='fin-etq-style'; st.textContent='.fin-etqs{display:flex;flex-wrap:wrap;gap:3px;margin-top:3px}.fin-etq{display:inline-flex;align-items:center;gap:4px;font-size:10px;line-height:1.5;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--etq) 18%,transparent);white-space:nowrap}.fin-etq::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--etq)}'; document.head.appendChild(st); }
  const esc=(t)=>String(t).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const col=(c)=>TRELLO_COULEURS[String(c||'').replace(/_(dark|light)$/,'')]||'#8590a2';
  return `<div class="fin-etqs" title="${esc(e.map((x)=>x.n).join(' · '))}">${e.slice(0,2).map((x)=>`<span class="fin-etq" style="--etq:${col(x.c)}">${esc(x.n)}</span>`).join('')}${e.length>2?`<span class="fin-etq" style="--etq:#8590a2">+${e.length-2}</span>`:''}</div>`;
}
// (04/11/2026, Lina) Liste allégée : une colonne Échéances (points alignés), un Contact compact,
// et seulement les étiquettes Trello d'information (Décalage, Upsell…) en texte gris.
function financeStyleListe(){ if(document.getElementById('fin-liste-style'))return; const st=document.createElement('style'); st.id='fin-liste-style'; st.textContent='.fin-ech{display:flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap}.fin-ech-dots{display:inline-flex;gap:3px}.fin-ech-dots i{width:8px;height:8px;border-radius:50%;display:inline-block}.fin-ech-txt{font-size:11px;color:var(--text-muted)}.fin-ct-wrap{display:flex;align-items:center;gap:4px;white-space:nowrap}.fin-ct{border:0;background:transparent;cursor:pointer;color:var(--text-muted);font-size:13px;padding:0 2px;line-height:1}.fin-ct:hover{color:var(--accent)}.fin-etq-info{font-size:10px;color:var(--text-muted);margin-top:2px}'; document.head.appendChild(st); }
function financeEtiquettesInfoHtml(inv){
  const e=(financeEtiquettes.get(String(inv.id))||[]).filter((x)=>/d[ée]calage|upsell|impay/i.test(x.n));
  if(!e.length)return ''; financeStyleListe();
  const esc=(t)=>String(t).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return `<div class="fin-etq-info" title="${esc(e.map((x)=>x.n).join(' · '))}">${esc(e[0].n)}${e.length>1?' +'+(e.length-1):''}</div>`;
}
function financeCopier(el){ const v=el.getAttribute('data-v')||''; const t=el.textContent; const fin=()=>{ el.textContent='✓'; setTimeout(()=>{ el.textContent=t; },1200); }; try{ navigator.clipboard.writeText(v).then(fin,()=>{}); }catch(e){} }
function financeContactHtml(inv){
  financeStyleListe();
  const esc=(t)=>String(t).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const nom=inv.contactName||'', mail=inv.contactEmail||inv.customerEmail||'', tel=inv.contactPhone||inv.customerPhone||'';
  const ic=(sym,val,lib)=>val?`<button type="button" class="fin-ct" data-v="${esc(val)}" title="${esc(lib+' : '+val)} — cliquer pour copier" onclick="event.stopPropagation();financeCopier(this)">${sym}</button>`:'';
  return `<div class="fin-ct-wrap">${nom?esc(nom):'<span style="color:var(--text-muted)">—</span>'}${ic('✉',mail,'E-mail')}${ic('☎',tel,'Téléphone')}</div>`;
}
// (07/12/2026, F1111 Richard Avocat) Paiement partiel d'après Trello : le client a payé autrement que
// l'échéancier de la facture (virements de montants libres, notés dans Trello, pas encore rapprochés dans
// Pennylane). C'est alors ce suivi qui fait foi : déjà payé = Pennylane + Trello, reste attendu = le solde.
function financePaiementPartiel(inv){
  const p=inv&&financePartielsTrello.get(String(inv.id)); if(!p||!(Number(p.montant)>0))return null;
  const ttc=Number(inv.amountTtc)||0; const restePl=Number(inv._restePennylane!=null?inv._restePennylane:inv.remainingAmountTtc)||0;
  // (08/12/2026, F1111) Les virements notés dans Trello sont souvent AUSSI enregistrés dans Pennylane : on ne les
  // additionne pas. Déjà payé = le plus grand des deux (Trello = historique complet des virements reçus ;
  // Pennylane peut en avoir plus, ou moins s'il n'est pas encore rapproché).
  const dejaPl=Math.round((ttc-restePl)*100)/100, trello=Math.round(Number(p.montant)*100)/100;
  const regle=Math.max(dejaPl,trello); const reste=Math.round((ttc-regle)*100)/100; if(!(reste>0.5))return null; // (08/12/2026) bloc affiché dès qu'il y a des virements notés dans Trello, même déjà rapprochés dans Pennylane
  return {regle,reste,ttc,details:p.details||[],paiements:p.paiements||[],dejaPl,trello,late:(inv.daysLate||0)>0};
}
// (07/12/2026) Fiche : suivi du paiement partiel. L'échéancier prévu est gardé et situé : les paiements
// réels (Pennylane puis Trello, par date) couvrent les échéances dans l'ordre. Puis l'historique des
// paiements (cumul, reste) et la dernière mise à jour du dossier (relance, promesse).
// Paiements réels (Pennylane puis Trello, par date) répartis sur l'échéancier prévu, dans l'ordre.
function financeSituerPartiel(inv,pp){
  pp=pp||financePaiementPartiel(inv); if(!pp)return null;
  const ac=((inv._acomptesPennylane&&inv._acomptesPennylane.acomptes)||(inv.echeancesPennylane&&inv.echeancesPennylane.acomptes)||[]).filter((a)=>a.type!=='reste'&&a.montant!=null);
  const flux=pp.paiements.map((p)=>({date:p.date,montant:Number(p.montant)})); // virements notés dans Trello, par date
  if(pp.dejaPl-pp.trello>0.5)flux.unshift({date:null,montant:Math.round((pp.dejaPl-pp.trello)*100)/100}); // payé en plus, connu de Pennylane seul
  // échéancier prévu, situé
  let dispo=flux.map((p)=>({date:p.date,m:Number(p.montant)}));
  const sit=ac.map((a)=>{ let du=Number(a.montant); let couvertLe=null;
    while(du>0.01&&dispo.length){ const x=dispo[0]; const pris=Math.min(du,x.m); du=Math.round((du-pris)*100)/100; x.m=Math.round((x.m-pris)*100)/100; couvertLe=x.date||couvertLe; if(x.m<=0.01)dispo.shift(); }
    const paye=Math.round((Number(a.montant)-du)*100)/100;
    return {a,du,paye,couvertLe}; });
  return {flux,sit};
}
function financePaiementPartielFicheHtml(inv){
  const pp=financePaiementPartiel(inv); if(!pp)return '';
  const coul=pp.late?'#dc2626':'#b45309';
  const {flux,sit}=financeSituerPartiel(inv,pp);
  let cumul=0; const hist=flux.map((p)=>{ cumul=Math.round((cumul+Number(p.montant))*100)/100; return {...p,cumul,reste:Math.round((pp.ttc-cumul)*100)/100}; });
  const auj=financeIsoJour(financeMaintenant());
  const ligneEch=(x,i)=>{ const etat=x.du<=0.01?['Couverte','#16a34a']:(x.paye>0?['Partielle','#d97706']:(x.a.date&&x.a.date<auj?['Non payée','#dc2626']:['À venir','#64748b']));
    return `<div style="display:flex;gap:8px;align-items:center;font-size:12px;padding:3px 0"><i style="width:9px;height:9px;border-radius:50%;background:${etat[1]};display:inline-block;flex-shrink:0"></i><span style="min-width:92px">Échéance ${i+1}</span><span style="min-width:80px;color:var(--text-dim)">${x.a.date?formatDateFR(x.a.date):'—'}</span><span style="min-width:90px">${fmtCA(x.a.montant)}</span><span style="color:${etat[1]};font-weight:600">${etat[0]}${x.du<=0.01&&x.couvertLe?' le '+formatDateFR(x.couvertLe):''}${x.du>0.01&&x.paye>0?' · reste '+fmtCA(x.du):''}</span></div>`; };
  const d=financeDerniereRelance(inv);
  const maj=d?`${d.promesse?'Promesse':'Relance'} le ${formatDateFR(String(d.date).slice(0,10))}${d.canal?' ('+financeEscHtml(d.canal)+')':''}${d.texte?' : « '+financeEscHtml(String(d.texte).slice(0,90))+' »':''}`:'';
  return `<div style="border:1px solid var(--border);border-left:3px solid ${coul};border-radius:10px;padding:10px 12px;margin:6px 0 10px;background:var(--surface2)">
<div style="font-weight:700;font-size:13px">Paiement partiel d'après Trello : ${fmtCA(pp.regle)} payés sur ${fmtCA(pp.ttc)}</div>
<div style="font-size:13px;margin-top:2px">Reste attendu : <strong style="color:${coul}">${fmtCA(pp.reste)}</strong>${(inv.daysLate||0)>0?` · <strong style="color:#dc2626">${inv.daysLate} j de retard</strong>${inv.retardEcheanceDue?` <span style="color:var(--text-dim)">(échéance du ${formatDateFR(inv.retardEcheanceDue)} pas entièrement payée)</span>`:''}`:''}</div>
${maj?`<div style="font-size:12px;margin-top:4px">Dernière mise à jour : ${maj}</div>`:''}
<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;font-weight:600;color:var(--accent)">Paiements reçus (${hist.length})</summary>
${hist.map((h)=>`<div style="display:flex;gap:8px;font-size:12px;padding:2px 0"><span style="min-width:92px">${h.date?formatDateFR(h.date):'Pennylane'}</span><span style="min-width:90px;font-weight:600;color:#15803d">+ ${fmtCA(h.montant)}${h.credit?' <span style="font-weight:400;color:var(--text-dim)">(crédit reporté)</span>':''}</span><span style="color:var(--text-dim)">cumul ${fmtCA(h.cumul)} · reste ${fmtCA(h.reste)}</span></div>`).join('')}
</details>
${sit.length?`<details style="margin-top:4px"><summary style="cursor:pointer;font-size:12px;font-weight:600;color:var(--accent)">Échéancier prévu (${sit.length} échéances, dont ${sit.filter((x)=>x.du<=0.01).length} couverte${sit.filter((x)=>x.du<=0.01).length>1?'s':''})</summary>${sit.map(ligneEch).join('')}<div style="font-size:11px;color:var(--text-muted);margin-top:4px">Gardé pour l'historique, situé avec les paiements reçus.</div></details>`:''}
</div>`;
}
function financeEcheancesResumeHtml(inv){
  financeStyleListe();
  { const pp=financePaiementPartiel(inv); if(pp){
    const tit=(`Paiement partiel d'après Trello — ${fmtCA(pp.regle)} payés sur ${fmtCA(pp.ttc)}, reste ${fmtCA(pp.reste)} attendu\n`+pp.details.join('\n')).replace(/"/g,'&quot;');
    return `<div class="fin-ech" title="${tit}" onclick="event.stopPropagation();openFinanceInvoiceDetail('${inv.id}')"><span class="fin-ech-dots"><i style="background:#16a34a"></i><i style="background:${pp.late?'#dc2626':'#d97706'}"></i></span><span class="fin-ech-txt">Partiel · reste ${fmtCA(pp.reste)}</span></div>`; } }
  const reste=Number(inv.remainingAmountTtc)||0;
  let pts=[];
  const ac=financeAcomptesAuto(inv);
  if(ac.length){ pts=ac.map((a)=>{ const e=FINANCE_ACOMPTE_ETAT[a.etat]||FINANCE_ACOMPTE_ETAT.inconnu; return {col:e[1],ok:a.etat==='soldee',date:a.date,tit:`${e[0]}${a.trello?' (d’après Trello)':''} — ${a.date?formatDateFR(a.date):'date ?'} · ${a.montant!=null?fmtCA(a.montant):'montant ?'}`}; }); }
  else{
    const late=inv.status==='late'||(inv.deadline&&inv.deadline<financeIsoJour(financeMaintenant())&&reste>1);
    pts=[{col:inv.deadlineStatusColor||(reste<=1?'#16a34a':(late?'#dc2626':'#64748b')),ok:reste<=1||/r[ée]gl|sold/i.test(inv.deadlineStatusLabel||''),date:inv.deadline,tit:`${inv.deadlineStatusLabel||(reste<=1?'Réglé':(late?'En retard':'À venir'))} — ${inv.deadline?formatDateFR(inv.deadline):'date ?'}`}];
    for(const it of (inv.installments||[])) pts.push({col:it.statusColor||'#64748b',ok:/r[ée]gl|sold/i.test(it.statusLabel||''),date:it.dueDate,tit:`${it.statusLabel||'—'} — ${it.dueDate?formatDateFR(it.dueDate):'date ?'} · ${fmtCA(it.amount||0)}`});
  }
  const nOk=pts.filter((p)=>p.ok).length; const proch=pts.find((p)=>!p.ok&&p.date);
  const txt=inv.status==='cancelled'?'Annulée (avoir)':`${nOk}/${pts.length} réglée${nOk>1?'s':''}`; void proch;
  const tit=pts.map((p,i)=>`Éch. ${i+1} : ${p.tit}`).join('\n').replace(/"/g,'&quot;');
  return `<div class="fin-ech" title="${tit}" onclick="event.stopPropagation();openFinanceInvoiceDetail('${inv.id}')"><span class="fin-ech-dots">${pts.map((p)=>`<i style="background:${p.col}"></i>`).join('')}</span><span class="fin-ech-txt">${txt}</span></div>`;
}
function financeInstallmentCellHtml(inv,idx){
const list=inv.installments||[];
const inst=list[idx];
const acAuto=financeAcomptesAuto(inv);
if(!inst&&acAuto.length>1&&acAuto[idx+1])return financeAcompteDotHtml(inv,acAuto[idx+1],true)+((idx===2&&acAuto.length>4)?`<span class="finance-installment-more">+${acAuto.length-4}</span>`:'');
if(!inst)return `<button type="button" class="finance-installment-add-btn" title="Ajouter une échéance" onclick="openFinanceInstallmentQuickAdd(event,'${inv.id}')">+</button>`;
const color=inst.statusColor||'var(--text-muted)';
const label=inst.statusLabel||'—';
const title=`${label} — ${formatDateFR(inst.dueDate)} · ${fmtCA(inst.solde)} restant sur ${fmtCA(inst.amount)}`.replace(/"/g,'&quot;');
const extra=(idx===2&&list.length>3)?`<span class="finance-installment-more">+${list.length-3}</span>`:'';
return `<button type="button" class="finance-installment-dot" style="background:${color}" title="${title}" onclick="openFinanceInvoiceDetail('${inv.id}')"></button><div class="finance-relance-badge" style="margin-top:2px">${formatDateFR(inst.dueDate)}</div>${extra}`;
}
// ── Ajout rapide d'une échéance depuis le tableau (sans ouvrir la fiche) ────
let financeQuickAddState=null; // {invoiceId, statusId} tant que le popover est ouvert
function openFinanceInstallmentQuickAdd(event,invoiceId){
event.stopPropagation();
closeFinanceStatusPickers();
closeFinanceInstallmentQuickAdd();
const rect=event.currentTarget.getBoundingClientRect();
const defaultStatusId=financeInstallmentStatuses[0]?financeInstallmentStatuses[0].id:null;
financeQuickAddState={invoiceId,statusId:defaultStatusId};
const pop=document.createElement('div');
pop.id='finance-quickadd-popover';
pop.className='finance-quickadd-popover';
pop.style.top=`${rect.bottom+6+window.scrollY}px`;
pop.style.left=`${Math.min(rect.left+window.scrollX,window.innerWidth-260)}px`;
pop.innerHTML=`
<div class="form-label" style="margin-bottom:6px">Nouvelle échéance</div>
<input class="form-input" id="finance-quickadd-date" type="date" style="margin-bottom:6px;width:100%">
<input class="form-input" id="finance-quickadd-amount" type="number" step="0.01" placeholder="Montant €" style="margin-bottom:8px;width:100%">
<div style="margin-bottom:10px">${financeStatusPillHtml(defaultStatusId,(statusId)=>{if(financeQuickAddState)financeQuickAddState.statusId=statusId;})}</div>
<div style="display:flex;gap:6px">
<button type="button" class="btn-primary" style="flex:1" onclick="submitFinanceInstallmentQuickAdd()">Ajouter</button>
<button type="button" class="btn-secondary" onclick="closeFinanceInstallmentQuickAdd()">Annuler</button>
</div>`;
document.body.appendChild(pop);
document.getElementById('finance-quickadd-date').focus();
}
function closeFinanceInstallmentQuickAdd(){
const pop=document.getElementById('finance-quickadd-popover');
if(pop)pop.remove();
financeQuickAddState=null;
}
async function submitFinanceInstallmentQuickAdd(){
if(!financeQuickAddState)return;
const {invoiceId,statusId}=financeQuickAddState;
const dueDate=document.getElementById('finance-quickadd-date').value;
const amount=Number(document.getElementById('finance-quickadd-amount').value);
if(!dueDate){ showToast('Date d’échéance requise','error'); return; }
if(!amount||amount<=0){ showToast('Montant invalide','error'); return; }
const r=await fetch(`${API}/finance/invoices/${invoiceId}/installments`,{method:'POST',headers:financeHeaders(true),body:JSON.stringify({dueDate,amount,statusId})});
const d=await r.json();
if(!r.ok){ showToast(d.error||'Échec de l’ajout','error'); return; }
closeFinanceInstallmentQuickAdd();
await refreshOneFinanceInvoice(invoiceId);
showToast('Échéance ajoutée ✓');
}
async function patchFinanceInvoice(id,patch){
try{
const res=await fetch(`${API}/finance/invoices/${id}`,{method:'PATCH',headers:financeHeaders(true),body:JSON.stringify(patch)});
if(!res.ok){ const err=await res.json().catch(()=>({})); throw new Error(err.error||'Échec de la mise à jour'); }
// Un simple changement de statut ou de date peut faire glisser la référence
// de retard côté serveur (chaîne de validation des échéances), mais ça reste
// scopé à CETTE facture : plus besoin de refetch les ~2000 factures pour ça,
// GET /finance/invoices/:id (09/2026, perf) renvoie l'état recalculé serveur
// pour cette seule ligne.
await refreshOneFinanceInvoice(id);
if(financeSelectedInvoiceId===id)openFinanceInvoiceDetail(id);
showToast('Facture mise à jour');
}catch(e){ showToast(e.message||"Échec de la mise à jour",'error'); }
}
// Un seul bouton : synchro complète Pennylane + Trello en parallèle (14/10/2026,
// demande Lina). Trello est en lecture seule ; s'il n'est pas configuré ou ne
// répond pas, la synchro Pennylane se fait quand même et on le signale.
async function syncFinance(){
const btn=document.getElementById('finance-sync-btn');
if(btn){ btn.disabled=true; btn.textContent='⏳ Synchronisation…'; }
try{
const [rp,rt]=await Promise.allSettled([
fetch(`${API}/finance/sync`,{method:'POST',headers:financeHeaders()}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Échec de la synchro Pennylane');return d;}),
fetch(`${API}/finance/trello/sync`,{method:'POST',headers:financeHeaders()}).then(async r=>{const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Trello indisponible');return d;})
]);
const parts=[];
if(rp.status==='fulfilled'){ parts.push(`Pennylane : ${rp.value.invoicesSynced} facture(s)`); }
else showToast(rp.reason.message||'Échec de la synchro Pennylane','error');
if(rt.status==='fulfilled'){ parts.push(`Trello : ${rt.value.nouvellesActions||0} nouveauté(s)`); }
else showToast('Connexion Trello interrompue : '+(rt.reason.message||''),'error');
document.getElementById('finance-last-sync').textContent=`Dernière synchro : ${new Date().toLocaleString('fr-FR')}${parts.length?' ('+parts.join(' · ')+')':''}`;
if(rp.status==='fulfilled'&&rt.status==='fulfilled')showToast('Synchro Pennylane + Trello effectuée');
await refreshFinanceInvoices();
loadFinanceAVerifier();
}catch(e){ showToast(e.message||'Échec de la synchro','error'); }
finally{ if(btn){ btn.disabled=false; btn.textContent='↻ Synchroniser'; } }
}
// ── Import des créances douteuses (fichier Excel de la compta) — 29/09/2026 ──
// Demande Lina : les fichiers « créances douteuses 2025 / 2026 » alimentent le
// statut Douteux. Le fichier est envoyé tel quel au serveur (POST octet-stream),
// qui le lit et renvoie un compte rendu détaillé (voir creancesDouteuses.js).
async function importDouteuxExcel(input){
const file=input.files&&input.files[0];
input.value='';
if(!file)return;
const btn=document.getElementById('finance-douteux-btn');
if(btn){ btn.disabled=true; btn.textContent='⏳ Import en cours…'; }
try{
const r=await fetch(`${API}/finance/douteux/import`,{method:'POST',headers:{'x-commercial-id':commercialId,'Content-Type':'application/octet-stream'},body:file});
const d=await r.json();
if(!r.ok)throw new Error(d.error||"Échec de l'import");
showDouteuxImportReport(d,file.name);
await refreshFinanceInvoices();
}catch(e){ showToast(e.message||"Échec de l'import",'error'); }
finally{ if(btn){ btn.disabled=false; btn.textContent='⬆ Importer douteux (Excel)'; } }
}
function showDouteuxImportReport(d,fileName){
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const block=(title,items,fmt,open)=>items.length?`<details ${open?'open':''} style="margin-top:10px"><summary style="cursor:pointer;font-weight:600">${title} (${items.length})</summary><ul style="margin:6px 0 0 18px;font-size:12px;color:var(--text-muted)">${items.map(i=>`<li>${fmt(i)}</li>`).join('')}</ul></details>`:'';
const line=(n,label)=>`<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border,#2a2f3a)"><span>${label}</span><strong>${n}</strong></div>`;
document.getElementById('modal-title').textContent=`Import créances douteuses ${esc(d.exercice)}`;
document.getElementById('modal-body').innerHTML=
`<div style="font-size:12px;color:var(--text-muted);margin-bottom:8px">${esc(fileName)} — ${d.lignes} ligne(s), ${d.facturesDansFichier} n° de facture</div>`
+line(d.marquees.length,'Passées en Douteux')
+line(d.dejaDouteux.length,'Déjà en Douteux')
+line(d.protegees.length,'Non modifiées (litige / promesse / soldée)')
+line(d.ignoreesSoldeZero.length,'Solde de fin d\'exercice à 0 (ignorées)')
+line(d.remplaceesParExerciceRecent.length,'Remplacées par un exercice plus récent')
+line(d.introuvables.length,'Introuvables dans les factures Pennylane')
+block('Passées en Douteux',d.marquees,i=>`${esc(i.numero)} — ${esc(i.client)} (${fmtCA(i.soldeFin)})`,false)
+block('Non modifiées (statut protégé)',d.protegees,i=>`${esc(i.numero)} — ${esc(i.client)} : ${esc(i.raison)}`,true)
+block('Introuvables dans Pennylane',d.introuvables,i=>`${esc(i.numero)} — ${esc(i.client)} (${fmtCA(i.soldeFin)})`,true)
+block('Émises avant 2025 (masquées par la règle d\'affichage 2025+)',d.avant2025,i=>`${esc(i.numero)} — ${esc(i.client)} (${esc(i.dateEmission)})`,false);
document.getElementById('modal-footer').innerHTML='<button class="btn-secondary" onclick="closeModal()">Fermer</button>';
document.getElementById('modal-overlay').style.display='flex';
}

// ── Export CSV (09/2026, demande Lina — "à la façon de Meta Business Suite")
// Séparateur ; + BOM UTF-8 pour une ouverture directe dans Excel sans souci
// d'accents ni de colonnes fusionnées — même pattern déjà utilisé dans
// client/src/App.js (fonction exportCsv du dashboard React), adapté ici en
// JS vanilla. Exporte exactement ce qui est affiché à l'écran au moment du
// clic (période + onglets + recherche actifs), pas tout l'historique brut.
function csvField(v){ return `"${String(v==null?'':v).replace(/"/g,'""')}"`; }
function exportFinanceCsv(){
const list=currentFilteredFinanceInvoices();
if(!list.length){ showToast('Rien à exporter avec les filtres actuels','error'); return; }
const header=['Facture','Entreprise','Nom Prénom','Mail','Téléphone','Éch. 1','Éch. 2','Éch. 3','Éch. 4','Retard (j)','Reste dû TTC','Statut'];
const echDate=(inv,idx)=>{ const i=(inv.installments||[])[idx]; return i?formatDateFR(i.dueDate):''; };
const lines=[header.map(csvField).join(';')];
for(const inv of list){
lines.push([
csvField(inv.invoiceNumber||inv.id),
csvField(inv.customerName||''),
csvField(inv.contactName||''),
csvField(inv.contactEmail||inv.customerEmail||''),
csvField(inv.contactPhone||inv.customerPhone||''),
csvField(formatDateFR(inv.deadline)),
csvField(echDate(inv,0)),
csvField(echDate(inv,1)),
csvField(echDate(inv,2)),
inv.daysLate!=null?inv.daysLate:'',
String(inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0)).replace('.',','),
csvField(FINANCE_STATUS_LABEL[inv.internalStatus]||inv.internalStatus||''),
].join(';'));
}
const csv=String.fromCharCode(0xfeff)+lines.join('\r\n');
const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
const url=URL.createObjectURL(blob);
const a=document.createElement('a');
a.href=url;
a.download=`recouvrement_${new Date().toISOString().slice(0,10)}.csv`;
document.body.appendChild(a);
a.click();
a.remove();
URL.revokeObjectURL(url);
}

// ── Modal de détail facture : infos + PDF + statut + commentaires + échéances ──
// "Relances" (l'historique des actions de recouvrement déjà menées auprès du
// client — appel, email, courrier...) a été retiré de la fiche le 09/2026
// (demande Lina, confirmée) : le formulaire "Nouvelle relance" et
// l'"Historique" ne s'affichent plus. Les routes backend GET/POST
// /api/finance/invoices/:id/relances restent en place côté serveur (juste
// plus appelées depuis ce front) au cas où elles seraient réutilisées plus
// tard. Conséquence connue : la transition automatique de statut
// "à relancer" -> "Relancé" qui se déclenchait sur l'ancien POST /relances
// ne se produit donc plus jamais automatiquement — le passage à "Relancé"
// se fait désormais uniquement à la main via le select de statut.
async function openFinanceInvoiceDetail(id){
financeSelectedInvoiceId=id;
const inv=financeInvoicesCache.find(i=>i.id===id);
if(!inv)return;
document.getElementById('modal-title').textContent=`${(Number(inv.amountTtc!=null?inv.amountTtc:inv.amount)||0)<0?'Avoir':'Facture'} ${inv.invoiceNumber||inv.id}`;
document.getElementById('modal-overlay').style.display='flex';
document.getElementById('modal-body').innerHTML='<div style="font-size:12px;color:var(--text-muted)">Chargement…</div>';
document.getElementById('modal-footer').innerHTML=`<button class="btn-secondary" onclick="closeModal()">Fermer</button>`;
const [comments,installments]=await Promise.all([
fetch(`${API}/finance/invoices/${id}/comments`,{headers:financeHeaders()}).then(r=>r.json()).catch(()=>[]),
fetch(`${API}/finance/invoices/${id}/installments`,{headers:financeHeaders()}).then(r=>r.json()).catch(()=>[]),
]);
financeCommentsCache=comments;
// État du formulaire "nouvelle échéance" (pastille de statut, cf. plus
// haut) — remis au premier statut de la liste à chaque ouverture de fiche.
financeNewInstallmentStatusId=financeInstallmentStatuses[0]?financeInstallmentStatuses[0].id:null;
const newInstallmentStatusPillHtml=financeStatusPillHtml(financeNewInstallmentStatusId,(statusId)=>{financeNewInstallmentStatusId=statusId;});
document.getElementById('modal-body').innerHTML=`
<div class="finance-detail-section">
<div class="form-group" style="margin-bottom:8px">
<div class="form-label">Client</div>
<div style="font-size:13px">${inv.customerName||'—'}</div>
<div style="font-size:12px;color:var(--text-muted);margin-top:2px">${inv.contactName?`${inv.contactName} · `:''}${inv.contactEmail||inv.customerEmail||''}${(inv.contactPhone||inv.customerPhone)?` · ${inv.contactPhone||inv.customerPhone}`:''}</div>
</div>
</div>
${financeFacturesClientHtml(inv)}
<!-- (07/12/2026) Échéances juste sous le nom et les coordonnées du client : on voit tout de suite où en est la facture -->
<div class="finance-detail-section">
<div class="form-label">Échéances de paiement</div>
${(()=>{ const m=financeAnnulationMotif(inv); return m?`<div style="border:1px solid var(--border);border-left:3px solid #9ca3af;border-radius:10px;padding:10px 12px;margin:6px 0 10px;background:var(--surface2);font-size:13px">${m.long}</div>`:''; })()}
${financeRemplaceHtml(inv)}
${financePaiementPartielFicheHtml(inv)}
${financePaiementPartiel(inv)?`<details><summary style="cursor:pointer;font-size:12px;color:var(--text-dim)">Échéances Pennylane (détail modifiable)</summary><div id="finance-installments-list">${financeInstallmentsListHtml(id,installments,inv)}</div></details>`:`<div id="finance-installments-list">${financeInstallmentsListHtml(id,installments,inv)}</div>`}
<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:var(--accent)">+ Ajouter l'échéance ${financeProchainNumeroEcheance(inv,installments)}</summary>
<div style="display:flex;gap:8px;margin:6px 0 8px;flex-wrap:wrap">
<input class="form-input" id="finance-installment-label" placeholder="Libellé (optionnel)…" style="max-width:150px">
<input class="form-input" id="finance-installment-date" type="date">
<input class="form-input" id="finance-installment-amount" type="number" step="0.01" placeholder="Montant €" style="max-width:110px">
${newInstallmentStatusPillHtml}
<button class="btn-primary" style="white-space:nowrap" onclick="submitFinanceInstallment('${id}')">+ Ajouter</button>
</div>
</details>
</div>
<div class="finance-detail-section">
<div class="form-group" style="margin-bottom:8px">
${financeFacturesClientHtml(inv)?'':financeClientSnapshotHtml(inv)+financeFacturesProjetHtml(inv)} <!-- (08/12/2026) remplacés par « Toutes les factures du client » -->
</div>
<div style="display:flex;gap:18px;flex-wrap:wrap;font-size:12px;margin-bottom:10px">
<div><div class="form-label">Émission</div>${formatDateFR(inv.dateEmission)}</div>
<div><div class="form-label">Montant HT</div>${fmtCA(Math.abs(Number(inv.amountHt)||0))}</div>
<div><div class="form-label">Montant TTC</div>${fmtCA(Math.abs(Number(inv.amountTtc)||0))}</div>
<div><div class="form-label">Restant dû HT</div>${fmtCA(Math.abs(Number(inv.remainingAmountHt)||0))}</div>
<div><div class="form-label">Restant dû TTC</div><strong style="color:var(--accent)">${fmtCA(Math.abs(Number(inv.remainingAmountTtc)||0))}</strong>${(()=>{ const pp=financePaiementPartiel(inv); return pp?`<div style="font-size:11px;color:var(--text-dim);margin-top:2px">d'après Trello · Pennylane : ${fmtCA(inv._restePennylane)}</div>`:''; })()}</div>
</div>
<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
<button class="btn-secondary" onclick="viewFinanceInvoicePdf('${id}')">📄 Voir le PDF</button>
<label style="display:inline-flex;flex-direction:column;gap:2px;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--text-dim)">Étape${financeEtapeSelectHtml(inv,true)}</label>
<label style="display:inline-flex;flex-direction:column;gap:2px;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--text-dim)">Situation${financeSituationSelectHtml(inv,true)}</label>
${inv.customerId?`<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer" title="Toutes les factures de ce client remontent dans le filtre « Alexis »"><input type="checkbox" ${financeApporteur(inv)==='alexis'?'checked':''} onchange="financeDefinirApporteur('${id}','${String(inv.customerId).replace(/'/g,'')}',this.checked?'Alexis':'')"> Client d'Alexis</label>`:''}
</div>
</div>
${financeAvoirsHtml(inv)}
${financeAVerifierHtml(inv)}
<div class="finance-detail-section">
<div class="form-label">Commentaires</div>
<div style="display:flex;gap:8px;margin:6px 0 8px">
<input class="form-input" id="finance-comment-input" placeholder="Ajouter un commentaire…">
<button class="btn-primary" style="white-space:nowrap" onclick="submitFinanceComment('${id}')">+ Ajouter</button>
</div>
<div id="finance-comments-list">${financeCommentsListHtml(id,comments)}</div>
</div>
`;
}
// Snapshot risque client dans la fiche détail : un décompte EN DIRECT sur nos
// propres factures suivies (jamais un score externe ou une évaluation IA) —
// n'affiche rien si ce client n'a pas d'autre facture ouverte en ce moment,
// pour ne pas polluer la fiche d'un encadré vide/inutile.
// (01/12/2026, F7469) Autres factures de la même carte Trello (ex. upsell sous-titres à
// côté d'une facture en 3 acomptes) : listées avec leur PDF. Chaque facture garde ses
// propres échéances et son reste dû ; ce bloc sert seulement à voir le projet en entier.
function financeFacturesProjetHtml(inv){
const u=financeLiensTrello.get(String(inv&&inv.id)); if(!u)return '';
const autres=financeInvoicesCache.filter((i)=>String(i.id)!==String(inv.id)&&financeLiensTrello.get(String(i.id))===u&&!(i.status&&['cancelled','draft'].includes(i.status)));
if(!autres.length)return '';
autres.sort((a,b)=>String(a.dateEmission||'').localeCompare(String(b.dateEmission||'')));
const reste=(i)=>Number(i.remainingAmountTtc!=null?i.remainingAmountTtc:(i.remainingAmount||0))||0;
const ttc=(i)=>Number(i.amountTtc!=null?i.amountTtc:i.amount)||0;
const lignes=autres.map((i)=>{ const solde=reste(i)<=1||i.internalStatus==='solde'||i.status==='paid';
  return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--border);font-size:12px">
<a href="#" onclick="event.preventDefault();openFinanceInvoiceDetail('${financeEscHtml(i.id)}')" style="font-weight:700">${financeEscHtml(i.invoiceNumber||'')}</a>
<span style="color:var(--text-muted)">émise le ${formatDateFR(i.dateEmission)}</span>
<span>${fmtCA(ttc(i))} TTC</span>
<span style="color:${solde?'var(--green)':'var(--accent)'};font-weight:600">${solde?'Soldée':'reste '+fmtCA(reste(i))}</span>
<button type="button" class="btn-secondary" style="margin-left:auto;padding:4px 10px;font-size:12px" onclick="viewFinanceInvoicePdf('${financeEscHtml(i.id)}')">📄 PDF</button></div>`; }).join('');
return `<div class="finance-detail-section"><div class="form-label">Autres factures du projet (même carte Trello)</div>${lignes}<div style="font-size:11px;color:var(--text-muted);margin-top:4px">Chaque facture garde ses propres échéances et son reste dû.</div></div>`;
}
// (08/12/2026, Arrivelec) Bloc « Toutes les factures du client » : une ligne par facture (état, n° + projet, échéance,
// reste / TTC), le même bloc sur toutes les factures du client (regroupées par client Pennylane, pas par carte Trello).
// Ouvertes d'abord, puis les 2 soldées les plus récentes ; les autres soldées repliées. Annulées et avoirs : hors bloc.
const FINANCE_ETIQ_NON_MEDIA=/^(sold[ée]e|\d+\s*\/\s*\d+\s*pay[ée]|r[èe]glement|gcl|cgl|client douteux|cl[ôo]ture|report projet|annulation|litige|impay|upsell|d[ée]calage|remboursement|attestation|doublon|reste d[uû]|\d+e?me facture|replanification|reprogrammation|pas de date)/i;
function financeProjetDe(inv){ const e=(financeEtiquettes.get(String(inv.id))||[]).map((x)=>String(x.n||'')).find((n)=>n&&!FINANCE_ETIQ_NON_MEDIA.test(n.trim())); return e?e.replace(/\s*-\s*(article|print|podcast|immersion)$/i,''):''; }
function financeMoisFR(d){ if(!d)return ''; const m=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.']; const x=String(d).slice(0,10).split('-'); return x.length===3?`${m[Number(x[1])-1]} ${x[0]}`:''; }
function financeEtatClientLigne(inv){
  const e=financeEtapeDe(inv), sit=financeSituationDe(inv), j=inv.daysLate||0;
  if(e==='solde')return ['Soldée','#15803D','#DCFCE7'];
  if(sit==='litige')return ['Litige','#B91C1C','#FEE2E2']; if(sit==='douteux')return ['Douteux','#7C2D12','#FFEDD5'];
  if(sit==='report')return ['Report projet','#92400E','#FEF3C7']; if(sit==='pdt')return ['Pas de date de tournage','#92400E','#FEF3C7'];
  if(sit==='promesse')return ['Promesse','#1D4ED8','#DBEAFE'];
  if(j>0)return [`En retard · ${j} j`,'#B91C1C','#FEE2E2'];
  if(e==='relance')return ['Relancé','#1D4ED8','#DBEAFE']; if(e==='a_relancer')return ['À relancer','#B45309','#FEF3C7'];
  return ['À venir','#334155','#F1F5F9'];
}
function financeFacturesClientHtml(inv){
  if(!inv||inv.customerId==null)return '';
  const reste=(i)=>Number(i.remainingAmountTtc!=null?i.remainingAmountTtc:(i.remainingAmount||0))||0;
  const ttc=(i)=>Number(i.amountTtc!=null?i.amountTtc:i.amount)||0;
  const toutes=financeInvoicesCache.filter((i)=>i.customerId===inv.customerId&&ttc(i)>0&&!['cancelled','draft','credit_note','archived'].includes(i.status)&&financeEtapeDe(i)!=='annule');
  if(toutes.length<2)return '';
  const soldee=(i)=>financeEtapeDe(i)==='solde'||reste(i)<=1;
  const ouvertes=toutes.filter((i)=>!soldee(i)).sort((a,b)=>(b.daysLate||0)-(a.daysLate||0)||String(a.deadline||'').localeCompare(String(b.deadline||'')));
  const soldees=toutes.filter(soldee).sort((a,b)=>String(b.dateEmission||'').localeCompare(String(a.dateEmission||'')));
  const enRetard=ouvertes.filter((i)=>(i.daysLate||0)>0).length;
  const totalReste=ouvertes.reduce((s,i)=>s+reste(i),0), totalPaye=toutes.reduce((s,i)=>s+Math.max(0,ttc(i)-reste(i)),0);
  const rel=toutes.map((i)=>financeDerniereRelance(i)).filter((d)=>d&&!d.promesse).map((d)=>String(d.date)).sort().pop();
  const col='grid-template-columns:minmax(0,124px) minmax(0,1fr) 78px 96px';
  const ligne=(i)=>{ const [lib,c,bg]=financeEtatClientLigne(i); const moi=String(i.id)===String(inv.id); const so=soldee(i);
    const ech=so?'—':(i.retardEcheanceDue||((financeAcomptesAuto(i).find((a)=>a.etat!=='soldee')||{}).date)||i.deadline||'');
    const proj=[financeProjetDe(i),i.dateEmission?'émise '+financeMoisFR(i.dateEmission):''].filter(Boolean).join(' · ');
    return `<div style="display:grid;${col};gap:10px;align-items:center;padding:9px 14px;border-bottom:1px solid var(--border);${moi?'background:var(--accent-dim);box-shadow:inset 3px 0 0 var(--accent)':''}">
<span style="justify-self:start;font-size:11px;font-weight:600;color:${c};background:${bg};border-radius:999px;padding:3px 8px;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${financeEscHtml(lib)}">${financeEscHtml(lib)}</span>
<div style="min-width:0"><div>${moi?`<strong>${financeEscHtml(i.invoiceNumber||'')}</strong> <span style="color:var(--text-dim);font-size:11px">(cette facture)</span>`:`<a href="#" onclick="event.preventDefault();openFinanceInvoiceDetail('${financeEscHtml(i.id)}')" style="font-weight:700">${financeEscHtml(i.invoiceNumber||'')}</a>`}</div><div style="color:var(--text-dim);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${financeEscHtml(proj)}</div></div>
<span style="text-align:right;font-size:12px;color:${!so&&(i.daysLate||0)>0?'#B91C1C':'var(--text-dim)'}">${ech&&ech!=='—'?formatDateFR(String(ech).slice(0,10)):'—'}</span>
<div style="text-align:right"><div style="font-weight:700;font-size:12px;${so?'color:var(--green)':''}">${so?'0 €':fmtCA(reste(i))}</div><div style="color:var(--text-muted);font-size:11px">${fmtCA(ttc(i))}</div></div></div>`; };
  const visibles=[...ouvertes,...soldees.slice(0,2)], repliees=soldees.slice(2);
  return `<div class="finance-detail-section"><div style="border:1px solid var(--border);border-radius:12px;overflow:hidden">
<div style="padding:12px 14px;background:var(--accent-dim);border-bottom:1px solid var(--border)">
<div style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:var(--accent);text-transform:uppercase">Toutes les factures du client</div>
<div style="font-size:12px;margin-top:3px"><strong>${toutes.length} factures</strong> · ${ouvertes.length} ouverte${ouvertes.length>1?'s':''} · reste dû total <strong>${fmtCA(totalReste)}</strong>${enRetard?` · <span style="color:#B91C1C;font-weight:600">dont ${enRetard} en retard</span>`:''}</div></div>
<div style="display:grid;${col};gap:10px;padding:6px 14px;font-size:11px;color:var(--text-dim);border-bottom:1px solid var(--border)"><span>État</span><span>Facture · projet</span><span style="text-align:right">Échéance</span><span style="text-align:right">Reste / TTC</span></div>
${visibles.map(ligne).join('')}
${repliees.length?`<details><summary style="padding:9px 14px;cursor:pointer;color:var(--accent);font-size:12px;font-weight:600;border-bottom:1px solid var(--border)">+ ${repliees.length} facture${repliees.length>1?'s':''} soldée${repliees.length>1?'s':''} plus ancienne${repliees.length>1?'s':''}</summary>${repliees.map(ligne).join('')}</details>`:''}
<div style="padding:8px 14px;display:flex;gap:16px;flex-wrap:wrap;font-size:11px;color:var(--text-dim)">${rel?`<span>Dernière relance du client : <strong style="color:var(--text)">${formatDateFR(rel.slice(0,10))}</strong></span>`:''}<span>Payé depuis le début : <strong style="color:var(--text)">${fmtCA(totalPaye)}</strong></span></div>
</div></div>`;
}
function financeClientSnapshotHtml(inv){
if(!inv.customerId)return '';
// Masqué quand la facture affichée est réglée (soldée, payée, reste à 0) ou est un avoir ;
// et seules les factures réellement ouvertes du client comptent (02/11/2026).
const resteDe=(i)=>Number(i.remainingAmountTtc!=null?i.remainingAmountTtc:(i.remainingAmount||0))||0;
if((Number(inv.amountTtc!=null?inv.amountTtc:inv.amount)||0)<=0||resteDe(inv)<=1||inv.internalStatus==='solde'||inv.status==='paid')return '';
const others=financeInvoicesCache.filter(i=>i.customerId===inv.customerId&&i.id!==inv.id&&(!i.status||!FINANCE_HORS_RECOUVREMENT.includes(i.status))&&resteDe(i)>1&&i.internalStatus!=='solde');
if(!others.length)return '';
const nbEnRetard=others.filter(i=>(i.daysLate||0)>0).length;
const nbLitige=others.filter(i=>i.internalStatus==='litige').length;
const montantTotal=others.reduce((s,i)=>s+(i.remainingAmountTtc!=null?i.remainingAmountTtc:(i.remainingAmount||0)),0);
return `<div class="finance-client-snapshot">
<div class="form-label">Ce client, en direct (hors cette facture)</div>
<div class="finance-client-snapshot-row">
<span><strong>${others.length}</strong> autre(s) facture(s) ouverte(s)</span>
<span style="${nbEnRetard?'color:#dc2626':''}"><strong>${nbEnRetard}</strong> en retard</span>
${nbLitige?`<span style="color:#dc2626"><strong>${nbLitige}</strong> en litige</span>`:''}
<span><strong>${fmtCA(montantTotal)}</strong> d'encours</span>
</div>
<div class="finance-client-snapshot-note">Décompte sur les factures suivies ici, pas un score externe.</div>
</div>`;
}
// Timestamp parsé explicitement en UTC (cf. parseSqliteUtc plus haut) — corrige
// le bug de décalage horaire signalé par Lina (un commentaire posté à 14h32
// heure de Paris s'affichait "12:32" faute d'indicateur de fuseau sur le
// timestamp SQLite).
// Modification des commentaires (09/2026, demande Lina) : ouverte à tout
// compte finance/admin, sans restriction de personnes — cf. le bouton
// "Modifier" ci-dessous et PATCH /api/finance/invoices/:id/comments/:commentId
// côté serveur. Le texte brut est repris depuis financeCommentsCache (jamais
// ré-injecté depuis le HTML déjà échappé) pour ne pas avoir à gérer l'échappement
// des guillemets/apostrophes dans un attribut HTML.
function financeLienTrelloHtml(inv){ const u=financeLiensTrello.get(String(inv&&inv.id)); return u?` <a href="${financeEscHtml(u)}" target="_blank" rel="noopener" title="Ouvrir la carte Trello" onclick="event.stopPropagation()" style="font-size:11px;color:var(--text-muted);text-decoration:none;white-space:nowrap">Trello ↗</a>`:''; }
// Commentaires (05/11/2026, Lina) : les commentaires Trello de Fatima (relances) s'affichent ici,
// en lecture seule et marqués « Trello », mélangés par date avec les commentaires du dashboard.
function financeCommentsListHtml(invoiceId,comments){
const ts=(c)=>{ const d=parseSqliteUtc(c.created_at)||new Date(c.created_at); return d&&!isNaN(d)?d.getTime():0; };
const lignes=(comments||[]).map((c)=>({t:ts(c),html:financeCommentRowHtml(invoiceId,c)}));
const lien=financeLiensTrello.get(String(invoiceId));
for(const c of financeFatima.get(String(invoiceId))||[]){ const t=String(c.texte||'').replace(/@\w+/g,'').replace(/\s+/g,' ').trim(); const pill=c.relance?`<span style="display:inline-block;font-size:10px;padding:1px 6px;border-radius:999px;background:var(--accent-dim);color:var(--accent)">relance${c.canal?' · '+financeEscHtml(c.canal):''}</span>`:''; lignes.push({t:new Date(c.date).getTime()||0,html:`<div class="finance-relance-entry" style="border-left:3px solid #0d9488;padding-left:8px"><div title="Cliquer pour tout lire" onclick="this.style.webkitLineClamp=this.style.webkitLineClamp==='unset'?'3':'unset'" style="display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer">${financeEscHtml(t)}</div><div class="finance-relance-meta" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span>Écrit par <strong>${financeEscHtml(c.a||'—')}</strong> · Trello · ${new Date(c.date).toLocaleString('fr-FR')}${(c.m&&c.m.length)?' · identifié : '+c.m.map((x)=>'@'+financeEscHtml(x)).join(', '):''}</span>${pill}${lien?`<a href="${financeEscHtml(lien)}" target="_blank" rel="noopener" style="margin-left:auto;font-size:11px">Voir sur Trello ↗</a>`:''}</div></div>`}); }
if(!lignes.length)return '<div class="idea-box-empty">Aucun commentaire pour l’instant</div>';
return lignes.sort((a,b)=>b.t-a.t).map((l)=>l.html).join('');
}
function financeCommentRowHtml(invoiceId,c){
const modifie=c.updated_at?' · <em>modifié</em>':'';
return `<div class="finance-relance-entry" id="finance-comment-${c.id}">
<div>${(c.comment||'').replace(/</g,'&lt;')}</div>
<div class="finance-relance-meta" style="display:flex;align-items:center;gap:8px">
<span>${c.auteur||'—'} · ${(parseSqliteUtc(c.created_at)||new Date(c.created_at)).toLocaleString('fr-FR')}${modifie}</span>
<button type="button" class="btn-secondary" style="margin-left:auto;font-size:11px;padding:3px 8px" onclick="startEditFinanceComment('${invoiceId}',${c.id})">Modifier</button>
<button type="button" class="btn-secondary" style="font-size:11px;padding:3px 8px" onclick="deleteFinanceComment('${invoiceId}',${c.id})">Supprimer</button>
</div>
</div>`;
}
function financeCommentRowEditHtml(invoiceId,c){
return `<div class="finance-relance-entry" id="finance-comment-${c.id}">
<div style="display:flex;gap:8px;align-items:flex-start">
<input class="form-input" id="finance-comment-edit-input-${c.id}" style="flex:1">
<button class="btn-primary" style="white-space:nowrap" onclick="saveFinanceComment('${invoiceId}',${c.id})">Enregistrer</button>
<button class="btn-secondary" style="white-space:nowrap" onclick="cancelEditFinanceComment('${invoiceId}',${c.id})">Annuler</button>
</div>
</div>`;
}
function startEditFinanceComment(invoiceId,commentId){
const el=document.getElementById(`finance-comment-${commentId}`);
const c=financeCommentsCache.find(x=>x.id===commentId);
if(!el||!c)return;
el.outerHTML=financeCommentRowEditHtml(invoiceId,c);
const input=document.getElementById(`finance-comment-edit-input-${commentId}`);
input.value=c.comment||''; // valeur posée en JS (pas dans l'attribut HTML) pour éviter tout souci d'échappement
input.focus();
}
function cancelEditFinanceComment(invoiceId,commentId){
const el=document.getElementById(`finance-comment-${commentId}`);
const c=financeCommentsCache.find(x=>x.id===commentId);
if(!el||!c)return;
el.outerHTML=financeCommentRowHtml(invoiceId,c);
}
async function saveFinanceComment(invoiceId,commentId){
const input=document.getElementById(`finance-comment-edit-input-${commentId}`);
const comment=input.value.trim();
if(!comment)return;
try{
const r=await fetch(`${API}/finance/invoices/${invoiceId}/comments/${commentId}`,{method:'PATCH',headers:financeHeaders(true),body:JSON.stringify({comment})});
const updated=await r.json();
if(!r.ok)throw new Error(updated.error||'Impossible de modifier le commentaire');
const idx=financeCommentsCache.findIndex(x=>x.id===commentId);
if(idx>=0)financeCommentsCache[idx]=updated;
document.getElementById(`finance-comment-${commentId}`).outerHTML=financeCommentRowHtml(invoiceId,updated);
}catch(e){ showToast(e.message||'Impossible de modifier le commentaire','error'); }
}
// Suppression d'un commentaire (demande Lina 24/09/2026, bouton "Supprimer" à
// côté de "Modifier" — cf. financeCommentRowHtml). Même modèle que les autres
// suppressions de l'outil (échéances, cf. deleteFinanceInstallment) : pas de
// popup de confirmation, cohérent avec le reste de l'app.
async function deleteFinanceComment(invoiceId,commentId){
try{
const r=await fetch(`${API}/finance/invoices/${invoiceId}/comments/${commentId}`,{method:'DELETE',headers:financeHeaders()});
if(!r.ok&&r.status!==204){
const d=await r.json().catch(()=>({}));
throw new Error(d.error||'Impossible de supprimer le commentaire');
}
const idx=financeCommentsCache.findIndex(x=>x.id===commentId);
if(idx>=0)financeCommentsCache.splice(idx,1);
document.getElementById('finance-comments-list').innerHTML=financeCommentsListHtml(invoiceId,financeCommentsCache);
}catch(e){ showToast(e.message||'Impossible de supprimer le commentaire','error'); }
}
// Liste fusionnée des échéances (09/2026, demande Lina, confirmée) : la 1ère
// ligne est désormais l'échéance 1 (= inv.deadline/inv.deadlineStatusId,
// PATCH sur /api/finance/invoices/:id comme avant — le modèle de données ne
// change pas, seule la présentation devient une liste unique), suivie des
// échéances 2/3/4 comme avant (finance_invoice_installments). Le bouton
// "supprimer" est absent sur la 1ère ligne : une facture a toujours une
// échéance principale, "supprimer" n'a pas de sens pour elle.
// Acomptes / échéances saisis dans Pennylane (lus dans la mention spéciale de la
// facture, 13/10/2026). Lecture seule : pour les modifier, on modifie la facture
// dans Pennylane. L'état (soldé / en retard…) est calculé à partir du restant dû.
function pennylaneAcomptesHtml(inv){
const data=inv&&inv.echeancesPennylane;
if(!data||(!(data.acomptes||[]).length&&!(data.alertes||[]).length))return '';
const esc=(s)=>String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ETAT={soldee:['Soldé','#16a34a'],partielle:['Partiellement réglé','#d97706'],en_retard:['En retard','#dc2626'],a_venir:['À venir','#64748b'],inconnu:['État inconnu','#64748b']};
const ajdFiche=financeIsoJour(financeMaintenant());
// (10/12/2026, Marion, F7402) La 1re échéance non réglée suit l'étape de la facture : dans la quinzaine (ou en retard)
// elle est « À relancer », puis « Relancé le JJ/MM » une fois relancée (relance notée au plus tôt 14 jours avant sa date).
// Les échéances suivantes restent « À venir ».
const etapeFiche=inv&&inv.id!=null?financeEtapeDe(inv):null;
const relFiche=(()=>{ if(etapeFiche!=='relance'&&etapeFiche!=='a_relancer')return null; const ouv=(data.acomptes||[]).filter((x)=>x.etat!=='soldee'&&x.etat!=='annulee'&&x.date).sort((x,y)=>String(x.date).localeCompare(String(y.date)))[0]; if(!ouv)return null;
  const d=financeDerniereRelance(inv); return {cible:ouv,etape:etapeFiche,date:etapeFiche==='relance'&&d&&d.date?String(d.date).slice(0,10):null}; })();
const lignes=(data.acomptes||[]).map((a0)=>{
// (08/12/2026, F7458) « En retard » seulement si la date (éventuellement modifiée dans le dashboard) est passée.
const a=(a0.etat==='en_retard'&&a0.date&&String(a0.date).slice(0,10)>=ajdFiche)?Object.assign({},a0,{etat:(Number(a0.regle)||0)>0?'partielle':'a_venir'}):a0;
let [lib,col]=ETAT[a.etat]||ETAT.inconnu;
if(relFiche&&a0===relFiche.cible&&(a.etat==='a_venir'||a.etat==='en_retard'||a.etat==='partielle')){ const r=relFiche.etape==='relance'?'relancé'+(relFiche.date?' le '+formatDateFR(relFiche.date).slice(0,5):''):'à relancer'; if(a.etat==='a_venir'){ lib=r.charAt(0).toUpperCase()+r.slice(1); col=relFiche.etape==='relance'?'var(--accent)':'#b45309'; } else lib+=' · '+r; }
const nom=a.type==='reste'?'Reste à planifier':a.type==='solde'?'Solde':a.trelloPlan?'Échéance '+a.rang:(a.rang===1?'1er ':a.rang+'e ')+(a.type==='acompte'?'acompte':'échéance');
const detail=a.etat==='partielle'||(a.etat==='en_retard'&&a.regle>0)?' · réglé '+fmtCA(a.regle)+' / reste '+fmtCA(a.resteAPayer):(a.etat==='en_retard'?' · reste '+fmtCA(a.resteAPayer):'');
const alerte=a.alerte?'<div style="font-size:11px;color:#b45309;margin-top:2px">⚠ '+esc(a.alerte)+' — à corriger dans Pennylane</div>':'';
return '<div class="finance-installment-row" style="display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid var(--border,#e5e7eb)">' // flex-direction:row : la classe imposait une colonne centrée (25/11/2026)
+'<strong style="font-size:12px">'+esc(nom)+'</strong>'
+(a.rang&&!a.trello&&a.etat!=='soldee'&&inv&&inv.id!=null
  ? '<input type="date" class="form-input finance-deadline-input" style="width:auto;max-width:140px;flex:0 0 auto;padding:3px 6px;font-size:12px" value="'+esc(a.date?String(a.date).slice(0,10):'')+'" title="Modifier la date de cette échéance (accord client) — Pennylane n\'est pas modifié" onchange="financeModifierDatePennylane(\''+inv.id+'\','+Number(a.rang)+',this.value)">'
    +'<span style="font-size:12px">'+(a.montant!=null?fmtCA(a.montant):'montant ?')+esc(detail)+'</span>'
  : '<span style="font-size:12px">'+(a.date?formatDateFR(a.date):(a.type==='reste'?'sans date':a.trello?'d’après Trello':'date ?'))+' · '+(a.montant!=null?fmtCA(a.montant):'montant ?')+esc(detail)+'</span>')
+'<span style="margin-left:auto;font-size:11px;font-weight:600;color:'+col+'">'+(a.type==='reste'?'À planifier':lib)+'</span>'
+(a.trelloPlan&&a.rang&&inv&&inv.id!=null&&(!a.reglePar||a.reglePar==='manuel'||(a.reglePar==='pennylane'&&a.etat!=='soldee'))?'<button type="button" class="btn-secondary" style="padding:2px 8px;font-size:11px" onclick="financeMarquerEcheanceReglee(\''+inv.id+'\','+Number(a.rang)+','+(a.reglePar==='manuel'?'false':'true')+')">'+(a.reglePar==='manuel'?'Annuler':'Marquer réglée')+'</button>':'')
+'<div style="flex-basis:100%;font-size:10px;color:var(--text-muted)">'+(a.trelloPlan?'Source : échéancier '+((data.source==='rubypayeur')?'Rubypayeur':'GoCardless')+' (Trello)'+(a.reglePar==='trello'?' · « '+esc(a.statutTrello)+' » dans Rubypayeur':'')+(a.reglePar==='manuel'?' · marquée réglée dans le dashboard':'')+(a.reglePar==='pennylane'?' · paiement enregistré dans Pennylane':''):'Source : Pennylane')+(a.payeLe?' · réglée le '+formatDateFR(a.payeLe)+' (commentaire Trello)':(a.etat==='soldee'&&!a.trelloPlan?' · réglée d’après '+(a.trello?'Trello':'Pennylane'):''))+(a.dateGcl?' · date de prélèvement GCL (Trello)':'')+(a.dateModifieeLe&&!a.dateGcl?(a.dateTrello?' · date changée en commentaire Trello le '+formatDateFR(String(a.dateModifieeLe).slice(0,10)):' · date modifiée dans le dashboard'):'')+((a.dateGcl||a.dateModifieeLe)&&a.dateOrigine&&String(a.dateOrigine).slice(0,10)!==String(a.date||'').slice(0,10)?' (Pennylane : '+formatDateFR(String(a.dateOrigine).slice(0,10))+')':'')+'</div>'+alerte+'</div>';
}).join('');
const alertes=(data.alertes||[]).map((x)=>'<div style="font-size:11px;color:#b45309">⚠ '+esc(x)+'</div>').join('');
return '<div class="finance-pennylane-acomptes" style="margin:4px 0 8px">'+lignes+alertes+'</div>';
}
// Échéance 1 = date d'échéance de la facture. Elle n'est affichée dans la liste
// que lorsqu'elle a été « rentrée » : date modifiée à la main, statut posé, ou
// échéances suivantes déjà saisies (demande Lina 13/10/2026). Sinon la première
// échéance se saisit directement dans le formulaire « Ajouter l'échéance 1 ».
function financeEcheance1Saisie(inv,installments){
if(!inv)return false;
if(((inv.echeancesPennylane&&inv.echeancesPennylane.acomptes)||[]).length)return false;
return true; // (25/11/2026) la date d'échéance de la facture est toujours affichée et modifiable
}
function financeProchainNumeroEcheance(inv,installments){
const pl=((inv&&inv.echeancesPennylane&&inv.echeancesPennylane.acomptes)||[]).length;
if(pl)return pl+(installments||[]).length+1;
return financeEcheance1Saisie(inv,installments)?(installments||[]).length+2:1;
}
function financeInstallmentsListHtml(invoiceId,installments,inv){
const acomptesPl=(inv&&inv.echeancesPennylane&&inv.echeancesPennylane.acomptes)||[];
const autresMontant=(installments||[]).reduce((s,x)=>s+(Number(x.amount)||0),0);
const ech1=financeEcheance1Saisie(inv,installments)?[{
isEcheance1:true,
dueDate:inv.deadline,
amount:Math.max(0,Math.round(((Number(inv.amountTtc)||0)-autresMontant)*100)/100),
solde:inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0),
statusId:inv.deadlineStatusId,
statusColor:inv.deadlineStatusColor,
statusLabel:inv.deadlineStatusLabel,
}]:[];
// (25/11/2026) dates effectives (prélèvement GCL éventuel) reprises de la facture en cache.
const rows=[...ech1,...(installments||[]).map((x)=>{ const c=((inv&&inv.installments)||[]).find((y)=>y.id===x.id); return c&&c._dueOrigine!==undefined?Object.assign({},x,{dueDate:c.dueDate,_gcl:true,_dueOrigine:c._dueOrigine}):x; })];
const plHtml=pennylaneAcomptesHtml(inv);
if(!rows.length)return plHtml||'<div class="idea-box-empty">Aucune échéance.</div>';
return plHtml+rows.map((inst,idx)=>{
const numero=acomptesPl.length+idx+(ech1.length?1:2);
const label=inst.isEcheance1?'Échéance 1':('Échéance '+numero+(inst.label&&!/^\s*(é|e)ch(é|e)ance\s*\d+\s*$/i.test(inst.label)?' · '+inst.label:''));
// (25/11/2026) date modifiable sur toutes les échéances (accord client sans nouvelle facture).
const noteGcl=(inst.isEcheance1&&inv&&inv._deadlineGcl)?` <span style="font-size:10px;color:var(--text-muted)">date de prélèvement GCL (facture : ${formatDateFR(inv._deadlineOrigine)})</span>`:(inst._gcl?` <span style="font-size:10px;color:var(--text-muted)">date de prélèvement GCL (saisie : ${formatDateFR(inst._dueOrigine)})</span>`:'');
const dateHtml=inst.isEcheance1
? `<input type="date" class="form-input finance-deadline-input" style="max-width:130px;margin-left:6px" value="${inst.dueDate||''}" onchange="if(this.value)patchFinanceInvoice('${invoiceId}',{deadline:this.value})">${noteGcl}`
: `<input type="date" class="form-input finance-deadline-input" style="max-width:130px;margin-left:6px" value="${inst.dueDate||''}" onchange="if(this.value)patchFinanceInstallment('${invoiceId}',${inst.id},{dueDate:this.value})"> · ${fmtCA(inst.amount)}${noteGcl}`;
const deleteBtn=inst.isEcheance1?'':`<button class="btn-secondary" style="font-size:11px;padding:3px 8px;margin-left:auto" onclick="deleteFinanceInstallment('${invoiceId}',${inst.id})">✕</button>`;
const statusPill=inst.isEcheance1
? financeStatusPillHtml(inst.statusId,(statusId)=>patchFinanceInvoice(invoiceId,{deadlineStatusId:statusId}))
: financeStatusPillHtml(inst.statusId,(statusId)=>patchFinanceInstallment(invoiceId,inst.id,{statusId}));
const paidField=inst.isEcheance1?'':`<label class="finance-installment-paid-field">Réglé <input type="number" class="form-input" step="0.01" min="0" style="max-width:100px" value="${inst.paidAmount||0}" onchange="patchFinanceInstallment('${invoiceId}',${inst.id},{paidAmount:this.value})"></label>`;
// Le "X € restant" en rouge à droite de chaque échéance a été retiré
// (demande Lina 24/09/2026) — le "Soldée" en vert reste affiché quand
// l'échéance est intégralement réglée, seul le compteur rouge disparaît.
const soldeLabel=(inst.isEcheance1||inst.solde>0)
? '' // le restant dû de l'échéance 1 est déjà affiché plus haut dans la fiche (Restant dû TTC)
: `<span style="font-size:12px;font-weight:600;color:var(--green)">Soldée</span>`;
return `<div class="finance-installment-row">
<div class="finance-installment-row-top">
<span class="finance-installment-dot" style="background:${inst.statusColor||'var(--text-muted)'}"></span>
<span>${label?`${label} — `:''}${dateHtml}</span>
${deleteBtn}
</div>
<div class="finance-installment-row-fields">
${statusPill}
${paidField}
${soldeLabel}
</div>
</div>`;
}).join('');
}
async function viewFinanceInvoicePdf(id){
try{
const r=await fetch(`${API}/finance/invoices/${id}/pdf`,{headers:financeHeaders()});
const d=await r.json();
if(!r.ok)throw new Error(d.error||'PDF indisponible');
window.open(d.url,'_blank');
}catch(e){ showToast(e.message||'Impossible de récupérer le PDF','error'); }
}
async function submitFinanceComment(id){
const input=document.getElementById('finance-comment-input');
const comment=input.value.trim();
if(!comment)return;
await fetch(`${API}/finance/invoices/${id}/comments`,{method:'POST',headers:financeHeaders(true),body:JSON.stringify({comment})});
input.value='';
const comments=await fetch(`${API}/finance/invoices/${id}/comments`,{headers:financeHeaders()}).then(r=>r.json()).catch(()=>[]);
financeCommentsCache=comments;
document.getElementById('finance-comments-list').innerHTML=financeCommentsListHtml(id,comments);
}
async function submitFinanceInstallment(id){
const label=document.getElementById('finance-installment-label').value.trim();
const dueDate=document.getElementById('finance-installment-date').value;
const amount=Number(document.getElementById('finance-installment-amount').value);
const statusId=financeNewInstallmentStatusId;
if(!dueDate){ showToast('Date d’échéance requise','error'); return; }
const invCache=financeInvoicesCache.find(i=>i.id===id);
if(invCache&&financeProchainNumeroEcheance(invCache,invCache.installments)===1){
// Échéance 1 = date d'échéance de la facture (montant = TTC moins les échéances suivantes).
document.getElementById('finance-installment-label').value='';
document.getElementById('finance-installment-date').value='';
document.getElementById('finance-installment-amount').value='';
await patchFinanceInvoice(id,{deadline:dueDate,deadlineStatusId:statusId});
return;
}
if(!amount||amount<=0){ showToast('Montant invalide','error'); return; }
const r=await fetch(`${API}/finance/invoices/${id}/installments`,{method:'POST',headers:financeHeaders(true),body:JSON.stringify({label,dueDate,amount,statusId})});
const d=await r.json();
if(!r.ok){ showToast(d.error||'Échec de l’ajout','error'); return; }
document.getElementById('finance-installment-label').value='';
document.getElementById('finance-installment-date').value='';
document.getElementById('finance-installment-amount').value='';
// Recharge la facture (perf 09/2026, cf. refreshOneFinanceInvoice) : la
// nouvelle échéance doit remonter dans les colonnes Éch. 2/3/4 du tableau
// derrière le modal.
await refreshOneFinanceInvoice(id);
openFinanceInvoiceDetail(id);
}
// (25/11/2026) Apporteur d'affaires du client (filtre « Alexis ») : vaut pour toutes ses factures.
async function financeDefinirApporteur(invoiceId,customerId,apporteur){
try{
const res=await fetch(`${API}/finance/customers/${encodeURIComponent(customerId)}/apporteur`,{method:'PUT',headers:financeHeaders(true),body:JSON.stringify({apporteur})});
if(!res.ok){ const err=await res.json().catch(()=>({})); throw new Error(err.error||'Échec de la mise à jour'); }
for(const i of financeInvoicesCache)if(String(i.customerId)===String(customerId))i.apporteur=apporteur||null;
renderFinanceTabs(); renderFinanceInvoices(); renderFinanceKpis(computeFinanceKpisFromCache());
showToast(apporteur?`Client rattaché à ${apporteur}`:'Client retiré du filtre');
}catch(e){ showToast(e.message||'Échec de la mise à jour','error'); }
}
// (01/12/2026) Échéance d'un échéancier repris de Trello marquée réglée (ou non) : suivi seulement.
async function financeMarquerEcheanceReglee(invoiceId,rang,regle){
try{
const res=await fetch(`${API}/finance/invoices/${invoiceId}/echeances/${rang}/reglement`,{method:'PUT',headers:financeHeaders(true),body:JSON.stringify({regle:!!regle})});
if(!res.ok){ const err=await res.json().catch(()=>({})); throw new Error(err.error||'Échec de la mise à jour'); }
await refreshOneFinanceInvoice(invoiceId);
if(financeSelectedInvoiceId===invoiceId)openFinanceInvoiceDetail(invoiceId);
showToast(regle?'Échéance marquée réglée':'Échéance remise à régler');
}catch(e){ showToast(e.message||'Échec de la mise à jour','error'); }
}
// (25/11/2026) Date d'une échéance Pennylane modifiée dans le dashboard (Pennylane inchangé).
async function financeModifierDatePennylane(invoiceId,rang,valeur){
try{
const res=await fetch(`${API}/finance/invoices/${invoiceId}/echeances-pennylane/${rang}`,{method:'PUT',headers:financeHeaders(true),body:JSON.stringify({dueDate:valeur||''})});
if(!res.ok){ const err=await res.json().catch(()=>({})); throw new Error(err.error||'Échec de la mise à jour'); }
await refreshOneFinanceInvoice(invoiceId);
if(financeSelectedInvoiceId===invoiceId)openFinanceInvoiceDetail(invoiceId);
showToast(valeur?'Date de l’échéance modifiée':'Date de Pennylane rétablie');
}catch(e){ showToast(e.message||'Échec de la mise à jour','error'); }
}
// Édition d'une échéance existante (statut et/ou montant réglé).
async function patchFinanceInstallment(invoiceId,installmentId,patch){
try{
const res=await fetch(`${API}/finance/invoices/${invoiceId}/installments/${installmentId}`,{method:'PATCH',headers:financeHeaders(true),body:JSON.stringify(patch)});
if(!res.ok){ const err=await res.json().catch(()=>({})); throw new Error(err.error||'Échec de la mise à jour'); }
// Valider une échéance (statut "compte comme réglée") peut faire glisser la
// référence de retard sur l'échéance suivante et faire basculer la facture
// en "Soldée" côté serveur — le nouveau GET /finance/invoices/:id (perf
// 09/2026) renvoie déjà cet état recalculé pour cette seule facture, plus
// besoin d'un fetch complet des ~2000 factures.
await refreshOneFinanceInvoice(invoiceId);
if(financeSelectedInvoiceId===invoiceId)openFinanceInvoiceDetail(invoiceId);
}catch(e){ showToast(e.message||'Échec de la mise à jour','error'); }
}
async function deleteFinanceInstallment(invoiceId,installmentId){
await fetch(`${API}/finance/invoices/${invoiceId}/installments/${installmentId}`,{method:'DELETE',headers:financeHeaders()});
await refreshOneFinanceInvoice(invoiceId);
openFinanceInvoiceDetail(invoiceId);
}

// ── BOOTSTRAP ─────────────────────────────────────────────────────────────
(async function bootstrap(){
const ok=await tryAutoLogin();
if(!ok){
document.getElementById('pin-screen').style.display='flex';
document.getElementById('commercial-email')?.focus();
}
})();

// ── Colonnes vides masquées (design 02/11/2026) ─────────────────────────────────
// Après chaque affichage du tableau, une colonne entièrement vide (« — » partout,
// ex. Nom Prénom, Téléphone, Éch. 2/3/4) est masquée pour les lignes affichées ;
// elle réapparaît dès qu'une ligne a une valeur. Aucune donnée n'est supprimée.
function financeMasquerColonnesVides(){
  const table=document.querySelector('#finance-invoices-table table');
  if(!table||!table.tHead||!table.tBodies[0])return;
  const rows=[...table.tBodies[0].rows].filter(r=>r.cells.length>1);
  const ths=[...table.tHead.rows[0].cells];
  ths.forEach((th,idx)=>{
    const vide=rows.length>0&&rows.every(r=>{ const c=r.cells[idx]; if(!c)return true; if(c.querySelector('input,select,button,a'))return false; const tx=c.innerText.trim(); return tx===''||tx==='—'||tx==='-'; });
    th.style.display=vide?'none':'';
    for(const r of rows){ if(r.cells[idx])r.cells[idx].style.display=vide?'none':''; }
  });
}
const financeRenderInvoicesSansMasque=renderFinanceInvoices;
renderFinanceInvoices=function(){ financeRenderInvoicesSansMasque.apply(this,arguments); try{ financeMasquerColonnesVides(); }catch(_){ } };

// ── Vue par défaut « À recouvrer » (UX 02/11/2026) ──────────────────────────────
// L'onglet par défaut n'affiche plus les ~2 000 factures soldées à 0 € (bruit visuel) :
// seulement celles qui ont un reste dû, hors douteux. Rien n'est supprimé : les
// soldées, annulées, archivées, douteux… se retrouvent en tapant leur statut.
function financeEstARecouvrer(inv){
  const reste=Number(inv.remainingAmountTtc!=null?inv.remainingAmountTtc:(inv.remainingAmount||0))||0;
  if(reste<=1)return false;
  if(inv.status&&FINANCE_HORS_RECOUVREMENT.includes(inv.status))return false;
  return inv.internalStatus!=='solde'&&inv.internalStatus!=='douteux'&&inv.internalStatus!=='litige'; // litige hors « À recouvrer » (03/11/2026)
}
