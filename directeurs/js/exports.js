/* ════════════════════════════════════════════════════════════════
   EXPORTS — Excel, listing PDF, PDF des EAN Nosica (lu par Intégration EAN).
   Chaque export prend un « listing » autonome, le même que celui gardé
   dans l'historique (table vps_listings) : un ancien listing se
   re-télécharge à l'identique, sans rien redéposer.
     listing = { campagne, campNom, magasin, date, lignes:[…], stats,
                 medias:[{titre,media,name}], regroupements:[{label,regroupement,dateSolde,fileName}] }
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // couleurs PDF par opération (bandeau d'en-tête, texte du bandeau, ligne secteur, texte secteur)
  const PDF_THEME = {
    vp:     { head: [2, 1, 7],     headTxt: [255, 241, 1], sect: [255, 250, 190], sectTxt: [74, 73, 84] },
    soldes: { head: [246, 138, 31], headTxt: [255, 255, 255], sect: [255, 241, 196], sectTxt: [190, 92, 0] },
  };

  const vide = v => (v === null || v === undefined ? '' : v);
  const stockTxt = p => (p.ttl === null || p.ttl === undefined ? '?' : String(p.ttl));
  const jour = d => new Date(d || Date.now()).toLocaleDateString('fr-FR');
  const slugFichier = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  // code magasin en tête de l'intitulé Nosica (« 142 - BUT REIMS » → 142)
  const codeMagasin = m => ((String(m || '').match(/^\s*(\d+)/) || [])[1] || '');
  function nomFichier(listing, prefixe, ext) {
    const code = codeMagasin(listing.magasin);
    return [prefixe, listing.campagne === 'vp' ? 'ventes-privees' : 'soldes', code].filter(Boolean).join('-') +
      '-' + new Date(listing.date || Date.now()).toISOString().slice(0, 10) + '.' + ext;
  }
  // police standard du PDF (WinAnsi) : on écarte les caractères qu'elle ne sait pas écrire
  const pdfTxt = s => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x20-\x7E\xA0-\xFF€]/g, '');

  /* ── Excel ─────────────────────────────────────────────── */
  function excel(listing) {
    const XLSX = window.XLSX;
    const entete = ['EAN', 'Libellé', 'Secteur', 'Famille', 'Marque', 'Regroupement(s)', 'Réserve', 'Expo', 'Stock total', 'Prix réf. TTC'];
    const lignes = listing.lignes.map(p => [
      p.ean, p.libelle, p.secteur, p.famille, p.marque, (p.sources || []).join(' + '),
      vide(p.hexp), vide(p.expo), p.ttl === null || p.ttl === undefined ? '' : p.ttl, p.prixRef || '',
    ]);
    const ws = XLSX.utils.aoa_to_sheet([entete, ...lignes]);
    // EAN en texte : jamais d'écriture scientifique ni de zéro de tête perdu
    for (let r = 1; r <= lignes.length; r++) {
      const c = ws[XLSX.utils.encode_cell({ r, c: 0 })];
      if (c) { c.t = 's'; c.z = '@'; }
    }
    ws['!cols'] = [16, 46, 18, 24, 18, 22, 9, 8, 11, 13].map(wch => ({ wch }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lignes.length, c: entete.length - 1 } }) };

    const st = listing.stats || {};
    const infos = XLSX.utils.aoa_to_sheet([
      ['Opération', listing.campNom],
      ['Magasin', listing.magasin || ''],
      ['Généré le', jour(listing.date)],
      ['Produits en stock à intégrer', listing.lignes.length],
      ['Produits différents lus', vide(st.uniques)],
      ['Doublons Verrou / Vieux stock fusionnés', vide(st.doublons)],
      ['Déjà dans les médias de la centrale', vide(st.centrale)],
      ['Sans stock', vide(st.sansStock)],
      [],
      ['Regroupements'],
      ...(listing.regroupements || []).map(g => [g.label, (g.regroupement || g.fileName || '') + (g.dateSolde ? ' — date ' + g.dateSolde : '')]),
      [],
      ['Médias de la centrale exclus'],
      ...(listing.medias || []).map(m => [m.titre || m.name || '', m.media ? 'média ' + m.media : '']),
    ]);
    infos['!cols'] = [{ wch: 40 }, { wch: 70 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'A intégrer');
    XLSX.utils.book_append_sheet(wb, infos, 'Infos');
    XLSX.writeFile(wb, nomFichier(listing, 'listing', 'xlsx'));
  }

  /* ── Listing PDF (texte sélectionnable) ─────────────────── */
  function pdf(listing) {
    const { jsPDF } = window.jspdf;
    const T = PDF_THEME[listing.campagne] || PDF_THEME.soldes;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = 297, H = 210, M = 10, RH = 4.6;
    // colonnes : [titre, largeur mm, alignement]
    const COLS = [['EAN', 28, 'l'], ['Libellé', 78, 'l'], ['Famille', 44, 'l'], ['Marque', 34, 'l'], ['Regroupement', 32, 'l'], ['Réserve', 14, 'r'], ['Expo', 12, 'r'], ['Total', 13, 'r'], ['Prix réf. TTC', 22, 'r']];
    const cut = (t, w) => {
      t = pdfTxt(t);
      if (doc.getTextWidth(t) <= w) return t;
      while (t.length && doc.getTextWidth(t + '...') > w) t = t.slice(0, -1);
      return t + '...';
    };
    const st = listing.stats || {};
    let y = M;
    const header = first => {
      y = M;
      doc.setTextColor(16, 24, 40);
      if (first) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
        doc.text(pdfTxt('LISTING ' + listing.campNom.toUpperCase() + ' - PRODUITS EN STOCK À INTÉGRER'), M, y + 5); y += 9;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(71, 84, 103);
        const lignes = [
          'Magasin : ' + (listing.magasin || '-') + '   |   Généré le ' + jour(listing.date),
          'Regroupements : ' + (listing.regroupements || []).map(g => g.label + ' (' + (g.regroupement || g.fileName || '') + (g.dateSolde ? ', date ' + g.dateSolde : '') + ')').join('   +   '),
          'Médias centrale exclus : ' + (listing.medias || []).map(m => (m.titre || m.name || '') + (m.media ? ' [' + m.media + ']' : '')).join(' / '),
          listing.lignes.length + ' produits en stock hors médias   |   ' + vide(st.uniques) + ' produits lus, ' + vide(st.centrale) + ' déjà dans les médias, ' + vide(st.sansStock) + ' sans stock',
        ];
        for (const l of lignes) { doc.text(cut(l, W - 2 * M), M, y + 3); y += 4.2; }
        y += 2;
      }
      doc.setFillColor(...T.head); doc.rect(M, y, W - 2 * M, RH + 0.6, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...T.headTxt);
      let x = M;
      for (const [t, w, a] of COLS) { doc.text(pdfTxt(t), a === 'r' ? x + w - 1.5 : x + 1.5, y + 3.4, { align: a === 'r' ? 'right' : 'left' }); x += w; }
      y += RH + 0.6;
      doc.setFont('helvetica', 'normal'); doc.setTextColor(16, 24, 40);
    };
    header(true);

    let sect = null, zebra = false;
    const ensure = h => { if (y + h > H - M - 6) { doc.addPage('a4', 'landscape'); header(false); } };
    for (const p of listing.lignes) {
      if (p.secteur !== sect) {
        sect = p.secteur; ensure(RH * 2);
        doc.setFillColor(...T.sect); doc.rect(M, y, W - 2 * M, RH, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...T.sectTxt);
        doc.text(pdfTxt('SECTEUR : ' + (sect || '-')), M + 1.5, y + 3.2);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(16, 24, 40);
        y += RH; zebra = false;
      }
      ensure(RH);
      if (zebra) { doc.setFillColor(245, 247, 251); doc.rect(M, y, W - 2 * M, RH, 'F'); }
      zebra = !zebra;
      doc.setFontSize(7.5);
      const vals = [p.ean, p.libelle, p.famille, p.marque, (p.sources || []).join(' + '), vide(p.hexp), vide(p.expo), stockTxt(p), p.prixRef];
      let x = M;
      COLS.forEach(([, w, a], i) => {
        const t = cut(vals[i], w - 3);
        if (t) doc.text(t, a === 'r' ? x + w - 1.5 : x + 1.5, y + 3.2, { align: a === 'r' ? 'right' : 'left' });
        x += w;
      });
      doc.setDrawColor(228, 233, 241); doc.line(M, y + RH, W - M, y + RH);
      y += RH;
    }
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFontSize(7); doc.setTextColor(133, 145, 163);
      doc.text(pdfTxt('BUT - ' + listing.campNom + ' - ' + (listing.magasin || '')), M, H - M + 2);
      doc.text('Page ' + i + ' / ' + n, W - M, H - M + 2, { align: 'right' });
    }
    doc.save(nomFichier(listing, 'listing', 'pdf'));
  }

  /* ── Répartition des EAN Nosica en deux fichiers, sans doublon ──
     Vieux stock : tous les produits vus dans le regroupement Vieux stock
                   (y compris les doublons, AUSSI présents dans Verrou) ;
     Verrou      : seulement ceux qui ne sont PAS dans Vieux stock.
     Les deux fichiers réunis = le listing complet, chaque EAN une seule fois. */
  const PARTS = {
    verrou: { nom: 'Verrou',      fichier: 'verrou',      garde: p => !(p.sources || []).includes('Vieux stock') },
    vieux:  { nom: 'Vieux stock', fichier: 'vieux-stock', garde: p => (p.sources || []).includes('Vieux stock') },
  };
  const eansDe = (listing, part) => listing.lignes.filter(PARTS[part].garde);

  /* ── PDF des EAN Nosica : un EAN-13 par ligne (texte lu par Intégration EAN) ── */
  function pdfEan(listing, part) {
    const P = PARTS[part];
    const lignes = eansDe(listing, part);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const H = 297, M = 15, LH = 5;
    const titre = () => {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(16, 24, 40);
      doc.text(pdfTxt('EAN NOSICA - ' + listing.campNom.toUpperCase() + ' - ' + P.nom.toUpperCase() + ' - ' + (listing.magasin || '') + ' - ' + lignes.length + ' EAN - ' + jour(listing.date)), M, M);
      doc.setFont('courier', 'normal'); doc.setFontSize(11);
      return M + 8;
    };
    let y = titre();
    for (const p of lignes) {
      if (y > H - M) { doc.addPage(); y = titre(); }
      doc.text(p.ean, M, y);
      y += LH;
    }
    doc.save(nomFichier(listing, 'ean-nosica-' + P.fichier, 'pdf'));
  }

  window.VpsExports = { excel, pdf, pdfEan, eansDe, slugFichier };
})();
