/* Test navigateur de la console admin « Masques Literie ».
   Supabase Storage est simulé en mémoire ; les zip sont fabriqués ici
   (formulaire minimal au format des affiches de la centrale), ou lus dans
   LITERIE_ZIPS=dossier (vrais zip de la centrale).
   node tests/admin-literie.js */
const http = require('http');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.pdf': 'application/pdf', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };

// affiche fictive : formulaire A3 paysage avec les champs de la centrale
async function affiche(nomM, nomS, prixM, prixS, promo) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([1190.55, 841.89]);
  const form = doc.getForm();
  const champ = (n, v, x, y, w, h) => { const f = form.createTextField(n); f.setText(v); f.addToPage(page, { x, y, width: w, height: h, borderWidth: 0 }); };
  champ('NOM MATELAS', `Matelas ${nomM} - Couchage 140x190x20 cm`, 420, 784, 600, 27);
  champ('DIMENSION MATELAS CASE 1', '140 x 190 cm', 334, 602, 150, 22);
  champ('PRIX MATELAS CASE 1', String(prixM), 463, 496, 214, 72);
  champ('CENTS MATELAS CASE 1', '99', 678, 496, 54, 34);
  champ('NOM SOMMIER', `Sommier ${nomS} - Couchage 140x190x15 cm`, 420, 376, 600, 27);
  champ('DIMENSION SOMMIER CASE 1', '140 x 190 cm', 333, 196, 150, 22);
  champ('PRIX SOMMIER CASE 1', String(prixS), 463, 88, 214, 72);
  champ('CENTS SOMMIER CASE 1', '99', 678, 88, 54, 34);
  if (promo) {
    champ('PRIX BARRE MATELAS CASE 1', String(promo), 620, 597, 87, 30);
    champ('CHIFFRE POURCENTAGE MATELAS CASE 1', '-30', 335, 490, 42, 28);
  }
  return doc.save();
}
async function masque(n) {
  const doc = await PDFDocument.create();
  doc.addPage([1190.55, 841.89]).drawText('Masque n°' + n, { x: 40, y: 40, size: 20 });
  return doc.save();
}

