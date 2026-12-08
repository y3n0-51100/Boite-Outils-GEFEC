/* ════════════════════════════════════════════════════════════════
   MOTEUR SOLDES — regroupements magasin vs fichier de la centrale
   ────────────────────────────────────────────────────────────────
   Entrées :
     · le fichier de la centrale (ZIP de PDF « Liste des prix de vente
       magasin pour un dépliant », un PDF par famille) : les produits déjà
       pilotés par la centrale, identiques pour toute la France ;
     · les regroupements libres du magasin (« Liste des produits soldes »
       Nosica) : VERROU et VIEUX STOCK, tout stock confondu.
   Sortie : la liste dédoublonnée des produits EN STOCK (Dispo. terme Ttl > 0)
   qui NE SONT PAS dans le fichier de la centrale.

   Lecture fiable : chaque ligne produit est ancrée sur son EAN (colonne
   « Code produit »), et chaque valeur est rangée dans sa colonne d'après la
   position des en-têtes de LA page lue (recalée page par page). Les EAN sont
   comparés sans les zéros de tête (0077924002328 ≡ 077924002328).

   Module UMD : utilisé tel quel par l'outil (navigateur) et par les tests
   (Node, pdfjs-dist). Aucune dépendance.
   ════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SoldeEngine = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ── EAN ─────────────────────────────────────────────────── */
  const EAN_RE = /^\d{8,14}$/;
  // clé de comparaison : chiffres seuls, sans zéros de tête
  function eanKey(s) { return String(s || '').replace(/\D/g, '').replace(/^0+/, ''); }
  // forme imprimée : toujours 13 chiffres (lue telle quelle par Intégration EAN)
  function ean13(s) { const d = String(s || '').replace(/\D/g, ''); return d.length < 13 ? d.padStart(13, '0') : d; }

  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const num = s => { const t = String(s || '').replace(/\s/g, '').replace(',', '.'); return t && /^-?\d*\.?\d+$/.test(t) ? parseFloat(t) : null; };

  /* ── Extraction PDF (pdf.js) ─────────────────────────────── */
  async function extractItems(pdfjsLib, data, docOptions) {
    const pdf = await pdfjsLib.getDocument(Object.assign({ data }, docOptions || {})).promise;
    const items = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      for (const it of tc.items) {
        const text = (it.str || '').replace(/\s+/g, ' ').trim();
        if (text) items.push({ text, x: it.transform[4], y: it.transform[5], w: it.width || 0, page: p });
      }
    }
    try { await pdf.destroy(); } catch (e) {}
    return { items, pages: pdf.numPages };
  }

  // regroupe les éléments d'une page en lignes (même ordonnée, à tol près)
  function rowsOfPage(items, tol) {
    tol = tol || 2.5;
    const s = items.slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const rows = [];
    for (const it of s) {
      const r = rows[rows.length - 1];
      if (r && Math.abs(r.y - it.y) <= tol) r.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    }
    rows.forEach(r => r.items.sort((a, b) => a.x - b.x));
    return rows;
  }
  function byPage(items) {
    const m = new Map();
    for (const it of items) { if (!m.has(it.page)) m.set(it.page, []); m.get(it.page).push(it); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]);
  }

  /* ── Reconnaissance du type de document ──────────────────── */
  function detectKind(items) {
    const head = norm(items.slice(0, 400).map(i => i.text).join(' '));
    if (/liste des produits soldes/.test(head) && /regroupement/.test(head)) return 'regroupement';
    if (/valorisation stock ancien/.test(head)) return 'ancien';
    if (/valorisation du stock/.test(head) && /code produit/.test(head)) return 'valorisation';
    if (/liste des prix de vente magasin/.test(head) || /media n/.test(head)) return 'centrale';
    return 'inconnu';
  }

  /* ── Fichier centrale ────────────────────────────────────── */
  // Tous les EAN du document. Seule la colonne EAN porte des nombres de 8 à 14
  // chiffres (prix avec virgule, n° de média sur 8 chiffres mis à part).
  function parseCentrale(items, fileName) {
    const keys = new Set();
    let media = '', titre = '';
    for (const it of items) {
      for (const tok of it.text.split(' ')) {
        if (/^\d{12,14}$/.test(tok)) keys.add(eanKey(tok));
      }
      if (!media) {
        const m = it.text.match(/M[ée]dia\s*n[°o]?\s*:?\s*(\d{5,10})\s*(?:"([^"]+)")?/i);
        if (m) { media = m[1]; titre = (m[2] || '').trim(); }
      } else if (!titre) {
        const m = it.text.match(/^"([^"]+)"$/);
        if (m) titre = m[1].trim();
      }
    }
    return { fileName: fileName || '', media, titre, keys };
  }

  /* ── Regroupement magasin (Liste des produits soldes) ────── */
  // positions de colonnes par défaut (relevées sur l'édition Nosica) : servent
  // de filet si un en-tête manque sur une page
  const DEF = { lib: 74, fam: 174, mar: 256, ori: 314, num: 346, prixRef: 522, dispoMin: 688, dispoMax: 744, hexp: 702, expo: 719, ttl: 733 };

  function headerLayout(pageItems) {
    const code = pageItems.find(i => /^code produit$/i.test(i.text));
    if (!code) return null;
    const band = pageItems.filter(i => i.y <= code.y + 3 && i.y >= code.y - 30);
    const find = (re, pred) => band.find(i => re.test(i.text) && (!pred || pred(i)));
    const c = i => i.x + i.w / 2;
    const L = Object.assign({}, DEF, { headerY: code.y - 30 });
    L.lib = code.x + code.w + 2;
    const lib = find(/^libell/i), fam = find(/^famille$/i), mar = find(/^marque$/i), ori = find(/^origine$/i);
    if (lib && fam) L.fam = lib.x + (fam.x - lib.x) * 0.67;
    if (fam && mar) L.mar = fam.x + (mar.x - fam.x) * 0.70;
    if (ori) L.ori = ori.x - 6;
    // deux colonnes « PVE TTC » : la première (avec éco.) ouvre la zone des montants
    const pve = band.filter(i => /^pve ttc$/i.test(i.text)).sort((a, b) => a.x - b.x)[0];
    if (pve) L.num = pve.x - 8;
    const ref = find(/^prix r[ée]f/i);
    if (ref) L.prixRef = c(ref);
    const dispo = find(/^dispo/i), nouv = find(/^nouveau$/i);
    if (dispo) L.dispoMin = dispo.x - 8;
    if (nouv) L.dispoMax = nouv.x - 3;
    const h = find(/^h\.?$/i), ex = find(/^ex$/i), ttl = find(/^ttl$/i);
    if (h) L.hexp = c(h); if (ex) L.expo = c(ex); if (ttl) L.ttl = c(ttl);
    return L;
  }

  function parseRegroupement(items, fileName) {
    const meta = { fileName: fileName || '', magasin: '', regroupement: '', dateSolde: '', type: 'autre' };
    const products = [], issues = [];
    let secteur = '', layout = null;
    const origins = {};

    for (const pageItems of byPage(items)) {
      layout = headerLayout(pageItems) || layout || Object.assign({ headerY: Infinity }, DEF);
      for (const row of rowsOfPage(pageItems)) {
        const txt = row.items.map(i => i.text).join(' ');
        // en-tête du document
        let m;
        if (!meta.magasin && (m = txt.match(/^Magasin\s*:\s*(.+)$/i))) meta.magasin = m[1].trim();
        if (!meta.regroupement && (m = txt.match(/^Regroupement\s*:\s*(.+)$/i))) meta.regroupement = m[1].trim();
        if (!meta.dateSolde && (m = txt.match(/^Date solde\s*:\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i))) meta.dateSolde = m[1];
        if (row.y >= layout.headerY) continue;                       // zone d'en-tête
        if ((m = txt.match(/^secteur\s*:\s*(.+)$/i))) { secteur = m[1].trim(); continue; }

        // ligne produit : un EAN seul, dans la colonne « Code produit »
        const codeIt = row.items.find(i => i.x < layout.lib && EAN_RE.test(i.text));
        if (!codeIt) continue;

        const p = { ean: ean13(codeIt.text), key: eanKey(codeIt.text), secteur, libelle: '', famille: '', marque: '', origine: '', prixRef: '', hexp: null, expo: null, ttl: null, page: codeIt.page };
        const lib = [], fam = [], mar = [];
        const dispo = [];
        let bestRef = null;
        for (const it of row.items) {
          if (it === codeIt) continue;
          const cx = it.x + it.w / 2;
          if (it.x >= layout.dispoMin && it.x < layout.dispoMax) {
            // stock : entiers (éventuellement négatifs), un par colonne H.Exp / Expo / Ttl
            it.text.split(' ').forEach((t, k, arr) => {
              if (/^-?\d+$/.test(t)) dispo.push({ v: parseInt(t, 10), cx: arr.length === 1 ? cx : it.x + (it.w * (k + 0.5)) / arr.length });
            });
            continue;
          }
          if (it.x < layout.fam) lib.push(it.text);
          else if (it.x < layout.mar) fam.push(it.text);
          else if (it.x < layout.ori) mar.push(it.text);
          else if (it.x < layout.num) { if (/^[A-Z]{2,6}$/.test(it.text) && !p.origine) p.origine = it.text; else if (!/^-?[\d ]*,\d+$/.test(it.text)) mar.push(it.text); }
          else if (/^-?[\d ]*,\d+$/.test(it.text) && Math.abs(cx - layout.prixRef) < 18) {
            if (!bestRef || Math.abs(cx - layout.prixRef) < bestRef.d) bestRef = { v: it.text, d: Math.abs(cx - layout.prixRef) };
          }
        }
        p.libelle = lib.join(' ').trim();
        p.famille = fam.join(' ').trim();
        p.marque = mar.join(' ').trim();
        if (bestRef) p.prixRef = bestRef.v;
        // chaque valeur de stock va dans la colonne d'en-tête la plus proche
        for (const d of dispo) {
          const cand = [['hexp', layout.hexp], ['expo', layout.expo], ['ttl', layout.ttl]]
            .sort((a, b) => Math.abs(d.cx - a[1]) - Math.abs(d.cx - b[1]))[0][0];
          if (p[cand] === null) p[cand] = d.v;
        }
        if (p.ttl === null && (p.hexp !== null || p.expo !== null)) p.ttl = (p.hexp || 0) + (p.expo || 0);
        if (p.ttl === null) issues.push({ ean: p.ean, libelle: p.libelle, raison: 'stock illisible' });
        if (p.origine) origins[p.origine] = (origins[p.origine] || 0) + 1;
        products.push(p);
      }
    }

    // nature du regroupement : d'abord son intitulé, sinon l'origine majoritaire
    const r = norm(meta.regroupement);
    const topOri = Object.keys(origins).sort((a, b) => origins[b] - origins[a])[0] || '';
    if (/verrou/.test(r)) meta.type = 'verrou';
    else if (/vieux|ancien|anc\b/.test(r)) meta.type = 'vieux';
    else if (topOri === 'VER') meta.type = 'verrou';
    else if (topOri === 'ANC') meta.type = 'vieux';
    meta.label = meta.type === 'verrou' ? 'Verrou' : meta.type === 'vieux' ? 'Vieux stock' : (meta.regroupement.split(':')[0].trim() || meta.fileName.replace(/\.pdf$/i, ''));
    return { meta, products, issues };
  }

  /* ── Comparaison ─────────────────────────────────────────── */
  // regroupements : [{ meta, products }] ; centraleKeys : Set de clés EAN
  function compare(centraleKeys, regroupements) {
    const byKey = new Map();
    const secteurOrder = [], famOrder = new Map();
    let lus = 0;
    for (const g of regroupements) {
      for (const p of g.products) {
        lus++;
        let e = byKey.get(p.key);
        if (!e) {
          e = Object.assign({}, p, { sources: [] });
          byKey.set(p.key, e);
          if (!secteurOrder.includes(p.secteur)) secteurOrder.push(p.secteur);
          const fk = p.secteur + '|' + p.famille;
          if (!famOrder.has(fk)) famOrder.set(fk, famOrder.size);
        } else {
          // même produit vu ailleurs : on complète ce qui manquerait
          ['libelle', 'famille', 'marque', 'prixRef'].forEach(k => { if (!e[k] && p[k]) e[k] = p[k]; });
          if (e.ttl === null && p.ttl !== null) Object.assign(e, { hexp: p.hexp, expo: p.expo, ttl: p.ttl });
        }
        if (!e.sources.includes(g.meta.label)) e.sources.push(g.meta.label);
      }
    }
    const uniques = [...byKey.values()];
    const aGarder = [], centrale = [], sansStock = [];
    for (const p of uniques) {
      if (centraleKeys.has(p.key)) centrale.push(p);
      else if (!(p.ttl > 0)) sansStock.push(p);
      else aGarder.push(p);
    }
    const ord = (a, b) =>
      secteurOrder.indexOf(a.secteur) - secteurOrder.indexOf(b.secteur) ||
      famOrder.get(a.secteur + '|' + a.famille) - famOrder.get(b.secteur + '|' + b.famille) ||
      a.ean.localeCompare(b.ean);
    aGarder.sort(ord); centrale.sort(ord); sansStock.sort(ord);
    return {
      aGarder, centrale, sansStock,
      stats: {
        lus, uniques: uniques.length, doublons: lus - uniques.length,
        centrale: centrale.length,
        centraleEnStock: centrale.filter(p => p.ttl > 0).length,
        sansStock: sansStock.length, aGarder: aGarder.length,
      },
    };
  }

  /* ── Valorisation complète du stock (Nosica « VALORISATION DU STOCK ») ──
     Tout le stock du magasin, une ligne par produit : V (verrouillé) · Code
     produit · Libellé · Stock dépôts sélectionnés (total) · Stock expo · PAMPU…
     Renvoie tous les produits (pour le stock du vieux stock) et, en products,
     les seuls VERROUILLÉS (sigle V dans la première colonne). */
  const ENTIER = /^-?\d{1,3}(?: \d{3})*$|^-?\d+$/;
  const entier = t => parseInt(String(t).replace(/\s/g, ''), 10);

  function parseValorisation(items, fileName) {
    const meta = { fileName: fileName || '', magasin: '', regroupement: 'Valorisation du stock', dateSolde: '', type: 'verrou', label: 'Verrou' };
    const tous = [], issues = [];
    let secteur = '';
    for (const pageItems of byPage(items)) {
      // colonnes recalées sur les en-têtes de LA page lue (positions relevées en filet)
      const code = pageItems.find(i => /^code produit$/i.test(i.text));
      const sd = pageItems.find(i => /^stock d[ée]p[oô]ts$/i.test(i.text));
      const se = pageItems.find(i => /^stock$/i.test(i.text) && (!sd || Math.abs(i.y - sd.y) < 6));
      const pampu = pageItems.find(i => /^pampu$/i.test(i.text) && (!sd || Math.abs(i.y - sd.y) < 6));
      const L = {
        lib: code ? code.x + code.w + 10 : 100,
        depMin: sd ? sd.x - 5 : 293,
        expMin: se ? se.x - 5 : 345,
        numMax: pampu ? pampu.x - 5 : 390,
        headerCut: code ? code.y - 12 : Infinity,
      };
      for (const row of rowsOfPage(pageItems)) {
        const txt = row.items.map(i => i.text).join(' ');
        let m;
        if (!meta.magasin && (m = txt.match(/^Magasin\s*:\s*(.+)$/i))) meta.magasin = m[1].trim();
        if (!meta.dateSolde && (m = txt.match(/^Date\s*:\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i))) meta.dateSolde = m[1];
        if (row.y >= L.headerCut) continue;
        if (/^sous-total|^total/i.test(txt.trim())) continue;
        if ((m = txt.match(/^secteur\s*:\s*(.+)$/i))) { secteur = m[1].trim(); continue; }
        const codeIt = row.items.find(i => i.x < L.lib && EAN_RE.test(i.text));
        if (!codeIt) continue;
        const verrou = row.items.some(i => i.x < codeIt.x && /^V$/i.test(i.text));
        const lib = [];
        let ttl = null, expo = null;
        for (const it of row.items) {
          if (it === codeIt || it.x < codeIt.x) continue;
          if (it.x < L.depMin) { lib.push(it.text); continue; }
          if (!ENTIER.test(it.text)) continue;
          if (it.x < L.expMin) { if (ttl === null) ttl = entier(it.text); }
          else if (it.x < L.numMax) { if (expo === null) expo = entier(it.text); }
        }
        if (ttl === null) issues.push({ ean: ean13(codeIt.text), libelle: lib.join(' '), raison: 'stock illisible' });
        tous.push({
          ean: ean13(codeIt.text), key: eanKey(codeIt.text), secteur, libelle: lib.join(' ').replace(/\s+/g, ' ').trim(),
          famille: '', marque: '', origine: verrou ? 'VER' : '', prixRef: '',
          hexp: ttl !== null && expo !== null ? ttl - expo : null, expo, ttl, page: codeIt.page, verrou,
        });
      }
    }
    return { meta, products: tous.filter(p => p.verrou), tous, issues };
  }

  /* ── Stock ancien (Bi4BUT « Détails de la valorisation Stock Ancien ») ──
     Tableau large coupé sur trois pages qui se suivent, lignes alignées :
       A : enseigne · magasin · DOMAINE · RAYON …
       B : FAMILLE · SOUS FAMILLE · Ean13 · libellé (tronqué)
       C : Libellé PRODUIT (complet) · Valorisation stock ancien (€)
     Le fichier ne donne AUCUNE quantité : le stock vient de la valorisation
     complète (lierStock). */
  function parseStockAncien(items, fileName) {
    const meta = { fileName: fileName || '', magasin: '', regroupement: 'Stock ancien (+ 1 an)', dateSolde: '', type: 'vieux', label: 'Vieux stock' };
    const pages = byPage(items);
    const parNum = new Map(pages.map(p => [p[0].page, p]));
    const aDesEan = pg => !!pg && pg.some(i => /^\d{13}$/.test(i.text));
    const products = [], vus = new Set();
    const MONTANT = /^-?[\d ]*,\d+$/;
    for (const pg of pages) {
      for (const row of rowsOfPage(pg)) {
        const txt = row.items.map(i => i.text).join(' ');
        let m;
        if (!meta.magasin && (m = txt.match(/^Domaine Organisation\s+(.+)$/i))) meta.magasin = m[1].trim();
        if (!meta.dateSolde && (m = txt.match(/^Date\s+(\d{1,2}\/\d{1,2}\/\d{2,4})$/i))) meta.dateSolde = m[1];
      }
      if (!aDesEan(pg)) continue;
      const n = pg[0].page, avant = parNum.get(n - 1), apres = parNum.get(n + 1);
      for (const e of pg.filter(i => /^\d{13}$/.test(i.text))) {
        const key = eanKey(e.text);
        if (vus.has(key)) continue;
        vus.add(key);
        const memeLigne = it => Math.abs(it.y - e.y) <= 2;
        const ligne = pg.filter(memeLigne).sort((a, b) => a.x - b.x);
        const gauche = ligne.filter(i => i.x < e.x);
        let libelle = ligne.filter(i => i.x > e.x).map(i => i.text).join(' ');
        let valeur = '', domaine = '';
        if (apres && !aDesEan(apres)) {
          // valeur = dernière colonne (la plus à droite) ; le reste = libellé
          // complet, parfois coupé en plusieurs morceaux (« CREP » + « 791 »)
          const r = apres.filter(memeLigne).sort((x, y) => x.x - y.x);
          const der = r[r.length - 1];
          if (der && r.length > 1 && (MONTANT.test(der.text) || /^-?\d{1,3}(?: \d{3})*$/.test(der.text))) { valeur = der.text; r.pop(); }
          if (r.length) libelle = r.map(i => i.text).join(' ');
        }
        if (avant && !aDesEan(avant)) {
          const r = avant.filter(memeLigne).sort((a, b) => a.x - b.x);
          if (r[2]) domaine = r[2].text;      // enseigne · magasin · DOMAINE
        }
        products.push({
          ean: ean13(e.text), key, secteur: domaine, libelle: libelle.trim(),
          famille: gauche[0] ? gauche[0].text : '', sousFamille: gauche[1] ? gauche[1].text : '',
          marque: '', origine: 'ANC', prixRef: '', valeur, hexp: null, expo: null, ttl: null, page: e.page,
        });
      }
    }
    return { meta, products, issues: [] };
  }

  // Stock du vieux stock : pris dans la valorisation complète (même EAN).
  // Absent de la valorisation = plus en stock (0). Renvoie de nouveaux objets.
  function lierStock(ancienProducts, valoTous) {
    const parCle = new Map((valoTous || []).map(p => [p.key, p]));
    return ancienProducts.map(p => {
      const v = parCle.get(p.key);
      if (!v) return Object.assign({}, p, { hexp: 0, expo: 0, ttl: 0, horsValo: true });
      return Object.assign({}, p, { secteur: v.secteur || p.secteur, libelle: v.libelle || p.libelle, hexp: v.hexp, expo: v.expo, ttl: v.ttl, horsValo: false });
    });
  }

  return { eanKey, ean13, extractItems, detectKind, parseCentrale, parseRegroupement, parseValorisation, parseStockAncien, lierStock, compare };
}));
