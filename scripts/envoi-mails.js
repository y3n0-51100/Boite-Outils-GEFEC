#!/usr/bin/env node
/*
 * PLANS PROMO PAR MAIL — passage de 18 h (heure de Paris).
 * Lancé par .github/workflows/envoi-mails-campagnes.yml, ou à la main :
 *   GEFEC_ROBOT_USER=… GEFEC_ROBOT_PASS=… GEFEC_FORCE=1 node scripts/envoi-mails.js
 *
 * Pour chaque magasin abonné (accueil Campagnes, case 3) :
 *  · PEM / TV       : affiches des offres qui démarrent DEMAIN, au format choisi ;
 *  · Star / CETELEM / 1er Prix : le plan complet, en PDF, quand l'admin a
 *                     annoncé une nouvelle version (bouton « Prévenir les
 *                     magasins ») : le bouton lance le robot tout de suite
 *                     (GEFEC_DOC) ; le passage de 18 h rattrape les oublis.
 *                     Destinataires : point 5 (A4) et point 4 si le plan est coché ;
 *                     Star : toujours 2 PDF (PEM et accessoires en A5, le reste en A4) ;
 *                     1er Prix : 2 PDF (petit électroménager en A5, le reste en A4) ;
 *  · valorisation de plus de 20 jours : mail de rappel à la place des affiches
 *                     (seulement s'il y avait quelque chose à envoyer).
 * Les affiches sont fabriquées par le moteur du site (etiquette.html?export=1)
 * dans Chromium sans écran, déposées dans affiches/<magasin>/mails/, puis la
 * fonction « campagne-mail » envoie le mail (journal : jamais deux fois).
 *
 * Variables : GEFEC_ROBOT_USER / GEFEC_ROBOT_PASS (compte administrateur dédié),
 *   GEFEC_FORCE=1 (ignore l'heure), GEFEC_DATE=AAAA-MM-JJ (rejoue « aujourd'hui »),
 *   GEFEC_DRY=1 (fabrique les affiches sans rien déposer ni envoyer),
 *   GEFEC_STORE=id (un seul magasin),
 *   GEFEC_DOC=id (uniquement ce plan Star / CETELEM / 1er Prix, à toute heure).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const rappels = require('../campagnes/js/rappels.js');

const ROOT = path.resolve(__dirname, '..');
const env = process.env;
const FORCE = /^(1|true)$/.test(env.GEFEC_FORCE || '');
const DRY = /^(1|true)$/.test(env.GEFEC_DRY || '');
const ONLY = (env.GEFEC_STORE || '').trim();
const DOC_ONLY = (env.GEFEC_DOC || '').trim();
const VALO_MAX_JOURS = 20;
const RAPPELS_ONLY = /^(1|true)$/.test(env.GEFEC_RAPPELS || '');

// configuration publique du site (URL + clé publishable)
const cfgTxt = fs.readFileSync(path.join(ROOT, 'campagnes/js/config.js'), 'utf8');
const SB_URL = cfgTxt.match(/SUPABASE_URL:\s*'([^']+)'/)[1];
const SB_KEY = cfgTxt.match(/SUPABASE_KEY:\s*'([^']+)'/)[1];
const DOM = cfgTxt.match(/DOMAINE_MAGASINS:\s*'([^']+)'/)[1];

const PLANS = {
  pem: { nom: 'PEM', doc: 'plan-promo-pem', date: true },
  tv: { nom: 'TV', doc: 'plan-promo-tv', date: true },
  star: { nom: 'Produits Star', doc: 'plan-promo-star' },
  cetelem: { nom: 'CETELEM', doc: 'affiches-cetelem' },
  premier: { nom: '1er Prix', doc: 'plan-premier-prix' },
};

/* ── dates de Paris ── */
const parisIso = d => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const parisHour = () => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }).format(new Date());
const plusUn = iso => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const TODAY = env.GEFEC_DATE || parisIso(new Date());
const DEMAIN = plusUn(TODAY);

