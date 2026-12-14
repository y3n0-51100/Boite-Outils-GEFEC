#!/usr/bin/env node
/* Tests de bout en bout dans Chromium (Playwright) — `npm run test:navigateur`.

   1. Plan Promo : valorisation + plan TV (PDF) + ZIP de la centrale (plan PEM
      + affiches déjà faites) déposés comme le ferait l'utilisateur ;
      croisement, rattachement des affiches, planches, impression, PDF.
   2. Chaîne d'envoi (etiquette.html?export=1) : le même ZIP publié par
      l'administrateur -> un PDF par plan, affiches centrale comprises.
   3. Masques : chaque affiche (BON PLAN / PROMO DU MOMENT / Star, A4 / A5,
      papier blanc / pré-imprimé) est comparée pixel à pixel à la version
      d'origine de l'outil (GEFEC_REF=chemin vers l'ancien etiquette.html,
      facultatif) ; sans référence, elle est seulement rendue et contrôlée.

   Variables : GEFEC_SHOTS=dossier  -> enregistre des captures d'écran. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');
const F = require('./fixtures.js');

const ROOT = path.resolve(__dirname, '..');
const REF = process.env.GEFEC_REF || '';
const SHOTS = process.env.GEFEC_SHOTS || '';
let pass = 0, fail = 0;
const failures = [];
function ok(c, label) { if (c) pass++; else { fail++; failures.push(label); console.log('  ✗ ' + label); } }
function eq(a, b, label) { ok(a === b, `${label} — attendu ${JSON.stringify(b)}, obtenu ${JSON.stringify(a)}`); }
const section = (t) => console.log('\n' + t);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.json': 'application/json' };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '') || 'index.html';
      let file = rel === '__ref.html' && REF ? path.resolve(REF) : path.resolve(ROOT, rel);
      if (rel !== '__ref.html' && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function buildInputs() {
  const valoEans = F.TV.map(p => p.ean).concat(F.PEM.map(p => p.ean)).concat(F.many(F.PEM, 40).slice(0, 10).map(p => p.ean));
  const valo = await F.makeValo([...new Set(valoEans)].filter(e => e !== F.PEM[7].ean));
  const tv = await F.VARIANTS['tv-habituel']().pdf;
  const pem = await F.VARIANTS['pem-habituel']().pdf;
  const zip = new JSZip();
  zip.file('Plan promo PEM S46.pdf', pem);
  zip.file(`Affiches/EAN_${F.PEM[3].ean}_A4.pdf`, await F.makeAffiche([F.PEM[3]], { mode: 'muet', color: '#5a1a8a' }));
  zip.file('Affiches/Rowenta.pdf', await F.makeAffiche([F.PEM[0], F.PEM[1]], { mode: 'code', color: '#0a2a66' }));
  zip.file('Affiches/Planche A5.pdf', await F.makeAffiche([F.PEM[2], F.PEM[4]], { mode: 'ref', landscape: true, color: '#0b5d3b' }));
  zip.file('Affiches/scan0001.pdf', await F.makeAffiche([F.PEM[5]], { mode: 'muet', color: '#444' }));
  zip.file('__MACOSX/._Rowenta.pdf', 'x');
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
  return { valo, tv, pem, zipBuf };
}

(async () => {
  const { chromium } = require('playwright');
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 920 }, acceptDownloads: true });
  const errors = [];
  const watch = (p) => {
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    p.on('requestfailed', r => { if (!/\/favicon/.test(r.url())) errors.push('requête échouée : ' + r.url()); });
  };
  const shot = async (p, name, opt) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot(Object.assign({ path: path.join(SHOTS, name + '.png') }, opt || {})); } };
  const inp = await buildInputs();
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'gefec-'));
  const w = (n, b) => { const f = path.join(tmp, n); fs.writeFileSync(f, b); return f; };
  const fValo = w('valorisation.pdf', inp.valo), fTv = w('PLAN PROMO TV S46.pdf', inp.tv), fZip = w('Centrale S46.zip', inp.zipBuf);

  try {
    /* ── 1. Plan Promo, comme un utilisateur ─────────────────── */
    section('Plan Promo : dépôt PDF + ZIP centrale');
    const p = await ctx.newPage(); watch(p);
    await p.goto(base + 'etiquette.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.GefecPlan && document.getElementById('chipBase').textContent.includes('NOSICA'));
    await p.setInputFiles('#fileValo', fValo);
    await p.waitForFunction(() => state.storeKeys.size > 0);
    await p.setInputFiles('#filePromo', [fTv, fZip]);
    await p.waitForFunction(() => state.plans.tv.products.length && state.plans.pem.products.length, null, { timeout: 60000 });
    const r1 = await p.evaluate(() => ({
      tv: state.plans.tv.promoProducts.length, pem: state.plans.pem.promoProducts.length,
      tvM: state.plans.tv.products.length, pemM: state.plans.pem.products.length,
      aff: state.affiches.map(a => ({ f: a.file, p: a.page, k: a.keys.length, by: a.by, land: a.land, fmt: a.fmt, ign: a.ignored })),
      rep: state.reports.tv && state.reports.tv.level, repPem: state.reports.pem && state.reports.pem.level,
    }));
    eq(r1.tv, 40, 'plan TV : produits lus');
    eq(r1.pem, 48, 'plan PEM (dans le ZIP) : produits lus');
    eq(r1.tvM, F.TV.length, 'plan TV : produits de la valorisation');
    eq(r1.pemM, F.PEM.length - 1 + 10, 'plan PEM : produits de la valorisation');
    eq(r1.aff.length, 5, 'affiches centrale trouvées dans le ZIP (dossier __MACOSX ignoré)');
    eq(r1.aff.filter(a => a.k).length, 4, 'affiches rattachées automatiquement');
    ok(r1.aff.find(a => a.f.startsWith('EAN_')).by === 'fichier', 'rattachement par nom de fichier');
    ok(r1.aff.filter(a => a.f === 'Rowenta.pdf').every(a => a.by === 'ean'), 'rattachement par EAN imprimé (PDF de 2 pages)');
    ok(r1.aff.find(a => a.f === 'Planche A5.pdf').k === 2 && r1.aff.find(a => a.f === 'Planche A5.pdf').land, 'planche paysage : 2 produits par référence');
    ok(r1.aff.find(a => a.f === 'scan0001.pdf').k === 0, 'affiche illisible : signalée « à rattacher »');
    // (un EAN de test existe réellement dans la base NOSICA à un autre prix :
    // l'outil le signale « à vérifier », ce qui est le comportement attendu)
    ok(r1.rep !== 'error' && r1.repPem !== 'error', 'contrôle de lecture : aucun point bloquant');
    await p.evaluate(() => setPlan('pem'));
    await p.waitForTimeout(400);
    await shot(p, '01-fichiers-controle', { fullPage: true });

    // rattachement manuel de l'affiche illisible
    const k5 = F.PEM[5].ean.replace(/^0+/, '');
    await p.evaluate((k) => { const a = state.affiches.find(x => x.file === 'scan0001.pdf'); assignAffiche(a.id, k); }, k5);
    eq(await p.evaluate(() => state.affiches.filter(a => a.keys.length).length), 5, 'rattachement manuel');

    section('Tableau produits');
    await p.evaluate(() => goStep(2));
    await p.waitForTimeout(300);
    const t = await p.evaluate(() => ({
      rows: document.querySelectorAll('#tableWrap tbody tr').length,
      aff: +document.getElementById('fAff').textContent,
      check: +document.getElementById('fCheck').textContent,
    }));
    eq(t.rows, F.PEM.length - 1 + 10, 'lignes du tableau');
    eq(await p.evaluate(() => state.products.filter(x => x.selected).length), 0, 'listing décoché par défaut');
    eq(t.aff, 6, 'produits couverts par une affiche centrale');
    await p.evaluate(() => setFilter('aff'));
    eq(await p.evaluate(() => document.querySelectorAll('#tableWrap tbody tr').length), 6, 'filtre « affiche centrale »');
    await p.evaluate(() => { setFilter('all'); document.getElementById('tableSearch').value = 'moulinex'; renderTable(); });
    ok(await p.evaluate(() => document.querySelectorAll('#tableWrap tbody tr').length) >= 2, 'recherche dans le tableau');
    await p.evaluate(() => { document.getElementById('tableSearch').value = ''; renderTable(); });
    // saisie d'un prix : le produit redevient sûr et coché
    const fixed = await p.evaluate(() => {
      const x = state.products[state.products.length - 1];
      x.flags = ['prix_absent']; x.check = 'bloquant'; x.selected = false; x.price = null;
      updProd(x.id, 'price', '89,90');
      return [x.price, x.check, x.selected];
    });
    eq(JSON.stringify(fixed), JSON.stringify([89.9, 'ok', true]), 'prix saisi : la ligne se coche toute seule');
    await p.evaluate(() => toggleAll(true));
    await shot(p, '02-produits');

    section('Affiches : aperçu, impression, PDF');
    await p.evaluate(() => { setFmt('a4'); goStep(3); });
    await p.waitForFunction(() => document.querySelectorAll('#previewWrap .pv').length > 0);
    await p.waitForFunction(() => !document.querySelector('#previewWrap .affwait'), null, { timeout: 30000 });
    const pv = await p.evaluate(() => {
      const sh = buildSheets();
      return { n: sh.length, aff: sh.filter(s => s.affs).length, land: sh.filter(s => s.affs && s.land).length, prods: state.products.filter(x => x.selected).length };
    });
    eq(pv.aff, 5, 'feuilles d\'affiches centrale (A4 ×4 dont 1 rattachée à la main + planche paysage)');
    eq(pv.n, pv.aff + (pv.prods - 6), 'une feuille par autre produit en A4');
    await shot(p, '03-apercu-a4');
    await p.evaluate(() => setFmt('a5'));
    await p.waitForTimeout(500);
    const pv5 = await p.evaluate(() => buildSheets().length);
    eq(pv5, 5 + Math.ceil((pv.prods - 6) / 2), 'A5 ×2 : deux produits par feuille');
    await shot(p, '04-apercu-a5');
    // impression : intercepte window.print et contrôle la zone imprimée
    const pr = await p.evaluate(async () => {
      let called = false; window.print = () => { called = true; };
      await doPrint();
      const pa = document.getElementById('printArea');
      return { called, sheets: pa.querySelectorAll('.sheet').length, imgs: [...pa.querySelectorAll('.affimg')].every(i => i.complete && i.naturalWidth > 1000), css: document.getElementById('pageStyle').textContent };
    });
    ok(pr.called && pr.sheets === pv5, 'impression : toutes les feuilles dans la zone imprimée');
    ok(pr.imgs, 'impression : affiches centrale en haute définition');
    ok(/@page paysage/.test(pr.css), 'impression : orientation mixte gérée');
    // PDF
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), p.evaluate(() => downloadPdf())]);
    const pdfBuf = fs.readFileSync(await dl.path());
    const doc = await PDFDocument.load(pdfBuf);
    eq(doc.getPageCount(), pv5, 'PDF téléchargé : nombre de pages');
    const sizes = doc.getPages().map(pg => pg.getSize()).map(s => Math.round(s.width) + 'x' + Math.round(s.height));
    eq(sizes.filter(s => s === '595x842').length, 4, 'PDF : affiches centrale A4 en portrait');
    eq(sizes.filter(s => s === '842x595').length, pv5 - 4, 'PDF : planches A5 ×2 et planche centrale en paysage');
    await p.evaluate(() => setFmt('a4'));

    // dates de validité : jamais inventées pour un produit du plan sans dates
    const dv = await p.evaluate(() => {
      const base = { id: 1, ean: '3221694001235', name: 'X', brand: 'Y', price: 10, eco: null, selected: true, flags: [] };
      return [
        validityTextFor(Object.assign({}, base, { from: '2026-11-12', to: '2026-11-25' })),
        validityTextFor(Object.assign({}, base, { from: null, to: '2026-11-22' })),
        validityTextFor(Object.assign({}, base, { from: null, to: null })),
      ];
    });
    eq(dv[0], 'PRIX VALABLE DU 12 NOVEMBRE AU 25 NOVEMBRE 2026', 'dates du plan imprimées');
    eq(dv[1], "PRIX VALABLE JUSQU'AU 22 NOVEMBRE 2026", "date de fin seule : « jusqu'au »");
    eq(dv[2], '', 'produit du plan sans dates : aucune date inventée');

    // thème sombre
    await p.evaluate(() => GefecUI.setTheme('dark'));
    await p.evaluate(() => goStep(2));
    await shot(p, '05-produits-sombre');
    await p.evaluate(() => GefecUI.setTheme('light'));
    await p.close();

    /* ── 1 bis. Corrections enregistrées dans le plan publié ─── */
    section('Corrections du plan publié');
    const cs = await ctx.newPage(); watch(cs);
    // coque simulée : administrateur + enregistrement des corrections capturé
    await cs.route(base + '__shell.html', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body:
      '<script>window.GEFEC_ROLE="admin";window.__saved=[];window.gefecSavePlanCorrection=(...a)=>window.__saved.push(a);</script>' +
      '<iframe id="f" src="etiquette.html" style="width:1400px;height:900px"></iframe>' }));
    await cs.goto(base + '__shell.html', { waitUntil: 'load' });
    const fr = () => cs.frame({ url: /etiquette\.html/ });
    await cs.waitForFunction(() => { const w = document.getElementById('f').contentWindow; return w.GefecPlan && w.document.getElementById('chipBase').textContent.includes('NOSICA'); });
    await fr().setInputFiles('#fileValo', fValo);
    await fr().waitForFunction(() => state.storeKeys.size > 0);
    await fr().setInputFiles('#filePromoTv', [fTv]);
    await fr().waitForFunction(() => state.plans.tv.promoProducts.length > 0, null, { timeout: 60000 });
    const c1 = await fr().evaluate(() => {
      setPlan('tv'); if (!state.products.length) runMatch();
      const x = state.products[0];
      x.flags = ['prix_absent']; x.check = 'bloquant'; x.price = null;
      updProd(x.id, 'price', '77,70');
      updProd(x.id, 'name', 'LIBELLE CORRIGE');
      return { pub: state.plans.tv.pubDoc, key: x.srcKey, from: x.from, to: x.to, saved: window.parent.__saved };
    });
    eq(c1.pub, 'plan-promo-tv', 'plan publié reconnu');
    eq(c1.saved.length, 2, 'deux corrections transmises à la coque');
    ok(c1.saved[0][0] === 'plan-promo-tv' && c1.saved[0][1] === ['tv', c1.key, c1.from || '', c1.to || ''].join('|')
      && c1.saved[0][2] === 'price' && c1.saved[0][3] === 77.7, 'correction de prix : plan, ligne, valeur');
    // rechargement du plan publié avec son fichier de corrections (comme un magasin)
    const corrJson = JSON.stringify({ rows: { [c1.saved[0][1]]: { price: 77.7, name: 'LIBELLE CORRIGE' } } });
    await fr().evaluate(() => { for (const t of ['tv', 'pem']) { state.plans[t].promoProducts = []; state.plans[t].products = []; } });
    await fr().setInputFiles('#filePromoTv', [fTv, w('99_gefec-corrections.json', corrJson)]);
    await fr().waitForFunction(() => state.plans.tv.promoProducts.length > 0, null, { timeout: 60000 });
    const c2 = await fr().evaluate((k) => {
      const src = state.plans.tv.promoProducts.find(x => x.key === k);
      return { price: src.price, name: src.name, check: src.check, corrected: src.corrected };
    }, c1.key);
    eq(c2.price, 77.7, 'prix corrigé réappliqué à la relecture');
    eq(c2.name, 'LIBELLE CORRIGE', 'libellé corrigé réappliqué');
    ok(c2.check !== 'bloquant' && c2.corrected, 'ligne corrigée débloquée');
    await cs.close();

    /* ── Console administrateur (coque, authentification simulée) ── */
    section('Console administrateur');
    const ad = await ctx.newPage(); watch(ad);
    ad.on('dialog', d => d.accept());
    // script d'authentification remplacé par un administrateur simulé
    // (GefecAdmin en mémoire : publication et corrections capturées)
    const STUB = `(function(){
      const files = {}, meta = {}; window.__pub = []; window.__corr = []; window.__sec = null;
      const T = { auto_runs: [{ run_date: '2026-12-10', status: 'alertes', trigger: 'cron', started_at: '2026-12-10T05:00:00Z', stores_sent: 12, affiches: 340, details: { texts: ['x'] } }],
        app_settings: [{ value: { enabled: true } }], stores: [{ id: 's1', name: 'Reims' }, { id: 's2', name: 'Troyes' }],
        valorisations: [{ store_id: 's1', updated_at: new Date().toISOString() }] };
      const q = (data) => { const o = { select: () => o, eq: () => o, order: () => o, limit: () => Promise.resolve({ data }),
        maybeSingle: () => Promise.resolve({ data: (data || [])[0] || null }), then: (a, b) => Promise.resolve({ data }).then(a, b) }; return o; };
      let frame = null;
      window.GefecAdmin = { get sb() { return { from: (t) => q(T[t] || []) }; }, current: { role: 'admin' }, myValo: null,
        files: (id) => files[id] || [], fetchMeta: async (id) => meta[id] || null, ensureLoaded: async () => {},
        exportFrame: async () => { if (!frame) { frame = document.createElement('iframe'); frame.src = 'etiquette.html?export=1'; frame.style.display = 'none';
          const p = new Promise(r => frame.onload = r); document.body.appendChild(frame); await p; } return frame; },
        publish: async (id, f, m) => { files[id] = f; meta[id] = { file_path: 'x', file_name: f[0].name, updated_at: new Date().toISOString() };
          window.__pub.push([id, f.map(x => x.name), m]); document.dispatchEvent(new CustomEvent('gefec:shared-published', { detail: { id } })); },
        saveCorrections: async (id, rows) => { window.__corr.push([id, rows]); },
        // corrections en attente, enregistrées d'un bloc (« 💾 Enregistrer »)
        __pend: {}, saveCorrection(id, k, f, v) { const r = this.__pend[id] || (this.__pend[id] = {}); r[k] = Object.assign(r[k] || {}, { [f]: v });
          document.dispatchEvent(new CustomEvent('gefec:corrections-pending', { detail: { count: this.pendingCount() } })); },
        pendingCorrections(id) { return this.__pend[id] || {}; },
        pendingCount() { return Object.values(this.__pend).reduce((n, r) => n + Object.keys(r).length, 0); },
        async commitCorrections() { for (const [id, rows] of Object.entries(this.__pend)) window.__corr.push([id, rows]); this.__pend = {};
          document.dispatchEvent(new CustomEvent('gefec:corrections-pending', { detail: { count: 0 } })); return true; },
        dropCorrections() { this.__pend = {}; }, unpublish: async () => true,
        openSection: (s) => { window.__sec = s; }, openStores: () => { window.__sec = 'stores'; }, toast: () => {} };
      const g = document.getElementById('authGate'); if (g) g.remove();
      window.applyUserMode({ role: 'admin' });
      document.dispatchEvent(new CustomEvent('gefec:admin-ready'));
    })();`;
    await ad.route(/\/app-[a-z]+\.js$/, r => r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: /config\.js$/.test(r.request().url()) ? '' : STUB }));
    await ad.goto(base + 'index.html', { waitUntil: 'load' });
    await ad.waitForSelector('#consoleDash .dash_card');
    const k1 = await ad.evaluate(() => ({
      console: document.body.dataset.console, links: document.querySelectorAll('.sidebar_link').length,
      tabs: getComputedStyle(document.getElementById('tabNav')).display, view: document.querySelector('.shell').dataset.view,
      camp: document.querySelector('.view-tool[data-view="campagne"] .tool-frame').src }));
    eq(k1.console, '1', 'console administrateur montée');
    eq(k1.links, 13, 'menu latéral : 13 entrées (dont Affiches 1er Prix)');
    eq(await ad.evaluate(() => !!document.querySelector('.view-tool[data-view="solde"]')), false, 'outil Soldes retiré de la console');
    eq(k1.tabs, 'none', "barre d'onglets masquée");
    eq(k1.view, 'campagne', 'arrivée sur le tableau de bord (écran Envois)');
    ok(/campagne\.html\?console=1&tab=envois/.test(k1.camp), 'écran Envois chargé en mode console');
    await ad.waitForFunction(() => /Plan Promo TV non publié/.test(document.getElementById('dashAlerts').textContent), null, { timeout: 30000 });
    const al = await ad.textContent('#dashAlerts');
    ok(/1 magasin\(s\) sans valorisation/.test(al), 'alerte : magasin sans valorisation');
    ok(/Dernière tournée : 1 alerte/.test(al), 'alerte : dernière tournée');
    ok(/Déposez la valorisation de Conflans/.test(al), 'alerte : valorisation de Conflans absente');
    ok(/Demain/.test(await ad.textContent('#dashGrid')), 'bloc « Demain » affiché');
    await ad.waitForFunction(() => document.querySelectorAll('.week_day:not(.is-loading)').length === 7, null, { timeout: 30000 });
    ok(true, 'semaine : 7 jours affichés');
    await ad.click('[data-nav="stocks"]');
    const st = await ad.evaluate(() => ({ view: document.querySelector('.shell').dataset.view,
      bar: !!document.querySelector('.view-tool[data-view="sisto"] .stock_bar'), act: document.querySelector('.sidebar_link.is-active').dataset.nav }));
    ok(st.view === 'sisto' && st.bar && st.act === 'stocks', 'Gestion des Stocks : SISTO + barre commune');
    await ad.click('.view-tool[data-view="sisto"] [data-stock="perso"]');
    eq(await ad.evaluate(() => document.querySelector('.shell').dataset.view), 'perso', 'Gestion des Stocks : bascule vers Promo Perso');
    await ad.click('[data-nav="mail"]');
    eq(await ad.evaluate(() => window.__sec), 'mail', "Réglages d'envoi : fenêtre ouverte");
    // publication : une seule zone de dépôt, type reconnu
    await ad.click('[data-nav="publier"]');
    eq(await ad.evaluate(() => document.querySelector('.shell').dataset.view), 'publier', 'écran Publier ouvert');
    await ad.setInputFiles('#pubInput', [fTv, fZip]);
    // aucune ligne bloquante : les deux plans partent seuls
    await ad.waitForFunction(() => window.__pub.length >= 2, null, { timeout: 90000 });
    const pubs = await ad.evaluate(() => window.__pub.map(p => p[0]).sort());
    eq(pubs.join(','), 'plan-promo-pem,plan-promo-tv', 'PDF TV et ZIP PEM reconnus et publiés automatiquement');
    await ad.waitForFunction(() => /Publié le/.test((document.getElementById('live-tv') || {}).textContent || ''), null, { timeout: 60000 });
    ok(true, 'plan TV listé dans « En ligne »');
    await ad.waitForFunction(() => /Publié le/.test((document.getElementById('live-pem') || {}).textContent || ''), null, { timeout: 60000 });
    ok(true, 'plan PEM listé dans « En ligne » après publication automatique');
    // correction dans le plan publié : en attente, sans relecture, puis enregistrée d'un bloc
    await ad.waitForSelector('#live-tv [data-field="price"]');
    const before = await ad.evaluate(() => document.querySelector('#live-tv .plan_meta').textContent);
    await ad.fill('#live-tv [data-field="price"]', '12,34');
    await ad.press('#live-tv [data-field="price"]', 'Tab');
    await ad.waitForSelector('#saveBar:not([hidden])');
    ok(/1 correction/.test(await ad.textContent('#saveBarTxt')), 'bouton « Enregistrer » : 1 correction en attente');
    eq(await ad.evaluate(() => document.querySelector('#live-tv .plan_meta').textContent), before, 'pas de relecture du plan à la saisie');
    await ad.click('#saveBarGo');
    await ad.waitForSelector('#saveBar[hidden]', { state: 'attached' });
    const sv = await ad.evaluate(() => window.__corr.find(c => c[0] === 'plan-promo-tv'));
    ok(sv && Object.values(sv[1]).some(r => r.price === 12.34), 'correction enregistrée au clic');
    // recherche produit dans les plans publiés
    const ean = await ad.evaluate(() => document.querySelector('#live-tv .fix_table td').textContent.trim());
    await ad.fill('#consoleSearch', ean);
    await ad.waitForSelector('#searchPanel .search_row');
    ok((await ad.textContent('#searchPanel')).includes(ean), 'recherche produit : EAN trouvé dans les plans');
    // v3 : palette de commandes, adresse directe, semaine
    eq(await ad.evaluate(() => location.hash), '#publier', 'adresse directe : #publier');
    await ad.keyboard.press('Escape');
    await ad.click('.view-tool[data-view="publier"]', { position: { x: 5, y: 5 } }).catch(() => {});
    await ad.keyboard.press('Control+k');
    await ad.waitForSelector('.palette_component:not([hidden])');
    await ad.fill('#paletteInput', ean);
    await ad.waitForSelector('.palette_item .palette_sub');
    ok((await ad.textContent('#paletteList')).includes(ean), 'palette : produit retrouvé par EAN');
    await shot(ad, 'v3-palette');
    await ad.fill('#paletteInput', 'histor');
    await ad.keyboard.press('Enter');
    await ad.waitForFunction(() => location.hash === '#histo');
    ok(await ad.evaluate(() => document.querySelector('.palette_component').hidden), 'palette : commande « Historique » exécutée');
    await ad.keyboard.press('Alt+1');
    await ad.waitForFunction(() => document.querySelector('.sidebar_link.is-active').dataset.nav === 'dash');
    ok(true, 'raccourci Alt+1 : tableau de bord');
    if (SHOTS) await ad.waitForFunction(() => document.querySelectorAll('#pubLive .plan_meta').length && ![...document.querySelectorAll('#pubLive .plan_meta')].some(m => m.textContent === 'lecture…'), null, { timeout: 60000 });
    await shot(ad, 'console-publier');
    await ad.click('[data-nav="dash"]');
    await ad.waitForFunction(() => !/Plan Promo TV non publié/.test(document.getElementById('dashAlerts').textContent), null, { timeout: 30000 });
    ok(true, 'tableau de bord à jour après publication');
    if (SHOTS) await ad.waitForTimeout(1500);
    await shot(ad, 'console-dashboard');
    await ad.close();

    /* ── 2. Chaîne d'envoi (cadre d'export) ─────────────────── */
    section('Chaîne d\'envoi : etiquette.html?export=1');
    const e = await ctx.newPage(); watch(e);
    await e.goto(base + 'etiquette.html?export=1', { waitUntil: 'load' });
    // « Envoyer maintenant » : toutes les offres en cours, un PDF par plan
    const camp = await e.evaluate(async ({ valo, tv, zip }) => {
      const ab = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
      const r = await window.gefecBuildAuto({
        valo: ab(valo), plans: { tv: [{ data: ab(tv), name: 'tv.pdf' }], pem: [{ data: ab(zip), name: 'centrale.zip' }] },
        plansToken: 'x1', date: '2026-11-20', catchUp: true, operations: [], sent: [], fmtTV: 'a4', fmtPEM: 'a4',
      });
      const out = [];
      for (const f of r.files) out.push({ id: f.id, pages: f.pages, b64: btoa(String.fromCharCode(...new Uint8Array(await f.blob.arrayBuffer()).slice(0, 4))) });
      return { files: out };
    }, { valo: inp.valo.toString('base64'), tv: inp.tv.toString('base64'), zip: inp.zipBuf.toString('base64') });
    ok(camp.files.length >= 1, 'envoi : au moins un PDF généré');
    ok(camp.files.every(f => f.b64 === 'JVBERg=='), 'fichiers PDF valides');
    // envoi automatique : le fichier de corrections du dossier est appliqué
    const campCorr = await e.evaluate(async ({ tv, key, corr }) => {
      const ab = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
      const r = await window.gefecPlanOffers({
        plans: { tv: [{ data: ab(tv), name: 'tv.pdf' }, { data: new TextEncoder().encode(corr).buffer, name: 'gefec-corrections.json' }] },
        plansToken: 'x-corr',
      });
      const k = key.replace(/^0+/, '');
      const o = r.offers.find(x => String(x.ean).replace(/^0+/, '') === k);
      return o && o.price;
    }, { tv: inp.tv.toString('base64'), key: c1.key,
      corr: JSON.stringify({ rows: { [c1.saved[0][1]]: { price: 66.6 } } }) });
    eq(campCorr, 66.6, 'chaîne d\'envoi : correction du plan publié appliquée');
    // tournée du jour : seules les offres qui COMMENCENT ce jour-là partent
    const tour = (date, extra) => e.evaluate(async ({ valo, zip, date, extra }) => {
      const ab = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
      const r = await window.gefecBuildAuto(Object.assign({
        valo: ab(valo), plans: { pem: [{ data: ab(zip), name: 'centrale.zip' }] }, plansToken: 'x2',
        date, operations: [], sent: [], fmtPEM: 'a4',
      }, extra || {}));
      return { files: r.files.map(f => ({ id: f.id, pages: f.pages })), items: r.items.map(i => i.from), alerts: r.alerts.map(a => a.type) };
    }, { valo: inp.valo.toString('base64'), zip: inp.zipBuf.toString('base64'), date, extra });
    const j14 = await tour('2026-11-14');
    ok(j14.items.length === 2 && j14.items.every(f => f === '2026-11-14'), 'tournée du 14 : uniquement les 2 offres qui commencent le 14');
    ok(j14.alerts.includes('offres_non_envoyees'), 'offres déjà commencées : signalées, pas envoyées');
    ok(j14.alerts.includes('sans_operation'), 'tournée : alerte « sans opération » remontée');
    const j15 = await tour('2026-11-15');
    eq(j15.files.length, 0, 'tournée du 15 : aucune offre ne commence -> aucun mail');
    // TV : prix barré formellement interdit, même quand NOSICA est plus cher
    // (cas réel : TV 50S5L, plan 349,99 €, NOSICA 399,99 €)
    const tvEan = '5901292530358';
    const tvPlan = await F.drawPlan({ title: 'PLAN PROMO TV', headerEveryPage: true,
      rows: [{ ean: tvEan, cat: '4K', brand: 'TCL', ref: '50S5L', price: 349.99, cession: 250, avoir: 20, from: '2026-11-10', to: '2026-11-30' }],
      cols: [{ key: 'cat', label: ['TECHNO'], w: 62 }, { key: 'brand', label: ['MARQUE'], w: 58 }, { key: 'ref', label: ['REFERENCES'], w: 118, align: 'left' },
        { key: 'ean', label: ['EAN'], w: 74 }, { key: 'price', label: ['PRIX', 'PROMO'], w: 58, fmt: (r) => F.euro(r.price) },
        { key: 'dates', label: ['DATES'], w: 110, fmt: () => '10/11/2026 au 30/11/2026' }] });
    const tvValo = await F.makeValo([tvEan]);
    const tvRes = await e.evaluate(async ({ valo, tv }) => {
      const ab = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
      const r = await window.gefecBuildAuto({ valo: ab(valo), plans: { tv: [{ data: ab(tv), name: 'tv.pdf' }] }, plansToken: 'tv1',
        date: '2026-11-10', operations: [], sent: [], fmtTV: 'a4' });
      const prev = state.plan; state.plan = 'tv';
      const p = state.plans.tv.products[0];
      const html = labelHtml(Object.assign({}, p, { oldPrice: 399.99 }), 'fa4');   // même si un prix barré traîne
      state.plan = prev;
      return { n: r.items.length, price: r.items[0] && r.items[0].price, old: p.oldPrice, crossed: /class="crossed/.test(html) };
    }, { valo: tvValo.toString('base64'), tv: tvPlan.toString('base64') });
    eq(tvRes.n, 1, 'TV : affiche du jour générée');
    eq(tvRes.price, 349.99, 'TV : prix du plan promo');
    eq(tvRes.old, null, 'TV : aucun prix NOSICA barré dans la tournée');
    eq(tvRes.crossed, false, 'TV : aucun prix barré au rendu, quel que soit le chemin');
    // envoi correctif ciblé : uniquement le plan et les EAN demandés
    const cible = await tour('2026-11-15', { catchUp: true, onlyPlans: ['pem'], onlyEans: [F.PEM[0].ean] });
    ok(cible.items.length === 1, 'envoi correctif : seule l\'affiche visée est régénérée');
    const rattrape = await tour('2026-11-15', { catchUp: true });
    ok(rattrape.items.length > 1, '« Envoyer maintenant » : rattrape les offres en cours non envoyées');
    await e.close();

    /* ── 3. Masques ──────────────────────────────────────────── */
    section('Masques : rendu' + (REF ? ' et comparaison avec la version d\'origine' : ''));
    const cases = [];
    for (const tpl of ['bonplan', 'promo']) for (const fmt of ['a4', 'a5']) for (const bg of [true, false]) cases.push({ plan: 'tv', tpl, fmt, bg });
    for (const fmt of ['a4', 'a5']) cases.push({ plan: 'star', tpl: 'promo', fmt, bg: true, old: true }, { plan: 'star', tpl: 'bonplan', fmt, bg: true });
    cases.push({ plan: 'perso', tpl: 'promo', fmt: 'a4', bg: true, old: true }, { plan: 'perso', tpl: 'promo', fmt: 'a5', bg: true, old: true });
    const renderCase = async (pg, c) => pg.evaluate(async (c) => {
      const prods = [
        { id: 9001, ean: '0011120271638', name: 'OLED55C4', cat: 'TÉLÉVISEUR', brand: 'LG', price: 1299, oldPrice: c.old ? 1499 : null, eco: 12, from: '2026-11-12', to: '2026-11-25', selected: true },
        { id: 9002, ean: '3221694001231', name: 'RO2611EA', cat: 'ASPIRATEUR TRAINEAU', brand: 'ROWENTA', price: 79.99, oldPrice: c.old ? 99.99 : null, eco: 0.5, from: '2026-11-12', to: '2026-11-25', selected: true },
      ];
      state.plan = c.plan; state.plans[c.plan].products = prods; state.products = prods;
      state.tpl = c.tpl; state.fmt = c.fmt; state.printBg = c.bg; state.useMaskImages = true;
      if (typeof state.affiches !== 'undefined') state.affiches = [];
      document.getElementById('showDates').checked = true; document.getElementById('showBrand').checked = true;
      document.getElementById('perProductDates').checked = true;
      const sh = buildSheets()[0];
      let host = document.getElementById('__maskHost');
      if (!host) { host = document.createElement('div'); host.id = '__maskHost'; host.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff'; document.body.appendChild(host); }
      host.innerHTML = typeof sh === 'string' ? sh : sh.html;
      await Promise.all([...host.querySelectorAll('img')].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
      await document.fonts.ready;
      await new Promise(r => setTimeout(r, 150));
      const s = host.firstElementChild.getBoundingClientRect();
      return { w: Math.round(s.width), h: Math.round(s.height) };
    }, c);
    const np = await ctx.newPage(); watch(np);
    await np.goto(base + 'etiquette.html', { waitUntil: 'load' });
    await np.waitForFunction(() => window.GefecPlan);
    let rp = null;
    if (REF) {
      rp = await ctx.newPage();
      await rp.route(/cdnjs\.cloudflare\.com/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await rp.goto(base + '__ref.html', { waitUntil: 'load' });
      await rp.waitForFunction(() => typeof buildSheets === 'function');
    }
    const cmp = await ctx.newPage();
    for (const c of cases) {
      const name = `${c.plan}-${c.tpl}-${c.fmt}-${c.bg ? 'fond' : 'sans-fond'}${c.old ? '-barre' : ''}`;
      const sz = await renderCase(np, c);
      const a = await np.locator('#__maskHost > *').first().screenshot();
      ok(sz.w > 700 && sz.h > 700, `${name} : planche rendue (${sz.w}×${sz.h})`);
      if (SHOTS && (c.bg && (c.tpl === 'promo' || c.plan === 'star'))) fs.writeFileSync(path.join(SHOTS, 'masque-' + name + '.png'), a);
      if (!rp) continue;
      const sz2 = await renderCase(rp, c);
      const b = await rp.locator('#__maskHost > *').first().screenshot();
      eq(sz.w + 'x' + sz.h, sz2.w + 'x' + sz2.h, `${name} : même format que l'origine`);
      const diff = await cmp.evaluate(async ({ a, b }) => {
        const load = (s) => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s; });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const W = Math.min(ia.width, ib.width), H = Math.min(ia.height, ib.height);
        const px = (im) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, W, H).data; };
        const da = px(ia), db = px(ib);
        let n = 0;
        for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 60) n++;
        return n / (W * H);
      }, { a: a.toString('base64'), b: b.toString('base64') });
      ok(diff < 0.002, `${name} : identique à l'origine (écart ${(diff * 100).toFixed(3)} % des pixels)`);
    }

    /* ── 4. Affiches 1er Prix ─────────────────────────────────── */
    section('Affiches 1er Prix');
    const pp = await ctx.newPage(); watch(pp);
    await pp.goto(base + 'etiquette.html?plan=premier', { waitUntil: 'load' });
    await pp.waitForFunction(() => window.GefecPlan && window.XLSX);
    const pq = await pp.evaluate(async () => {
      // liste au format de la centrale : titre, en-tête, lignes, commentaire libre, onglet « à retirer »
      const H = [null, 'Secteur', 'Rayon', 'Famille', 'Sous-Famille', 'EAN', 'Libellé', 'Marque', 'Gamme', 'Verrou', 'Prix', 'Eco-part', 'Commentaire'];
      const main = [[], [null, 'Liste des 1er prix - Décembre 2026'], [], H,
        [null, 'ELECTRICAL', 'PEM', 'ASPIRATEUR', 'ASPIRETTE', '3451557894500', 'ASPIRET FAR HANDY VC-24 G', 'FAR', '1000', '0', 25.990000000000002, 0.36],
        [null, 'MEUBLE', 'BIBLIO', 'BIBLIOTHÈQUE (PM)', 'BIBLIOTHEQUE', '4894223228350', 'POYANG 3 ETAGERE 2 CASES BETON', '-', '1000', '1', 19.99, 0.71],
        [null, 'Attention ce produit est en prix promo à 199,99 jusqu\'au 25/12'],
        [null, 'ELECTRICAL', 'LAVAGE', 'LAVE LINGE', 'LAVE LINGE HUBLOT', 3451551237013, 'LLF     LF510S25AW G', 'FAR', '1000', '0', 199.99, 15.42]];
      const ret = [[], [null, 'Liste des 1er prix retirer - Décembre 2026'], [], H.slice(0, 12),
        [null, 'ELECTRICAL', 'CUISINIERE', 'CUISINIÈRE', 'CUISINIERE GAZ', '2099901343321', 'CUISGAZ ACGS50B/1', 'AYA', '1000', '1', 219.99, 0]];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(main), 'Liste des 1er prix');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['PROD_COD_EAN13', 'PROD_LIBC', 'PVE Conso'], ['0010942122968', 'NETTO', 12.99]]), 'Feuil1');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ret), 'Liste à retirer et ajouter');
      const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      await handlePremierFiles([new File([bytes], '1er prix - Liste Décembre 2026.xlsx')]);
      const pl = state.plans.premier;
      state.storeKeys = new Set(['3451557894500', '4894223228350']);   // le magasin n'a pas le lave-linge
      updateMatchBtn();
      const asp = state.products.find(p => p.ean === '3451557894500');
      // un prix barré saisi ou injecté ne doit jamais sortir sur l'affiche
      if (asp) { updProd(asp.id, 'oldPrice', '39,99'); asp.oldPrice = 39.99; }
      state.fmt = 'a4'; state.printBg = true;
      const a4 = buildSheets().join('');
      state.fmt = 'a5';
      const a5 = buildSheets().join('');
      return {
        n: pl.promoProducts.length, retired: pl.retired.map(r => r.ean),
        aspName: asp && asp.name, aspCat: asp && asp.cat, aspBrand: asp && asp.brand, aspPrice: asp && asp.price,
        meuble: (state.products.find(p => p.ean === '4894223228350') || {}).name,
        matched: state.products.length, selected: state.products.filter(p => p.selected).length,
        a4: { premier: a4.includes('tpl-premier'), crossed: /crossed|line-through|has-old/.test(a4), sheets: (a4.match(/sheet a4/g) || []).length, bars: a4.includes('<rect') },
        a5: { sheets: (a5.match(/sheet a5x2/g) || []).length, crossed: /crossed|has-old/.test(a5) },
        tabs: getComputedStyle(document.getElementById('planTabs')).display,
      };
    });
    eq(pq.n, 3, '1er Prix : 3 produits lus (commentaire et onglet tarif ignorés)');
    eq(JSON.stringify(pq.retired), '["2099901343321"]', '1er Prix : référence à retirer repérée');
    eq(pq.aspName, 'HANDY VC-24 G', 'Électro : abréviation de famille et marque retirées du libellé');
    eq(pq.aspCat, 'Aspirette', 'Électro : titre = sous-famille');
    eq(pq.aspPrice, 25.99, 'prix arrondi au centime');
    eq(pq.meuble, 'POYANG 3 ETAGERE 2 CASES BETON', 'Meuble & Déco : libellé gardé entier');
    eq(pq.matched, 2, 'croisement avec la valorisation : 2 produits du magasin');
    eq(pq.selected, 2, 'produits du magasin cochés d\'office');
    ok(pq.a4.premier && pq.a4.bars && pq.a4.sheets === 2, 'A4 : 2 affiches 1ER PRIX avec code-barres');
    ok(!pq.a4.crossed && !pq.a5.crossed, 'JAMAIS de prix barré, même saisi à la main');
    eq(pq.a5.sheets, 1, 'A5 : 2 affiches sur une planche');
    eq(pq.tabs, 'none', 'outil dédié : pas d\'onglets de plans');
    await pp.close();

    section('Erreurs JavaScript');
    eq(errors.length, 0, 'aucune erreur dans la console' + (errors.length ? ' : ' + errors.slice(0, 5).join(' | ') : ''));
  } catch (err) {
    fail++; failures.push('exception : ' + (err && err.stack || err));
    console.log(err);
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`\n${pass} vérification(s) réussie(s), ${fail} échec(s).`);
  if (fail) { console.log('Échecs :\n - ' + failures.join('\n - ')); process.exit(1); }
})();
