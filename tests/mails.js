/* Test navigateur de la case 4 « Plans promo par mail » (accueil Campagnes).
   Supabase est remplacé par un faux client (session magasin) qui note
   l'abonnement enregistré et l'appel à la fonction « campagne-mail ».
   node tests/mails.js            (Playwright + Chromium requis) */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

const MOCK = `
window.__saved = []; window.__invoke = [];
window.supabase = { createClient() {
  const user = { id: 'u1' };
  const rows = { profiles: [{ user_id: 'u1', role: 'store', display_name: 'BUT Test', username: 'test', store_id: 'test' }],
    valorisations: [], shared_docs: [], campagne_impressions: [], operations: [], campagne_abonnements: [] };
  const q = t => { let up = null; const c = { select: () => c, eq: () => c, in: () => c, order: () => c,
    upsert: (row) => { up = row; window.__saved.push(row); rows[t] = [row]; return c; },
    single: async () => ({ data: up || (rows[t] || [])[0] || null, error: null }),
    maybeSingle: async () => ({ data: (rows[t] || [])[0] || null, error: null }),
    then: (r) => Promise.resolve({ data: rows[t] || [], error: null }).then(r) }; return c; };
  return {
    auth: { getSession: async () => ({ data: { session: { user } } }), getUser: async () => ({ data: { user } }),
      signOut: async () => ({}), signInWithPassword: async () => ({ error: { message: 'non' } }) },
    from: q, rpc: async () => ({ data: 'test' }),
    functions: { invoke: async (n, o) => { window.__invoke.push([n, o.body]); return { data: { ok: true, sent: 2 } }; } },
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: 'absent' } }), list: async () => ({ data: [] }) }) },
  };
} };`;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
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
  const p = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  console.log('Site Campagnes — points 4 et 5 (mails)');
  await p.goto(base + '/campagnes/');
  await p.waitForSelector('#ecranBoard:not(.hide)');
  ok(await p.textContent('#mailStep') === '4' && await p.textContent('#notifStep') === '5', 'points numérotés 4 et 5');
  ok(/automatiquement par mail le jour où une offre débute/.test(await p.textContent('#mailCard')), 'question du point 4');
  ok(/1er Prix, les Produits Star ou les affiches CETELEM ont été mis à jour par l'administrateur/.test(await p.textContent('#notifCard')), 'question du point 5');
  const r4 = await p.$eval('#mailCard', e => e.getBoundingClientRect().toJSON());
  const r5 = await p.$eval('#notifCard', e => e.getBoundingClientRect().toJSON());
  ok(Math.abs(r4.top - r5.top) < 2 && r5.left > r4.right, 'point 5 à côté du point 4 (ordinateur)');
  ok(await p.isHidden('#mailForm') && await p.isHidden('#notifForm'), 'formulaires fermés avant le choix');

  // ── point 4 ──
  await p.click('[data-mail="oui"]');
  ok(await p.isVisible('#mailAdrBlock') && await p.isVisible('#mailPlansBlock'), 'Oui : adresses et plans apparaissent');
  ok((await p.$$('#mailPlans [data-plan]')).length === 5, '5 plans proposés (PEM, TV, Star, CETELEM, 1er Prix)');
  await p.click('#mailOk');
  ok(/au moins un plan/.test(await p.textContent('#mailErr')), 'refus sans plan coché');
  await p.check('[data-plan="pem"] input');
  await p.check('[data-plan="star"] input');
  await p.click('[data-plan="star"] [data-mailfmt="a5"]');
  await p.click('#mailOk');
  ok(/au moins une adresse/.test(await p.textContent('#mailErr')), 'refus sans adresse');
  await p.fill('#mailAdr1', 'pas-une-adresse');
  await p.click('#mailOk');
  ok(/pas valide/.test(await p.textContent('#mailErr')), 'refus d\'une adresse invalide');
  await p.fill('#mailAdr1', 'Directeur@Exemple.fr');
  await p.fill('#mailAdr2', 'adjoint@exemple.fr');
  await p.click('#mailOk');
  await p.waitForFunction(() => window.__invoke.length > 0);
  let s = await p.evaluate(() => window.__saved[window.__saved.length - 1]);
  ok(s.actif === true && s.store_id === 'test' && s.notif_publication === false, 'point 4 enregistré (point 5 inchangé)');
  ok(JSON.stringify(s.emails) === '["directeur@exemple.fr","adjoint@exemple.fr"]', '2 adresses (minuscules) : ' + s.emails.join(', '));
  ok(JSON.stringify(s.plans) === '{"pem":"a4","star":"a5"}', 'plans et formats : ' + JSON.stringify(s.plans));
  const inv = await p.evaluate(() => window.__invoke[0]);
  ok(inv[0] === 'campagne-mail' && inv[1].action === 'confirmation', 'mail de confirmation demandé');
  ok(await p.isHidden('#mailForm') && /Star \(A5\)/.test(await p.textContent('#mailEtat')), 'résumé du point 4 affiché');

  // ── point 5 : reprend les adresses du point 4 ──
  await p.click('[data-notif="oui"]');
  ok(await p.inputValue('#notifAdr1') === 'directeur@exemple.fr', 'point 5 : adresses du point 4 reprises');
  await p.fill('#notifAdr3', 'second@exemple.fr');
  await p.click('#notifOk');
  await p.waitForFunction(() => window.__saved.length >= 2);
  s = await p.evaluate(() => window.__saved[window.__saved.length - 1]);
  ok(s.notif_publication === true && s.actif === true && JSON.stringify(s.plans) === '{"pem":"a4","star":"a5"}', 'point 5 enregistré (point 4 conservé)');
  ok(s.emails.length === 3, 'adresse ajoutée au point 5 : ' + s.emails.join(', '));
  ok(await p.evaluate(() => ['mailStep', 'notifStep'].every(i => document.getElementById(i).classList.contains('is-done'))), 'points 4 et 5 marqués faits');

  // ── point 4 : Non (le point 5 reste actif) ──
  await p.click('#mailModif');
  await p.click('#mailDialog [data-pref-close]');
  await p.click('[data-mail="non"]');
  ok(await p.isHidden('#mailPlansBlock') && await p.isHidden('#mailAdrBlock'), 'Non : plans et adresses masqués');
  await p.click('#mailOk');
  await p.waitForFunction(() => window.__saved.length >= 3);
  s = await p.evaluate(() => window.__saved[window.__saved.length - 1]);
  ok(s.actif === false && JSON.stringify(s.plans) === '{}' && s.notif_publication === true, 'plus d\'affiches, mail de mise à jour conservé');

  // ── Point 6 indépendant et désactivable ──
  ok(await p.textContent('#finStep') === '6', 'point 6 visible');
  ok(!(await p.$$eval('#campGrid [data-camp]', arr => arr.map(e=>e.dataset.camp))).includes('literie'), 'literie hors campagnes');
  ok(await p.isVisible('#btnLiterie'), 'accès indépendant literie');
  await p.click('[data-fin="oui"]');
  ok(await p.inputValue('#finAdr1') === 'directeur@exemple.fr', 'adresses réutilisées');
  await p.click('#finOk');
  await p.waitForFunction(() => window.__saved.length >= 4);
  s = await p.evaluate(() => window.__saved.at(-1));
  ok(s.rappel_fin === true && s.notif_publication === true && s.actif === false, 'rappel activé sans modifier les autres préférences');
  await p.click('[data-fin="non"]');
  await p.click('#finOk');
  await p.waitForFunction(() => window.__saved.length >= 5);
  s = await p.evaluate(() => window.__saved.at(-1));
  ok(s.rappel_fin === false && s.notif_publication === true, 'rappel désactivé indépendamment');
  await p.setViewportSize({width:1280,height:720});
  await p.waitForTimeout(150);
  const dims = await p.evaluate(()=>({h:innerHeight,scroll:document.documentElement.scrollHeight,body:document.body.scrollHeight,rects:Object.fromEntries(['.page-wrapper','.main-wrapper','.nav_component','#ecranBoard','#valoCard','.board_primary','.mail_duo','#finCard','.footer_component','#ecranChargement'].map(s=>{const el=document.querySelector(s),r=el.getBoundingClientRect();return [s,[Math.round(r.top),Math.round(r.bottom),getComputedStyle(el).display]]})), dialogs:[...document.querySelectorAll('dialog[open]')].map(e=>e.id)}));
  console.log('Dimensions accueil : '+JSON.stringify(dims));
  ok(dims.scroll <= dims.h+2 && dims.rects['#finCard'][1]<=dims.h+2, 'accueil sans défilement à 1280 × 720');
  // ── téléphone : l'un sous l'autre ──
  await p.setViewportSize({ width: 390, height: 900 });
  const t4 = await p.$eval('#mailCard', e => e.getBoundingClientRect().toJSON());
  const t5 = await p.$eval('#notifCard', e => e.getBoundingClientRect().toJSON());
  ok(t5.top >= t4.bottom, 'téléphone : point 5 sous le point 4');

  ok(!errs.length, 'aucune erreur de page' + (errs.length ? ' : ' + errs.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(fails ? fails + ' échec(s).' : 'Tout est bon.');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
