#!/usr/bin/env node
/*
 * Construit la bibliothèque de l'outil « Literie » (site Campagnes) à partir
 * des PDF officiels de la centrale (même moteur que la console admin :
 * campagnes/js/literie-build.js).
 *
 *   node scripts/build-literie.js <dossier-source> [dossier-sortie]
 *
 * <dossier-source> : PDF dézippés (sous-dossiers acceptés). La nature de
 * chaque fichier (MASQUE_Nx, FDR, PROMO, SPOT) se lit dans son nom.
 * Sortie : <sortie>/bibliotheque.pdf + <sortie>/catalogue.js
 * (copie de secours servie avec le site quand le bucket Supabase est vide).
 */
const fs = require('fs');
const path = require('path');
const PDFLib = require('pdf-lib');
const LiterieBuild = require('../campagnes/js/literie-build.js');

const SRC = process.argv[2];
const OUT = process.argv[3] || path.join(__dirname, '..', 'campagnes', 'literie');
if (!SRC) { console.error('Usage : node scripts/build-literie.js <dossier-source> [dossier-sortie]'); process.exit(1); }

const walk = d => fs.readdirSync(d, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : (/\.pdf$/i.test(e.name) ? [path.join(d, e.name)] : []));

(async () => {
  const fichiers = walk(SRC).map(f => ({ nom: path.basename(f), chemin: path.relative(SRC, f), octets: new Uint8Array(fs.readFileSync(f)) }));
  const { pdf, catalogue, alertes, pages } = await LiterieBuild.construire(PDFLib, fichiers);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'bibliotheque.pdf'), pdf);
  fs.writeFileSync(path.join(OUT, 'catalogue.js'),
    '/* Généré par scripts/build-literie.js — ne pas modifier à la main. */\n' +
    'window.LITERIE_CATALOGUE = ' + JSON.stringify(catalogue) + ';\n');
  // contrôle de fidélité (outil de développement) : liste des pages
  if (process.env.LITERIE_PAGES) fs.writeFileSync(process.env.LITERIE_PAGES, JSON.stringify(pages));
  console.log(`bibliothèque : ${pages.length} pages, ${(pdf.length / 1048576).toFixed(1)} Mo`);
  console.log(`matelas : ${catalogue.matelas.length} · sommiers : ${catalogue.sommiers.length} · ensembles : ${catalogue.ensembles.length} · masques : ${Object.keys(catalogue.masques).join(', ')}`);
  alertes.forEach(a => console.log('⚠ ' + a));
})().catch(e => { console.error(e); process.exit(1); });
