/* Test du robot « plans promo par mail » (scripts/envoi-mails.js) — bouton
   admin « Prévenir les magasins » (GEFEC_DOC) : chaque magasin inscrit doit
   recevoir le PDF fabriqué avec SA valorisation.
   Supabase est remplacé par un faux module (@supabase/supabase-js) qui note
   les dépôts et les appels à « campagne-mail » ; le moteur d'affiches est le vrai.
   node tests/robot-mails.js       (Playwright + Chromium requis) */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const F = require('./fixtures.js');

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

// faux module Supabase : lit l'état dans GEFEC_FAKE (JSON), écrit le journal dans GEFEC_FAKE_LOG
const FAKE = `
const fs = require('fs');
const st = JSON.parse(fs.readFileSync(process.env.GEFEC_FAKE, 'utf8'));
const log = { invoke: [], upload: [], update: [] };
const save = () => fs.writeFileSync(process.env.GEFEC_FAKE_LOG, JSON.stringify(log));
function q(t) {
  let rows = (st.tables[t] || []).slice(); const c = {
    select: () => c, order: () => c, in: () => c,
    eq: (k, v) => { rows = rows.filter(r => r[k] === v); return c; },
    or: (s) => { const ks = s.split(',').map(x => x.split('.')[0]); rows = rows.filter(r => ks.some(k => r[k] === true)); return c; },
    update: (v) => { log.update.push([t, v]); save(); return c; },
    then: (r, j) => Promise.resolve({ data: rows, error: null }).then(r, j) };
  return c;
}
module.exports.createClient = () => ({
  auth: { signInWithPassword: async () => ({ error: null }) },
  from: q,
  storage: { from: (b) => ({
    download: async (p) => { const f = st.files[b + '/' + p]; return f ? { data: new Blob([Buffer.from(f, 'base64')]), error: null } : { data: null, error: { message: 'absent' } }; },
    list: async () => ({ data: [] }),
    upload: async (p, buf) => { log.upload.push([b, p, buf.length]); save(); return { error: null }; } }) },
  functions: { invoke: async (n, o) => { log.invoke.push([n, o.body]); save(); return { data: { ok: true, sent: 1 }, error: null }; } },
});`;

