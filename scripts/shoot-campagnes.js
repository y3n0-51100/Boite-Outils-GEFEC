#!/usr/bin/env node
/*
 * Captures annotées du site directeurs « Campagnes promo » (campagnes/),
 * pour le tutoriel PDF (scripts/make-tuto-campagnes.js).
 *
 *   node scripts/shoot-campagnes.js
 *
 * Le site est ouvert dans Chromium avec un Supabase SIMULÉ (aucune donnée
 * réelle) : magasin de démonstration, plans PEM / TV générés par
 * tests/fixtures.js, dates calées sur aujourd'hui. Des pastilles numérotées
 * sont posées sur les éléments avant chaque capture -> docs/captures/campagnes-*.jpg
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const F = require('../tests/fixtures.js');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/captures');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.json': 'application/json' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '') || 'index.html';
      const file = path.resolve(ROOT, rel);
      if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

/* dates relatives à aujourd'hui */
const DAY = 864e5;
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const ago = (n) => new Date(Date.now() - n * DAY).toISOString();
const fr = (s) => s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4);

/* plan PEM de démonstration : offres déjà lancées + offres à venir */
function planPem() {
  const rows = F.PEM.map((r, i) => Object.assign({}, r, i % 3 === 2
    ? { from: iso(Date.now() + 4 * DAY), to: iso(Date.now() + 18 * DAY) }
    : { from: iso(Date.now() - 5 * DAY), to: iso(Date.now() + 9 * DAY) }));
  const col = (key, label, w, fmt) => ({ key, label, w, fmt });
  return F.drawPlan({ title: 'PLAN PROMO PEM', headerEveryPage: true, rows, cols: [
    col('cat', ['CATEGORIE'], 96), col('brand', ['MARQUE'], 58), Object.assign(col('ref', ['REFERENCES'], 118), { align: 'left' }),
    col('ean', ['EAN'], 74), col('price', ['PRIX', 'PROMO'], 58, (r) => F.euro(r.price)),
    col('dates', ['DATES'], 110, (r) => `${fr(r.from)} au ${fr(r.to)}`)] });
}

/* client Supabase simulé (même principe que tests/browser.js) */
const SB_STUB = `window.supabase = { createClient() {
  const DB = window.__DB; let session = DB.__auto ? { user: { id: 'u1' } } : null;
  const q = (t) => { let rows = (DB[t] || []).slice(); const o = {
    select: () => o, order: () => o, eq: (c, v) => { rows = rows.filter(r => r[c] === v); return o; },
    in: (c, vs) => { rows = rows.filter(r => vs.includes(r[c])); return o; },
    single: () => Promise.resolve({ data: rows[0] || null }), maybeSingle: () => Promise.resolve({ data: rows[0] || null }),
    upsert: (row) => { DB[t] = (DB[t] || []).filter(r => !(r.store_id === row.store_id && r.campagne === row.campagne)).concat([row]); return Promise.resolve({ error: null }); },
    then: (a, b) => Promise.resolve({ data: rows }).then(a, b) }; return o; };
  return {
    auth: { getSession: async () => ({ data: { session } }), getUser: async () => ({ data: { user: session && session.user } }),
      signInWithPassword: async () => { session = { user: { id: 'u1' } }; return { data: session, error: null }; },
      signOut: async () => { session = null; } },
    from: q, rpc: async () => ({ data: 'butdemo' }),
    storage: { from: (b) => ({
      download: async (p) => { const r = await fetch('/__fx/' + b + '/' + p); return r.ok ? { data: await r.blob() } : { error: { message: '404' } }; },
      list: async (d) => ({ data: (DB.__lists[d] || []).map(n => ({ name: n, id: n })) }), upload: async () => ({ error: null }) }) } };
} };`;

/* pastilles numérotées posées sur les éléments : [selecteur, n, coin] */
async function badges(page, list) {
  await page.evaluate((list) => {
    document.querySelectorAll('.__badge').forEach(b => b.remove());
    for (const [sel, n, pos] of list) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const b = document.createElement('div');
      b.className = '__badge';
      b.textContent = n;
      const x = pos === 'left' ? r.left - 14 : pos === 'in' ? r.right - 40 : r.right - 14;
      const y = pos === 'in' ? r.top + 10 : r.top - 14;
      b.style.cssText = `position:absolute;left:${x + scrollX}px;top:${y + scrollY}px;width:28px;height:28px;border-radius:50%;` +
        'background:#7c3aed;color:#fff;font:800 15px/28px Manrope,system-ui,sans-serif;text-align:center;z-index:99999;' +
        'box-shadow:0 0 0 3px #fff,0 4px 12px rgba(0,0,0,.45)';
      document.body.appendChild(b);
    }
  }, list);
}
async function capture(page, name, clipSel) {
  const box = clipSel ? await page.locator(clipSel).boundingBox() : null;
  const clip = box ? { x: Math.max(0, box.x - 24), y: Math.max(0, box.y), width: Math.min(1180, box.width + 48), height: box.height + 24 } : undefined;
  await page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 88, fullPage: true, clip });
  console.log('  ✓ ' + name);
}

