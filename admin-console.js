/* ════════════════════════════════════════════════════════════════
   CONSOLE ADMINISTRATEUR
   ────────────────────────────────────────────────────────────────
   Pour le seul compte administrateur (directeur du magasin de Conflans),
   l'accueil à cases et la barre d'onglets cèdent la place à :
     · un menu latéral fixe (Pilotage · Mon magasin · Réglages) et, en
       tête, une recherche produit dans tous les plans publiés ;
     · un tableau de bord : « Demain » (offres qui démarrent, magasins qui
       ne recevront rien), plans publiés, dernière tournée, magasins,
       valorisation de Conflans, alertes cliquables — au-dessus de l'écran
       « Envois programmés » (calendrier 45 jours, Aperçu, Envoyer maintenant) ;
     · « Publier les plans » : LE seul endroit où l'on publie. Une zone de
       dépôt, type de chaque fichier reconnu (TV, PEM, Star, CETELEM, médias
       Soldes, médias Ventes privées), contrôle de lecture, publication
       automatique d'un plan sans ligne bloquante, corrections avant ou
       après publication ;
     · « Gestion des Stocks de Conflans » : SISTO Checker + Promo Perso ;
     · un bouton « 💾 Enregistrer les corrections (n) » : les corrections
       s'accumulent pendant le travail et partent d'un bloc à la fin.

   Données et actions : window.GefecAdmin (app-auth.js). Lecture des plans :
   gefecInspect() du cadre caché etiquette.html?export=1, résultat gardé en
   mémoire locale tant que le plan n'est pas republié ou corrigé.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const A = () => window.GefecAdmin;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, err) => { try { A().toast(m, err); } catch (e) {} };
  const parsePrice = (v) => {
    const s = String(v ?? '').replace(/\s|€/g, '').replace(',', '.');
    if (!s) return null;
    const n = Number(s);
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
  };
  const euro = (n) => n == null || !isFinite(n) ? '—' : (+n).toFixed(2).replace('.', ',') + ' €';
  const dm = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}` : ''; };
  const frDate = (d) => d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
  const daysSince = (d) => d ? Math.floor((Date.now() - new Date(d).getTime()) / 864e5) : null;
  // date du jour à Paris (AAAA-MM-JJ), décalée de n jours
  const parisDay = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + (n || 0) * 864e5));
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const VALO_MAX_DAYS = 20;          // au-delà, la tournée n'envoie plus rien au magasin
  const STORE_LABEL = 'Conflans';

  /* Documents publiés depuis l'écran « Publier » */
  const DOCS = {
    tv:      { id: 'plan-promo-tv',    label: 'Plan Promo TV',          inspect: 'tv',   fix: true,  auto: true },
    pem:     { id: 'plan-promo-pem',   label: 'Plan Promo PEM',         inspect: 'pem',  fix: true,  auto: true },
    star:    { id: 'plan-promo-star',  label: 'Produits Star',          inspect: 'star', fix: false, auto: true },
    premier: { id: 'plan-premier-prix', label: 'Listes 1er Prix',       inspect: 'premier', fix: false, auto: true },
    cetelem: { id: 'affiches-cetelem', label: 'Affiches CETELEM',       inspect: null,   fix: false },
    soldes:  { id: 'medias-soldes',    label: 'Médias Soldes',          inspect: null,   fix: false },
    vp:      { id: 'medias-vp',        label: 'Médias Ventes privées',  inspect: null,   fix: false },
  };
  const TYPES = Object.keys(DOCS);
  const PLAN_TYPES = TYPES.filter(t => DOCS[t].inspect);
  const typeOfDoc = (docId) => TYPES.find(t => DOCS[t].id === docId) || null;

  /* Menu latéral */
  const NAV = [
    { group: 'Pilotage', items: [
      { id: 'dash',    icon: '🏠', label: 'Tableau de bord' },
      { id: 'publier', icon: '📤', label: 'Publier les plans' },
      { id: 'histo',   icon: '🕘', label: 'Historique des envois' },
    ] },
    { group: 'Mon magasin', items: [
      { id: 'etiquette', icon: '🏷', label: 'Plan Promo TV · PEM · Star' },
      { id: 'premier',   icon: '🥇', label: 'Affiches 1er Prix' },
      { id: 'match',     icon: '💳', label: 'Affiches CETELEM' },
      { id: 'stocks',    icon: '📦', label: `Gestion des Stocks de ${STORE_LABEL}` },
    ] },
    { group: 'Réglages', items: [
      { id: 'ops',     icon: '📅', label: 'Opérations & envoi auto' },
      { id: 'stores',  icon: '📂', label: 'Valorisations des magasins', modal: true },
      { id: 'mail',    icon: '✉️', label: "Réglages d'envoi", modal: true },
      { id: 'comptes', icon: '👤', label: 'Comptes utilisateurs', modal: true },
      { id: 'base',    icon: '🔄', label: 'Base NOSICA', modal: true },
      { id: 'masks',   icon: '🎨', label: 'Masques personnalisés', modal: true },
    ] },
  ];
  const CAMPAGNE_TAB = { dash: 'envois', histo: 'histo', ops: 'ops' };
  const STOCK_VIEWS = { sisto: '📦 SISTO Checker — repérer les produits', perso: '⭐ Promo Perso — faire leurs affiches' };

  let origSwitch = null, campFrame = null, campReady = false, pendingTab = 'envois';
  let lastStock = 'sisto';

  /* ════════════════ MONTAGE ════════════════ */
  function mount() {
    if (document.body.dataset.console === '1') return;
    document.body.dataset.console = '1';
    const shell = $('.shell'), main = $('main', shell);

    // Soldes : plus d'outil à part pour l'administrateur (ses médias se
    // publient dans « Publier les plans ») — retiré avant tout chargement
    document.querySelectorAll('.view-tool[data-view="solde"],.tab[data-tab="solde"],.tool-card[data-tool="solde"]').forEach(n => n.remove());

    // menu latéral + zone de travail
    const body = document.createElement('div');
    body.className = 'console_body';
    shell.insertBefore(body, main);
    const side = document.createElement('nav');
    side.className = 'sidebar_component';
    side.setAttribute('aria-label', 'Menu administrateur');
    side.innerHTML = `<div class="sidebar_search">
        <input class="search_input" id="consoleSearch" type="search" autocomplete="off" spellcheck="false" placeholder="🔍 EAN, libellé, marque…" aria-label="Rechercher un produit dans les plans publiés">
      </div>` + NAV.map(g => `<div class="sidebar_group"><div class="sidebar_heading">${esc(g.group)}</div>${
      g.items.map(i => `<button class="sidebar_link${i.modal ? ' is-modal' : ''}" data-nav="${i.id}" type="button">
        <span class="sidebar_icon" aria-hidden="true">${i.icon}</span><span class="sidebar_label">${esc(i.label)}</span>
        <span class="sidebar_badge" data-badge="${i.id}" hidden></span></button>`).join('')}</div>`).join('');
    body.append(side, main);
    const sub = $('#brandSub'); if (sub) sub.innerHTML = `<b>${esc(STORE_LABEL)}</b> · Administrateur`;
    const burger = document.createElement('button');
    burger.type = 'button'; burger.className = 'burger_button'; burger.id = 'burgerBtn';
    burger.setAttribute('aria-label', 'Ouvrir le menu');
    burger.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    burger.addEventListener('click', () => document.body.classList.toggle('is-drawer'));
    const hero = $('.hero'); if (hero) hero.insertBefore(burger, hero.firstChild);
    const scrim = document.createElement('div');
    scrim.className = 'drawer_scrim';
    scrim.addEventListener('click', () => document.body.classList.remove('is-drawer'));
    body.appendChild(scrim);
    // numéro de raccourci (Alt + n) en infobulle
    side.querySelectorAll('.sidebar_link').forEach((b, i) => { b.title = b.textContent.trim() + (i < 9 ? ` (Alt+${i + 1})` : ''); });
    side.addEventListener('click', (e) => { const b = e.target.closest('[data-nav]'); if (b) go(b.dataset.nav); });
    mountSearch();

    // écran « Publier les plans »
    const pub = document.createElement('section');
    pub.className = 'view view-tool view-admin';
    pub.dataset.view = 'publier';
    pub.innerHTML = publierHtml();
    main.appendChild(pub);
    bindPublier(pub);

    // « Gestion des Stocks » : SISTO Checker et Promo Perso, une barre commune
    for (const v of Object.keys(STOCK_VIEWS)) {
      const pane = $(`.view-tool[data-view="${v}"] .tool-pane`);
      if (!pane) continue;
      const bar = document.createElement('div');
      bar.className = 'stock_bar';
      bar.innerHTML = `<span class="stock_title">Gestion des Stocks de ${esc(STORE_LABEL)}</span>` +
        Object.keys(STOCK_VIEWS).map(k => `<button class="stock_tab${k === v ? ' is-active' : ''}" data-stock="${k}" type="button">${esc(STOCK_VIEWS[k])}</button>`).join('');
      pane.insertBefore(bar, pane.firstChild);
      bar.addEventListener('click', (e) => { const b = e.target.closest('[data-stock]'); if (b) go(b.dataset.stock); });
    }
    // SISTO → Promo Perso : on emmène directement l'administrateur à l'étape suivante
    window.addEventListener('message', (e) => {
      if (e && e.data && e.data.type === 'gefec:sisto-promo') {
        go('perso');
        toast(`${e.data.count} EAN repérés ✓ — cliquez « Récupérer les EAN de votre SISTO filtré »`);
      }
    });

    // tableau de bord au-dessus de l'écran Envois (outil Campagne)
    const campView = $('.view-tool[data-view="campagne"]');
    if (campView) {
      const pane = $('.tool-pane', campView);
      campFrame = $('.tool-frame', campView);
      const dash = document.createElement('div');
      dash.className = 'dash_component';
      dash.id = 'consoleDash';
      dash.innerHTML = '<div class="dash_head"><div class="dash_title">Tableau de bord</div><div class="dash_sub" id="dashSub">Chargement…</div></div><div class="dash_alerts" id="dashAlerts"></div><div class="dash_grid" id="dashGrid"></div>';
      pane.insertBefore(dash, campFrame);
      // chargé tout de suite (c'est l'écran d'arrivée), intégré à la console
      campFrame.dataset.src = 'campagne.html?console=1&tab=envois';
      campFrame.removeAttribute('data-lazy');
      campFrame.title = 'Envois';
      campFrame.addEventListener('load', () => { if (campFrame.src) { campReady = true; postTab(pendingTab); } });
    }

    // corrections en attente : un bouton, en fin de travail
    const save = document.createElement('div');
    save.className = 'savebar_component';
    save.id = 'saveBar';
    save.hidden = true;
    save.innerHTML = `<span class="savebar_txt" id="saveBarTxt"></span>
      <button class="button_component" id="saveBarDrop" type="button">Annuler</button>
      <button class="button_component is-primary" id="saveBarGo" type="button">💾 Enregistrer</button>`;
    document.body.appendChild(save);
    $('#saveBarGo').addEventListener('click', commitCorrections);
    $('#saveBarDrop').addEventListener('click', () => {
      if (!confirm('Abandonner les corrections non enregistrées ?')) return;
      A().dropCorrections(); renderLive(true);
    });

    // la coque reste la même : seul « accueil » mène désormais au tableau de bord
    origSwitch = window.switchView;
    window.switchView = (name) => go(name === 'home' ? 'dash' : name);

    document.addEventListener('gefec:admin-ready', () => { refreshDash(true); renderLive(); });
    document.addEventListener('gefec:corrections-pending', (e) => updateSaveBar(e.detail && e.detail.count));
    document.addEventListener('gefec:corrections-saved', () => { liveGen++; schedule(); });
    document.addEventListener('gefec:shared-published', () => {
      liveGen++; schedule();
      // l'écran Envois relit les plans publiés (aperçus, calendrier)
      if (campFrame && campReady) try { campFrame.contentWindow.postMessage({ type: 'gefec:campagne-reload' }, '*'); } catch (err) {}
    });
    document.addEventListener('gefec:my-valo', () => refreshDash(false));

    // arrivée : l'écran de l'adresse (#publier, #histo…) sinon le tableau de bord
    const fromHash = decodeURIComponent(location.hash.slice(1));
    const known = NAV.flatMap(g => g.items).some(i => i.id === fromHash && !i.modal) || STOCK_VIEWS[fromHash];
    go(known ? fromHash : 'dash');
    window.addEventListener('hashchange', () => {
      const h = decodeURIComponent(location.hash.slice(1));
      if (NAV.flatMap(g => g.items).some(i => i.id === h) || STOCK_VIEWS[h]) go(h);
    });
  }

  let schedTimer = null;
  function schedule() { clearTimeout(schedTimer); schedTimer = setTimeout(() => { refreshDash(false); renderLive(); }, 400); }

  function postTab(tab) {
    pendingTab = tab;
    if (!campFrame || !campReady) return;
    try { campFrame.contentWindow.postMessage({ type: 'gefec:campagne-tab', tab }, '*'); } catch (e) {}
  }

  /* ════════════════ NAVIGATION ════════════════ */
  function go(id, arg) {
    const item = NAV.flatMap(g => g.items).find(i => i.id === id);
    if (item && item.modal) {
      if (id === 'stores') A().openStores(); else A().openSection(id);
      return;
    }
    if (id === 'stocks') id = lastStock;
    if (STOCK_VIEWS[id]) lastStock = id;
    if (CAMPAGNE_TAB[id]) {
      origSwitch('campagne');
      const dash = $('#consoleDash'); if (dash) dash.hidden = id !== 'dash';
      postTab(CAMPAGNE_TAB[id]);
      if (id === 'dash') refreshDash(false);
    } else {
      origSwitch(id);
      if (id === 'publier') { renderLive(); if (arg) setTimeout(() => { const c = $('#live-' + arg); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); }
    }
    const navId = STOCK_VIEWS[id] ? 'stocks' : id;
    document.querySelectorAll('.sidebar_link').forEach(b => b.classList.toggle('is-active', b.dataset.nav === navId));
    closeSearch();
    document.body.classList.remove('is-drawer');
    // chaque écran a son adresse : un favori ou un lien rouvre le bon écran
    try { if (location.hash.slice(1) !== id) history.replaceState(null, '', id === 'dash' ? location.pathname + location.search : '#' + id); } catch (e) {}
  }

  /* ════════════════ LECTURE DES PLANS (cadre caché) ════════════════
     gefecInspect() réinitialise l'état du cadre : les lectures passent une
     par une, dans l'ordre. */
  let queue = Promise.resolve();
  function inspect(files, forced) {
    const job = queue.then(async () => {
      const w = (await A().exportFrame()).contentWindow;
      if (typeof w.gefecInspect !== 'function') throw new Error('contrôle de lecture indisponible');
      const data = [];
      for (const f of files) data.push({ data: await f.arrayBuffer(), name: f.name });
      return w.gefecInspect(data, forced || null);
    });
    queue = job.catch(() => {});
    return job;
  }
  // plan principal d'un résultat : celui du type demandé, sinon le plus fourni
  function mainPlan(res, type) {
    if (!res || !res.plans || !res.plans.length) return null;
    return res.plans.find(p => p.id === type) || res.plans.slice().sort((a, b) => b.report.products - a.report.products)[0];
  }
  const rowKey = (planId, r) => [planId, r.key, r.from || '', r.to || ''].join('|');

  /* Lecture d'un plan publié gardée en mémoire locale : le tableau de bord
     s'affiche tout de suite. Jeton = date de publication (une correction
     enregistrée la change : le plan est alors relu). */
  const CACHE = 'gefec.console.inspect.v1.';
  function cacheGet(docId, token) {
    try { const c = JSON.parse(localStorage.getItem(CACHE + docId) || 'null'); return c && c.token === token ? c.res : null; }
    catch (e) { return null; }
  }
  function cacheSet(docId, token, res) {
    try {
      localStorage.setItem(CACHE + docId, JSON.stringify({ token, res: {
        plans: (res.plans || []).map(p => ({ id: p.id, label: p.label, report: p.report, rows: p.rows, all: p.all })),
        affiches: res.affiches } }));
    } catch (e) { /* mémoire locale pleine : on relira */ }
  }

  /* plans en ligne : lus une fois par publication */
  const live = {};
  const liveJobs = {};
  let liveGen = 0;               // +1 à chaque publication / correction enregistrée
  function liveStatus(type) {
    if (!liveJobs[type]) liveJobs[type] = liveStatusNow(type).finally(() => { delete liveJobs[type]; });
    return liveJobs[type];
  }
  async function liveStatusNow(type) {
    const d = DOCS[type];
    const gen = liveGen;
    const meta = await A().fetchMeta(d.id);
    // une publication est arrivée pendant la lecture : on relit
    if (gen !== liveGen) return liveStatusNow(type);
    if (!meta || !meta.file_path) return (live[type] = { published: false });
    if (live[type] && live[type].token === meta.updated_at) return live[type];
    const out = { published: true, token: meta.updated_at, meta };
    if (d.inspect) {
      out.res = cacheGet(d.id, meta.updated_at);
      if (!out.res) {
        try {
          await A().ensureLoaded(d.id);
          out.res = await inspect(A().files(d.id), d.inspect);
          cacheSet(d.id, meta.updated_at, out.res);
        } catch (e) { out.error = (e && e.message) || String(e); }
      }
      out.plan = mainPlan(out.res, type);
    }
    if (gen !== liveGen) return liveStatusNow(type);
    return (live[type] = out);
  }

  /* ════════════════ CORRECTIONS EN ATTENTE ════════════════ */
  function updateSaveBar(n) {
    if (n == null) n = A().pendingCount();
    const bar = $('#saveBar'); if (!bar) return;
    bar.hidden = !n;
    $('#saveBarTxt').textContent = `${n} correction(s) non enregistrée(s)`;
  }
  async function commitCorrections() {
    const btn = $('#saveBarGo');
    btn.disabled = true; btn.textContent = 'Enregistrement…';
    try { await A().commitCorrections(); }
    finally { btn.disabled = false; btn.textContent = '💾 Enregistrer'; updateSaveBar(); }
  }

  /* ════════════════ TABLEAU DE BORD ════════════════ */
  let dashData = { at: 0 };
  async function refreshDash(force) {
    const grid = $('#dashGrid'); if (!grid || !A() || !A().current) return;
    // magasins, tournée, réglages : relus au plus toutes les 30 s
    if (force || Date.now() - dashData.at > 30000) {
      dashData = { at: Date.now(), ...(await loadDashData()) };
    }
    drawDash();
    // plans : lecture en arrière-plan, le tableau se complète au fur et à mesure
    for (const t of TYPES) {
      liveStatus(t).then(() => { drawDash(); updateBadges(); }).catch(() => {});
    }
  }
  async function loadDashData() {
    const sb = A().sb, out = {};
    try {
      const { data } = await sb.from('auto_runs').select('run_date, status, trigger, started_at, stores_sent, affiches, details')
        .order('started_at', { ascending: false }).limit(1);
      out.run = (data || [])[0] || null;
    } catch (e) { out.run = null; }
    try {
      const { data } = await sb.from('app_settings').select('value').eq('key', 'auto').maybeSingle();
      out.auto = (data && data.value) || {};
    } catch (e) { out.auto = {}; }
    try {
      const [{ data: stores }, { data: metas }] = await Promise.all([
        sb.from('stores').select('id, name, emails, mail_enabled'),
        sb.from('valorisations').select('store_id, updated_at'),
      ]);
      const by = {}; (metas || []).forEach(m => { by[m.store_id] = m; });
      out.stores = (stores || []).map(s => ({ ...s, age: by[s.id] ? daysSince(by[s.id].updated_at) : null }));
    } catch (e) { out.stores = null; }
    return out;
  }
  // pourquoi un magasin ne recevra rien à J+n ('' = il recevra ses affiches)
  function storeBlock(s, n) {
    if (s.age == null) return 'aucune valorisation';
    if (s.age + (n || 0) > VALO_MAX_DAYS) return `valorisation de ${s.age + (n || 0)} j`;
    if (s.mail_enabled === false) return 'réception coupée';
    if (!(s.emails || []).length) return "pas d'adresse";
    return '';
  }
  function planTag(type) {
    const l = live[type];
    if (!l) return '<span class="tag_component">lecture…</span>';
    if (!l.published) return '<span class="tag_component is-warn">non publié</span>';
    if (l.error) return '<span class="tag_component is-bad">illisible</span>';
    if (!DOCS[type].inspect) return '<span class="tag_component is-ok">en ligne</span>';
    if (!l.plan) return '<span class="tag_component is-bad">aucun produit lu</span>';
    const r = l.plan.report;
    if (r.blocking) return `<span class="tag_component is-bad">${r.blocking} à corriger</span>`;
    if (r.toCheck) return `<span class="tag_component is-warn">${r.toCheck} à vérifier</span>`;
    return '<span class="tag_component is-ok">OK</span>';
  }
  const RUN_LABEL = { ok: ['réussie', 'is-ok'], alertes: ['avec alertes', 'is-warn'], echec: ['en échec', 'is-bad'], en_cours: ['en cours', 'is-info'], inactif: ['inactive', ''] };
  let weekSel = '';
  function drawDash() {
    const grid = $('#dashGrid'); if (!grid) return;
    const d = dashData, alerts = [];
    const autoOn = !!(d.auto && d.auto.enabled);

    // ── les 7 prochains jours (J0 = aujourd'hui) : démarrages, fins, blocages
    const tomorrow = parisDay(1);
    const plansRead = ['tv', 'pem'].every(t => live[t]);
    const offers = [];
    for (const t of ['tv', 'pem']) {
      const l = live[t];
      (l && l.plan && l.plan.all || []).forEach(p => offers.push({ ...p, plan: t }));
    }
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = parisDay(i);
      const starts = offers.filter(p => p.from === day);
      return { i, day, starts, ends: offers.filter(p => p.to === day),
        blocked: starts.filter(p => p.check === 'bloquant') };
    });
    if (!days.some(d => d.day === weekSel)) weekSel = tomorrow;
    const blockedTomorrow = days[1].blocked;
    const off = (d.stores || []).map(s => ({ s, why: storeBlock(s, 1) })).filter(x => x.why);
    let demHtml;
    if (!plansRead) demHtml = '<div class="week_grid">' + days.map(() => '<div class="week_day is-loading"><span class="skeleton_line"></span><span class="skeleton_line is-short"></span></div>').join('') + '</div>';
    else {
      const WD = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
      const label = (x) => x.i === 0 ? "Aujourd'hui" : x.i === 1 ? 'Demain' : WD[new Date(x.day + 'T12:00:00Z').getUTCDay()] + ' ' + dm(x.day);
      const max = Math.max(1, ...days.map(x => x.starts.length));
      demHtml = '<div class="week_grid" role="tablist" aria-label="Les 7 prochains jours">' + days.map(x => `
        <button class="week_day${x.day === weekSel ? ' is-active' : ''}${x.i === 1 ? ' is-tomorrow' : ''}${x.blocked.length ? ' is-bad' : ''}" data-day="${x.day}" type="button" role="tab" aria-selected="${x.day === weekSel}">
          <span class="week_label">${esc(label(x))}${x.i <= 1 ? ` <small>${esc(dm(x.day))}</small>` : ''}</span>
          <span class="week_count">${x.starts.length}<small> offre(s)</small></span>
          <span class="week_bar"><span style="width:${Math.round(x.starts.length / max * 100)}%"></span></span>
          <span class="week_meta">${x.ends.length ? `<span title="Offres qui se terminent : affiches à retirer le lendemain">⏹ ${x.ends.length} fin(s)</span>` : '<span class="is-mute">aucune fin</span>'}${x.blocked.length ? `<span class="is-bad">⛔ ${x.blocked.length}</span>` : ''}</span>
        </button>`).join('') + '</div>';
      const sd = days.find(x => x.day === weekSel) || days[1];
      const row = (p) => `<div class="week_row"><span class="tag_component${p.check === 'bloquant' ? ' is-bad' : ''}">${p.plan.toUpperCase()}</span><span class="week_name">${esc(p.name || p.ean)}${p.brand ? ` <span class="is-mute">· ${esc(p.brand)}</span>` : ''}</span><span class="week_price">${euro(p.price)}</span></div>`;
      const list = (arr, title) => arr.length ? `<div class="week_col"><div class="week_col-title">${title} (${arr.length})</div>${arr.slice(0, 8).map(row).join('')}${arr.length > 8 ? `<div class="week_more">… et ${arr.length - 8} autre(s)</div>` : ''}</div>` : '';
      const detail = list(sd.starts, '▶ Démarrent') + list(sd.ends, '⏹ Se terminent');
      demHtml += `<div class="week_detail">${detail || `<div class="week_empty">Aucune offre ne démarre ni ne se termine ${sd.i === 0 ? "aujourd'hui" : sd.i === 1 ? 'demain' : 'ce jour-là'}.</div>`}</div>`;
      demHtml += (blockedTomorrow.length ? `<div class="dash_line"><span class="dash_txt"><b>Demain : ${blockedTomorrow.length} bloquée(s)</b> — ne partiront pas sans correction</span><button class="dash_card-action" data-act="publier:${blockedTomorrow[0].plan}" type="button">Corriger</button></div>` : '') +
        (off.length ? `<div class="dash_line"><span class="dash_txt">Demain, ne recevront rien : ${off.slice(0, 6).map(x => `<b>${esc(x.s.name || x.s.id)}</b> (${esc(x.why)})`).join(', ')}${off.length > 6 ? ` et ${off.length - 6} autre(s)` : ''}</span></div>`
          : (d.stores ? '<div class="dash_line"><span class="dash_txt">Demain, tous les magasins recevront leurs affiches ✓</span></div>' : ''));
      if (!autoOn) demHtml += '<div class="dash_line"><span class="tag_component is-warn">envoi auto coupé</span></div>';
      if (blockedTomorrow.length) alerts.push({ cls: '', txt: `Demain : ${blockedTomorrow.length} offre(s) bloquée(s) ne partiront pas`, act: `publier:${blockedTomorrow[0].plan}`, cta: 'Corriger' });
    }

    // ── plans
    const planLines = TYPES.map(t => {
      const l = live[t];
      const when = l && l.published ? 'publié le ' + dm(l.meta.updated_at) : '';
      return `<button class="dash_line" data-goplan="${t}" type="button" style="text-align:left">
        <span class="dash_txt"><b>${esc(DOCS[t].label)}</b>${when ? ' · ' + esc(when) : ''}</span>${planTag(t)}</button>`;
    }).join('');
    for (const t of ['tv', 'pem']) {
      const l = live[t];
      if (l && l.published === false) alerts.push({ cls: 'is-warn', txt: `${DOCS[t].label} non publié`, act: `publier:${t}`, cta: 'Publier' });
      if (l && l.plan && l.plan.report.blocking) alerts.push({ cls: '', txt: `${l.plan.report.blocking} ligne(s) bloquée(s) dans le ${DOCS[t].label}`, act: `publier:${t}`, cta: 'Corriger' });
    }

    // ── tournée
    let runHtml = '<div class="dash_line">Aucune tournée enregistrée.</div>';
    if (d.run) {
      const [lab, cls] = RUN_LABEL[d.run.status] || [d.run.status, ''];
      const nAl = ((d.run.details && d.run.details.texts) || []).length;
      runHtml = `<div class="dash_line"><span class="dash_txt"><b>${esc(frDate(d.run.run_date || d.run.started_at))}</b> · ${d.run.trigger === 'cron' ? 'automatique' : 'manuelle'}</span><span class="tag_component ${cls}">${esc(lab)}</span></div>
        <div class="dash_line"><span class="dash_txt">${d.run.stores_sent || 0} magasin(s) servi(s) · ${d.run.affiches || 0} affiche(s)${nAl ? ` · ${nAl} alerte(s)` : ''}</span></div>`;
      if (d.run.status === 'echec') alerts.push({ cls: '', txt: 'Dernière tournée en échec', act: 'histo', cta: 'Voir' });
      else if (nAl) alerts.push({ cls: 'is-warn', txt: `Dernière tournée : ${nAl} alerte(s)`, act: 'histo', cta: 'Voir', title: d.run.details.texts.join('\n') });
    }
    if (d.auto && !autoOn) alerts.push({ cls: 'is-warn', txt: "L'envoi automatique est désactivé", act: 'ops', cta: 'Régler' });

    // ── magasins
    let stHtml = '<div class="dash_line">Indisponible.</div>';
    if (d.stores) {
      const ok = d.stores.filter(s => s.age != null && s.age <= VALO_MAX_DAYS).length;
      const late = d.stores.filter(s => s.age != null && s.age > VALO_MAX_DAYS);
      const never = d.stores.filter(s => s.age == null);
      const offMail = d.stores.filter(s => s.mail_enabled === false).length;
      stHtml = `<div class="dash_line"><span class="dash_big">${ok}</span><span class="dash_txt">/ ${d.stores.length} valorisations à jour (≤ ${VALO_MAX_DAYS} j)</span></div>
        <div class="dash_line"><span class="dash_txt">${late.length} en retard · ${never.length} jamais déposée(s)${offMail ? ` · ${offMail} sans mail` : ''}</span></div>`;
      const n = late.length + never.length;
      if (n) alerts.push({ cls: 'is-warn', txt: `${n} magasin(s) sans valorisation à jour : ils ne reçoivent rien`, act: 'stores', cta: 'Voir', title: late.concat(never).map(s => s.name || s.id).join(', ') });
    }

    // ── valorisation de Conflans
    const mv = A().myValo;
    const age = mv ? daysSince(mv.updated_at) : null;
    const mvHtml = mv
      ? `<div class="dash_line"><span class="dash_txt"><b>${esc(mv.name || 'valorisation.pdf')}</b></span><span class="tag_component ${age > VALO_MAX_DAYS ? 'is-warn' : 'is-ok'}">${age} j</span></div>
         <div class="dash_line"><span class="dash_txt">${mv.ean_count != null ? mv.ean_count + ' EAN · ' : ''}déposée le ${esc(frDate(mv.updated_at))}</span></div>`
      : '<div class="dash_line"><span class="dash_txt">Aucune valorisation enregistrée.</span></div>';
    if (!mv) alerts.push({ cls: 'is-warn', txt: `Déposez la valorisation de ${STORE_LABEL}`, act: 'myvalo', cta: 'Déposer' });
    else if (age > VALO_MAX_DAYS) alerts.push({ cls: 'is-warn', txt: `Valorisation de ${STORE_LABEL} : ${age} jours`, act: 'myvalo', cta: 'Remplacer' });

    grid.innerHTML = `
      <div class="dash_card is-wide"><div class="dash_card-head"><span class="dash_card-title">Les 7 prochains jours · Demain ${esc(dm(tomorrow))}</span><button class="dash_card-action" data-act="dash" type="button">Calendrier 45 jours ↓</button></div>${demHtml}</div>
      <div class="dash_card"><div class="dash_card-head"><span class="dash_card-title">Plans publiés</span><button class="dash_card-action" data-act="publier" type="button">Publier</button></div>${planLines}</div>
      <div class="dash_card"><div class="dash_card-head"><span class="dash_card-title">Tournée de 6 h</span><button class="dash_card-action" data-act="histo" type="button">Historique</button></div>${runHtml}
        <div class="dash_line"><span class="dash_txt">Envoi automatique</span><button class="tag_component ${autoOn ? 'is-ok' : 'is-warn'}" data-act="ops" type="button">${autoOn ? 'actif' : 'inactif'}</button></div></div>
      <div class="dash_card"><div class="dash_card-head"><span class="dash_card-title">Magasins</span><button class="dash_card-action" data-act="stores" type="button">Voir</button></div>${stHtml}</div>
      <div class="dash_card"><div class="dash_card-head"><span class="dash_card-title">Valorisation de ${esc(STORE_LABEL)}</span><button class="dash_card-action" data-act="myvalo" type="button">${mv ? 'Remplacer' : 'Déposer'}</button></div>${mvHtml}</div>`;

    $('#dashAlerts').innerHTML = alerts.length
      ? alerts.map(a => `<button class="dash_alert ${a.cls}" data-act="${esc(a.act)}" type="button"${a.title ? ` title="${esc(a.title)}"` : ''}>${esc(a.txt)}${a.cta ? ` <u>${esc(a.cta)}</u>` : ''}</button>`).join('')
      : '<span class="dash_alert is-ok">Tout est en ordre ✓</span>';
    $('#dashSub').textContent = 'Mis à jour à ' + new Date(d.at || Date.now()).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

    const dash = $('#consoleDash');
    dash.querySelectorAll('[data-goplan]').forEach(b => b.onclick = () => go('publier', b.dataset.goplan));
    dash.querySelectorAll('[data-act]').forEach(b => b.onclick = () => act(b.dataset.act));
    dash.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { weekSel = b.dataset.day; drawDash(); });
  }
  function act(a) {
    if (a === 'myvalo') { const f = document.getElementById('homeFile'); if (f) f.click(); return; }
    if (a === 'dash') { if (campFrame) campFrame.scrollIntoView({ behavior: 'smooth' }); return; }
    const [id, arg] = a.split(':');
    go(id, arg);
  }
  function updateBadges() {
    let n = 0;
    for (const t of ['tv', 'pem']) { const l = live[t]; if (l && l.plan) n += l.plan.report.blocking || 0; }
    const b = $('[data-badge="publier"]');
    if (b) { b.hidden = !n; b.textContent = n; }
  }

  /* ════════════════ RECHERCHE PRODUIT ════════════════
     Dans tous les plans publiés (TV, PEM, Star) : où est le produit, à quel
     prix, quand — corriger son prix ou son libellé, ou l'ouvrir dans
     l'outil Plan Promo pour imprimer son affiche. */
  let searchTimer = null;
  function mountSearch() {
    const inp = $('#consoleSearch');
    const panel = document.createElement('div');
    panel.className = 'search_panel';
    panel.id = 'searchPanel';
    panel.hidden = true;
    document.body.appendChild(panel);
    inp.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 150); });
    inp.addEventListener('focus', () => { if (inp.value.trim()) runSearch(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') { inp.value = ''; closeSearch(); } });
    document.addEventListener('mousedown', (e) => {
      if (!panel.hidden && !panel.contains(e.target) && e.target !== inp) closeSearch();
    });
    panel.addEventListener('click', onSearchClick);
    panel.addEventListener('change', onSearchChange);
  }
  function closeSearch() { const p = $('#searchPanel'); if (p) p.hidden = true; }
  async function runSearch() {
    const q = norm($('#consoleSearch').value.trim());
    const panel = $('#searchPanel');
    if (q.length < 2) { panel.hidden = true; return; }
    panel.hidden = false;
    if (PLAN_TYPES.some(t => !live[t])) {
      panel.innerHTML = '<div class="search_empty">Lecture des plans publiés…</div>';
      await Promise.all(PLAN_TYPES.map(t => liveStatus(t).catch(() => {})));
      if (norm($('#consoleSearch').value.trim()) !== q) return;
    }
    const words = q.split(/\s+/);
    const hits = [];
    for (const t of PLAN_TYPES) {
      const pl = live[t] && live[t].plan;
      for (const p of (pl && pl.all) || []) {
        const hay = norm(`${p.ean} ${p.name} ${p.brand}`);
        if (words.every(w => hay.includes(w))) hits.push({ ...p, plan: t, planId: pl.id });
      }
    }
    const today = parisDay(0);
    hits.sort((a, b) => (a.to < today) - (b.to < today) || String(a.from).localeCompare(String(b.from)));
    const shown = hits.slice(0, 40);
    panel.innerHTML = `<div class="search_head">${hits.length} produit(s) dans les plans publiés${hits.length > shown.length ? ` — ${shown.length} premiers affichés` : ''}</div>` +
      (shown.length ? shown.map(searchRow).join('') : '<div class="search_empty">Aucun produit ne correspond.</div>');
  }
  function searchRow(p) {
    const d = DOCS[p.plan];
    const k = rowKey(p.planId, p);
    const pend = (A().pendingCorrections(d.id) || {})[k] || {};
    const st = p.check === 'bloquant' ? '<span class="tag_component is-bad">bloquant</span>'
      : p.check === 'a_verifier' ? '<span class="tag_component is-warn">à vérifier</span>' : '';
    const past = p.to && p.to < parisDay(0);
    return `<div class="search_row${past ? ' is-past' : ''}" data-k="${esc(k)}" data-plan="${p.plan}" data-ean="${esc(p.ean)}">
      <span class="tag_component is-info">${esc(d.label.replace('Plan Promo ', ''))}</span>
      <span class="search_ean">${esc(p.ean)}</span>
      <span class="search_name">${esc('name' in pend ? pend.name : p.name)}<small>${esc(p.brand)}</small></span>
      <span class="search_dates">${esc(dm(p.from))}${p.to ? ' → ' + esc(dm(p.to)) : ''}${past ? ' · terminée' : ''}</span>
      <span class="search_price">${euro('price' in pend ? pend.price : p.price)}</span>
      ${st}
      <span class="search_actions">
        ${d.fix ? '<button class="button_component is-small" data-sfix type="button">✎ Corriger</button>' : ''}
        <button class="button_component is-small" data-sopen type="button">🏷 Ouvrir</button>
      </span>
      ${d.fix ? `<div class="search_fix" hidden>
        <input class="form_input-inline is-name" data-sfield="name" value="${esc('name' in pend ? pend.name : p.name)}" aria-label="Libellé">
        <input class="form_input-inline is-num" data-sfield="price" placeholder="0,00 €" value="${'price' in pend && pend.price != null ? esc(String(pend.price).replace('.', ',')) : ''}" aria-label="Nouveau prix">
        <span class="fix_reason">enregistré avec « 💾 Enregistrer »</span></div>` : ''}
    </div>`;
  }
  function onSearchClick(e) {
    const row = e.target.closest('.search_row'); if (!row) return;
    if (e.target.closest('[data-sfix]')) { const f = $('.search_fix', row); f.hidden = !f.hidden; if (!f.hidden) $('[data-sfield="price"]', f).focus(); return; }
    if (e.target.closest('[data-sopen]')) openInTool(row.dataset.plan, row.dataset.ean);
  }
  function onSearchChange(e) {
    const inp = e.target.closest('[data-sfield]'); if (!inp) return;
    const row = inp.closest('.search_row');
    const field = inp.dataset.sfield;
    let value = inp.value.trim();
    if (field === 'price') {
      value = parsePrice(value);
      if (Number.isNaN(value)) { toast('Prix invalide : ' + inp.value, true); return; }
      if (value == null) return;
      $('.search_price', row).textContent = euro(value);
    } else if (!value) return;
    A().saveCorrection(DOCS[row.dataset.plan].id, row.dataset.k, field, value);
  }
  // ouvre l'outil Plan Promo sur le bon plan, tableau filtré sur ce produit
  function openInTool(plan, ean) {
    // 1er Prix : outil dédié (etiquette.html?plan=premier)
    const view = plan === 'premier' ? 'premier' : 'etiquette';
    go(view);
    const frame = $(`.view-tool[data-view="${view}"] .tool-frame`);
    let tries = 0;
    const tick = () => {
      let w = null; try { w = frame.contentWindow; } catch (e) {}
      if (!w || typeof w.setPlan !== 'function' || !w.document.getElementById('tableSearch')) {
        if (++tries < 60) setTimeout(tick, 250);
        return;
      }
      try {
        if (view === 'etiquette') w.setPlan(plan);
        if (typeof w.goStep === 'function') w.goStep(2);
        w.document.getElementById('tableSearch').value = ean;
        if (typeof w.renderTable === 'function') w.renderTable();
      } catch (e) {}
    };
    tick();
  }

  /* ════════════════ ÉCRAN « PUBLIER LES PLANS » ════════════════ */
  function publierHtml() {
    return `<header class="k_toolhead">
        <div class="k_toolhead-icon" aria-hidden="true">📤</div>
        <div class="k_toolhead-text">
          <h1 class="k_toolhead-title">Publier les plans et documents</h1>
          <div class="k_toolhead-sub">Tout ce que la centrale envoie, au même endroit : chaque fichier est reconnu et contrôlé ; un plan sans ligne bloquante part tout seul.</div>
        </div>
      </header>
      <div class="page_container">
      <label class="drop_component" id="pubDrop">
        <input type="file" id="pubInput" multiple accept=".pdf,.zip,.xlsx,.xls,.csv,application/pdf,application/zip" hidden>
        <div class="drop_title">Glissez ici les PDF, Excel et ZIP de la centrale</div>
        <div class="drop_hint">ou cliquez pour les choisir — un seul endroit pour tout publier</div>
      </label>
      <div id="pubPending" style="display:flex;flex-direction:column;gap:14px"></div>
      <div class="section_title">En ligne chez les magasins</div>
      <div id="pubLive" style="display:flex;flex-direction:column;gap:14px"></div>
    </div>`;
  }
  function bindPublier(root) {
    const drop = $('#pubDrop', root), input = $('#pubInput', root);
    input.addEventListener('change', () => { if (input.files.length) addFiles([...input.files]); input.value = ''; });
    ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('is-over'); }));
    drop.addEventListener('drop', e => { if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
  }

  /* Dépôt en attente : fichiers -> type reconnu -> lecture par type */
  const P = { items: [], groups: {}, media: '', busy: false };
  let itemSeq = 1;
  async function addFiles(files) {
    for (const f of files) P.items.push({ id: itemSeq++, file: f, type: undefined, note: 'analyse…' });
    renderPending();
    for (const it of P.items.filter(i => i.type === undefined)) {
      try { Object.assign(it, await classify(it.file)); }
      catch (e) { it.type = null; it.note = 'illisible : ' + ((e && e.message) || e); }
      renderPending();
    }
    await analyzeGroups();
    await autoPublish();
  }
  // type d'un fichier : d'après la lecture du moteur, sinon d'après son nom
  async function classify(file) {
    const name = String(file.name);
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    if (/sold/i.test(name) && /^(pdf|zip)$/i.test(ext)) return { type: 'soldes', note: 'reconnu à son nom' };
    if (/(^|[^a-z])vp([^a-z]|$)|vente.?priv/i.test(name) && /^(pdf|zip)$/i.test(ext)) return { type: 'vp', note: 'reconnu à son nom' };
    const res = await inspect([file], null);
    const pl = mainPlan(res, null);
    if (pl && pl.report.products) return { type: pl.id, note: `${pl.report.products} produit(s) lus` };
    if (/^(pdf|zip)$/i.test(ext)) {
      const aff = res && res.affiches && res.affiches.total;
      return { type: 'cetelem', confirm: true, note: aff ? `${aff} affiche(s) — type à confirmer` : 'aucun plan reconnu — type à confirmer' };
    }
    return { type: null, note: 'aucun produit reconnu' };
  }
  async function analyzeGroups() {
    for (const t of PLAN_TYPES) {
      const files = P.items.filter(i => i.type === t).map(i => i.file);
      if (!files.length) { delete P.groups[t]; continue; }
      const sig = files.map(f => f.name + f.size).join('|');
      const g = P.groups[t] || (P.groups[t] = { corr: {} });
      if (g.sig === sig && (g.res || g.error)) continue;
      g.sig = sig; g.res = null; g.error = null; g.loading = true; g.auto = false;
      renderPending();
      try { g.res = await inspect(files, t); g.plan = mainPlan(g.res, t); }
      catch (e) { g.error = (e && e.message) || String(e); }
      g.loading = false;
      renderPending();
    }
    renderPending();
  }
  // un plan lu sans ligne bloquante part tout seul (une fois par dépôt)
  async function autoPublish() {
    if (P.items.some(i => i.type === undefined)) return;
    for (const t of PLAN_TYPES) {
      const g = P.groups[t];
      if (!DOCS[t].auto || !g || g.auto || g.loading || g.error || !g.plan) continue;
      if (!g.plan.report.products || g.plan.report.blocking) continue;
      g.auto = true;
      if (await publishType(t, true)) toast(`${DOCS[t].label} publié automatiquement : aucune ligne bloquante ✓`);
    }
  }

  function typeSelect(it) {
    const opts = TYPES.map(t => `<option value="${t}"${it.type === t ? ' selected' : ''}>${esc(DOCS[t].label)}</option>`).join('');
    return `<select class="form_input-inline" data-retype="${it.id}">${opts}<option value=""${!it.type ? ' selected' : ''}>Ignorer</option></select>`;
  }
  function reportLine(plan) {
    if (!plan) return '';
    const r = plan.report;
    return `${r.products} produit(s) · ${r.withPrice} prix · ${r.withDates} dates · ${r.ok} sûr(s)` +
      (r.toCheck ? ` · <b style="color:var(--g-warn)">${r.toCheck} à vérifier</b>` : '') +
      (r.blocking ? ` · <b style="color:var(--g-bad)">${r.blocking} bloquant(s)</b>` : '');
  }
  const leftBlocked = (t) => {
    const g = P.groups[t]; if (!g || !g.plan) return 0;
    return (g.plan.rows || []).filter(r => r.check === 'bloquant' && !g.corr[rowKey(g.plan.id, r)]).length;
  };
  function renderPending() {
    const host = $('#pubPending'); if (!host) return;
    if (!P.items.length) { host.innerHTML = ''; return; }
    const groups = TYPES.filter(t => P.items.some(i => i.type === t));
    const waiting = P.items.filter(i => i.type === undefined);
    const ignored = P.items.filter(i => i.type === null);
    const fileRow = (it) => `<div class="plan_file"><span class="plan_file-name">📄 ${esc(it.file.name)}</span>
      <span class="fix_reason">${esc(it.note || '')}</span>${it.type !== undefined ? typeSelect(it) : ''}
      <button class="button_component is-small" data-unpick="${it.id}" type="button" title="Retirer">✕</button></div>`;
    let html = `<div class="page_head"><div class="section_title" style="margin:0">À publier</div>
      <div class="plan_actions"><button class="button_component" data-clear type="button">Tout effacer</button>
      <button class="button_component is-primary" data-puball type="button"${waiting.length || P.busy || !groups.length ? ' disabled' : ''}>Tout publier</button></div></div>`;
    for (const t of groups) {
      const items = P.items.filter(i => i.type === t);
      const g = P.groups[t] || {};
      const meta = DOCS[t].inspect
        ? (g.loading ? 'Lecture du plan…' : g.error ? 'Lecture impossible : ' + esc(g.error) : g.plan ? reportLine(g.plan) : 'Aucun produit reconnu')
        : `${items.length} fichier(s)`;
      const fixes = DOCS[t].inspect && g.plan ? fixTable(g.plan, { mode: 'pending', type: t }) : '';
      const issues = g.plan && g.plan.report.issues.length
        ? `<ul class="plan_issues">${g.plan.report.issues.slice(0, 5).map(i => `<li class="${esc(i.level)}">${esc(i.text)}</li>`).join('')}</ul>` : '';
      html += `<div class="plan_card">
        <div class="plan_head"><span class="plan_name">${esc(DOCS[t].label)}</span><span class="plan_meta">${meta}</span>
          <div class="plan_actions">
            ${t === 'cetelem' ? `<input class="form_input-inline" data-media placeholder="N° de média" value="${esc(P.media)}" style="width:120px">` : ''}
            <button class="button_component is-primary" data-pub="${t}" type="button"${P.busy || g.loading || waiting.length ? ' disabled' : ''}>Publier</button>
          </div></div>
        <div class="plan_body"><div class="plan_files">${items.map(fileRow).join('')}</div>${issues}${fixes}</div></div>`;
    }
    if (waiting.length || ignored.length) {
      html += `<div class="plan_card"><div class="plan_head"><span class="plan_name">${waiting.length ? 'Analyse en cours' : 'Non publiés'}</span></div>
        <div class="plan_body"><div class="plan_files">${waiting.concat(ignored).map(fileRow).join('')}</div></div></div>`;
    }
    host.innerHTML = html;
    host.querySelectorAll('[data-retype]').forEach(s => s.onchange = () => {
      const it = P.items.find(i => i.id === +s.dataset.retype); if (!it) return;
      it.type = s.value || null; it.note = 'type choisi à la main';
      analyzeGroups();
    });
    host.querySelectorAll('[data-unpick]').forEach(b => b.onclick = () => {
      P.items = P.items.filter(i => i.id !== +b.dataset.unpick); analyzeGroups();
    });
    const m = $('[data-media]', host); if (m) m.oninput = () => { P.media = m.value; };
    const clear = $('[data-clear]', host); if (clear) clear.onclick = () => { P.items = []; P.groups = {}; renderPending(); };
    const all = $('[data-puball]', host); if (all) all.onclick = publishAll;
    host.querySelectorAll('[data-pub]').forEach(b => b.onclick = () => publishType(b.dataset.pub));
    bindFix(host);
  }

  async function publishType(t, quiet) {
    const items = P.items.filter(i => i.type === t);
    if (!items.length || P.busy) return false;
    const g = P.groups[t] || {};
    let files = items.map(i => i.file);
    if (t === 'star' && files.length > 1) { toast('Produits Star : un seul fichier Excel — le premier est publié.', true); files = files.slice(0, 1); }
    const left = leftBlocked(t);
    if (left && !quiet && !confirm(`${left} ligne(s) du ${DOCS[t].label} restent bloquées : elles ne partiront pas tant qu'elles ne sont pas corrigées.\nPublier quand même ?`)) return false;
    P.busy = true; renderPending();
    try {
      await A().publish(DOCS[t].id, files, t === 'cetelem' ? P.media : '');
      if (DOCS[t].fix && g.corr && Object.keys(g.corr).length) await A().saveCorrections(DOCS[t].id, g.corr);
      P.items = P.items.filter(i => i.type !== t);
      delete P.groups[t];
      return true;
    } catch (e) {
      toast('Échec de la publication : ' + ((e && e.message) || e), true);
      return false;
    } finally {
      P.busy = false; renderPending();
    }
  }
  async function publishAll() {
    const types = TYPES.filter(t => P.items.some(i => i.type === t));
    const blocked = types.reduce((n, t) => n + leftBlocked(t), 0);
    if (blocked && !confirm(`${blocked} ligne(s) restent bloquées : elles ne partiront pas tant qu'elles ne sont pas corrigées.\nTout publier quand même ?`)) return;
    for (const t of types) await publishType(t, true);
  }

  /* ── Table des lignes à corriger ──────────────────────────────
     mode « pending » : plan pas encore publié, corrections gardées et
                        enregistrées avec la publication ;
     mode « live »    : plan publié, corrections mises en attente et
                        enregistrées par « 💾 Enregistrer » (pas de
                        rechargement à chaque saisie). */
  const fixFilter = {};          // clé carte -> 'bloquant' | 'tout'
  const LIMIT = 80;
  function fixTable(plan, ctx) {
    const rows = plan.rows || [];
    const cardKey = ctx.mode + ':' + ctx.type;
    if (!rows.length) return '<div class="plan_empty">Aucune ligne à corriger ✓</div>';
    const nBad = rows.filter(r => r.check === 'bloquant').length;
    const filter = fixFilter[cardKey] || (nBad ? 'bloquant' : 'tout');
    const corr = ctx.mode === 'pending' ? ((P.groups[ctx.type] || {}).corr || {}) : (A().pendingCorrections(DOCS[ctx.type].id) || {});
    let list = filter === 'bloquant' ? rows.filter(r => r.check === 'bloquant') : rows.slice();
    const order = { bloquant: 0, a_verifier: 1, ok: 2 };
    list.sort((a, b) => (order[a.check] ?? 3) - (order[b.check] ?? 3));
    const more = list.length > LIMIT ? list.length - LIMIT : 0;
    list = list.slice(0, LIMIT);
    const body = list.map(r => {
      const k = rowKey(plan.id, r), c = corr[k] || {};
      const pend = 'price' in c || 'name' in c;
      const cls = r.corrected && !pend ? 'is-done' : pend ? 'is-pending' : r.check === 'bloquant' ? 'is-bad' : 'is-warn';
      const why = pend ? (ctx.mode === 'live' ? '✎ à enregistrer' : '✎ corrigé') : r.corrected ? '✎ corrigé' : (r.flags || []).join(' · ');
      return `<tr class="${cls}">
        <td class="is-mono">${esc(r.ean)}</td>
        <td><input class="form_input-inline is-name" data-fix="${esc(k)}" data-field="name" data-ctx="${esc(cardKey)}" value="${esc('name' in c ? c.name : r.name)}"></td>
        <td>${esc(r.brand)}</td>
        <td class="is-mono">${esc(dm(r.from))}${r.to ? '→' + esc(dm(r.to)) : ''}</td>
        <td class="is-num">${euro(r.price)}</td>
        <td class="is-num">${euro(r.base)}</td>
        <td><span class="fix_reason">${esc(why)}</span></td>
        <td><input class="form_input-inline is-num" data-fix="${esc(k)}" data-field="price" data-ctx="${esc(cardKey)}" placeholder="0,00 €" value="${'price' in c && c.price != null ? esc(String(c.price).replace('.', ',')) : ''}"></td>
      </tr>`;
    }).join('');
    return `<div class="fix_filters">
        <button class="button_component is-small${filter === 'bloquant' ? ' is-primary' : ''}" data-ffilter="${esc(cardKey)}" data-v="bloquant" type="button">⛔ Bloquantes (${nBad})</button>
        <button class="button_component is-small${filter === 'tout' ? ' is-primary' : ''}" data-ffilter="${esc(cardKey)}" data-v="tout" type="button">Toutes les lignes signalées (${rows.length})</button>
      </div>
      <table class="fix_table"><thead><tr><th>EAN</th><th>Libellé</th><th>Marque</th><th>Période</th><th style="text-align:right">Prix lu</th><th style="text-align:right">NOSICA</th><th>Motif</th><th>Nouveau prix</th></tr></thead>
      <tbody>${body || '<tr><td colspan="8" class="fix_more">Aucune ligne bloquante ✓</td></tr>'}</tbody></table>
      ${more ? `<div class="fix_more">… et ${more} autre(s) ligne(s) : corrigez les premières, la liste se met à jour.</div>` : ''}`;
  }
  function bindFix(host) {
    host.querySelectorAll('[data-ffilter]').forEach(b => b.onclick = () => {
      fixFilter[b.dataset.ffilter] = b.dataset.v;
      const [mode, type] = b.dataset.ffilter.split(':');
      if (mode === 'pending') renderPending(); else drawLiveCard(type);
    });
    host.querySelectorAll('[data-fix]').forEach(inp => inp.onchange = () => onFix(inp));
  }
  function onFix(inp) {
    const [mode, type] = inp.dataset.ctx.split(':');
    const field = inp.dataset.field, k = inp.dataset.fix;
    let value = inp.value.trim();
    if (field === 'price') {
      value = parsePrice(value);
      if (Number.isNaN(value)) { toast('Prix invalide : ' + inp.value, true); return; }
      if (value == null) return;
    } else if (!value) return;
    const tr = inp.closest('tr');
    if (tr) { tr.className = 'is-pending'; const r = tr.querySelector('.fix_reason'); if (r) r.textContent = mode === 'live' ? '✎ à enregistrer' : '✎ corrigé'; }
    if (mode === 'pending') {
      const g = P.groups[type]; if (!g) return;
      g.corr[k] = Object.assign(g.corr[k] || {}, { [field]: value });
    } else {
      A().saveCorrection(DOCS[type].id, k, field, value);   // en attente : « 💾 Enregistrer »
    }
  }

  /* ── En ligne chez les magasins ─────────────────────────────── */
  let liveRendering = false, liveAgain = false;
  async function renderLive(force) {
    const host = $('#pubLive'); if (!host || !A() || !A().current) return;
    if (liveRendering) { liveAgain = true; return; }
    liveRendering = true;
    try {
      // une carte par document ; une carte déjà affichée reste en place
      // jusqu'à ce que sa nouvelle lecture soit prête (pas de clignotement)
      for (const t of TYPES) {
        if ($('#live-' + t)) continue;
        const card = document.createElement('div');
        card.className = 'plan_card'; card.id = 'live-' + t;
        card.innerHTML = `<div class="plan_head"><span class="plan_name">${esc(DOCS[t].label)}</span><span class="plan_meta">lecture…</span></div>`;
        host.appendChild(card);
      }
      for (const t of TYPES) {
        const l = await liveStatus(t);
        const card = $('#live-' + t);
        const token = l.published ? String(l.token) : 'none';
        if (!force && card.dataset.token === token) continue;
        card.dataset.token = token;
        drawLiveCard(t);
        updateBadges();
      }
    } finally {
      liveRendering = false;
      if (liveAgain) { liveAgain = false; renderLive(); }
    }
  }
  function drawLiveCard(t) {
    const card = $('#live-' + t); if (!card) return;
    card.innerHTML = liveCardHtml(t, live[t]);
    bindFix(card);
    const rm = $('[data-unpublish]', card);
    if (rm) rm.onclick = async () => {
      if (!confirm(`Retirer « ${DOCS[t].label} » pour tous les magasins ?`)) return;
      rm.disabled = true;
      if (!await A().unpublish(DOCS[t].id)) rm.disabled = false;
    };
  }
  function liveCardHtml(t, l) {
    const d = DOCS[t];
    if (!l || !l.published) return `<div class="plan_head"><span class="plan_name">${esc(d.label)}</span><span class="plan_meta">Non publié</span>${planTag(t)}</div>`;
    const meta = `Publié le ${esc(frDate(l.meta.updated_at))} · ${esc(l.meta.file_name || '')}` + (l.plan ? ' — ' + reportLine(l.plan) : '');
    let body = '';
    if (l.error) body = `<div class="status_line is-bad">Lecture impossible : ${esc(l.error)}</div>`;
    else if (d.fix && l.plan) body = fixTable(l.plan, { mode: 'live', type: t });
    else if (l.plan && l.plan.rows && l.plan.rows.length) body = `<div class="status_line">${l.plan.rows.length} ligne(s) signalée(s) — corrigez le fichier Excel puis republiez-le.</div>`;
    return `<div class="plan_head"><span class="plan_name">${esc(d.label)}</span><span class="plan_meta">${meta}</span>${planTag(t)}
        <div class="plan_actions"><button class="button_component is-small" data-unpublish type="button" title="Retirer pour tous les magasins">Retirer</button></div></div>` +
      (body ? `<div class="plan_body">${body}</div>` : '');
  }

  window.GefecConsole = {
    mount, go, nav: NAV,
    refresh: () => { refreshDash(true); renderLive(true); },
    // produits des plans publiés déjà lus (palette de commandes)
    products: () => PLAN_TYPES.flatMap(t => ((live[t] && live[t].plan && live[t].plan.all) || []).map(p => ({ ...p, plan: t, planLabel: DOCS[t].label }))),
    openSearch: (q) => {
      const inp = $('#consoleSearch'); if (!inp) return;
      if (window.matchMedia && matchMedia('(max-width: 900px)').matches) document.body.classList.add('is-drawer');
      inp.value = q || ''; inp.focus();
      if (q) runSearch();
    },
  };
})();
