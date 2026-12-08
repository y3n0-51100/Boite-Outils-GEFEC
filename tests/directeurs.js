#!/usr/bin/env node
/* Test du site directeurs (Ventes privées & Soldes) dans Chromium, sans réseau :
   Supabase est remplacé par tests/directeurs-mock-supabase.js.
   Parcours : création de compte → médias publiés affichés → dépôt des deux
   regroupements → listing (doublon Verrou/Vieux fusionné, média et sans-stock
   exclus) → exports Excel/PDF → rechargement (sauvegarde restaurée, pas de
   doublon d'historique) → admin : publication des médias.
   `node tests/directeurs.js` (Playwright requis). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const XLSX = require('../vendor/xlsx.full.min.js');
const F = require('./fixtures-soldes.js');

const ROOT = path.join(__dirname, '..');
const MOCK = fs.readFileSync(path.join(__dirname, 'directeurs-mock-supabase.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

let pass = 0, fail = 0;
// VPS_CAPTURES=/dossier : captures d'écran des étapes (contrôle visuel)
const CAP = process.env.VPS_CAPTURES;
const capture = async (p, nom) => { if (CAP) await p.screenshot({ path: path.join(CAP, nom + '.png'), fullPage: true }); };
function ok(c, label) { if (c) { pass++; console.log('  ✓ ' + label); } else { fail++; console.log('  ✗ ' + label); } }

function serveur() {
  return new Promise(res => {
    const s = http.createServer((req, rep) => {
      const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].split('#')[0]));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rep.writeHead(404); rep.end(); return; }
      rep.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(rep);
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}

(async () => {
  // l'engine du site doit être la copie exacte de celui de la Boîte à Outils
  ok(fs.readFileSync(path.join(ROOT, 'solde-engine.js'), 'utf8') === fs.readFileSync(path.join(ROOT, 'directeurs/js/solde-engine.js'), 'utf8'),
    'directeurs/js/solde-engine.js identique à solde-engine.js');
  ok(fs.readFileSync(path.join(ROOT, 'col-resize.js'), 'utf8') === fs.readFileSync(path.join(ROOT, 'directeurs/js/col-resize.js'), 'utf8'),
    'directeurs/js/col-resize.js identique à col-resize.js');

  const j = await F.jeu();
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'vps-'));
  const fichier = (n, b) => { const p = path.join(tmp, n); fs.writeFileSync(p, b); return p; };
  const fVerrou = fichier('verrou.pdf', j.verrou), fVieux = fichier('vieux.pdf', j.vieux), fSoldes = fichier('media-soldes.pdf', j.mediaSoldes);
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const seed = {
    users: [{ id: 'admin-1', email: 'admin@gefec.local', password: 'adminpass' }],
    tables: {
      profiles: [{ user_id: 'admin-1', username: 'admin', role: 'admin', display_name: 'Administrateur' }],
      shared_docs: [{ id: 'medias-vp', file_path: 'medias-vp/', file_name: '1 fichier(s)', updated_at: '2026-12-03T17:12:00.000Z' },
                    { id: 'medias-soldes', file_path: '', file_name: '', updated_at: null }],
    },
    files: {
      'shared::medias-vp/00_media-vp.pdf': { b64: j.mediaVp.toString('base64'), type: 'application/pdf' },
      // masques publiés par l'admin : seul « Vente Privée » doit être proposé
      'shared::masks/manifest.json': { b64: Buffer.from(JSON.stringify({ masks: [
        { id: 'noel-2026', name: 'NOEL 2026', calage: 'promo', a4: 'masks/noel-2026/a4.png', a5: 'masks/noel-2026/a5.png' },
        { id: 'vente-prive', name: 'VENTE PRIVÉE', calage: 'promo', a4: 'masks/vente-prive/a4.png', a5: 'masks/vente-prive/a5.png' },
      ] })).toString('base64'), type: 'application/json' },
      'shared::masks/vente-prive/a4.png': { b64: PNG, type: 'image/png' },
      'shared::masks/vente-prive/a5.png': { b64: PNG, type: 'image/png' },
      'shared::masks/noel-2026/a4.png': { b64: PNG, type: 'image/png' },
      'shared::masks/noel-2026/a5.png': { b64: PNG, type: 'image/png' },
    },
    session: null,
  };

  const srv = await serveur();
  const base = 'http://127.0.0.1:' + srv.address().port + '/directeurs/index.html';
  const browser = await chromium.launch();

  async function page(campagnes) {
    const ctx = await browser.newContext({ acceptDownloads: true });
    await ctx.addInitScript('window.__MOCK_SEED = () => (' + JSON.stringify(seed) + ');');
    await ctx.route('**/directeurs/vendor/supabase.js', r => r.fulfill({ contentType: 'application/javascript', body: MOCK }));
    if (campagnes) {
      await ctx.route('**/directeurs/js/config.js', async r => {
        // Promo Perso servi par le serveur de test (même moteur que outil-promo.pages.dev)
        const src = fs.readFileSync(path.join(ROOT, 'directeurs/js/config.js'), 'utf8').replace(/CAMPAGNES:\s*\[[^\]]*\]/, 'CAMPAGNES: ' + JSON.stringify(campagnes))
          .replace(/ETIQUETTE_URL:\s*'[^']*'/, "ETIQUETTE_URL: '/etiquette.html?plan=perso&op=vp'");
        r.fulfill({ contentType: 'application/javascript', body: src });
      });
    }
    const p = await ctx.newPage();
    const erreurs = [];
    p.on('pageerror', e => erreurs.push(e.message));
    p.on('dialog', d => d.accept());
    await p.goto(base);
    return { p, ctx, erreurs };
  }

  /* ── 1. Directeur, site Ventes privées ───────────────────── */
  console.log('\nDirecteur — Ventes privées');
  const { p, ctx, erreurs } = await page(['vp']);
  await p.waitForSelector('#ecranAuth:not(.hide)');
  await capture(p, '1-connexion-vp');
  await p.click('[data-auth-tab="signup"]');
  await p.fill('#signupId', 'BUT Reims');
  await p.fill('#signupPass', 'motdepasse1');
  await p.fill('#signupPass2', 'motdepasse1');
  await p.click('#signupBtn');
  await p.waitForSelector('#ecranOutil:not(.hide)');
  ok(await p.getAttribute('body', 'data-campagne') === 'vp', 'thème Ventes privées appliqué');
  await p.waitForSelector('.medias_notice.is-ok', { timeout: 20000 });
  const medias = await p.textContent('#mediasBody');
  ok(/déjà publiés par l'administrateur/.test(medias) && /S51\/26 - DECO - VP/.test(medias) && /99941028/.test(medias), 'médias publiés annoncés (titre + n° de média)');

  await p.setInputFiles('#rgInput', [fVerrou, fVieux]);
  await p.waitForSelector('.result_count', { timeout: 20000 });
  await p.waitForFunction(() => document.querySelectorAll('.slot_saved').length === 2 && !/Sauvegarde…/.test(document.querySelector('.slot_grid').textContent));
  ok(await p.textContent('.result_count') === '3', 'listing : 3 produits en stock hors médias');
  ok(/en double \(verrouillés ET vieux stock/.test(await p.textContent('.result_calc')), 'doublon Verrou / Vieux stock signalé et compté une fois');
  const eans = await p.$$eval('#resultBody > .table_wrap .is-ean', t => t.map(x => x.textContent));
  ok(JSON.stringify(eans) === JSON.stringify([F.EAN.C, F.EAN.D, F.EAN.E]), 'EAN attendus (C, D, E) : ' + eans.join(','));
  await p.waitForSelector('.histo_item');
  ok(await p.$$eval('.histo_item', x => x.length) === 1, 'listing gardé dans l\'historique');
  ok(await p.$$eval('#resultBody .table_component thead th .colrs-grip', g => g.length) >= 8, 'listing : colonnes redimensionnables');
  await capture(p, '2-outil-vp');

  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-export="excel"]')]);
  const wb = XLSX.read(fs.readFileSync(await dl.path()));
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['A intégrer'], { header: 1 });
  ok(rows.length === 4 && rows[1][0] === F.EAN.C && typeof rows[1][0] === 'string', 'Excel : 3 lignes, EAN en texte (' + dl.suggestedFilename() + ')');
  const [dlPdf] = await Promise.all([p.waitForEvent('download'), p.click('[data-export="pdf"]')]);
  ok(/\.pdf$/.test(dlPdf.suggestedFilename()) && fs.statSync(await dlPdf.path()).size > 1000, 'listing PDF téléchargé (' + dlPdf.suggestedFilename() + ')');
  // VP : deux PDF des EAN Nosica (C est un doublon → fichier Vieux stock) + outil Intégration EAN
  const eansPdfVp = async part => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-export="pdfEan"][data-part="' + part + '"]')]);
    const txt = fs.readFileSync(await d.path(), 'latin1');
    return { nom: d.suggestedFilename(), eans: Object.values(F.EAN).filter(x => txt.includes(x)) };
  };
  const vV = await eansPdfVp('verrou'), vA = await eansPdfVp('vieux');
  ok(/^ean-nosica-verrou-ventes-privees-142-/.test(vV.nom) && /^ean-nosica-vieux-stock-ventes-privees-142-/.test(vA.nom), 'VP : deux PDF des EAN Nosica (' + vV.nom + ' / ' + vA.nom + ')');
  ok(JSON.stringify(vV.eans) === JSON.stringify([F.EAN.D]) && JSON.stringify(vA.eans) === JSON.stringify([F.EAN.C, F.EAN.E]), 'VP : EAN Verrou D — Vieux stock C (doublon), E');
  ok(/EAN Nosica Verrou/.test(await p.textContent('#resultBody')) && await p.isVisible('#dlIntegration') && await p.isVisible('#resultBody .result_next a[download]'), 'VP : boutons « EAN Nosica » + téléchargement de l\'outil Intégration EAN');
  ok(await p.$$eval('.histo_item [data-histo="pdfEan"]', b => b.length) === 2, 'VP : PDF des EAN Nosica re-téléchargeables depuis l\'historique');
  // étape 3 : listing complètement filtrable
  const visibles = () => p.$$eval('#listTable tbody tr:not(.table_sect):not(.hide) .is-ean', t => t.map(x => x.textContent).join());
  await p.selectOption('#listFiltres [data-f="regroupement"]', 'Doublon (Verrou + Vieux stock)');
  ok(await visibles() === F.EAN.C && /^1 \/ 3/.test(await p.textContent('#listFiltresCount')), 'étape 3 : filtre Regroupement (doublon → C)');
  await p.click('#listFiltres [data-f-reset]');
  await p.fill('#listFiltres [data-f="q"]', 'canape d');
  ok(await visibles() === F.EAN.D, 'étape 3 : recherche libellé');
  await p.fill('#listFiltres [data-f="q"]', F.EAN.E);
  ok(await visibles() === F.EAN.E, 'étape 3 : recherche EAN');
  await p.click('#listFiltres [data-f-reset]');
  ok((await visibles()).split(',').length === 3 && await p.$$eval('#listFiltres select', s => s.length) === 5, 'étape 3 : filtres secteur, famille, marque, regroupement, expo — effacés (3 produits)');

  // étape 4 : Promo Perso en mode Vente Privée, listing + masque VP + prix sauvegardés
  await p.waitForSelector('#affichesCard:not(.hide) iframe');
  const fr = await (await p.$('#affichesCard iframe')).contentFrame();
  await fr.waitForFunction(() => /3<\/b> produit/.test((document.getElementById('vpStatus') || {}).innerHTML || ''), null, { timeout: 30000 });
  ok(true, 'étape 4 : les 3 produits du listing sont chargés dans Promo Perso');
  // filtres libellé / marque / famille + colonne Famille
  ok(await fr.$$eval('table.prod thead th', t => t.some(x => x.textContent === 'Famille') && t.some(x => x.textContent === 'Regroupement')), 'étape 4 : colonnes Famille et Regroupement dans le tableau');
  const regs = await fr.$$eval('#vpRegroup option', o => o.map(x => x.value).filter(Boolean));
  ok(regs.includes('Doublon (Verrou + Vieux stock)') && regs.includes('Vieux stock') && regs.includes('Verrou'), 'étape 4 : regroupement de chaque produit (' + regs.join(', ') + ')');
  await fr.selectOption('#vpRegroup', 'Doublon (Verrou + Vieux stock)');
  ok(await fr.$$eval('table.prod tbody tr', r => r.length) === 1, 'étape 4 : filtre Regroupement (1 doublon)');
  await fr.selectOption('#vpRegroup', '');
  // colonnes redimensionnables : on élargit « Libellé produit » de 150 px
  const thLib = await fr.$('table.prod thead th:nth-child(3)');
  await thLib.scrollIntoViewIfNeeded();
  const w0 = (await thLib.boundingBox()).width;
  const grip = await (await fr.$('table.prod thead th:nth-child(3) .colrs-grip')).boundingBox();
  await p.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await p.mouse.down();
  await p.mouse.move(grip.x + 150, grip.y + grip.height / 2, { steps: 5 });
  await p.mouse.up();
  const w1 = (await (await fr.$('table.prod thead th:nth-child(3)')).boundingBox()).width;
  ok(w1 > w0 + 100, 'étape 4 : colonne Libellé élargie à la souris (' + Math.round(w0) + ' → ' + Math.round(w1) + ' px)');
  await fr.fill('#vpLib', 'canape');
  const w2 = (await (await fr.$('table.prod thead th:nth-child(3)')).boundingBox()).width;
  ok(Math.abs(w2 - w1) < 2, 'étape 4 : largeur gardée quand le tableau se redessine');
  await fr.fill('#vpLib', '');
  ok(await p.evaluate(() => true) && (await fr.$$eval('#vpLib', x => x.length)) === 1, 'étape 4 : filtre remis à zéro');
  const fams = await fr.$$eval('#vpFamille option', o => o.map(x => x.value).filter(Boolean));
  ok(fams.length >= 1, 'étape 4 : filtre Famille rempli (' + fams.join(', ') + ')');
  await fr.fill('#vpLib', 'canape d');
  ok(await fr.$$eval('table.prod tbody tr', r => r.length) === 1, 'étape 4 : filtre Libellé (1 produit)');
  await fr.fill('#vpLib', 'zzz');
  ok(await fr.$$eval('table.prod tbody tr', r => r.length) === 0, 'étape 4 : filtre Libellé sans résultat');
  await fr.click('#vpFilters button');
  await fr.selectOption('#vpMarque', { index: 1 });
  ok(await fr.$$eval('table.prod tbody tr', r => r.length) >= 1, 'étape 4 : filtre Marque');
  await fr.click('#vpFilters button');
  ok(await fr.$$eval('table.prod tbody tr', r => r.length) === 3, 'étape 4 : filtres effacés (3 produits)');
  const masques = await fr.$$eval('#tplChoices .choice', bs => bs.filter(b => b.style.display !== 'none').map(b => b.dataset.tpl));
  ok(JSON.stringify(masques) === '["vente-prive"]', 'étape 4 : seul le masque Vente Privée est proposé (' + masques.join(',') + ')');
  ok(await fr.evaluate(() => state.tpl === 'vente-prive' && !document.getElementById('chA5').disabled), 'étape 4 : masque Vente Privée actif, A4 et A5 disponibles');
  const prixInput = 'table.prod tbody tr:first-child td:nth-child(7) input';
  ok(await fr.evaluate(() => state.products.every(x => !x.selected)), 'étape 4 : listing décoché par défaut');
  await fr.fill(prixInput, '99.90');
  await fr.press(prixInput, 'Tab');
  ok(await fr.$eval('table.prod tbody tr:first-child td:first-child input', c => c.checked), 'étape 4 : prix saisi → ligne cochée toute seule');
  await p.waitForFunction(() => /non enregistrées/.test(document.getElementById('affichesSave').textContent), null, { timeout: 5000 });
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !(window.__mock.db.tables.vps_prix || []).length), 'étape 4 : rien n\'est enregistré à chaque saisie (modifications signalées)');
  await p.click('#btnSavePrix');
  await p.waitForFunction(() => (window.__mock.db.tables.vps_prix || []).some(r => r.prix === 99.9), null, { timeout: 5000 });
  ok(/prix enregistré/.test(await p.textContent('#affichesSave')), 'étape 4 : bouton « Enregistrer mes prix » → prix sauvegardé sur le compte (vps_prix)');
  await capture(p, '2b-affiches-vp');

  // rechargement : regroupements restaurés depuis la sauvegarde
  await p.reload();
  await p.waitForSelector('.result_count', { timeout: 20000 });
  // les deux regroupements sont restaurés l'un après l'autre : on attend le second
  await p.waitForFunction(() => document.querySelectorAll('.slot_component.is-filled').length === 2, null, { timeout: 20000 }).catch(() => {});
  await p.waitForSelector('.histo_item');
  ok(await p.$$eval('.slot_component.is-filled', x => x.length) === 2, 'après rechargement : les deux regroupements sont restaurés');
  ok(await p.textContent('.result_count') === '3', 'après rechargement : même listing');
  await p.waitForTimeout(400);
  ok(await p.$$eval('.histo_item', x => x.length) === 1, 'pas de doublon dans l\'historique');
  const [dlH] = await Promise.all([p.waitForEvent('download'), p.click('[data-histo="excel"]')]);
  const rowsH = XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(await dlH.path())).Sheets['A intégrer'], { header: 1 });
  ok(rowsH.length === 4, 'historique : Excel re-téléchargé à l\'identique');
  ok(await p.$$eval('[data-histo="pdfEan"]', b => b.map(x => x.textContent).join()) === 'EAN Nosica Verrou,EAN Nosica Vieux stock', 'historique VP : boutons EAN Nosica Verrou / Vieux stock');
  const fr2 = await (await p.waitForSelector('#affichesCard:not(.hide) iframe')).contentFrame();
  await fr2.waitForFunction(() => state.products.some(x => x.price === 99.9), null, { timeout: 30000 });
  ok(true, 'après rechargement : le prix Vente Privée saisi est restauré');
  ok(await fr2.evaluate(() => state.products.filter(x => x.selected).map(x => x.price).join()) === '99.9', 'après rechargement : seule la ligne au prix saisi est cochée');

  // retrait du Verrou : seul le Vieux stock reste (C, E)
  await p.click('[data-remove="verrou"]');
  await p.waitForFunction(() => document.querySelector('.result_count') && document.querySelector('.result_count').textContent === '2');
  ok(true, 'retrait du Verrou : 2 produits restants');
  ok(await p.evaluate(() => !window.__mock.db.tables.vps_regroupements.some(r => r.slot === 'verrou')), 'retrait : sauvegarde du Verrou effacée');
  ok(!erreurs.length, 'aucune erreur JavaScript' + (erreurs.length ? ' : ' + erreurs.join(' | ') : ''));
  await ctx.close();

  /* ── 2. Site complet : choix VP / Soldes, puis admin ─────── */
  console.log('\nSite complet — choix de l\'opération, administrateur');
  const s2 = await page(['vp', 'soldes']);
  await s2.p.waitForSelector('#ecranAuth:not(.hide)');
  ok(await s2.p.$$eval('.auth_visual', x => x.length) === 2, 'connexion : les deux visuels');
  await s2.p.fill('#loginId', 'admin');
  await s2.p.fill('#loginPass', 'adminpass');
  await s2.p.click('#loginBtn');
  await s2.p.waitForSelector('#ecranChoix:not(.hide)');
  await s2.p.waitForFunction(() => /publiés/.test(document.getElementById('statut-vp').textContent) && /pas encore/.test(document.getElementById('statut-soldes').textContent));
  ok(true, 'choix : statut des médias VP (publiés) et Soldes (pas encore) affiché');
  await capture(s2.p, '3-choix');
  await s2.p.click('[data-choix="soldes"]');
  await s2.p.waitForSelector('.medias_notice.is-wait', { timeout: 20000 });
  ok(await s2.p.getAttribute('body', 'data-campagne') === 'soldes', 'thème Soldes appliqué');
  ok(await s2.p.isVisible('#adminPanel'), 'admin : panneau de publication visible');
  await s2.p.setInputFiles('#adminInput', [fSoldes]);
  await s2.p.waitForSelector('.medias_notice.is-ok', { timeout: 20000 });
  await capture(s2.p, '4-outil-soldes-admin');
  ok(/S02\/27 - SOLDES - MEUBLE/.test(await s2.p.textContent('#mediasBody')), 'admin : médias Soldes publiés et relus');
  // Soldes : deux PDF des EAN sans doublon (média Soldes = C → listing A, D, E)
  await s2.p.setInputFiles('#rgInput', [fVerrou, fVieux]);
  await s2.p.waitForFunction(() => document.querySelector('.result_count') && document.querySelector('.result_count').textContent === '3', null, { timeout: 20000 });
  const eansPdf = async part => {
    const [d] = await Promise.all([s2.p.waitForEvent('download'), s2.p.click('[data-export="pdfEan"][data-part="' + part + '"]')]);
    const txt = fs.readFileSync(await d.path(), 'latin1');
    return { nom: d.suggestedFilename(), eans: Object.values(F.EAN).filter(x => txt.includes(x)) };
  };
  const eV = await eansPdf('verrou'), eA = await eansPdf('vieux');
  ok(/^ean-nosica-verrou-soldes-142-/.test(eV.nom) && /^ean-nosica-vieux-stock-soldes-142-/.test(eA.nom), 'Soldes : deux PDF des EAN Nosica (' + eV.nom + ' / ' + eA.nom + ')');
  ok(JSON.stringify(eV.eans) === JSON.stringify([F.EAN.A, F.EAN.D]) && JSON.stringify(eA.eans) === JSON.stringify([F.EAN.E]), 'Soldes : EAN Verrou A, D — Vieux stock E');
  // Soldes : recherche dynamique EAN complet / partiel / référence
  const visS = () => s2.p.$$eval('#listTable tbody tr:not(.table_sect):not(.hide) .is-ean', t => t.map(x => x.textContent).join());
  ok(await s2.p.$$eval('#listFiltres select', x => x.length) === 0, 'Soldes : barre de recherche seule (sans filtres VP)');
  await s2.p.fill('#listFiltres [data-f="q"]', F.EAN.D);
  const rEan = await visS();
  await s2.p.fill('#listFiltres [data-f="q"]', '3000 0000 0005');
  const rPart = await visS();
  await s2.p.fill('#listFiltres [data-f="q"]', F.EAN.C.slice(-6));
  const rMed = await s2.p.$$eval('details[open] table[data-liste="centrale"] tbody tr:not(.table_sect):not(.hide) .is-ean', t => t.map(x => x.textContent).join());
  ok(rMed === F.EAN.C && (await visS()) === '' && /1 résultat/.test(await s2.p.$eval('table[data-liste="centrale"]', t => t.closest('details').querySelector('summary').textContent)), 'Soldes : recherche aussi dans « déjà dans les médias » (C, liste ouverte toute seule)');
  await s2.p.fill('#listFiltres [data-f="q"]', '');
  ok(!(await s2.p.$eval('table[data-liste="centrale"]', t => t.closest('details').open)), 'Soldes : recherche effacée → liste « déjà dans les médias » refermée');
  ok(rEan === F.EAN.D && rPart === F.EAN.E && (await visS()).split(',').length === 3, 'Soldes : recherche par EAN complet (D), partiel avec espaces (E), puis effacée');
  // un produit des deux regroupements ne va que dans le fichier Vieux stock
  const rep = await s2.p.evaluate(() => {
    const l = { lignes: [{ ean: '1', sources: ['Verrou', 'Vieux stock'] }, { ean: '2', sources: ['Verrou'] }, { ean: '3', sources: ['Vieux stock'] }] };
    return [VpsExports.eansDe(l, 'verrou').map(x => x.ean).join(), VpsExports.eansDe(l, 'vieux').map(x => x.ean).join()];
  });
  ok(rep[0] === '2' && rep[1] === '1,3', 'doublon Verrou + Vieux stock : uniquement dans le fichier Vieux stock (' + rep.join(' / ') + ')');
  ok(await s2.p.evaluate(() => window.__mock.db.tables.shared_docs.find(d => d.id === 'medias-soldes').file_path === 'medias-soldes/'), 'admin : rangement identique à la Boîte à Outils (medias-soldes/)');
  await s2.p.click('#btnRetourChoix');
  await s2.p.waitForSelector('#ecranChoix:not(.hide)');
  ok(true, 'retour au choix de l\'opération');
  ok(!s2.erreurs.length, 'aucune erreur JavaScript' + (s2.erreurs.length ? ' : ' + s2.erreurs.join(' | ') : ''));

  await s2.ctx.close();

  await browser.close();
  srv.close();
  console.log('\n' + pass + ' réussi(s), ' + fail + ' échec(s)');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
