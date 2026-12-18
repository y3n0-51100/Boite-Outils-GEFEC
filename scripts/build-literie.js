#!/usr/bin/env node
/*
 * Construit la bibliothèque de l'outil « Literie » (site Campagnes) à partir
 * des PDF officiels de la centrale.
 *
 *   node scripts/build-literie.js <dossier-source> [dossier-sortie]
 *
 * <dossier-source> contient (sous-dossiers acceptés, noms libres) :
 *   - les masques    « MASQUE_N1_LITERIE FDR GAMME et SPOT.pdf », … N8, Destockage…
 *   - les affiches   fond de rayon (…_FDR_…), promo (…_PROMO_…), pub (…_SPOT …)
 * La nature d'une affiche (FDR / PROMO / PUB) se lit dans son NOM DE FICHIER.
 *
 * Les affiches de la centrale sont des formulaires : chaque texte, prix,
 * code-barres et picto est un champ nommé (« PRIX MATELAS CASE 1 »,
 * « NOM SOMMIER », « TECHNO_af_image »…) dont l'apparence est déjà dessinée.
 * Le script range chaque champ dans sa moitié :
 *   - moitié MATELAS : champs « …MATELAS… », colonne de gauche (confort,
 *     technologie) et tout ce qui est au-dessus de la ligne de partage ;
 *   - moitié SOMMIER : le reste (bas de l'affiche).
 * Chaque moitié devient une page de la bibliothèque (apparences d'origine,
 * vectorielles, intactes). L'outil recompose ensuite n'importe quel matelas
 * avec n'importe quel sommier, sur le masque officiel.
 *
 * Les affiches qui ne se découpent pas (packs boxspring, ensembles relax,
 * 3 colonnes, ensembles pub) sont gardées entières.
 *
 * Sortie : <sortie>/bibliotheque.pdf (pages) + <sortie>/catalogue.js
 * (window.LITERIE_CATALOGUE). Les polices, images et codes-barres identiques
 * d'une affiche à l'autre ne sont stockés qu'une fois.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream,
  PDFString, PDFHexString, PDFNumber,
} = require('pdf-lib');

const SRC = process.argv[2];
const OUT = process.argv[3] || path.join(__dirname, '..', 'campagnes', 'literie');
if (!SRC) { console.error('Usage : node scripts/build-literie.js <dossier-source> [dossier-sortie]'); process.exit(1); }

// Ligne de partage matelas / sommier (repère PDF, origine en bas) et bord
// droit de la colonne de gauche (pictos confort / technologie).
const SPLIT_Y = 430;
const LEFT_COL_X = 260;

const walk = d => fs.readdirSync(d, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : (/\.pdf$/i.test(e.name) ? [path.join(d, e.name)] : []));

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
const slug = s => norm(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/* ── Lecture des champs d'une page ───────────────────────────── */
function strOf(o) {
  if (!o) return '';
  if (o instanceof PDFString || o instanceof PDFHexString) return o.decodeText();
  return '';
}
function fieldName(ctx, w) {
  const parts = [];
  let node = w;
  for (let i = 0; node && i < 8; i++) {
    const t = strOf(ctx.lookup(node.get(PDFName.of('T'))));
    if (t) parts.unshift(t);
    const p = node.get(PDFName.of('Parent'));
    node = p ? ctx.lookup(p) : null;
  }
  return parts.join('.').trim();
}
function fieldValue(ctx, w) {
  let node = w;
  for (let i = 0; node && i < 8; i++) {
    const v = ctx.lookup(node.get(PDFName.of('V')));
    if (v) return strOf(v).trim();
    const p = node.get(PDFName.of('Parent'));
    node = p ? ctx.lookup(p) : null;
  }
  return '';
}
const nums = (ctx, a) => ctx.lookup(a).asArray().map(n => ctx.lookup(n).asNumber());