(async () => {
  console.log('Robot plans promo — bouton « Prévenir les magasins »');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gefec-robot-'));
  const mod = path.join(tmp, 'node_modules', '@supabase', 'supabase-js');
  fs.mkdirSync(mod, { recursive: true });
  fs.writeFileSync(path.join(mod, 'index.js'), FAKE);

  const valoEans = F.PEM.map(p => p.ean);
  const valo = (await F.makeValo(valoEans)).toString('base64');
  const plan = (await F.VARIANTS['pem-habituel']().pdf).toString('base64');
  // fichier Excel « Récapitulatif des Stars » : 2 produits de la valorisation + 1 absent
  const XLSX = require('../vendor/xlsx.full.min.js');
  const star = [['RECAPITULATIF DES STARS AU 18 DECEMBRE 2026'], ['GROUPE 1'],
    ['SOUS FAMILLE', 'MARQUE', 'LIBELLE', 'CODE EAN', 'PRIX FOND DE RAYON', 'PRIX PROMO', 'VALIDITE'],
    ['ASPIRATEUR TRAINEAU', 'ROWENTA', 'PRODUIT UN', F.PEM[0].ean, 129.99, 99.99, 'du 1 Decembre au 31 Decembre'],
    ['LAVE LINGE', 'BEKO', 'PRODUIT DEUX', F.PEM[1].ean, 379.99, '', 'du 1 Decembre au 31 Decembre'],
    ['PEM', 'X', 'HORS STOCK', '3000000000017', 49.99, '', 'du 1 Decembre au 31 Decembre']];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(star), 'Recap');
  const starXlsx = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })).toString('base64');
  // liste « 1er prix » (même mise en page que le fichier réel : Secteur · Rayon · Famille…)
  const prem = [[], ['', '1er prix - Liste Décembre 2026 Electro'], [],
    ['Secteur', 'Rayon', 'Famille', 'Sous-Famille', 'EAN', 'Libellé', 'Marque', 'Gamme', 'Verrou', 'Prix', 'Eco-part', 'Commentaire'],
    ['ELECTRICAL', 'PEM - ASPI - AIR - FMO', 'ASPIRATEUR', 'TRAINEAU', F.PEM[2].ean, 'ASPI UN', 'ROWENTA', '', '', 59.99, 1, ''],
    ['ELECTRICAL', 'PEM - ASPI - AIR - FMO', 'PETIT DÉJEUNER', 'BOUILLOIRE', F.PEM[3].ean, 'BOUILLOIRE', 'SEB', '', '', 19.99, 0.1, ''],
    ['ELECTRICAL', 'LAVAGE', 'LAVE LINGE', 'FRONTAL', F.PEM[4].ean, 'LL UN', 'BEKO', '', '', 299.99, 10, ''],
    ['ELECTRICAL', 'FROID', 'CONGÉLATEUR', 'COFFRE', '3000000000024', 'HORS STOCK', 'X', '', '', 199.99, 5, '']];
  const wbp = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wbp, XLSX.utils.aoa_to_sheet(prem), 'Liste des 1er prix');
  const premXlsx = Buffer.from(XLSX.write(wbp, { type: 'buffer', bookType: 'xlsx' })).toString('base64');
  const upd = '2026-12-18T09:00:00.000Z';
  const recent = new Date(Date.now() - 2 * 864e5).toISOString(), vieux = new Date(Date.now() - 40 * 864e5).toISOString();
  const abo = (id, o) => Object.assign({ store_id: id, emails: [id + '@exemple.fr'], actif: false, plans: {}, notif_publication: false }, o);
  const state = {
    tables: {
      campagne_abonnements: [
        abo('m5', { notif_publication: true }),                                  // point 5 seul → A4
        abo('m4', { actif: true, plans: { star: 'a5', pem: 'a4' } }),            // point 4, Star coché → A5
        abo('mvieux', { notif_publication: true }),                              // valorisation périmée → rappel
        abo('mpem', { actif: true, plans: { pem: 'a4' } }),                      // ni Star ni point 5 → rien
        abo('mdeja', { notif_publication: true }),                               // déjà servi → rien
      ],
      shared_docs: [{ id: 'plan-promo-star', file_path: 'plans/Recap Stars.xlsx', file_name: 'Recap Stars.xlsx', updated_at: upd },
        { id: 'plan-promo-pem', file_path: 'plans/pem.pdf', file_name: 'pem.pdf', updated_at: upd },
        { id: 'plan-premier-prix', file_path: 'plans/1er prix - Liste Electro.xlsx', file_name: '1er prix - Liste Electro.xlsx', updated_at: upd }],
      campagne_publications: [{ doc_id: 'plan-promo-star', published_at: upd }],
      operations: [],
      valorisations: ['m5', 'm4', 'mpem', 'mdeja'].map(s => ({ store_id: s, file_path: s + '.pdf', updated_at: recent }))
        .concat([{ store_id: 'mvieux', file_path: 'mvieux.pdf', updated_at: vieux }]),
      campagne_envois: [{ store_id: 'mdeja', type: 'maj', plan: 'star', ref: upd }],
    },
    files: { 'shared/plans/Recap Stars.xlsx': starXlsx, 'shared/plans/pem.pdf': plan, 'shared/plans/1er prix - Liste Electro.xlsx': premXlsx },
  };
  for (const s of ['m5', 'm4', 'mvieux', 'mpem', 'mdeja']) state.files['valorisations/' + s + '.pdf'] = valo;
  const fState = path.join(tmp, 'state.json'), fLog = path.join(tmp, 'log.json');
  fs.writeFileSync(fState, JSON.stringify(state));

  const run = (extra) => {
    fs.writeFileSync(fLog, JSON.stringify({ invoke: [], upload: [], update: [] }));
    const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'envoi-mails.js')], {
      env: Object.assign({}, process.env, { NODE_PATH: [path.join(tmp, 'node_modules'), process.env.NODE_PATH || ''].join(path.delimiter),
        GEFEC_ROBOT_USER: 'robot', GEFEC_ROBOT_PASS: 'x', GEFEC_FAKE: fState, GEFEC_FAKE_LOG: fLog }, extra),
      encoding: 'utf8', timeout: 300000 });
    return { out, log: JSON.parse(fs.readFileSync(fLog, 'utf8')) };
  };

  // 1) bouton admin : GEFEC_DOC, à n'importe quelle heure
  const { out, log } = run({ GEFEC_DOC: 'plan-promo-star', GEFEC_DATE: '2026-12-18' });
  const env = log.invoke.map(i => i[1]);
  const de = s => env.filter(b => b.store_id === s);
  ok(env.every(b => b.action === 'envoi' && b.type === 'maj' && b.plan === 'star'), 'uniquement des envois « maj » Star (pas de PEM / TV)');
  const m5 = de('m5')[0], m4 = de('m4')[0];
  const f5 = (m5 && m5.fichiers) || [], f4 = (m4 && m4.fichiers) || [];
  ok(f5.length === 2 && /-star-pem-a5\.pdf$/.test(f5[0].path) && /-star-autres-a4\.pdf$/.test(f5[1].path), 'Star : deux PDF joints (PEM et accessoires en A5, le reste en A4)');
  ok(f5.length === 2 && f5[0].affiches === 1 && f5[1].affiches === 1, 'aspirateur dans le PDF A5, lave-linge dans le PDF A4 ; produit hors stock écarté');
  ok(f4.length === 2 && f4.every(f => f.path.startsWith('m4/')), 'point 4 (Star coché) : les deux mêmes PDF');
  ok(log.upload.filter(u => u[0] === 'affiches' && u[1].startsWith('m5/') && u[2] > 1000).length === 2, 'PDF du magasin déposés dans son dossier');
  ok(de('mvieux').length === 1 && de('mvieux')[0].rappel === true && !de('mvieux')[0].fichiers, 'valorisation périmée : mail de rappel');
  ok(!de('mpem').length, 'magasin non inscrit à Star : rien');
  ok(!de('mdeja').length, 'magasin déjà servi : rien (pas de doublon)');
  ok(log.update.some(u => u[0] === 'campagne_publications' && u[1].notifies === 3), 'console admin : 3 magasins servis');
  if (fails) console.log(out);

  // 2) version non annoncée : personne ne reçoit rien
  state.tables.campagne_publications = [];
  fs.writeFileSync(fState, JSON.stringify(state));
  const r2 = run({ GEFEC_DOC: 'plan-promo-star', GEFEC_DATE: '2026-12-18' });
  ok(!r2.log.invoke.length, 'version non annoncée par l\'admin : aucun envoi');

  // 3) 1er Prix : petit électroménager en A5, le reste en A4
  state.tables.campagne_publications = [{ doc_id: 'plan-premier-prix', published_at: upd }];
  state.tables.campagne_envois = [];
  fs.writeFileSync(fState, JSON.stringify(state));
  const r3 = run({ GEFEC_DOC: 'plan-premier-prix', GEFEC_DATE: '2026-12-18' });
  const p5 = (r3.log.invoke.map(i => i[1]).find(b => b.store_id === 'm5') || {}).fichiers || [];
  ok(r3.log.invoke.every(i => i[1].type === 'maj' && i[1].plan === 'premier'), '1er Prix : uniquement des envois « maj » 1er Prix');
  ok(p5.length === 2 && /-premier-pem-a5\.pdf$/.test(p5[0].path) && /-premier-autres-a4\.pdf$/.test(p5[1].path), '1er Prix : deux PDF joints (petit électroménager en A5, le reste en A4)');
  ok(p5.length === 2 && p5[0].affiches === 2 && p5[1].affiches === 1, '1er Prix : aspirateur + bouilloire en A5, lave-linge en A4 ; hors stock écarté');
  if (fails) console.log(r3.out);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
