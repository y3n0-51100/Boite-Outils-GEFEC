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

  console.log('Site Campagnes — case 4 « Plans promo par mail »');
  await p.goto(base + '/campagnes/');
  await p.waitForSelector('#ecranBoard:not(.hide)');
  ok(await p.textContent('#mailStep') === '4', 'case numérotée 4');
  ok(/automatiquement par mail le jour où une offre débute/.test(await p.textContent('#mailCard')), 'question affichée');
  ok(await p.isHidden('#mailForm'), 'formulaire fermé avant le choix');

  await p.click('[data-mail="oui"]');
  ok(await p.isVisible('#mailForm') && await p.isVisible('#mailPlansBlock'), 'Oui : adresses et plans apparaissent');
  ok((await p.$$('#mailPlans [data-plan]')).length === 5, '5 plans proposés (PEM, TV, Star, CETELEM, 1er Prix)');

  // validations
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
  await p.check('#mailNotif');
  await p.click('#mailOk');
  await p.waitForFunction(() => window.__invoke.length > 0);

  const s = await p.evaluate(() => window.__saved[window.__saved.length - 1]);
  ok(s.actif === true && s.store_id === 'test', 'abonnement actif enregistré pour le magasin');
  ok(JSON.stringify(s.emails) === '["directeur@exemple.fr","adjoint@exemple.fr"]', '2 adresses (minuscules) : ' + s.emails.join(', '));
  ok(JSON.stringify(s.plans) === '{"pem":"a4","star":"a5"}', 'plans et formats : ' + JSON.stringify(s.plans));
  ok(s.notif_publication === true, 'notification de mise en ligne demandée');
  const inv = await p.evaluate(() => window.__invoke[0]);
  ok(inv[0] === 'campagne-mail' && inv[1].action === 'confirmation', 'mail de confirmation demandé');
  ok(await p.isHidden('#mailForm') && /Star \(A5\)/.test(await p.textContent('#mailEtat')), 'résumé affiché après OK');
  ok(await p.evaluate(() => document.getElementById('mailStep').classList.contains('is-done')), 'case 4 marquée faite');

  // Non : plus d'affiches, la notification reste possible
  await p.click('#mailModif');
  await p.click('[data-mail="non"]');
  ok(await p.isHidden('#mailPlansBlock'), 'Non : choix des plans masqué');
  await p.uncheck('#mailNotif');
  await p.click('#mailOk');
  await p.waitForFunction(() => window.__saved.length >= 2);
  const s2 = await p.evaluate(() => window.__saved[window.__saved.length - 1]);
  ok(s2.actif === false && JSON.stringify(s2.plans) === '{}' && s2.notif_publication === false, 'désabonnement enregistré');

  ok(!errs.length, 'aucune erreur de page' + (errs.length ? ' : ' + errs.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(fails ? fails + ' échec(s).' : 'Tout est bon.');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