function readWidgets(doc) {
  const ctx = doc.context;
  const page = doc.getPage(0);
  const annots = page.node.Annots();
  const out = [];
  if (!annots) return out;
  for (const ref of annots.asArray()) {
    const w = ctx.lookup(ref);
    if (!(w instanceof PDFDict)) continue;
    if (w.get(PDFName.of('Subtype')) !== PDFName.of('Widget')) continue;
    const flags = w.get(PDFName.of('F')) ? ctx.lookup(w.get(PDFName.of('F'))).asNumber() : 0;
    if (flags & 2) continue; // champ masqué
    const ap = ctx.lookup(w.get(PDFName.of('AP')));
    if (!(ap instanceof PDFDict)) continue;
    let nRef = ap.get(PDFName.of('N'));
    let n = ctx.lookup(nRef);
    if (n instanceof PDFDict && !(n instanceof PDFStream)) {
      // bouton à états : apparence de l'état courant
      const as = w.get(PDFName.of('AS'));
      nRef = as ? n.get(as) : null;
      n = nRef ? ctx.lookup(nRef) : null;
    }
    if (!(n instanceof PDFStream) || !(nRef instanceof PDFRef)) continue;
    const rect = nums(ctx, w.get(PDFName.of('Rect')));
    const r = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])];
    out.push({ name: fieldName(ctx, w), value: fieldValue(ctx, w), rect: r, apRef: nRef, ap: n });
  }
  return out;
}

/* Matrice qui place l'apparence (BBox transformée par Matrix) dans Rect. */
function placement(ctx, ap, rect) {
  const bb = nums(ctx, ap.dict.get(PDFName.of('BBox')));
  const m = ap.dict.get(PDFName.of('Matrix')) ? nums(ctx, ap.dict.get(PDFName.of('Matrix'))) : [1, 0, 0, 1, 0, 0];
  const pts = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]]
    .map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const sx = (x1 - x0) ? (rect[2] - rect[0]) / (x1 - x0) : 1;
  const sy = (y1 - y0) ? (rect[3] - rect[1]) / (y1 - y0) : 1;
  return [sx, 0, 0, sy, rect[0] - x0 * sx, rect[1] - y0 * sy];
}

/* ── Fond de page de l'affiche ─────────────────────────────────
   Pastilles « -40 % Hors éco-part. », traits des prix barrés… sont dessinés
   dans le contenu de la page, pas dans les champs. Le contenu est lu
   opération par opération (repère courant suivi) : chaque tracé ou texte
   est attribué à une moitié selon sa position. Pour la moitié qui ne le
   garde pas, il est neutralisé (tracé fermé sans peinture « n », texte
   retiré) : couleurs, épaisseurs et polices restent réglées à l'identique.
   La mention « Masque n°X » est toujours retirée (le masque porte la sienne). */
function tokenize(src) {
  const out = []; let i = 0; const n = src.length;
  const ws = c => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const delim = c => '()<>[]{}/%'.includes(String.fromCharCode(c));
  while (i < n) {
    const c = src.charCodeAt(i);
    if (ws(c)) { i++; continue; }
    const ch = src[i];
    if (ch === '%') { while (i < n && src[i] !== '\n' && src[i] !== '\r') i++; continue; }
    const start = i;
    if (ch === '(') {
      let depth = 0;
      for (; i < n; i++) {
        if (src[i] === '\\') { i++; continue; }
        if (src[i] === '(') depth++;
        else if (src[i] === ')') { depth--; if (!depth) { i++; break; } }
      }
      out.push({ t: 'str', s: src.slice(start, i) }); continue;
    }
    if (ch === '<' && src[i + 1] === '<') { out.push({ t: 'dict<', s: '<<' }); i += 2; continue; }
    if (ch === '>' && src[i + 1] === '>') { out.push({ t: 'dict>', s: '>>' }); i += 2; continue; }
    if (ch === '<') { i = src.indexOf('>', i) + 1; out.push({ t: 'str', s: src.slice(start, i) }); continue; }
    if (ch === '[' || ch === ']') { out.push({ t: ch, s: ch }); i++; continue; }
    if (ch === '/') { i++; while (i < n && !ws(src.charCodeAt(i)) && !delim(src.charCodeAt(i))) i++; out.push({ t: 'name', s: src.slice(start, i) }); continue; }
    while (i < n && !ws(src.charCodeAt(i)) && !delim(src.charCodeAt(i))) i++;
    const s = src.slice(start, i) || src[i++];
    out.push(/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? { t: 'num', s, v: parseFloat(s) } : { t: 'op', s });
  }
  return out;
}
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
const SHOW = new Set(['Tj', 'TJ', "'", '"']);

