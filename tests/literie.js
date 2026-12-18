/* Test navigateur de l'onglet « Literie » du site Campagnes.
   Supabase est remplacé par un faux client minimal (session magasin).
   node tests/literie.js            (Playwright + Chromium requis)
   LITERIE_SHOTS=dossier node tests/literie.js   : captures d'écran */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { PDFDocument } = require('pdf-lib');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.LITERIE_SHOTS || '';
let fails = 0;
const pause = ms => new Promise(r => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

const MOCK = `
window.supabase = { createClient(url, key, opts) {
  window.__storageKey = opts && opts.auth && opts.auth.storageKey;
  const user = { id: 'u1', email: 'test@gefec.local' };
  const rows = { profiles: [{ user_id: 'u1', role: 'store', display_name: 'BUT Test', username: 'test', store_id: 'test' }],
    valorisations: [], shared_docs: [], campagne_impressions: [], operations: [] };
  const q = t => { const c = { select: () => c, eq: () => c, in: () => c, order: () => c, upsert: async () => ({ error: null }),
    single: async () => ({ data: (rows[t] || [])[0] || null, error: null }), maybeSingle: async () => ({ data: (rows[t] || [])[0] || null, error: null }),
    then: (r) => Promise.resolve({ data: rows[t] || [], error: null }).then(r) }; return c; };
  return {
    auth: { getSession: async () => ({ data: { session: { user } } }), getUser: async () => ({ data: { user } }),
      signOut: async () => ({}), signInWithPassword: async () => ({ error: { message: 'non' } }) },
    from: q, rpc: async () => ({ data: 'test' }),
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: 'absent' } }), list: async () => ({ data: [] }) }) },
  };
} };`;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.pdf': 'application/pdf', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/vendor/supabase.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(MOCK); }
  let f = path.join(ROOT, u);
  if (u.endsWith('/')) f = path.join(f, 'index.html');
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(b);
  });
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1320, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });

  console.log('Site Campagnes — onglet Literie');
  await p.goto(base + '/campagnes/');
  await p.waitForSelector('#campGrid [data-camp]');
  const ordre = await p.$$eval('#campGrid [data-camp]', b => b.map(x => x.dataset.camp));
  ok(ordre[2] === 'literie', 'Literie en 3e position (' + ordre.join(', ') + ')');
  ok(await p.evaluate(() => !document.querySelector('[data-camp="literie"]').disabled), 'Literie accessible sans valorisation');
  ok(await p.evaluate(() => /^sb-.+-auth-token$/.test(window.__storageKey)), 'session partagée avec la Boîte à Outils (' + await p.evaluate(() => window.__storageKey) + ')');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'literie-0-accueil.png') });

  await p.click('[data-camp="literie"]');
  await p.waitForSelector('#ecranLiterie:not(.hide)');
  await p.click('[data-lit-type="fdr"]');
  // 2 matelas × 1 sommier croisés (marques différentes)
  await p.fill('#litSearchM', 'evo'); await pause(300);
  await p.check('[data-lit-m="evo"]');
  await p.fill('#litSearchM', 'integral 3'); await pause(300);
  await p.check('[data-lit-m="integral-3"]');
  await p.fill('#litSearchS', 'royal'); await pause(300);
  const royal = await p.$eval('#litListS input:not([disabled])', i => i.dataset.litS);
  await p.check('[data-lit-s="' + royal + '"]');
  ok(/2 affiches/.test(await p.textContent('#litAssocier')), 'bouton : 2 associations');
  await p.click('#litAssocier');
  // promo : MIRA (promo) + FERME 2 BLANC (pas en promo), masque déstockage
  await p.click('[data-lit-type="promo"]');
  await p.click('[data-lit-var="destockage"]');
  await p.fill('#litSearchM', 'mira'); await pause(300); await p.check('[data-lit-m="mira"]');
  await p.fill('#litSearchS', 'ferme 2 blanc'); await pause(300); await p.check('#litListS input:not([disabled])');
  await p.click('#litAssocier');
  // ensemble
  await p.click('[data-lit-type="ens"]');
  await p.fill('#litSearchE', 'orsay'); await pause(300);
  await p.click('[data-lit-v="promo"]');
  const lignes = await p.$$eval('.lit_basket tbody tr', t => t.map(r => r.innerText.replace(/\s+/g, ' ')));
  ok(lignes.length === 4, '4 affiches dans la liste');
  ok(/n°1 Fond de rayon/.test(lignes[0]) && /n°2 Déstockage/.test(lignes[2]) && /n°4 Promo 3 colonnes/.test(lignes[3]), 'masques choisis seuls (FDR / déstockage / 3 colonnes)');

  for (const fmt of ['a3', 'a4', 'a5']) {
    await p.click('[data-lit-fmt="' + fmt + '"]');
    await p.click('[data-lit-pap="blanc"]');
    await p.click('#litGen');
    await p.waitForSelector('#litResult .result_box', { timeout: 30000 });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#litResult a[download]')]);
    const buf = fs.readFileSync(await dl.path());
    const doc = await PDFDocument.load(buf);
    const pg = doc.getPage(0);
    const attendu = { a3: [4, 1191, 842], a4: [4, 842, 595], a5: [2, 595, 842] }[fmt];
    ok(doc.getPageCount() === attendu[0] && Math.round(pg.getWidth()) === attendu[1] && Math.round(pg.getHeight()) === attendu[2],
      fmt.toUpperCase() + ' : ' + doc.getPageCount() + ' page(s) ' + Math.round(pg.getWidth()) + '×' + Math.round(pg.getHeight()));
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'literie-' + fmt + '.pdf'), buf);
  }
  await p.waitForSelector('#litPreview canvas');
  if (SHOTS) {
    await p.click('[data-lit-type="fdr"]');
    await p.screenshot({ path: path.join(SHOTS, 'literie-1-outil.png'), fullPage: true });
  }
  ok(!errs.length, 'aucune erreur JavaScript' + (errs.length ? ' : ' + errs.join(' | ') : ''));

  await browser.close(); server.close();
  console.log(fails ? '\n' + fails + ' échec(s)' : '\nTout est bon.');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