(async () => {
  const dir = path.join(require('os').tmpdir(), 'gefec-literie-' + process.pid);
  fs.mkdirSync(dir, { recursive: true });
  let zips;
  if (process.env.LITERIE_ZIPS) zips = fs.readdirSync(process.env.LITERIE_ZIPS).filter(f => /\.zip$/i.test(f)).map(f => path.join(process.env.LITERIE_ZIPS, f));
  else {
    const z1 = new JSZip();
    z1.file('masques/MASQUE_N1_LITERIE FDR GAMME et SPOT.pdf', await masque(1));
    z1.file('masques/MASQUE_N2_LITERIE PROMO.pdf', await masque(2));
    z1.file('__MACOSX/._MASQUE_N1.pdf', 'x');
    const z2 = new JSZip();
    z2.file('FDR/TESTMARQUE_FDR_ALPHA.pdf', await affiche('ALPHA', 'BETA', 499, 199, false));
    z2.file('PROMO/TESTMARQUE_PROMO_ALPHA.pdf', await affiche('ALPHA', 'BETA', 399, 199, 499));
    z2.file('divers/notice.pdf', await masque(0));
    zips = [['Masques literie.zip', z1], ['Literie FDR + promo.zip', z2]].map(([n, z]) => n);
    fs.writeFileSync(path.join(dir, 'Masques literie.zip'), await z1.generateAsync({ type: 'nodebuffer' }));
    fs.writeFileSync(path.join(dir, 'Literie FDR + promo.zip'), await z2.generateAsync({ type: 'nodebuffer' }));
    zips = zips.map(n => path.join(dir, n));
  }

  const STUB = `(function(){
    const store = window.__store = new Map();
    const blob = (v) => v instanceof Blob ? v : new Blob([v]);
    const bucket = (b) => ({
      // limite Supabase : 50 Mo par fichier
      async upload(p, data, o) { const v = blob(data); if (v.size > 50 * 1048576) return { data: null, error: { message: 'The object exceeded the maximum allowed size' } }; store.set(b + '/' + p, v); return { data: { path: p }, error: null }; },
      async download(p) { const v = store.get(b + '/' + p); return v ? { data: v, error: null } : { data: null, error: { message: 'Object not found' } }; },
      async list(d) { const pre = b + '/' + d + '/'; return { data: [...store.keys()].filter(k => k.startsWith(pre)).map(k => ({ name: k.slice(pre.length) })), error: null }; },
      async remove(ps) { ps.forEach(p => store.delete(b + '/' + p)); return { data: [], error: null }; },
    });
    const q = (data) => { const o = { select: () => o, eq: () => o, in: () => o, order: () => o, limit: () => Promise.resolve({ data }),
      maybeSingle: () => Promise.resolve({ data: null }), then: (a, b) => Promise.resolve({ data }).then(a, b) }; return o; };
    window.__toasts = [];
    window.GefecAdmin = { get sb() { return { from: () => q([]), storage: { from: bucket } }; }, current: { role: 'admin' }, myValo: null,
      files: () => [], fetchMeta: async () => null, ensureLoaded: async () => {}, exportFrame: async () => document.createElement('iframe'),
      publish: async () => {}, saveCorrections: async () => {}, saveCorrection() {}, pendingCorrections: () => ({}), pendingCount: () => 0,
      commitCorrections: async () => true, dropCorrections() {}, unpublish: async () => true, openSection() {}, openStores() {},
      toast: (m, e) => window.__toasts.push([m, !!e]) };
    const g = document.getElementById('authGate'); if (g) g.remove();
    window.applyUserMode({ role: 'admin' });
    document.dispatchEvent(new CustomEvent('gefec:admin-ready'));
  })();`;

  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = path.join(ROOT, u); if (u.endsWith('/')) f = path.join(f, 'index.html');
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(b); });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.route(/\/app-[a-z]+\.js$/, r => r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: /config\.js$/.test(r.request().url()) ? '' : STUB }));

  console.log('Console admin — Masques Literie');
  await p.goto(base + 'index.html', { waitUntil: 'load' });
  await p.waitForSelector('[data-nav="literie"]');
  await p.click('[data-nav="literie"]');
  await p.waitForFunction(() => /Aucun zip en ligne/.test(document.getElementById('litEnLigne').textContent));
  ok(true, 'écran ouvert : aucun zip en ligne (copie du site utilisée)');

  await p.setInputFiles('#litInput', zips);
  await p.waitForFunction(n => !/Analyse…/.test(document.getElementById('litAttente').textContent) && document.querySelectorAll('#litAttente .plan_card').length === n, zips.length, { timeout: 300000 });
  const an = (await p.textContent('#litAttente')).replace(/\s+/g, ' ');
  if (!process.env.LITERIE_ZIPS) {
    ok(/2 Masques/.test(an), 'analyse : 2 masques reconnus');
    ok(/1 Fond de rayon/.test(an) && /1 Promo/.test(an) && /1 Ignorés/.test(an), 'analyse : 1 FDR, 1 promo, 1 ignoré');
    ok(/Matelas ALPHA · Sommier BETA/.test(an), 'analyse : produits lus (Matelas ALPHA · Sommier BETA)');
    ok(/prix barré/.test(an), 'analyse : prix barré repéré sur la promo');
  } else console.log('    ' + an.slice(0, 300));

  // barre d'avancement : on note tout ce qu'elle affiche pendant l'envoi
  await p.evaluate(() => {
    window.__prog = [];
    const note = () => { const b = document.getElementById('litProg'); if (b && !b.hidden) window.__prog.push(document.getElementById('litEtape').textContent + ' | ' + document.getElementById('litPct').textContent); };
    new MutationObserver(note).observe(document.getElementById('litProg'), { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await p.click('[data-lit-publier]');
  await p.waitForFunction(() => /Bibliothèque publiée/.test(document.getElementById('litEnLigne').textContent), null, { timeout: 300000 });
  const st = await p.evaluate(async () => {
    const k = [...window.__store.keys()];
    const cat = JSON.parse(await window.__store.get('literie/build/catalogue.json').text());
    const man = JSON.parse(await window.__store.get('literie/build/manifest.json').text());
    return { k, cat: { m: cat.matelas.map(x => x.nom), s: cat.sommiers.map(x => x.nom), masques: Object.keys(cat.masques), bib: cat.bibliotheque }, sources: man.sources.map(s => s.nom) };
  });
  const dossiers = ks => new Set(ks.filter(k => k.startsWith('literie/sources/')).map(k => k.split('/')[2])).size;
  ok(dossiers(st.k) === zips.length && st.k.every(k => !/^literie\/sources\/.*\.zip$/i.test(k)), 'PDF envoyés un par un, un dossier par zip (' + st.k.filter(k => k.startsWith('literie/sources/')).length + ' PDF)');
  ok(st.k.includes('literie/' + st.cat.bib), 'bibliothèque PDF publiée (' + st.cat.bib + ')');
  if (!process.env.LITERIE_ZIPS) {
    ok(st.cat.m.join() === 'ALPHA' && st.cat.s.join() === 'BETA' && st.cat.masques.sort().join() === 'N1,N2', 'catalogue : ALPHA / BETA / masques N1, N2 (' + JSON.stringify(st.cat) + ')');
  } else console.log('    ' + st.cat.m.length + ' matelas, ' + st.cat.s.length + ' sommiers, masques ' + st.cat.masques.join(','));
  const prog = await p.evaluate(() => window.__prog);
  ok(prog.some(t => /^Envoi de .*PDF.*\| \d+ %$/.test(t)) && prog.some(t => /\| 100 %$/.test(t)), 'barre d\'avancement de l\'envoi affichée jusqu\'à 100 % (' + prog.filter(t => /^Envoi/.test(t)).length + ' étapes)');
  ok(await p.isHidden('#litProg'), 'barre masquée une fois publié');
  const enLigne = (await p.textContent('#litEnLigne')).replace(/\s+/g, ' ');
  ok(st.sources.length === zips.length && zips.every(z => enLigne.includes(path.basename(z))), 'zip listés « En ligne » avec leur analyse');

  // suppression d'un zip : reconstruction sans lui
  await p.click('[data-lit-suppr]');
  await p.waitForFunction(n => document.querySelectorAll('[data-lit-suppr]').length === n - 1 && !document.querySelector('[data-lit-suppr][disabled]'), zips.length, { timeout: 300000 });
  const k2 = await p.evaluate(() => [...window.__store.keys()]);
  ok(dossiers(k2) === zips.length - 1, 'PDF du zip supprimés du bucket');
  ok(k2.filter(k => /bibliotheque-.*\.pdf$/.test(k)).length <= 1, 'une seule bibliothèque gardée');
  ok(!errs.length, 'aucune erreur JavaScript' + (errs.length ? ' : ' + errs.join(' | ') : ''));
  const toasts = await p.evaluate(() => window.__toasts);
  ok(!toasts.some(t => t[1]), 'aucun message d\'échec' + (toasts.some(t => t[1]) ? ' : ' + toasts.filter(t => t[1]).map(t => t[0]).join(' | ') : ''));

  await browser.close(); srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? '\n' + fails + ' échec(s)' : '\nTout est bon.');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