/* Réécrit le contenu en ne gardant que ce que keep(x, y) accepte. */
function filtrerContenu(src, keep) {
  const toks = tokenize(src);
  let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
  let tm = [1, 0, 0, 1, 0, 0], tlm = [1, 0, 0, 1, 0, 0];
  let pts = [];
  let ops = []; let out = '';
  let gardes = 0, retires = 0;
  for (const t of toks) {
    if (t.t !== 'op') { ops.push(t); continue; }
    const a = ops.filter(o => o.t === 'num').map(o => o.v);
    const operands = ops.map(o => o.s).join(' ');
    let emit = true, repl = null;
    switch (t.s) {
      case 'q': stack.push(ctm.slice()); break;
      case 'Q': ctm = stack.pop() || [1, 0, 0, 1, 0, 0]; break;
      case 'cm': ctm = mul(a.slice(0, 6), ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
      case 'Tm': tm = a.slice(0, 6); tlm = tm.slice(); break;
      case 'Td': case 'TD': tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); tm = tlm.slice(); break;
      case 're': pts.push(apply(ctm, a[0], a[1]), apply(ctm, a[0] + a[2], a[1] + a[3])); break;
      case 'm': case 'l': pts.push(apply(ctm, a[0], a[1])); break;
      case 'c': pts.push(apply(ctm, a[4], a[5])); break;
      case 'v': case 'y': pts.push(apply(ctm, a[2], a[3])); break;
      case 'n': case 'W': case 'W*': if (t.s === 'n') pts = []; break;
      default:
        if (PAINT.has(t.s)) {
          const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
          // Un aplat qui couvre presque toute la page est un fond (souvent blanc) :
          // on le retire, sinon il masquerait l'autre moitié ou le masque officiel.
          const fondPage = pts.length && Math.max(...xs) - Math.min(...xs) > 900 && Math.max(...ys) - Math.min(...ys) > 650;
          if (pts.length && (fondPage || !keep(cx, cy))) { repl = 'n'; retires++; } else gardes++;
          pts = [];
        } else if (SHOW.has(t.s)) {
          const [x, y] = apply(mul(tm, ctm), 0, 0);
          const label = /Masque n/.test(operands.replace(/\\260/g, '°'));
          if (label || !keep(x, y)) { emit = false; retires++; } else gardes++;
        } else if (t.s === 'Do' || t.s === 'BI' || t.s === 'sh') {
          const [x, y] = apply(ctm, 0.5, 0.5);
          if (!keep(x, y)) { emit = false; retires++; } else gardes++;
        }
    }
    if (repl) out += repl + '\n';
    else if (emit) out += (operands ? operands + ' ' : '') + t.s + '\n';
    ops = [];
  }
  return { out, gardes, retires };
}
function contenuPage(doc) {
  const c = doc.getPage(0).node.Contents();
  const list = !c ? [] : c instanceof PDFArray ? c.asArray().map(r => doc.context.lookup(r)) : [c];
  return list.map(s => s instanceof PDFRawStream
    ? (s.dict.get(PDFName.of('Filter')) ? require('zlib').inflateSync(Buffer.from(s.contents)) : Buffer.from(s.contents)).toString('latin1')
    : Buffer.from(s.getContents()).toString('latin1')).join('\n');
}

/* Ajoute au document source une page qui dessine le fond (filtré) puis les
   champs donnés, dans l'ordre d'affichage d'origine (champs au-dessus). */
