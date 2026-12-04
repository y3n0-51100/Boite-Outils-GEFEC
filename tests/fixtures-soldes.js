/* PDF de test pour l'outil Soldes / Ventes privées (solde-engine.js) :
   · un média de la centrale (« Liste des prix de vente magasin pour un dépliant ») ;
   · un regroupement Nosica (« Liste des produits soldes »), colonnes placées
     comme dans l'édition réelle (positions par défaut du moteur).
   pdfkit compte les ordonnées depuis le HAUT de la page. */
'use strict';
const PDFDocument = require('pdfkit');

function toBuffer(doc) {
  return new Promise((res, rej) => {
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => res(Buffer.concat(chunks)));
    doc.on('error', rej);
    doc.end();
  });
}
const T = (doc, s, x, y) => doc.text(String(s), x, y, { lineBreak: false });

// media : { numero, titre, eans:[…] }
function centrale(media) {
  const doc = new PDFDocument({ size: 'A4', margin: 0 });
  doc.font('Helvetica').fontSize(8);
  T(doc, 'Liste des prix de vente magasin pour un dépliant', 30, 30);
  T(doc, 'Média n° : ' + media.numero + ' "' + media.titre + '"', 30, 44);
  let y = 80;
  for (const ean of media.eans) { T(doc, ean, 30, y); T(doc, 'PRODUIT ' + ean.slice(-4), 120, y); T(doc, '199,99', 400, y); y += 14; }
  return toBuffer(doc);
}

// rg : { magasin, regroupement, date, origine, lignes:[{ ean, libelle, famille, marque, secteur, hexp, expo, ttl, prix }] }
function regroupement(rg) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 });
  doc.font('Helvetica').fontSize(7);
  T(doc, 'Liste des produits soldes', 20, 20);
  T(doc, 'Magasin : ' + rg.magasin, 20, 34);
  T(doc, 'Regroupement : ' + rg.regroupement, 20, 46);
  T(doc, 'Date solde : ' + rg.date, 20, 58);
  // en-têtes de colonnes
  const H = 90;
  T(doc, 'Code produit', 20, H); T(doc, 'Libellé', 80, H); T(doc, 'Famille', 180, H); T(doc, 'Marque', 262, H);
  T(doc, 'Origine', 318, H); T(doc, 'PVE TTC', 360, H); T(doc, 'PVE TTC', 420, H); T(doc, 'Prix réf.', 512, H);
  T(doc, 'Dispo', 692, H); T(doc, 'Nouveau', 760, H);
  T(doc, 'H.', 699, H + 10); T(doc, 'Ex', 714, H + 10); T(doc, 'Ttl', 728, H + 10);
  let y = H + 44, secteur = null;
  for (const l of rg.lignes) {
    if (l.secteur !== secteur) { secteur = l.secteur; T(doc, 'Secteur : ' + secteur, 20, y); y += 12; }
    T(doc, l.ean, 20, y); T(doc, l.libelle, 80, y); T(doc, l.famille, 180, y); T(doc, l.marque, 262, y);
    T(doc, rg.origine, 318, y); T(doc, l.prix, 362, y); T(doc, l.prix, 422, y); T(doc, l.prix, 514, y);
    T(doc, l.hexp, 700, y); T(doc, l.expo, 715, y); T(doc, l.ttl, 729, y);
    y += 12;
  }
  return toBuffer(doc);
}

// jeu de référence : C est dans les deux regroupements, A est dans le média,
// F n'a pas de stock → à intégrer : C, D, E
const EAN = { A: '3000000000017', B: '3000000000024', C: '3000000000031', D: '3000000000048', E: '3000000000055', F: '3000000000062' };
const ligne = (ean, lib, ttl) => ({ ean, libelle: lib, famille: 'CANAPES', marque: 'MARQUE', secteur: 'MEUBLE', hexp: String(Math.max(ttl - 1, 0)), expo: ttl > 0 ? '1' : '0', ttl: String(ttl), prix: '299,99' });
async function jeu() {
  return {
    mediaVp: await centrale({ numero: '99941028', titre: 'S51/26 - DECO - VP - Faible DN', eans: [EAN.A, EAN.B] }),
    mediaSoldes: await centrale({ numero: '99950001', titre: 'S02/27 - SOLDES - MEUBLE', eans: [EAN.C] }),
    verrou: await regroupement({ magasin: '142 - BUT REIMS', regroupement: 'VERROU SOLDES', date: '07/01/2027', origine: 'VER',
      lignes: [ligne(EAN.A, 'CANAPE A', 3), ligne(EAN.C, 'CANAPE C', 2), ligne(EAN.D, 'CANAPE D', 1)] }),
    vieux: await regroupement({ magasin: '142 - BUT REIMS', regroupement: 'VIEUX STOCK', date: '07/01/2027', origine: 'ANC',
      lignes: [ligne(EAN.C, 'CANAPE C', 2), ligne(EAN.E, 'CANAPE E', 4), ligne(EAN.F, 'CANAPE F', 0)] }),
  };
}

module.exports = { centrale, regroupement, jeu, EAN };