/* ── petit serveur : le dépôt + les fichiers du passage (/__in/…, /__out/…) ── */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.pdf': 'application/pdf' };
const IN = new Map(), OUT = new Map();
function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent((req.url || '/').split('?')[0]);
      if (u.startsWith('/__in/')) {
        const b = IN.get(u.slice(6));
        if (!b) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); return res.end(b);
      }
      if (u.startsWith('/__out/') && req.method === 'POST') {
        const parts = []; req.on('data', c => parts.push(c));
        req.on('end', () => { OUT.set(u.slice(7), Buffer.concat(parts)); res.writeHead(204); res.end(); });
        return;
      }
      const rel = u.replace(/^\/+/, '') || 'index.html';
      const file = path.resolve(ROOT, rel);
      if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

(async () => {
  if (!FORCE && !DOC_ONLY && !env.GEFEC_DATE && parisHour() < (RAPPELS_ONLY ? 8 : 17)) {
    console.log(`Il est ${parisHour()} h à Paris : l'envoi part vers 18 h, rien à faire maintenant.`);
    return;
  }
  if (!env.GEFEC_ROBOT_USER || !env.GEFEC_ROBOT_PASS) {
    console.error('::error::Secrets manquants : GEFEC_ROBOT_USER et GEFEC_ROBOT_PASS (Settings → Secrets and variables → Actions).');
    process.exit(1);
  }
  const { createClient } = require('@supabase/supabase-js');
  const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });
  const login = env.GEFEC_ROBOT_USER.includes('@') ? env.GEFEC_ROBOT_USER : env.GEFEC_ROBOT_USER + '@' + DOM;
  const { error: le } = await sb.auth.signInWithPassword({ email: login, password: env.GEFEC_ROBOT_PASS });
  if (le) { console.error('::error::Connexion du robot refusée : ' + le.message); process.exit(1); }

  // point 4 (affiches automatiques) ou point 5 (mises à jour Star / CETELEM / 1er Prix)
  let q = sb.from('campagne_abonnements').select('*').or('actif.eq.true,notif_publication.eq.true,rappel_fin.eq.true');
  if (ONLY) q = q.eq('store_id', ONLY);
  const { data: abos, error: ae } = await q;
  if (ae) throw ae;
  const abonnes = (abos || []).filter(a => (a.emails || []).length
    && (RAPPELS_ONLY ? a.rappel_fin : ((a.actif && Object.keys(a.plans || {}).length) || a.notif_publication || (!DOC_ONLY && a.rappel_fin))));
  console.log(DOC_ONLY ? `Mise à jour « ${DOC_ONLY} » — ${abonnes.length} magasin(s) inscrit(s).`
    : `Passage du ${TODAY} (offres du ${DEMAIN}) — ${abonnes.length} magasin(s) abonné(s).`);
  if (!abonnes.length) return;

  const [docs, pubs, ops, valos, envois] = await Promise.all([
    sb.from('shared_docs').select('id, file_path, file_name, updated_at').in('id', Object.values(PLANS).map(p => p.doc)),
    sb.from('campagne_publications').select('doc_id, published_at'),
    sb.from('operations').select('*').order('date_from'),
    sb.from('valorisations').select('store_id, file_path, updated_at').in('store_id', abonnes.map(a => a.store_id)),
    sb.from('campagne_envois').select('store_id, type, plan, ref').in('store_id', abonnes.map(a => a.store_id)),
  ]);
  if (docs.error || valos.error || envois.error) throw (docs.error || valos.error || envois.error);
  const DOC = Object.fromEntries((docs.data || []).filter(d => d.file_path).map(d => [d.id, d]));
  const annonce = new Set((pubs.data || []).map(p => p.doc_id + '|' + new Date(p.published_at).toISOString()));
  const VALO = Object.fromEntries((valos.data || []).map(v => [v.store_id, v]));
  const deja = new Set((envois.data || []).map(e => [e.store_id, e.type, e.plan, e.ref].join('|')));

  /* ── téléchargements (mis en cache pour tous les magasins) ── */
  const dl = async (bucket, p) => {
    const { data, error } = await sb.storage.from(bucket).download(p);
    if (error || !data) throw new Error(`téléchargement impossible : ${bucket}/${p}`);
    return Buffer.from(await data.arrayBuffer());
  };
  const cachePlans = {};
  async function fichiersPlan(doc) {
    if (cachePlans[doc.id]) return cachePlans[doc.id];
    let paths = [doc.file_path];
    if (doc.file_path.endsWith('/')) {
      const dir = doc.file_path.replace(/\/$/, '');
      const { data } = await sb.storage.from('shared').list(dir, { limit: 200 });
      paths = (data || []).filter(f => f && f.name && f.id !== null).map(f => dir + '/' + f.name).sort();
    }
    const out = [];
    for (const p of paths) {
      const k = 'plan-' + IN.size; IN.set(k, await dl('shared', p));
      out.push({ k, name: (p.split('/').pop() || 'fichier').replace(/^\d+_/, '') });
    }
    return (cachePlans[doc.id] = out);
  }
  let masks = null;
  async function masques() {
    if (masks) return masks;
    masks = [];
    try {
      const j = JSON.parse((await dl('shared', 'masks/manifest.json')).toString('utf8'));
      const uri = (b, p) => 'data:' + (/\.jpe?g$/i.test(p) ? 'image/jpeg' : 'image/png') + ';base64,' + b.toString('base64');
      for (const m of (Array.isArray(j.masks) ? j.masks : [])) {
        try {
          if (!m.a4) continue;
          const a4 = await dl('shared', m.a4);
          const a5 = m.a5 ? await dl('shared', m.a5).catch(() => null) : null;
          masks.push({ id: m.id, name: m.name, calage: m.calage || 'promo', a4: uri(a4, m.a4), a5: a5 ? uri(a5, m.a5) : null });
        } catch (e) {}
      }
    } catch (e) {}
    return masks;
  }

  /* ── navigateur ── */
  const { chromium } = require('playwright');
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  let echecs = 0, envoyes = 0;

  // une page neuve par affiche : le moteur garde un état (valorisation, plans)
  async function fabriquer(o) {
    const page = await browser.newPage();
    page.on('pageerror', e => console.log('  erreur de page : ' + e.message));
    try {
      await page.goto(base + '/etiquette.html?export=1', { waitUntil: 'load', timeout: 120000 });
      await page.waitForFunction(() => typeof window.gefecBuildCampagne === 'function', null, { timeout: 60000 });
      return await page.evaluate(async (o) => {
        const get = async k => (await fetch('/__in/' + k)).arrayBuffer();
        const b = { valo: await get(o.valo), valoName: 'valorisation.pdf', fmt: o.fmt,
          files: await Promise.all(o.files.map(async f => ({ data: await get(f.k), name: f.name }))) };
        const r = o.plan === 'cetelem' ? await window.gefecBuildCetelem(b)
          : await window.gefecBuildCampagne(Object.assign(b, { plan: o.plan, plansToken: o.token, masks: o.masks, operations: o.operations, period: o.period, filtre: o.filtre, itemsOnly: o.itemsOnly }));
        if (r.blob) await fetch('/__out/' + o.out, { method: 'POST', body: r.blob });
        return { pages: r.pages || 0, products: r.products || 0, items: r.items || [], alerts: r.alerts || [] };
      }, o);
    } finally { await page.close(); }
  }

  async function envoyer(body) {
    if (DRY) { console.log('  (essai) envoi non fait : ' + JSON.stringify({ ...body, fichiers: (body.fichiers || []).map(f => f.path) })); return true; }
    const { data, error } = await sb.functions.invoke('campagne-mail', { body: Object.assign({ action: 'envoi' }, body) });
    if (error || !data || data.ok === false) {
      let m = (data && data.error) || (error && error.message) || 'refus';
      // 546 = limite de la fonction Edge dépassée (CPU / mémoire) : réponse sans JSON
      try {
        if (error && error.context) {
          const t = await error.context.text();
          try { m = JSON.parse(t).error || m; } catch (e) { m = `HTTP ${error.context.status}${t ? ' — ' + t.slice(0, 200) : ''}`; }
        }
      } catch (e) {}
      console.log('::warning::' + body.store_id + ' : envoi refusé — ' + m);
      echecs++; return false;
    }
    console.log(`  mail ${data.deja ? 'déjà parti' : data.skipped ? 'non prévu' : 'envoyé'} (${body.type}${body.plan ? ' ' + body.plan : ''})`);
    if (!data.skipped) envoyes++;
    return true;
  }

  try {
    for (const a of abonnes) {
      const st = a.store_id;
      console.log(`▸ ${st}`);
      const v = VALO[st];
      const age = v && v.updated_at ? Math.floor((Date.now() - new Date(v.updated_at).getTime()) / 864e5) : null;
      const valoOk = age != null && age <= VALO_MAX_JOURS;
      let valoKey = null;
      if (v && v.file_path) { try { valoKey = 'valo-' + st; IN.set(valoKey, await dl('valorisations', v.file_path)); } catch (e) { valoKey = null; } }

      // Point 6 : rappel le matin (le passage du soir rattrape un échec).
      if (!DOC_ONLY && a.rappel_fin && !deja.has([st, 'fin_offres', '', TODAY].join('|'))) {
        try {
          const { data: active, error: pe } = await sb.from('profiles').select('user_id').eq('store_id', st).limit(1);
          if (pe) throw pe;
          if (active?.length) {
            const history = [];
            for (let offset=0;;offset+=500) {
              const { data, error } = await sb.from('campagne_offres_a_retirer').select('*').eq('store_id',st).eq('date_to',TODAY).order('plan').order('ean').order('date_from').range(offset,offset+499);
              if(error) throw error;
              history.push(...(data||[]));
              if(!data || data.length<500) break;
            }
            const current = [];
            if (v?.file_path && !valoKey) throw new Error('valorisation non téléchargeable');
            if (valoKey) for (const id of ['pem','tv']) {
              const doc = DOC[PLANS[id].doc]; if (!doc) continue;
              const rr = await fabriquer({ valo:valoKey, files:await fichiersPlan(doc), fmt:'a4',plan:id,token:doc.updated_at,
                masks:[],operations:[],period:{mode:'ends',to:TODAY,today:TODAY},itemsOnly:true,out:'unused' });
              current.push(...rappels.rows(st,id,rr.items,'en_cours'));
            }
            const items = rappels.ending(TODAY, history, current);
            if (items.length) await envoyer({store_id:st,type:'fin_offres',plan:'',ref:TODAY,items});
          }
        } catch(e) { console.log('::warning::'+st+' fin d’offre : '+(e.message||e)); echecs++; }
      }
      if (RAPPELS_ONLY) continue;

      // 1) PEM / TV : offres qui démarrent demain — un seul mail pour les deux
      const offres = [];
      const plansOffres = [];
      for (const id of (DOC_ONLY || !a.actif ? [] : ['pem', 'tv'])) {
        const fmt = a.plans[id]; const doc = DOC[PLANS[id].doc];
        if (!fmt || !doc || !valoKey || deja.has([st, 'offres', '', DEMAIN].join('|'))) continue;
        const out = `${st}-${id}-${DEMAIN}`;
        try {
          const r = await fabriquer({ valo: valoKey, files: await fichiersPlan(doc), fmt, plan: id, token: doc.updated_at,
            masks: await masques(), operations: ops.data || [], period: { mode: 'starts', from: DEMAIN, today: TODAY }, out });
          if (!r.pages || !OUT.has(out)) { console.log(`  ${PLANS[id].nom} : aucune offre de votre stock ne démarre le ${DEMAIN}`); continue; }
          plansOffres.push(PLANS[id].nom);
          offres.push({ id, fmt, out, products: r.products, items: r.items });
        } catch (e) { console.log(`::warning::${st} ${id} : ${e.message || e}`); echecs++; }
      }
      if (offres.length && !valoOk) {
        await envoyer({ store_id: st, type: 'rappel', plan: '', ref: DEMAIN, plans: plansOffres.join(', ') });
      } else if (offres.length) {
        const fichiers = [], historique = [];
        for (const o of offres) {
          const p = `${st}/mails/${DEMAIN}-${o.id}-${o.fmt}.pdf`;
          if (!DRY) {
            const { error } = await sb.storage.from('affiches').upload(p, OUT.get(o.out), { upsert: true, contentType: 'application/pdf' });
            if (error) { console.log(`::warning::${st} : dépôt ${p} refusé — ${error.message}`); echecs++; continue; }
          }
          fichiers.push({ path: p, titre: `Plan promo ${PLANS[o.id].nom} (${o.fmt.toUpperCase()})`, affiches: o.products });
          historique.push(...rappels.rows(st,o.id,o.items,'mail'));
        }
        if (fichiers.length) {
          const ok = await envoyer({ store_id: st, type: 'offres', plan: '', ref: DEMAIN, fichiers, historique });
          if (!ok) console.log('  historique non enregistré : envoi non confirmé');
        }
      }

      // 2) Star / CETELEM / 1er Prix : version annoncée par l'admin et pas encore envoyée.
      //    CETELEM : point 5 → A4 ; point 4 avec le plan coché → format choisi.
      //    Star : deux PDF — PEM et accessoires en A5 (2 par feuille), le reste en A4.
      //    1er Prix : deux PDF — petit électroménager en A5, le reste en A4.
      for (const id of ['star', 'cetelem', 'premier']) {
        const doc = DOC[PLANS[id].doc];
        if (!doc || (DOC_ONLY && doc.id !== DOC_ONLY)) continue;
        const choisi = a.actif && a.plans[id];
        if (!choisi && !a.notif_publication) continue;
        const ref = new Date(doc.updated_at).toISOString();
        if (!annonce.has(doc.id + '|' + ref) || deja.has([st, 'maj', id, ref].join('|')) || deja.has([st, 'plan', id, ref].join('|'))) continue;
        if (!valoOk || !valoKey) { await envoyer({ store_id: st, type: 'maj', plan: id, ref, rappel: true }); continue; }
        const lots = id === 'star'
          ? [{ filtre: 'pem', fmt: 'a5', titre: 'Produits Star — PEM et accessoires (A5)', suffixe: 'pem-a5' },
             { filtre: 'autres', fmt: 'a4', titre: 'Produits Star — autres produits (A4)', suffixe: 'autres-a4' }]
          : id === 'premier'
          ? [{ filtre: 'pem', fmt: 'a5', titre: '1er Prix — petit électroménager (A5)', suffixe: 'pem-a5' },
             { filtre: 'autres', fmt: 'a4', titre: '1er Prix — autres produits (A4)', suffixe: 'autres-a4' }]
          : [{ fmt: choisi || 'a4', titre: `${PLANS[id].nom} (${(choisi || 'a4').toUpperCase()})`, suffixe: choisi || 'a4' }];
        try {
          const fichiers = [];
          for (const l of lots) {
            const out = `${st}-${id}-${l.suffixe}-${ref}`;
            const r = await fabriquer({ valo: valoKey, files: await fichiersPlan(doc), fmt: l.fmt, plan: id, token: doc.updated_at,
              masks: [], operations: [], period: { mode: 'all', today: TODAY }, filtre: l.filtre, out });
            if (!r.pages || !OUT.has(out)) continue;
            const p = `${st}/mails/${ref.slice(0, 10)}-${id}-${l.suffixe}.pdf`;
            if (!DRY) {
              const { error } = await sb.storage.from('affiches').upload(p, OUT.get(out), { upsert: true, contentType: 'application/pdf' });
              if (error) throw new Error('dépôt refusé — ' + error.message);
            }
            fichiers.push({ path: p, titre: l.titre, affiches: r.products });
          }
          if (!fichiers.length) {
            console.log(`  ${PLANS[id].nom} : aucun produit de votre stock`);
            await envoyer({ store_id: st, type: 'maj', plan: id, ref, vide: true });
            continue;
          }
          await envoyer({ store_id: st, type: 'maj', plan: id, ref, fichiers });
        } catch (e) { console.log(`::warning::${st} ${id} : ${e.message || e}`); echecs++; }
      }
      if (DRY) for (const [k, b] of OUT) if (k.startsWith(st + '-')) fs.writeFileSync(path.join(env.GEFEC_DRY_DIR || '/tmp', k.replace(/[:]/g, '-') + '.pdf'), b);
    }
  } finally {
    await browser.close();
    srv.close();
  }
  // bouton admin : nombre de magasins servis, affiché dans la console
  if (DOC_ONLY && !DRY && DOC[DOC_ONLY]) {
    await sb.from('campagne_publications').update({ notifies: envoyes })
      .eq('doc_id', DOC_ONLY).eq('published_at', DOC[DOC_ONLY].updated_at);
  }
  console.log(echecs ? `Terminé avec ${echecs} problème(s).` : 'Terminé.');
  if (echecs) process.exitCode = 1;
})().catch(e => { console.error('::error::' + ((e && e.message) || e)); process.exit(1); });