function addLayerPage(doc, widgets, size, fond) {
  const ctx = doc.context;
  const xo = {};
  let ops = fond ? 'q\n' + fond + 'Q\n' : '';
  widgets.forEach((w, i) => {
    if (!w.ap.dict.get(PDFName.of('Subtype'))) w.ap.dict.set(PDFName.of('Subtype'), PDFName.of('Form'));
    if (!w.ap.dict.get(PDFName.of('Type'))) w.ap.dict.set(PDFName.of('Type'), PDFName.of('XObject'));
    const k = 'F' + i;
    xo[k] = w.apRef;
    const m = placement(ctx, w.ap, w.rect).map(v => +v.toFixed(4));
    ops += `q ${m.join(' ')} cm /${k} Do Q\n`;
  });
  const src = doc.getPage(0).node.Resources();
  const page = doc.addPage(size);
  const stream = ctx.flateStream(ops);
  page.node.set(PDFName.of('Contents'), ctx.register(stream));
  // ressources du fond (polices, états graphiques) + apparences des champs
  const res = src ? src.clone(ctx) : ctx.obj({});
  const old = res.get(PDFName.of('XObject')) ? ctx.lookup(res.get(PDFName.of('XObject'))) : null;
  const xod = old ? old.clone(ctx) : ctx.obj({});
  for (const [k, ref] of Object.entries(xo)) xod.set(PDFName.of(k), ref);
  res.set(PDFName.of('XObject'), xod);
  page.node.set(PDFName.of('Resources'), res);
  return doc.getPageCount() - 1;
}

/* ── Données lisibles d'une moitié (pour l'interface) ────────── */
function prixDe(ws, re) {
  const get = n => (ws.find(w => w.name.replace(/\s+/g, ' ') === n) || {}).value || '';
  const cases = [];
  for (let i = 1; i <= 30; i++) {
    const dim = get(`DIMENSION ${re} CASE ${i}`);
    const p = get(`PRIX ${re} CASE ${i}`);
    if (!p) continue;
    const c = get(`CENTS ${re} CASE ${i}`) || '00';
    const pb = get(`PRIX BARRE ${re} CASE ${i}`);
    const cb = get(`CENTS BARRE ${re} CASE ${i}`) || '00';
    const pct = get(`CHIFFRE POURCENTAGE ${re} CASE ${i}`);
    cases.push({ dim, prix: +(p.replace(/\D/g, '') + '.' + c.replace(/\D/g, '').slice(0, 2)),
      barre: pb ? +(pb.replace(/\D/g, '') + '.' + cb.replace(/\D/g, '').slice(0, 2)) : null, pct: pct || null });
  }
  return cases;
}
function parseNom(nom) {
  // « Matelas INTEGRAL 3 - Couchage 140x190x21 cm »
  const m = String(nom).match(/^\s*(Matelas|Sommier)\s+(.*?)\s*-\s*Couchage\s+([\dx ]+?)\s*cm/i);
  if (!m) return { nom: String(nom).trim(), couchage: '' };
  return { nom: m[2].replace(/\s+/g, ' ').trim(), couchage: m[3].replace(/\s+/g, '') };
}

const MARQUES = ['DREAMEA EDITION', 'DREAMEA', 'NUIT FAUBOURG', 'BULTEX', 'EPEDA', 'SIMMONS', 'MERINOS', 'FLEX', 'EBAC', 'BOXSPRING'];
function marqueDe(file) {
  const b = norm(path.basename(file)).replace(/_/g, ' ');
  if (/^BOXSPRING EPEDA/.test(b)) return 'EPEDA';
  return MARQUES.find(m => b.startsWith(m)) || (MARQUES.find(m => b.includes(m)) || '');
}
function versionDe(file) {
  const b = norm(path.basename(file));
  if (/SPOT/.test(b)) return 'pub';
  if (/(^|[_ ])PROMO([_ ]|$)/.test(b)) return 'promo';
  if (/(^|[_ ])FDR([_ ]|$)/.test(b)) return 'fdr';
  return null;
}
// numéro de masque imprimé sur l'affiche (« Masque n°2 ») : famille de mise en page
function familleDe(doc) {
  try {
    const c = doc.getPage(0).node.Contents();
    const raw = c instanceof PDFRawStream ? require('zlib').inflateSync(Buffer.from(c.contents)).toString('latin1') : '';
    const m = raw.match(/Masque n\\260\s*(\d)/) || raw.match(/Masque n.\s*(\d)/);
    if (m) return +m[1];
  } catch (e) {}
  return null;
}
const FAMILLE = { 1: 'gamme', 2: 'gamme', 3: '3col', 4: '3col', 5: 'pack', 6: 'pack', 7: 'relax', 8: 'relax' };
const MASQUE_DE = { gamme: ['N1', 'N2'], '3col': ['N3', 'N4'], pack: ['N5', 'N6'], relax: ['N7', 'N8'] };

