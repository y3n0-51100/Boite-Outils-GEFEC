/* ════════════════════════════════════════════════════════════════
   LITERIE — moteur de composition des affiches (navigateur et Node).

   La bibliothèque (literie/bibliotheque.pdf, générée par
   scripts/build-literie.js) contient, page par page :
     · les masques officiels (N1 à N8, déstockage) ;
     · la moitié MATELAS et la moitié SOMMIER de chaque affiche de la
       centrale (champs d'origine, vectoriels, intacts) ;
     · les affiches qui ne se découpent pas (packs, relax, 3 colonnes).
   Une affiche = un masque (facultatif : papier pré-imprimé) + des calques,
   superposés au millimètre : rien n'est redessiné, rien n'est déplacé.

   LiterieCompose.masquePour(...)   masque officiel selon la mise en page et la promo
   LiterieCompose.composer(lib, affiches, opts) -> Uint8Array (PDF)
     affiches : [{ masque: 'N2' | null, calques: [n° de page, …] }]
     opts.format : 'a3' (taille réelle) | 'a4' | 'a5' (2 affiches par A4)
     opts.avecMasque : true (papier blanc) | false (masque pré-imprimé)
   ════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LiterieCompose = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const A3 = [1190.55, 841.89];
  const A4 = [841.89, 595.28];      // paysage
  const A4P = [595.28, 841.89];     // portrait (planche A5)

  // mise en page -> [masque fond de rayon, masque promo]
  const MASQUES = { gamme: ['N1', 'N2'], '3col': ['N3', 'N4'], pack: ['N5', 'N6'], relax: ['N7', 'N8'] };
  // variantes de masque promo (gamme uniquement)
  const VARIANTES = { promo: 'N2', destockage: 'N2D', destockage2: 'N2D2' };

  function masquePour(famille, promo, variante) {
    const m = MASQUES[famille] || MASQUES.gamme;
    if (!promo) return m[0];
    if (famille === 'gamme' && variante && VARIANTES[variante]) return VARIANTES[variante];
    return m[1];
  }

  /* lib : PDFDocument (pdf-lib) de la bibliothèque ; cat : catalogue */
  async function composer(PDFLib, lib, cat, affiches, opts) {
    const o = Object.assign({ format: 'a4', avecMasque: true }, opts || {});
    const out = await PDFLib.PDFDocument.create();
    out.setTitle('Affiches Literie');
    out.setCreator('Campagnes BUT — Literie');

    // pages de la bibliothèque utiles, intégrées une seule fois
    const need = new Set();
    for (const a of affiches) {
      if (o.avecMasque && a.masque && cat.masques[a.masque]) need.add(cat.masques[a.masque].page);
      a.calques.forEach(p => need.add(p));
    }
    const idx = [...need].sort((x, y) => x - y);
    const emb = await out.embedPages(idx.map(i => lib.getPage(i)));
    const E = new Map(idx.map((p, k) => [p, emb[k]]));

    const dessiner = (page, a, x, y, s) => {
      const list = [];
      if (o.avecMasque && a.masque && cat.masques[a.masque]) list.push(cat.masques[a.masque].page);
      list.push(...a.calques);
      for (const p of list) {
        const e = E.get(p);
        page.drawPage(e, { x, y, xScale: s, yScale: s });
      }
    };

    if (o.format === 'a5') {
      const s = A4P[0] / A3[0];                  // 0,5 : A3 -> A5
      const h = A3[1] * s;
      for (let i = 0; i < affiches.length; i += 2) {
        const page = out.addPage(A4P);
        dessiner(page, affiches[i], 0, A4P[1] - h, s);
        if (affiches[i + 1]) {
          dessiner(page, affiches[i + 1], 0, A4P[1] - 2 * h, s);
          // repère de coupe entre les deux A5
          page.drawLine({ start: { x: 0, y: A4P[1] - h }, end: { x: A4P[0], y: A4P[1] - h },
            thickness: 0.4, color: PDFLib.rgb(0.6, 0.6, 0.6), dashArray: [4, 4] });
        }
      }
    } else {
      const size = o.format === 'a3' ? A3 : A4;
      const s = size[0] / A3[0];
      for (const a of affiches) dessiner(out.addPage(size), a, 0, 0, s);
    }
    return out.save();
  }

  return { masquePour, composer, MASQUES, VARIANTES };
});
