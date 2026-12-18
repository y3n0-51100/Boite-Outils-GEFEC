/*
 * Construction de la bibliothèque « Literie » (site Campagnes) à partir des
 * PDF officiels de la centrale. Module commun :
 *   - navigateur : window.LiterieBuild (console admin : dépôt des zip) ;
 *   - Node       : require('campagnes/js/literie-build.js') (scripts/build-literie.js).
 *
 *   LiterieBuild.analyserNom(nom)                 → nature d'un fichier d'après son nom
 *   LiterieBuild.analyserPdf(PDFLib, nom, octets) → nature + produits lus dans le PDF
 *   LiterieBuild.construire(PDFLib, fichiers, { progres })
 *       fichiers : [{ nom, chemin, octets }]  →  { pdf, catalogue, alertes, analyse }
 *
 * Les affiches de la centrale sont des formulaires : chaque texte, prix,
 * code-barres et picto est un champ nommé (« PRIX MATELAS CASE 1 »,
 * « NOM SOMMIER », « TECHNO_af_image »…) dont l'apparence est déjà dessinée.
 * Chaque champ est rangé dans sa moitié :
 *   - moitié MATELAS : colonne de gauche (confort, technologie) et tout ce
 *     qui est au-dessus de la ligne de partage ;
 *   - moitié SOMMIER : le reste (bas de l'affiche).
 * Chaque moitié devient une page de la bibliothèque (apparences d'origine,
 * vectorielles). Les champs PRIX / CENTS / PRIX BARRE / POURCENTAGE sont
 * mis à part : leur géométrie (cadre, corps, alignement, couleur) est
 * gardée dans le catalogue et l'outil les redessine avec la police
 * d'origine, au prix d'origine ou au prix saisi par le magasin.
 *
 * Les affiches qui ne se découpent pas (packs boxspring, ensembles relax,
 * 3 colonnes, ensembles pub) sont gardées entières, prix compris.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LiterieBuild = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Ligne de partage matelas / sommier (repère PDF, origine en bas) et bord
  // droit de la colonne de gauche (pictos confort / technologie).
  const SPLIT_Y = 430;
  const LEFT_COL_X = 260;

  const basename = p => String(p).split(/[\\/]/).pop();
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  const slug = s => norm(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const r2 = v => Math.round(v * 100) / 100;

  // octets ⇄ chaîne « latin1 » (un caractère par octet, sans transcodage)
  function latin1(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return s;
  }
  function octets(s) {
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xff;
    return u;
  }
  // empreinte 2 × 32 bits (dédoublonnage ; sans module « crypto »)
  function empreinte(data) {
    let h1 = 0xdeadbeef ^ data.length, h2 = 0x41c6ce57 ^ data.length;
    const str = typeof data === 'string';
    for (let i = 0; i < data.length; i++) {
      const c = str ? data.charCodeAt(i) : data[i];
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h1 >>> 0).toString(36) + '.' + (h2 >>> 0).toString(36) + '.' + data.length.toString(36);
  }

  /* ── Nature d'un fichier (nom) ───────────────────────────────── */
  function versionDe(nom) {
    const b = norm(basename(nom));
    if (/SPOT/.test(b)) return 'pub';
    if (/(^|[_ ])PROMO([_ ]|$)/.test(b)) return 'promo';
    if (/(^|[_ ])FDR([_ ]|$)/.test(b)) return 'fdr';
    return null;
  }
  function masqueDe(nom) {
    const base = basename(nom);
    const mm = base.match(/MASQUE_N(\d)/i);
    if (!mm) return null;
    return 'N' + mm[1] + (/destockage v2/i.test(base) ? 'D2' : /destockage/i.test(base) ? 'D' : '');
  }
  function analyserNom(nom) {
    if (!/\.pdf$/i.test(nom)) return { type: 'ignore', raison: 'pas un PDF' };
    const m = masqueDe(nom);
    if (m) return { type: 'masque', id: m };
    const v = versionDe(nom);
    if (v) return { type: v };
    return { type: 'ignore', raison: 'ni FDR, ni PROMO, ni SPOT, ni MASQUE dans le nom' };
  }

  /* ════════════════════════════════════════════════════════════════
     Fonctions dépendant de pdf-lib (passé en paramètre : PDFLib)
     ════════════════════════════════════════════════════════════════ */
  function outils(P) {
    const { PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream, PDFString, PDFHexString, decodePDFRawStream } = P;

    const strOf = o => (o instanceof PDFString || o instanceof PDFHexString) ? o.decodeText() : '';
    const contenu = s => s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents();
    const nums = (ctx, a) => ctx.lookup(a).asArray().map(n => ctx.lookup(n).asNumber());

    function herite(ctx, w, cle) {
      let node = w;
      for (let i = 0; node && i < 8; i++) {
        const v = node.get(PDFName.of(cle));
        if (v) return ctx.lookup(v);
        const p = node.get(PDFName.of('Parent'));
        node = p ? ctx.lookup(p) : null;
      }
      return null;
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

    function readWidgets(doc) {
      const ctx = doc.context;
      const annots = doc.getPage(0).node.Annots();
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
        const q = herite(ctx, w, 'Q');
        out.push({ name: fieldName(ctx, w), value: strOf(herite(ctx, w, 'V')).trim(), rect: r, apRef: nRef, ap: n,
          q: q ? q.asNumber() : 0 });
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

    function contenuPage(doc) {
      const c = doc.getPage(0).node.Contents();
      const list = !c ? [] : c instanceof PDFArray ? c.asArray().map(r => doc.context.lookup(r)) : [c];
      return list.map(s => latin1(contenu(s))).join('\n');
    }

    /* Ajoute au document source une page qui dessine le fond (filtré) puis les
       champs donnés, dans l'ordre d'affichage d'origine (champs au-dessus). */
    function addLayerPage(doc, widgets, size, fond, police) {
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
      page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(octets(ops))));
      // ressources du fond (polices, états graphiques) + apparences des champs
      const res = src ? src.clone(ctx) : ctx.obj({});
      const old = res.get(PDFName.of('XObject')) ? ctx.lookup(res.get(PDFName.of('XObject'))) : null;
      const xod = old ? old.clone(ctx) : ctx.obj({});
      for (const [k, ref] of Object.entries(xo)) xod.set(PDFName.of(k), ref);
      res.set(PDFName.of('XObject'), xod);
      page.node.set(PDFName.of('Resources'), res);
      return doc.getPageCount() - 1;
    }

    /* Champ prix : géométrie de son apparence, pour la redessiner à l'identique
       (« 1 1 w h re W n BT /Police corps Tf couleur x y Td (529) Tj ET »). */
    function champPrix(ctx, w, role) {
      const src = latin1(contenu(w.ap));
      const num = '([-+]?[\\d.]+)';
      const re = src.match(new RegExp(`${num}\\s+${num}\\s+${num}\\s+${num}\\s+re\\s+W`));
      const tf = src.match(/\/(\S+)\s+([\d.]+)\s+Tf/);
      const col = src.match(/Tf\s+((?:[\d.]+\s+){1,4}(?:g|rg|k))\s/);
      const td = src.match(new RegExp(`${num}\\s+${num}\\s+Td`));
      const bb = nums(ctx, w.ap.dict.get(PDFName.of('BBox')));
      const m = placement(ctx, w.ap, w.rect);
      const n = +((w.name.match(/CASE\s*(\d+)/i) || [])[1] || 0);
      let police = null;
      try {
        const res = ctx.lookup(w.ap.dict.get(PDFName.of('Resources')));
        const fonts = ctx.lookup(res.get(PDFName.of('Font')));
        const [, ref] = fonts.entries()[0];
        police = ref;
      } catch (e) {}
      return {
        r: role, n, v: w.value, rect: w.rect, police,
        m: [Math.round(m[0] * 1e4) / 1e4, Math.round(m[3] * 1e4) / 1e4, r2(m[4]), r2(m[5])],
        bw: r2(bb[2] - bb[0]),
        cl: re ? re.slice(1, 5).map(v => r2(+v)) : [1, 1, r2(bb[2] - bb[0] - 2), r2(bb[3] - bb[1] - 2)],
        fs: tf ? +tf[2] : 12, col: col ? col[1].trim().replace(/\s+/g, ' ') : '0 g',
        tx: td ? r2(+td[1]) : 2, ty: td ? r2(+td[2]) : 2, q: w.q || 0,
      };
    }

    return { readWidgets, placement, contenuPage, addLayerPage, champPrix, contenu, nums };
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
  function mul(a, b) {
    return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
      a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  }
  function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  function filtrerContenu(src, keep) {
    const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
    const SHOW = new Set(['Tj', 'TJ', "'", '"']);
    const toks = tokenize(src);
    let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
    let tm = [1, 0, 0, 1, 0, 0], tlm = [1, 0, 0, 1, 0, 0];
    let pts = [];
    let ops = []; let out = '';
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
            if (pts.length && (fondPage || !keep(cx, cy))) repl = 'n';
            pts = [];
          } else if (SHOW.has(t.s)) {
            const [x, y] = apply(mul(tm, ctm), 0, 0);
            const label = /Masque n/.test(operands.replace(/\\260/g, '°'));
            if (label || !keep(x, y)) emit = false;
          } else if (t.s === 'Do' || t.s === 'BI' || t.s === 'sh') {
            const [x, y] = apply(ctm, 0.5, 0.5);
            if (!keep(x, y)) emit = false;
          }
      }
      if (repl) out += repl + '\n';
      else if (emit) out += (operands ? operands + ' ' : '') + t.s + '\n';
      ops = [];
    }
    return out;
  }

  /* ── Données lisibles ────────────────────────────────────────── */
  function parseNom(nom) {
    // « Matelas INTEGRAL 3 - Couchage 140x190x21 cm »
    const m = String(nom).match(/^\s*(Matelas|Sommier)\s+(.*?)\s*-\s*Couchage\s+([\dx ]+?)\s*cm/i);
    if (!m) return { nom: String(nom).trim(), couchage: '' };
    return { nom: m[2].replace(/\s+/g, ' ').trim(), couchage: m[3].replace(/\s+/g, '') };
  }
  const MARQUES = ['DREAMEA EDITION', 'DREAMEA', 'NUIT FAUBOURG', 'BULTEX', 'EPEDA', 'SIMMONS', 'MERINOS', 'FLEX', 'EBAC', 'BOXSPRING'];
  function marqueDe(file) {
    const b = norm(basename(file)).replace(/_/g, ' ');
    if (/^BOXSPRING EPEDA/.test(b)) return 'EPEDA';
    return MARQUES.find(m => b.startsWith(m)) || (MARQUES.find(m => b.includes(m)) || '');
  }
  const FAMILLE = { 1: 'gamme', 2: 'gamme', 3: '3col', 4: '3col', 5: 'pack', 6: 'pack', 7: 'relax', 8: 'relax' };
  // numéro de masque imprimé sur l'affiche (« Masque n°2 ») : famille de mise en page
  function familleDe(fond) {
    const m = fond.match(/Masque n\\260\s*(\d)/) || fond.match(/Masque n.\s*(\d)/);
    return m ? +m[1] : null;
  }
  /* Nom affiché d'une affiche entière (pack, ensemble…), tiré du titre du
     pack (« CONTINENTAL RELAX : 1 matelas… ») ou du nom du fichier. La clé
     regroupe les versions FDR / PROMO / PUB d'un même ensemble, même quand
     les fichiers ne sont pas nommés pareil. */
  function nomEnsemble(file, ws) {
    const titre = (ws.find(w => /^TITRE( \d)?$/.test(w.name) && w.value) || {}).value || '';
    let b = basename(file).replace(/\.pdf$/i, '').replace(/_/g, ' ');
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
  const ROLE = n => {
    n = n.replace(/\s+/g, ' ').trim();
    if (/^PRIX BARRE\b/.test(n)) return 'pb';
    if (/^CENTS BARRE\b/.test(n)) return 'cb';
    if (/^PRIX\b/.test(n)) return 'p';
    if (/^CENTS\b/.test(n)) return 'c';
    if (/^CHIFFRE POURCENTAGE\b/.test(n)) return 'pct';
    return null;
  };
  /* Les centimes sont rattachés à leur prix par la position (à droite du prix,
     sur la même ligne) : dans certains gabarits, les noms « CASE n » des
     centimes barrés sont intervertis. */
  function apparier(champs) {
    for (const c of champs) {
      if (c.r !== 'c' && c.r !== 'cb') continue;
      const pr = c.r === 'c' ? 'p' : 'pb';
      let best = null, bd = Infinity;
      for (const p of champs) {
        if (p.r !== pr) continue;
        const recouvre = Math.min(p.rect[3], c.rect[3]) - Math.max(p.rect[1], c.rect[1]);
        if (recouvre <= 0) continue;
        const d = Math.abs(p.rect[2] - c.rect[0]);
        if (d < bd) { bd = d; best = p; }
      }
      if (best && bd < 30) c.n = best.n;
    }
  }
  const euros = s => String(s || '').replace(/\D/g, '');
  function casesDe(champs, ws, re) {
    const dimDe = n => (ws.find(w => w.name.replace(/\s+/g, ' ') === `DIMENSION ${re} CASE ${n}`) || {}).value || '';
    const ns = [...new Set(champs.filter(c => c.r === 'p' && euros(c.v)).map(c => c.n))].sort((a, b) => a - b);
    return ns.map(n => {
      const g = r => (champs.find(c => c.n === n && c.r === r) || {}).v || '';
      const p = euros(g('p')), c = euros(g('c')) || '00', pb = euros(g('pb')), cb = euros(g('cb')) || '00';
      return { n, dim: dimDe(n), prix: +(p + '.' + c.slice(0, 2)), barre: pb ? +(pb + '.' + cb.slice(0, 2)) : null, pct: g('pct') || null };
    });
  }

  /* ── Analyse rapide d'un fichier (dépôt d'un zip) ────────────── */
  async function analyserPdf(P, nom, bytes) {
    const a = analyserNom(nom);
    if (a.type === 'ignore' || a.type === 'masque') return Object.assign({ nom: basename(nom) }, a);
    const T = outils(P);
    try {
      const doc = await P.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
      const ws = T.readWidgets(doc);
      if (!ws.length) return { nom: basename(nom), type: 'ignore', raison: 'aucun champ lisible' };
      const get = n => (ws.find(w => w.name === n) || {}).value || '';
      const promo = ws.some(w => /BARRE|POURCENTAGE/i.test(w.name) && w.value && !/^€$/.test(w.value));
      const produits = ws.filter(w => /^NOM /.test(w.name) && w.value).map(w => w.value.replace(/\s*-\s*Couchage.*$/i, '').replace(/\s+/g, ' ').trim());
      const titre = get('TITRE'), titre2 = get('TITRE 2');
      const nomEns = /^Ensemble/i.test(titre) && titre2 ? titre2 : titre.replace(/\s*:.*$/, '');
      return { nom: basename(nom), type: a.type, promo, marque: marqueDe(nom), produits: titre ? ['Ensemble ' + nomEns.trim()] : produits };
    } catch (e) {
      return { nom: basename(nom), type: 'ignore', raison: 'PDF illisible' };
    }
  }

  /* ════════════════════════════════════════════════════════════════
     Construction complète
     ════════════════════════════════════════════════════════════════ */
  async function construire(P, fichiers, opts) {
    opts = opts || {};
    const progres = opts.progres || (() => {});
    const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream } = P;
    const T = outils(P);
    const files = fichiers.slice().sort((a, b) => (a.chemin || a.nom) < (b.chemin || b.nom) ? -1 : 1);
    const lib = await PDFDocument.create();
    lib.setTitle('Bibliothèque Literie — Campagnes');
    const pages = [];
    const masques = {};
    const halves = { matelas: {}, sommier: {} };
    const ensembles = {};
    const alertes = [];
    const analyse = [];
    let police = null;     // { page, w: largeurs (‰ du corps) des caractères utiles }

    for (let fi = 0; fi < files.length; fi++) {
      const f = files[fi];
      const base = basename(f.nom);
      progres(fi, files.length, base);
      if (fi % 4 === 3) await new Promise(r => setTimeout(r, 0));   // laisse respirer la page
      const nat = analyserNom(base);
      if (nat.type === 'ignore') { if (/\.pdf$/i.test(base)) alertes.push('ignoré (' + nat.raison + ') : ' + base); analyse.push({ nom: base, type: 'ignore', raison: nat.raison }); continue; }
      let doc;
      try { doc = await PDFDocument.load(f.octets, { ignoreEncryption: true, updateMetadata: false }); }
      catch (e) { alertes.push('PDF illisible : ' + base); analyse.push({ nom: base, type: 'ignore', raison: 'PDF illisible' }); continue; }
      const size = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];

      // masques officiels : page copiée telle quelle
      if (nat.type === 'masque') {
        const [p] = await lib.copyPages(doc, [0]);
        lib.addPage(p);
        pages.push('mask:' + nat.id);
        masques[nat.id] = { page: pages.length - 1, nom: base.replace(/\.pdf$/i, '') };
        analyse.push({ nom: base, type: 'masque', id: nat.id });
        continue;
      }

      const version = nat.type;
      const ws = T.readWidgets(doc);
      if (!ws.length) { alertes.push('aucun champ lisible : ' + base); analyse.push({ nom: base, type: 'ignore', raison: 'aucun champ lisible' }); continue; }
      const promo = ws.some(w => /BARRE|POURCENTAGE/i.test(w.name) && w.value && !/^€$/.test(w.value));
      const fond = T.contenuPage(doc);
      let fam = FAMILLE[familleDe(fond)] || 'gamme';
      const nomM = (ws.find(w => w.name === 'NOM MATELAS') || {}).value || '';
      const nomS = (ws.find(w => w.name === 'NOM SOMMIER') || {}).value || '';
      const decoupable = fam === 'gamme' && /^Matelas\s+\S/i.test(nomM) && /^Sommier\s+\S/i.test(nomS)
        && !/^(Matelas|Sommier)\s+-/i.test(nomM + ' ' + nomS) && !ws.some(w => /^TITRE/.test(w.name) && w.value);
      const marque = marqueDe(base);

      if (decoupable) {
        // rangement des champs dans leur moitié ; les prix sont mis à part
        const sideXY = (x, y) => (x < LEFT_COL_X || y > SPLIT_Y) ? 'matelas' : 'sommier';
        const sideOf = w => sideXY((w.rect[0] + w.rect[2]) / 2, (w.rect[1] + w.rect[3]) / 2);
        const M = [], S = [], CM = [], CS = [];
        for (const w of ws) {
          const side = sideOf(w);
          const byName = /MATELAS/i.test(w.name) ? 'matelas' : /SOMMIER/i.test(w.name) ? 'sommier' : null;
          if (byName && byName !== side && !/(CONFORT|TECHNO)/i.test(w.name))
            alertes.push(`champ « ${w.name} » hors de sa moitié (${base})`);
          const role = ROLE(w.name);
          if (role) {
            const c = T.champPrix(doc.context, w, role);
            const fdict = c.police && doc.context.lookup(c.police);
            if (!police && fdict && fdict.get(PDFName.of('Widths'))) {
              // police des prix (CircularStd Bold complète) : une page porteuse
              const fd = doc.context.lookup(c.police);
              const first = fd.get(PDFName.of('FirstChar')) ? doc.context.lookup(fd.get(PDFName.of('FirstChar'))).asNumber() : 0;
              const wid = T.nums(doc.context, fd.get(PDFName.of('Widths')));
              const w2 = {};
              for (const ch of '0123456789-,. ') w2[ch] = wid[ch.charCodeAt(0) - first] || 500;
              const pg = doc.addPage([10, 10]);
              pg.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { LitF: c.police } }));
              const [cp] = await lib.copyPages(doc, [doc.getPageCount() - 1]);
              lib.addPage(cp); pages.push('police');
              police = { page: pages.length - 1, nom: 'LitF', w: w2 };
            }
            delete c.police;
            (side === 'matelas' ? CM : CS).push(c);
          } else (side === 'matelas' ? M : S).push(w);
        }
        apparier(CM); apparier(CS);
        const fM = filtrerContenu(fond, (x, y) => sideXY(x, y) === 'matelas');
        const fS = filtrerContenu(fond, (x, y) => sideXY(x, y) === 'sommier');
        const iM = T.addLayerPage(doc, M, size, fM), iS = T.addLayerPage(doc, S, size, fS);
        const [pM, pS] = await lib.copyPages(doc, [iM, iS]);
        lib.addPage(pM); pages.push(`M:${base}`); const pageM = pages.length - 1;
        lib.addPage(pS); pages.push(`S:${base}`); const pageS = pages.length - 1;

        const lus = [];
        for (const [kind, nomBrut, page, re, champs] of [['matelas', nomM, pageM, 'MATELAS', CM], ['sommier', nomS, pageS, 'SOMMIER', CS]]) {
          const { nom, couchage } = parseNom(nomBrut);
          const cases = casesDe(champs, ws, re);
          const enPromo = cases.some(c => c.barre != null || c.pct);
          const key = slug(nom) + (kind === 'sommier' && couchage ? '-' + couchage.split('x').slice(0, 2).join('x') : '');
          const h = halves[kind][key] || (halves[kind][key] = {
            key, nom, couchage, marque: kind === 'matelas' ? marque : '', vus: [], cands: [],
          });
          if (kind === 'sommier' && !h.vus.includes(marque)) h.vus.push(marque);
          // une moitié « promo » ou « pub » sans prix barré est au prix fond de rayon
          const v = !enPromo ? 'fdr' : version;
          for (const c of champs) delete c.rect;
          h.cands.push({ v, page, fichier: base, cases, promo: enPromo, champs,
            avec: parseNom(kind === 'matelas' ? nomS : nomM).nom,
            dates: (ws.find(w => w.name === 'DATE PROLONG' && sideOf(w) === kind) || {}).value || '' });
          lus.push((kind === 'matelas' ? 'Matelas ' : 'Sommier ') + nom);
        }
        analyse.push({ nom: base, type: version, promo, marque, decoupe: true, produits: lus });
      } else {
        // affiche gardée entière
        const all = T.addLayerPage(doc, ws, size, filtrerContenu(fond, () => true));
        const [p] = await lib.copyPages(doc, [all]);
        lib.addPage(p); pages.push(`E:${base}`);
        const { nom, titre, cle } = nomEnsemble(base, ws);
        if (fam === 'gamme') fam = /Ensemble/i.test(titre) ? 'pack' : fam;
        const e = ensembles[cle] || (ensembles[cle] = { key: cle, nom, marque, versions: {} });
        if (version === 'fdr') e.nom = nom;            // le nom du fichier FDR fait foi
        e.marque = e.marque || marque;
        e.contenu = e.contenu || ws.filter(w => /^NOM /.test(w.name) && w.value)
          .map(w => w.value.replace(/\s*-\s*Couchage.*$/i, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
        const v = !promo ? 'fdr' : version === 'pub' ? 'pub' : 'promo';
        e.versions[v] = { page: pages.length - 1, fichier: base, promo, famille: fam,
          dates: (ws.find(w => w.name === 'DATE PROLONG') || {}).value || '' };
        analyse.push({ nom: base, type: version, promo, marque, decoupe: false, produits: ['Ensemble ' + nom] });
      }
    }
    progres(files.length, files.length, 'assemblage');

    /* ── Lignes de prix ─────────────────────────────────────────────
       Une même moitié peut apparaître sur plusieurs affiches de la centrale,
       parfois avec des PRIX DIFFÉRENTS. Chaque jeu de prix fond de rayon
       devient une ligne distincte (signalée) ; la version promo s'y rattache
       quand ses prix barrés sont ces prix FDR. */
    const dimKey = d => String(d || '').replace(/\s+/g, '').toLowerCase();
    const baseSig = c => Object.fromEntries(c.cases.map(x => [dimKey(x.dim), Math.floor(x.barre != null ? x.barre : x.prix)]));
    const compat = (a, b) => {
      const ks = Object.keys(a).filter(k => k in b);
      return ks.length > 0 && ks.every(k => a[k] === b[k]);
    };
    const lignes = kind => {
      const out = [];
      for (const h of Object.values(halves[kind])) {
        const groupes = [];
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
    const corps = new WeakMap();
    const serial = obj => {
      if (obj instanceof PDFRef) return 'R' + canon(obj).toString();
      if (obj instanceof PDFArray) return '[' + obj.asArray().map(serial).join(' ') + ']';
      if (obj instanceof PDFStream) {
        let h = corps.get(obj);
        if (!h) { h = empreinte(obj instanceof PDFRawStream ? obj.contents : obj.getContents()); corps.set(obj, h); }
        return 'S' + serial(obj.dict) + h;
      }
      if (obj instanceof PDFDict) {
        const ks = [...obj.entries()].map(([k, v]) => k.toString() + ' ' + serial(v)).sort();
        return '<<' + ks.join(' ') + '>>';
      }
      return obj.toString();
    };
    const alias = new Map();
    const canon = r => { let x = r; while (alias.has(x.toString())) x = alias.get(x.toString()); return x; };
    for (let pass = 0; pass < 12; pass++) {
      const seen = new Map(); let n = 0;
      for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
        if (alias.has(ref.toString())) continue;
        if (obj instanceof PDFDict && (obj.get(PDFName.of('Type')) === PDFName.of('Page') || obj.get(PDFName.of('Type')) === PDFName.of('Pages') || obj.get(PDFName.of('Type')) === PDFName.of('Catalog'))) continue;
        if (!(obj instanceof PDFDict || obj instanceof PDFStream || obj instanceof PDFArray)) continue;
        const h = empreinte(serial(obj));
        if (seen.has(h)) { alias.set(ref.toString(), seen.get(h)); n++; } else seen.set(h, ref);
      }
      if (!n) break;
      await new Promise(r => setTimeout(r, 0));
    }
    const rewrite = obj => {
      if (obj instanceof PDFArray) { for (let i = 0; i < obj.size(); i++) { const v = obj.get(i); if (v instanceof PDFRef) obj.set(i, canon(v)); else rewrite(v); } }
      else if (obj instanceof PDFStream) rewrite(obj.dict);
      else if (obj instanceof PDFDict) { for (const [k, v] of obj.entries()) { if (v instanceof PDFRef) obj.set(k, canon(v)); else rewrite(v); } }
    };
    for (const [, obj] of ctx.enumerateIndirectObjects()) rewrite(obj);
    const reach = new Set();
    const visit = o => {
      if (o instanceof PDFRef) { const k = o.toString(); if (reach.has(k)) return; reach.add(k); visit(ctx.lookup(o)); }
      else if (o instanceof PDFArray) o.asArray().forEach(visit);
      else if (o instanceof PDFStream) visit(o.dict);
      else if (o instanceof PDFDict) for (const [, v] of o.entries()) visit(v);
    };
    visit(ctx.trailerInfo.Root); if (ctx.trailerInfo.Info) visit(ctx.trailerInfo.Info);
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!reach.has(ref.toString())) ctx.delete(ref);

    const pdf = await lib.save({ useObjectStreams: true });
    const byNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }) || a.couchage.localeCompare(b.couchage);
    const catalogue = {
      genere: new Date().toISOString(),
      pages: pages.length,
      police,
      masques,
      matelas: lignesMatelas.sort((a, b) => (a.marque || '').localeCompare(b.marque || '') || byNom(a, b)),
      sommiers: lignesSommiers.sort(byNom),
      ensembles: Object.values(ensembles).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })),
    };
    return { pdf, catalogue, alertes, analyse, pages };
  }

  return { analyserNom, analyserPdf, construire, versionDe, masqueDe };
});