/* Nom affiché d'une affiche entière (pack, ensemble…), tiré du titre du
   pack (« CONTINENTAL RELAX : 1 matelas… ») ou du nom du fichier. La clé
   regroupe les versions FDR / PROMO / PUB d'un même ensemble, même quand
   les fichiers ne sont pas nommés pareil (« ZEN esprit 2 + tandem 2 » et
   « ZEN - TANDEM 2 + ESPRIT 2 »). */
function nomEnsemble(file, ws) {
  const titre = (ws.find(w => /^TITRE( \d)?$/.test(w.name) && w.value) || {}).value || '';
  let b = path.basename(file, '.pdf').replace(/_/g, ' ');
  b = b.replace(/\b(FDR|PROMO|SPOT|BOXSPRING|PLANCHE)\b/gi, ' ');
  for (const m of MARQUES) b = b.replace(new RegExp('^\\s*' + m + '\\b', 'i'), ' ');
  b = b.replace(/^\s*(RELAX|ENSEMBLE|ENS)\b/i, ' ').replace(/\b\d{2,3}X\d{3}\b/gi, ' ').replace(/\bavec 140\b/i, ' ');
  b = b.replace(/\s+/g, ' ').replace(/^[\s+-]+|[\s+-]+$/g, '').trim();
  const pack = titre.match(/^\s*([^:]+?)\s*:/);
  const titre2 = (ws.find(w => w.name === 'TITRE 2' && w.value) || {}).value || '';
  const nom = pack ? pack[1].trim() : /^Ensemble/i.test(titre) && titre2 ? titre2.trim() : b;
  const cle = [...new Set(norm(nom).replace(/[^A-Z0-9 ]/g, ' ').split(' ')
    .filter(w => w && !['CADRE', 'RELAX', 'AVEC', 'ENS', 'ENSEMBLE'].includes(w)))].sort().join('-').toLowerCase();
  return { nom, titre, cle };
}

