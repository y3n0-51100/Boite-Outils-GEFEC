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
    // ?remote : bibliothèque publiée par l'admin (bucket « literie ») servie par le serveur de test
    storage: { from: () => ({ download: async (p) => {
      if (!/remote/.test(location.search)) return { data: null, error: { message: 'absent' } };
      const r = await fetch('/__remote/' + p);
      return r.ok ? { data: await r.blob(), error: null } : { data: null, error: { message: 'absent' } };
    }, list: async () => ({ data: /remote/.test(location.search) ? [{ name: 'catalogue.json' }] : [] }) }) },
  };
} };`;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.pdf': 'application/pdf', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/vendor/supabase.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(MOCK); }
  if (u === '/__remote/build/catalogue.json') {
    const js = fs.readFileSync(path.join(ROOT, 'campagnes/literie/catalogue.js'), 'utf8');
    const cat = JSON.parse(js.slice(js.indexOf('=') + 1).trim().replace(/;$/, ''));
    cat.bibliotheque = 'build/bibliotheque-test.pdf';
    res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(cat));
  }
  if (u === '/__remote/build/bibliotheque-test.pdf') { res.writeHead(200); return res.end(fs.readFileSync(path.join(ROOT, 'campagnes/literie/bibliotheque.pdf'))); }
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
  // Simulation d’un ancien choix A5 enregistré sur ce poste.
  await p.addInitScript(() => { if (!localStorage.getItem('gefec-literie-v1')) localStorage.setItem('gefec-literie-v1', JSON.stringify({fmt:'a5',pap:'pre'})); });
  await p.goto(base + '/campagnes/');
  await p.waitForSelector('#campGrid [data-camp]');
  const ordre = await p.$$eval('#campGrid [data-camp]', b => b.map(x => x.dataset.camp));
  ok(!ordre.includes('literie'), 'Literie séparée des campagnes (' + ordre.join(', ') + ')');
  ok(await p.isVisible('#btnLiterie'), 'Literie accessible sans valorisation');
  ok(await p.evaluate(() => /^sb-.+-auth-token$/.test(window.__storageKey)), 'session partagée avec la Boîte à Outils (' + await p.evaluate(() => window.__storageKey) + ')');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'literie-0-accueil.png') });

  await p.click('#btnLiterie');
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

  ok(await p.locator('[data-lit-fmt]').count() === 0, 'aucun choix de format A4/A5');
  ok(await p.locator('[data-lit-pap="pre"]').evaluate(b=>b.classList.contains('is-active')), 'ancien papier pré-imprimé conservé malgré le choix A5 historique');
  for (const pap of ['pre', 'blanc']) {
    await p.click('[data-lit-pap="' + pap + '"]');
    await p.click('#litGen');
    await p.waitForSelector('#litResult .result_box', { timeout: 30000 });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#litResult a[download]')]);
    const buf = fs.readFileSync(await dl.path());
    const doc = await PDFDocument.load(buf);
    ok(doc.getPageCount() === 4 && doc.getPages().every(pg => Math.round(pg.getWidth()) === 1191 && Math.round(pg.getHeight()) === 842),
      'A3 paysage uniquement (' + pap + ') : ' + doc.getPageCount() + ' pages');
    ok(dl.suggestedFilename().startsWith('affiches-literie-a3') && (pap !== 'pre' || dl.suggestedFilename().includes('preimprime')), 'nom du PDF A3 correct (' + pap + ')');
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'literie-a3-' + pap + '.pdf'), buf);
  }
  await p.waitForSelector('#litPreview canvas');

  // prix magasin : EVO à 499 € avec 20 % de remise -> 399,20 € barré 499 €, masque promo
  await p.click('[data-lit-type="fdr"]');
  await p.fill('#litSearchM', 'evo'); await pause(300);
  await p.click('[data-lit-prix="m:evo"]');
  await p.waitForSelector('#litPrixDlg[open]');
  const dim0 = await p.textContent('#litPrixBody tbody tr td b');
  await p.fill('[data-px="prix"][data-i="0"]', '499');
  await p.fill('[data-px="rv"][data-i="0"]', '20');
  await p.selectOption('[data-px="rt"][data-i="0"]', 'pct');
  ok(/399,20/.test(await p.textContent('[data-px-res="0"]')), 'remise 20 % : 399,20 € calculé seul');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'literie-2-prix.png') });
  await p.click('#litPrixValider');
  const conf = (await p.textContent('#litPrixBody')).replace(/\s+/g, ' ');
  ok(/Vérifiez les nouveaux prix/.test(conf) && /399,20/.test(conf) && /-20 %/.test(conf), 'écran de confirmation (' + dim0 + ')');
  ok(await p.isVisible('#litPrixOk') && !(await p.isVisible('#litPrixValider')), 'bouton « Confirmer » seul proposé');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'literie-3-confirmation.png') });
  await p.click('#litPrixOk');
  await p.waitForSelector('#litPrixDlg:not([open])', { state: 'hidden' });
  ok(await p.evaluate(() => /prix magasin/.test(document.querySelector('#litListM').innerText)), 'badge « prix magasin » sur EVO');
  const rows = await p.$$eval('.lit_basket tbody tr', t => t.map(r => r.innerText.replace(/\s+/g, ' ')));
  const iEvo = rows.findIndex(r => /\bEVO\b/.test(r));
  const l0 = rows[iEvo] || '';
  ok(/n°2 Promo/.test(l0) && /399,20/.test(l0), 'ligne EVO : masque promo et 399,20 € (' + l0.slice(0, 90) + '…)');
  await p.click('#litGen');
  await p.waitForSelector('#litResult .result_box', { timeout: 30000 });
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('#litResult a[download]')]);
  const doc2 = await PDFDocument.load(fs.readFileSync(await dl2.path()));
  const PL = require('pdf-lib');
  const page0 = doc2.getPage(iEvo).node;
  const flux = [].concat(page0.Contents() instanceof PL.PDFArray ? page0.Contents().asArray().map(r => doc2.context.lookup(r)) : [page0.Contents()]);
  const txt = flux.map(f => Buffer.from(f instanceof PL.PDFRawStream ? PL.decodePDFRawStream(f).decode() : f.getContents()).toString('latin1')).join('\n');
  ok(/\(399\) Tj/.test(txt) && /\(20\) Tj/.test(txt) && /\(499\) Tj/.test(txt) && /\(-20\) Tj/.test(txt), 'PDF : 399,20 € / barré 499 € / -20 % redessinés');
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'literie-prix.pdf'), fs.readFileSync(await dl2.path()));
  // retour aux prix de la centrale
  await p.click('[data-lit-prix="m:evo"]');
  await p.click('#litPrixReset');
  await p.click('#litPrixOk');
  ok(await p.evaluate(() => !localStorage.getItem('gefec-literie-prix-v1').includes('evo')), 'prix de la centrale rétablis');
  if (SHOTS) {
    await p.click('[data-lit-type="fdr"]');
    await p.screenshot({ path: path.join(SHOTS, 'literie-1-outil.png'), fullPage: true });
  }
  // compte magasin connecté : l'accueil du site renvoie directement vers Campagnes
  ok(await p.evaluate(() => localStorage.getItem('gefec-accueil') === 'campagnes'), 'magasin : Campagnes mémorisé comme page d\'accueil');
  const h = await ctx.newPage();
  await h.addInitScript(() => { localStorage.setItem('sb-test-auth-token', '{}'); });
  await h.goto(base + '/index.html');
  await h.waitForURL(/\/campagnes\/$/, { timeout: 10000 }).catch(() => {});
  ok(/\/campagnes\/$/.test(h.url()), 'accueil du site → Campagnes (' + h.url().replace(base, '') + ')');
  await h.close();

  // bibliothèque publiée par l'admin dans Supabase : prioritaire sur la copie du site
  const r2 = await ctx.newPage();
  r2.on('pageerror', e => errs.push(e.message));
  await r2.goto(base + '/campagnes/?remote#literie');
  await r2.waitForSelector('#ecranLiterie:not(.hide)');
  await r2.waitForFunction(() => window.LITERIE_CATALOGUE && window.LITERIE_CATALOGUE.bibliotheque);
  ok(await r2.evaluate(() => window.LITERIE_CATALOGUE.bibliotheque === 'build/bibliotheque-test.pdf'), 'catalogue lu dans le bucket Supabase « literie »');
  await r2.click('[data-lit-type="ens"]');
  await r2.fill('#litSearchE', 'orsay'); await pause(300);
  await r2.click('[data-lit-v="promo"]');
  await r2.click('#litGen');
  await r2.waitForSelector('#litResult .result_box', { timeout: 30000 });
  const [remoteDL] = await Promise.all([r2.waitForEvent('download'), r2.click('#litResult a[download]')]);
  const remoteDoc = await PDFDocument.load(fs.readFileSync(await remoteDL.path()));
  ok(remoteDoc.getPages().every(pg => Math.round(pg.getWidth()) === 1191 && Math.round(pg.getHeight()) === 842), 'affiches A3 générées depuis la bibliothèque du bucket');

  ok(!errs.length, 'aucune erreur JavaScript' + (errs.length ? ' : ' + errs.join(' | ') : ''));

  await browser.close(); server.close();
  console.log(fails ? '\n' + fails + ' échec(s)' : '\nTout est bon.');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