(async () => {
  const { chromium } = require('playwright');
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();

  const pem = await planPem();
  const valo = await F.makeValo(F.PEM.map(p => p.ean).filter(e => e !== F.PEM[7].ean));
  const cet = new JSZip(); cet.file('cetelem.pdf', await F.makeAffiche([F.PEM[0], F.PEM[7], F.PEM[1]], { mode: 'code' }));
  const FX = { 'valorisations/butdemo/valorisation.pdf': valo, 'shared/plans/pem/plan.pdf': pem,
    'shared/plans/tv/tv.pdf': await F.VARIANTS['tv-habituel']().pdf,
    'shared/cetelem/01_media.zip': await cet.generateAsync({ type: 'nodebuffer' }),
    'shared/masks/manifest.json': Buffer.from('{"masks":[]}') };
  const DB = (valoAge, auto) => ({
    __auto: auto,
    profiles: [{ user_id: 'u1', role: 'vps_director', display_name: 'BUT Démo', username: 'vps-butdemo', store_id: 'butdemo' }],
    valorisations: [{ store_id: 'butdemo', file_path: 'butdemo/valorisation.pdf', file_name: 'valorisation.pdf', ean_count: 1842, updated_at: ago(valoAge) }],
    shared_docs: [{ id: 'plan-promo-pem', file_path: 'plans/pem/plan.pdf', file_name: 'plan.pdf', updated_at: ago(1.2) },
      { id: 'plan-promo-tv', file_path: 'plans/tv/tv.pdf', file_name: 'tv.pdf', updated_at: ago(2.3) },
      { id: 'affiches-cetelem', file_path: 'cetelem/', file_name: 'Média 894 · 1 fichier(s)', updated_at: ago(6) },
      { id: 'plan-premier-prix', file_path: 'plans/premier/', file_name: '2 fichier(s)', updated_at: ago(9) }],
    campagne_impressions: [{ store_id: 'butdemo', campagne: 'pem', printed_at: ago(3), published_at: ago(8), details: {} },
      { store_id: 'butdemo', campagne: 'premier', printed_at: ago(7), published_at: ago(9), details: {} }],
    operations: [], __lists: { cetelem: ['01_media.zip'] },
  });
  const open = async (db) => {
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.addInitScript((db) => { window.__DB = db; }, db);
    await p.route(/\/vendor\/supabase\.js$/, r => r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: SB_STUB }));
    await p.route(/\/__fx\//, r => { const k = decodeURIComponent(new URL(r.request().url()).pathname.replace(/^\/__fx\//, ''));
      return FX[k] ? r.fulfill({ body: FX[k] }) : r.fulfill({ status: 404, body: '' }); });
    await p.goto(base + 'campagnes/index.html', { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    return p;
  };

  /* 1. Connexion */
  let p = await open(DB(2, false));
  await p.waitForSelector('#ecranAuth:not(.hide)');
  await p.fill('#loginId', 'butlongwy');
  await p.fill('#loginPass', 'motdepasse');
  await p.locator('#loginPass').blur();
  await badges(p, [['#loginId', 1, 'right'], ['#loginPass', 2, 'right'], ['#loginBtn', 3, 'right'], ['[data-auth-tab="signup"]', 4, 'right']]);
  await capture(p, 'campagnes-connexion.jpg', '.auth_card');
  await p.context().close();

  /* 2. Tableau de bord : valorisation à jour + campagnes */
  p = await open(DB(2, true));
  await p.waitForSelector('#ecranBoard:not(.hide) .camp_card');
  await badges(p, [['#valoCard .alert_component', 1, 'right'], ['[data-camp="pem"]', 2, 'in'],
    ['[data-camp="tv"]', 3, 'in'], ['[data-camp="star"]', 4, 'in'], ['[data-camp="premier"]', 5, 'in']]);
  await capture(p, 'campagnes-accueil.jpg', '#ecranBoard');

  /* 3. Écran PEM : format, période, affiches */
  await p.click('[data-camp="pem"]');
  await p.waitForSelector('#ecranCamp:not(.hide)');
  await p.click('[data-fmt="a5"]');
  await p.click('[data-per="all"]');
  await p.click('#btnGen');
  await p.waitForSelector('#genResult .result_count', { timeout: 120000 });
  await p.evaluate(() => scrollTo(0, 0));
  await badges(p, [['#campIcon', 1, 'left'], ['#campNotice .alert_component', 2, 'right'], ['#fmtGrid', 3, 'right'],
    ['#perGrid', 4, 'right'], ['#btnGen', 5, 'right'], ['#genResult .result_actions', 6, 'right']]);
  await capture(p, 'campagnes-pem.jpg', '#ecranCamp');

  /* 3 bis. la période « du … au … » */
  await p.click('[data-per="range"]');
  await badges(p, [['#perRange', 1, 'right']]);
  await capture(p, 'campagnes-periode.jpg', '#perCard');

  /* 4. CETELEM : toute la campagne */
  await p.click('#btnAccueil');
  await p.waitForSelector('#ecranBoard:not(.hide)');
  await p.click('[data-camp="cetelem"]');
  await p.waitForSelector('#ecranCamp:not(.hide)');
  await p.click('[data-fmt="a4"]');
  await badges(p, [['#campTitre', 1, 'right'], ['#fullCard', 2, 'right']]);
  await capture(p, 'campagnes-cetelem.jpg', '#ecranCamp');
  await p.context().close();

  /* 5. Valorisation périmée : tout est verrouillé */
  p = await open(DB(26, true));
  await p.waitForSelector('#ecranBoard:not(.hide) .camp_card');
  await badges(p, [['#valoCard .alert_component', 1, 'right'], ['#valoDrop', 2, 'right'], ['[data-camp="pem"]', 3, 'in']]);
  await capture(p, 'campagnes-verrou.jpg', '#ecranBoard');
  await p.context().close();

  await browser.close();
  srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