/* ── Programme ───────────────────────────────────────────────── */
(async () => {
  const files = walk(SRC).sort();
  const lib = await PDFDocument.create();
  lib.setTitle('Bibliothèque Literie — Campagnes');
  const pages = [];            // id de chaque page de la bibliothèque
  const masques = {};
  const halves = { matelas: {}, sommier: {} };
  const ensembles = {};
  const alertes = [];

  for (const file of files) {
    const base = path.basename(file);
    const bytes = fs.readFileSync(file);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const size = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];

    // masques officiels : page copiée telle quelle
    const mm = base.match(/MASQUE_N(\d)/i);
    if (mm) {
      const id = 'N' + mm[1] + (/destockage v2/i.test(base) ? 'D2' : /destockage/i.test(base) ? 'D' : '');
      const [p] = await lib.copyPages(doc, [0]);
      lib.addPage(p);
      pages.push('mask:' + id);
      masques[id] = { page: pages.length - 1, nom: base.replace(/\.pdf$/i, '') };
      continue;
    }

    const version = versionDe(file);
    if (!version) { alertes.push('ignoré (ni FDR, ni PROMO, ni SPOT dans le nom) : ' + base); continue; }
    const ws = readWidgets(doc);
    if (!ws.length) { alertes.push('aucun champ lisible : ' + base); continue; }
    const promo = ws.some(w => /BARRE|POURCENTAGE/i.test(w.name) && w.value && !/^€$/.test(w.value));
    let fam = FAMILLE[familleDe(doc)] || 'gamme';
    const nomM = (ws.find(w => w.name === 'NOM MATELAS') || {}).value || '';
    const nomS = (ws.find(w => w.name === 'NOM SOMMIER') || {}).value || '';
    const decoupable = fam === 'gamme' && /^Matelas\s+\S/i.test(nomM) && /^Sommier\s+\S/i.test(nomS)
      && !/^(Matelas|Sommier)\s+-/i.test(nomM + ' ' + nomS) && !ws.some(w => /^TITRE/.test(w.name) && w.value);
    const marque = marqueDe(file);

    if (decoupable) {
      // rangement des champs dans leur moitié
      const sideXY = (x, y) => (x < LEFT_COL_X || y > SPLIT_Y) ? 'matelas' : 'sommier';
      const sideOf = w => sideXY((w.rect[0] + w.rect[2]) / 2, (w.rect[1] + w.rect[3]) / 2);
      const M = [], S = [];
      for (const w of ws) {
        const side = sideOf(w);
        const byName = /MATELAS/i.test(w.name) ? 'matelas' : /SOMMIER/i.test(w.name) ? 'sommier' : null;
        if (byName && byName !== side && !/(CONFORT|TECHNO)/i.test(w.name))
          alertes.push(`champ « ${w.name} » hors de sa moitié (${base})`);
        (side === 'matelas' ? M : S).push(w);
      }
      const fond = contenuPage(doc);
      const fM = filtrerContenu(fond, (x, y) => sideXY(x, y) === 'matelas');
      const fS = filtrerContenu(fond, (x, y) => sideXY(x, y) === 'sommier');
      const iM = addLayerPage(doc, M, size, fM.out), iS = addLayerPage(doc, S, size, fS.out);
      const [pM, pS] = await lib.copyPages(doc, [iM, iS]);
      lib.addPage(pM); pages.push(`M:${base}`); const pageM = pages.length - 1;
      lib.addPage(pS); pages.push(`S:${base}`); const pageS = pages.length - 1;

      for (const [kind, nomBrut, page, re] of [['matelas', nomM, pageM, 'MATELAS'], ['sommier', nomS, pageS, 'SOMMIER']]) {
        const { nom, couchage } = parseNom(nomBrut);
        const cases = prixDe(ws, re);
        const enPromo = cases.some(c => c.barre != null || c.pct);
        const key = slug(nom) + (kind === 'sommier' && couchage ? '-' + couchage.split('x').slice(0, 2).join('x') : '');
        const h = halves[kind][key] || (halves[kind][key] = {
          key, nom, couchage, marque: kind === 'matelas' ? marque : '', vus: [], cands: [],
        });
        if (kind === 'sommier' && !h.vus.includes(marque)) h.vus.push(marque);
        // une moitié « promo » ou « pub » sans prix barré est au prix fond de rayon
        const v = !enPromo ? 'fdr' : version;
        h.cands.push({ v, page, fichier: base, cases, promo: enPromo,
          avec: parseNom(kind === 'matelas' ? nomS : nomM).nom,
          dates: (ws.find(w => w.name === 'DATE PROLONG' && sideOf(w) === kind) || {}).value || '' });
      }
    } else {
      // affiche gardée entière
      const all = addLayerPage(doc, ws, size, filtrerContenu(contenuPage(doc), () => true).out);
      const [p] = await lib.copyPages(doc, [all]);
      lib.addPage(p); pages.push(`E:${base}`);
      const { nom, titre, cle } = nomEnsemble(file, ws);
      if (fam === 'gamme') fam = /Ensemble/i.test(titre) ? 'pack' : fam;
      const e = ensembles[cle] || (ensembles[cle] = { key: cle, nom, marque, versions: {} });
      if (version === 'fdr') e.nom = nom;            // le nom du fichier FDR fait foi
      e.marque = e.marque || marque;
      // contenu lisible : « Matelas ORSAY · Sommier TRIOMPHE 2 COFFRE MANUEL… »
      e.contenu = e.contenu || ws.filter(w => /^NOM /.test(w.name) && w.value)
        .map(w => w.value.replace(/\s*-\s*Couchage.*$/i, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      const v = !promo ? 'fdr' : version === 'pub' ? 'pub' : 'promo';
      e.versions[v] = { page: pages.length - 1, fichier: base, promo, famille: fam,
        dates: (ws.find(w => w.name === 'DATE PROLONG') || {}).value || '' };
    }
  }

  /* ── Lignes de prix ─────────────────────────────────────────────
     Une même moitié (ex. sommier COFFRE INGENIEUX) peut apparaître sur
     plusieurs affiches de la centrale, parfois avec des PRIX DIFFÉRENTS.
     Chaque jeu de prix fond de rayon devient une ligne distincte (signalée) ;
     la version promo s'y rattache quand ses prix barrés sont ces prix FDR. */
  const dimKey = d => String(d || '').replace(/\s+/g, '').toLowerCase();
  // euros seuls : les centimes barrés sont mal nommés dans certains gabarits
  const baseSig = c => Object.fromEntries(c.cases.map(x => [dimKey(x.dim), Math.floor(x.barre != null ? x.barre : x.prix)]));
  const compat = (a, b) => {
    const ks = Object.keys(a).filter(k => k in b);
    return ks.length > 0 && ks.every(k => a[k] === b[k]);
  };
  const lignes = kind => {
    const out = [];
    for (const h of Object.values(halves[kind])) {
      const groupes = [];
      // FDR d'abord (ils définissent les lignes), puis promo / pub
      const cands = h.cands.slice().sort((a, b) => (a.v === 'fdr' ? 0 : 1) - (b.v === 'fdr' ? 0 : 1) || b.cases.length - a.cases.length);
      for (const c of cands) {
        const sig = baseSig(c);
        let g = groupes.find(g => compat(g.sig, sig));
        if (!g) { g = { sig: {}, cands: [] }; groupes.push(g); }
        Object.assign(g.sig, sig);
        g.cands.push(c);
      }
      groupes.forEach((g, i) => {
        const versions = {};
        for (const c of g.cands) {
          const prev = versions[c.v];
          // plusieurs affiches pour la même version : la plus complète, à
          // défaut celle dont c'est le produit principal (nom du fichier)
          const own = norm(c.fichier).includes(norm(h.nom));
          if (!prev || c.cases.length > prev.cases.length || (c.cases.length === prev.cases.length && own && !prev.own))
            versions[c.v] = Object.assign({}, c, { own });
        }
        for (const v of Object.values(versions)) { delete v.own; delete v.v; }
        out.push({
          key: h.key + (groupes.length > 1 ? '~' + (i + 1) : ''),
          nom: h.nom, couchage: h.couchage, marque: h.marque, vus: h.vus,
          variante: groupes.length > 1 ? { n: i + 1, total: groupes.length } : null,
          avec: [...new Set(g.cands.map(c => c.avec).filter(Boolean))],
          versions,
        });
      });
      if (groupes.length > 1) alertes.push(`${kind} ${h.nom} : ${groupes.length} jeux de prix différents selon l'affiche (${groupes.map(g => g.cands.map(c => c.fichier).join(' / ')).join(' | ')})`);
    }
    return out;
  };
  const lignesMatelas = lignes('matelas'), lignesSommiers = lignes('sommier');

  /* ── Dédoublonnage : un objet identique n'est stocké qu'une fois ── */
  const ctx = lib.context;
  const serial = obj => {
    // sérialisation canonique (les références sont remplacées par leur canonique)
    if (obj instanceof PDFRef) return 'R' + canon(obj).toString();
    if (obj instanceof PDFArray) return '[' + obj.asArray().map(serial).join(' ') + ']';
    if (obj instanceof PDFStream) {
      const body = obj instanceof PDFRawStream ? Buffer.from(obj.contents) : Buffer.from(obj.getContents());
      return 'S' + serial(obj.dict) + crypto.createHash('sha1').update(body).digest('hex');
    }
    if (obj instanceof PDFDict) {
      const ks = [...obj.entries()].map(([k, v]) => k.toString() + ' ' + serial(v)).sort();
      return '<<' + ks.join(' ') + '>>';
    }
    return obj.toString();
  };
  let alias = new Map();
  const canon = r => { let x = r; while (alias.has(x.toString())) x = alias.get(x.toString()); return x; };
  for (let pass = 0; pass < 12; pass++) {
    const seen = new Map(); let n = 0;
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (alias.has(ref.toString())) continue;
      if (obj instanceof PDFDict && (obj.get(PDFName.of('Type')) === PDFName.of('Page') || obj.get(PDFName.of('Type')) === PDFName.of('Pages') || obj.get(PDFName.of('Type')) === PDFName.of('Catalog'))) continue;
      if (!(obj instanceof PDFDict || obj instanceof PDFStream || obj instanceof PDFArray)) continue;
      const h = crypto.createHash('sha1').update(serial(obj)).digest('hex');
      if (seen.has(h)) { alias.set(ref.toString(), seen.get(h)); n++; } else seen.set(h, ref);
    }
    if (!n) break;
  }
  // réécriture des références vers leur canonique
  const rewrite = obj => {
    if (obj instanceof PDFArray) { for (let i = 0; i < obj.size(); i++) { const v = obj.get(i); if (v instanceof PDFRef) obj.set(i, canon(v)); else rewrite(v); } }
    else if (obj instanceof PDFStream) rewrite(obj.dict);
    else if (obj instanceof PDFDict) { for (const [k, v] of obj.entries()) { if (v instanceof PDFRef) obj.set(k, canon(v)); else rewrite(v); } }
  };
  for (const [, obj] of ctx.enumerateIndirectObjects()) rewrite(obj);
  // suppression des objets devenus inutiles (non atteignables depuis le catalogue)
  const reach = new Set();
  const visit = o => {
    if (o instanceof PDFRef) { const k = o.toString(); if (reach.has(k)) return; reach.add(k); visit(ctx.lookup(o)); }
    else if (o instanceof PDFArray) o.asArray().forEach(visit);
    else if (o instanceof PDFStream) visit(o.dict);
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) visit(v);
  };
  visit(ctx.trailerInfo.Root); if (ctx.trailerInfo.Info) visit(ctx.trailerInfo.Info);
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!reach.has(ref.toString())) ctx.delete(ref);

  fs.mkdirSync(OUT, { recursive: true });
  const pdfBytes = await lib.save({ useObjectStreams: true });
  fs.writeFileSync(path.join(OUT, 'bibliotheque.pdf'), pdfBytes);

  const byNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }) || a.couchage.localeCompare(b.couchage);
  const catalogue = {
    genere: new Date().toISOString(),
    pages: pages.length,
    masques,
    matelas: lignesMatelas.sort((a, b) => (a.marque || '').localeCompare(b.marque || '') || byNom(a, b)),
    sommiers: lignesSommiers.sort(byNom),
    ensembles: Object.values(ensembles).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })),
  };
  fs.writeFileSync(path.join(OUT, 'catalogue.js'),
    '/* Généré par scripts/build-literie.js — ne pas modifier à la main. */\n' +
    'window.LITERIE_CATALOGUE = ' + JSON.stringify(catalogue) + ';\n');

  // contrôle de fidélité (outil de développement) : liste des pages
  if (process.env.LITERIE_PAGES) fs.writeFileSync(process.env.LITERIE_PAGES, JSON.stringify(pages));
  console.log(`bibliothèque : ${pages.length} pages, ${(pdfBytes.length / 1048576).toFixed(1)} Mo`);
  console.log(`matelas : ${catalogue.matelas.length} · sommiers : ${catalogue.sommiers.length} · ensembles : ${catalogue.ensembles.length} · masques : ${Object.keys(masques).join(', ')}`);
  alertes.forEach(a => console.log('⚠ ' + a));
})().catch(e => { console.error(e); process.exit(1); });
