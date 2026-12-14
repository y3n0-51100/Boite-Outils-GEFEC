#!/usr/bin/env node
/*
 * Génère le tutoriel PDF du site « Campagnes promo » pour les Directeurs.
 *
 *   node scripts/shoot-campagnes.js        (captures annotées, docs/captures/campagnes-*.jpg)
 *   node scripts/make-tuto-campagnes.js [sortie.pdf]
 *
 * Mêmes primitives et même charte que scripts/make-tutoriel.js.
 */
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const OUT  = process.argv[2] || 'docs/Tutoriel-Campagnes-Directeurs.pdf';
const ROOT = path.join(__dirname, '..');
const SHOT = n => path.join(ROOT, 'docs/captures', n);
const SITE = 'https://outil-promo.pages.dev/campagnes/';

/* ── Charte ────────────────────────────────────────────────────────── */
const C = {
  ink:'#0f172a', body:'#3f4a5c', mute:'#6b7686', faint:'#98a2b3',
  line:'#e3e8ef', soft:'#f6f8fb', white:'#ffffff',
  navy:'#0b1220', navy2:'#16233c',
  gefec:'#3b6cf6', cetelem:'#e2690a', etiquette:'#d90512', solde:'#12923f', sisto:'#0284c7',
};

const PW = 595.28, PH = 841.89;
const ML = 42, MR = PW - 42, CW = MR - ML;
const TOP = 74, BOT = PH - 46;

const doc = new PDFDocument({ size:'A4', margins:{ top:0, bottom:0, left:0, right:0 },
  info:{ Title:'Campagnes promo — Tutoriel Directeur de magasin', Author:'GEFEC' } });
fs.mkdirSync(path.dirname(OUT), { recursive:true });
doc.pipe(fs.createWriteStream(OUT));

const F = w => path.join(__dirname, 'fonts', `Manrope-${w}.ttf`);
doc.registerFont('r', F(400)); doc.registerFont('m', F(600));
doc.registerFont('b', F(700)); doc.registerFont('x', F(800));

let y = TOP, current = null, pageNo = 0;

/* Garde-fou : signale tout dépassement de page (pdfkit paginerait tout seul). */
function checkFit() {
  if (y > BOT + 0.5) console.warn(`⚠ page ${pageNo} déborde de ${(y - BOT).toFixed(0)} pt`);
  else if (process.env.DEBUG_FIT) console.log(`page ${pageNo} : ${(BOT - y).toFixed(0)} pt restants`);
}

/* pdfkit ne gère pas les hex à 8 chiffres (alpha) : on mélange vraiment
   la couleur vers le blanc pour obtenir fonds et bordures clairs. */
function mix(hex, target, t) {
  const parts = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const a = parts(hex), b = parts(target);
  return '#' + a.map((v, i) => Math.round(v * (1 - t) + b[i] * t).toString(16).padStart(2, '0')).join('');
}
const tint = (c, t) => mix(c, '#ffffff', t);

/* ── Primitives ────────────────────────────────────────────────────── */
function txt(s, x, yy, o = {}) {
  doc.font(o.f || 'r').fontSize(o.s || 10).fillColor(o.c || C.body);
  doc.text(s, x, yy, Object.assign({ width: o.w || CW, lineGap: o.lg != null ? o.lg : 2.2 }, o.opt || {}));
  return doc.y;
}
function h(s, x, yy, o = {}) { return txt(s, x, yy, Object.assign({ f:'x', s:13, c:C.ink, lg:1 }, o)); }
const hgt = (s, o = {}) => {
  doc.font(o.f || 'r').fontSize(o.s || 10);
  return doc.heightOfString(s, { width: o.w || CW, lineGap: o.lg != null ? o.lg : 2.2 });
};

function pill(x, yy, w, hh, r, fill, stroke) {
  doc.roundedRect(x, yy, w, hh, r);
  if (fill && stroke) doc.fillColor(fill).strokeColor(stroke).lineWidth(1).fillAndStroke();
  else if (fill) doc.fillColor(fill).fill();
  else doc.strokeColor(stroke).lineWidth(1).stroke();
}
function badge(n, cx, cy, r, color) {
  doc.circle(cx, cy, r).fillColor(color).fill();
  doc.font('x').fontSize(r * 1.15).fillColor('#fff')
     .text(String(n), cx - r, cy - r * 0.62, { width: r * 2, align:'center', lineGap:0 });
}

/* ── Gabarit de page ───────────────────────────────────────────────── */
function page(tool) {
  // pdfkit ouvre déjà la première page : on n'en ajoute une qu'ensuite.
  if (pageNo) { if (current !== null || pageNo) checkFit(); doc.addPage(); }
  pageNo++;
  current = tool;
  doc.rect(0, 0, PW, 4).fillColor(tool ? tool.color : C.gefec).fill();
  if (tool) {
    doc.rect(ML, 26, 3, 13).fillColor(tool.color).fill();
    doc.font('x').fontSize(10).fillColor(tool.color)
       .text(tool.name.toUpperCase(), ML + 10, 27, { width: CW - 60, lineGap:0, characterSpacing:0.6 });
    doc.font('m').fontSize(8.5).fillColor(C.faint)
       .text(tool.step, ML, 28, { width: CW, align:'right', lineGap:0 });
    doc.moveTo(ML, 48).lineTo(MR, 48).strokeColor(C.line).lineWidth(1).stroke();
  }
  doc.font('m').fontSize(8).fillColor(C.faint)
     .text('Campagnes promo · Tutoriel Directeur de magasin', ML, PH - 32, { width: CW, lineGap:0 });
  doc.font('b').fontSize(8).fillColor(C.faint)
     .text(String(pageNo), ML, PH - 32, { width: CW, align:'right', lineGap:0 });
  y = TOP;
}

/* ── Blocs de contenu ──────────────────────────────────────────────── */
function heading(t, sub, color) {
  h(t, ML, y, { s:19, c:C.ink });
  y = doc.y + 2;
  if (sub) { txt(sub, ML, y, { f:'m', s:10.5, c: color || C.mute }); y = doc.y; }
  y += 12;
}

/* encadré « à quoi ça sert » */
function purpose(text, color) {
  const pad = 12, w = CW, th = hgt(text, { s:10.2, w: w - pad * 2 - 4, lg:3 });
  const hh = th + pad * 2;
  pill(ML, y, w, hh, 10, tint(color, 0.94), tint(color, 0.62));
  doc.rect(ML, y, 3.2, hh).fillColor(color).fill();
  txt(text, ML + pad + 4, y + pad, { s:10.2, c:C.ink, w: w - pad * 2 - 4, lg:3 });
  y += hh + 16;
}

/* liste d'étapes numérotées */
function steps(list, color, o = {}) {
  const nw = 26, gap = 11, tw = CW - nw - gap;
  for (const it of list) {
    const th = hgt(it.t, { f:'b', s:10.4, w:tw, lg:1 });
    const dh = it.d ? hgt(it.d, { s:9.4, w:tw, lg:2.4 }) : 0;
    const hh = th + (dh ? dh + 2.5 : 0);
    badge(it.n, ML + 10, y + 9, 10, color);
    txt(it.t, ML + nw + gap, y, { f:'b', s:10.4, c:C.ink, w:tw, lg:1 });
    if (it.d) txt(it.d, ML + nw + gap, y + th + 2.5, { s:9.4, c:C.mute, w:tw, lg:2.4 });
    y += hh + (o.gap != null ? o.gap : 11);
  }
}

/* capture d'écran encadrée */
function shot(file, o = {}) {
  const f = SHOT(file);
  const w = o.w || CW, x = o.x != null ? o.x : ML;
  const dim = doc.openImage(f);
  const hh = dim.height * w / dim.width;
  pill(x - 3, y - 3, w + 6, hh + 6, 8, C.soft, C.line);
  doc.save().roundedRect(x, y, w, hh, 5).clip();
  doc.image(f, x, y, { width:w });
  doc.restore();
  y += hh + (o.after != null ? o.after : 9);
  return hh;
}

/* légende des pastilles d'une capture, en colonnes */
function legend(items, color, cols = 2, labels) {
  const colW = (CW - 14) / cols;
  const rows = Math.ceil(items.length / cols);
  const heights = [];
  items.forEach((it, i) => { heights[i] = hgt(it, { s:8.8, w: colW - 22, lg:1.8 }); });
  let rowY = y, maxRow = 0;
  items.forEach((it, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    if (c === 0 && r > 0) { rowY += maxRow + 7; maxRow = 0; }
    const x = ML + c * (colW + 14);
    badge(labels ? labels[i] : i + 1, x + 7, rowY + 6, 7, color);
    txt(it, x + 19, rowY - 1.5, { s:8.8, c:C.body, w: colW - 22, lg:1.8 });
    maxRow = Math.max(maxRow, heights[i]);
  });
  y = rowY + maxRow + 12;
}

/* encadré coloré (résultat, vigilance, mémo) */
function box(title, lines, color, o = {}) {
  const pad = 11, w = o.w || CW, x = o.x != null ? o.x : ML;
  const tw = w - pad * 2;
  let inner = hgt(title, { f:'x', s:9.6, w:tw, lg:1 }) + 6;
  const lh = lines.map(l => hgt(l, { s:9.3, w: tw - 11, lg:2.3 }));
  inner += lh.reduce((s, v) => s + v + 5.5, 0);
  const hh = inner + pad * 2 - 5.5;
  pill(x, y, w, hh, 10, o.tint || C.soft, C.line);
  txt(title.toUpperCase(), x + pad, y + pad, { f:'x', s:9.6, c:color, w:tw, lg:1, opt:{ characterSpacing:0.4 } });
  let ly = y + pad + hgt(title, { f:'x', s:9.6, w:tw, lg:1 }) + 6;
  lines.forEach((l, i) => {
    doc.circle(x + pad + 2.6, ly + 4.4, 1.9).fillColor(color).fill();
    txt(l, x + pad + 11, ly, { s:9.3, c:C.body, w: tw - 11, lg:2.3 });
    ly += lh[i] + 5.5;
  });
  y += hh + (o.after != null ? o.after : 13);
  return hh;
}

/* enchaînement horizontal : étapes reliées par des flèches */
function flow(items, color, title) {
  if (title) { txt(title.toUpperCase(), ML, y, { f:'x', s:9.6, c:color, lg:1, opt:{ characterSpacing:0.4 } }); y = doc.y + 8; }
  const n = items.length, aw = 16;
  const w = (CW - aw * (n - 1)) / n, hh = 58;
  items.forEach((it, i) => {
    const x = ML + i * (w + aw);
    pill(x, y, w, hh, 10, tint(color, 0.94), tint(color, 0.66));
    doc.circle(x + w / 2, y + 15, 9).fillColor(color).fill();
    doc.font('x').fontSize(9).fillColor('#fff').text(String(i + 1), x + w / 2 - 9, y + 10.5, { width:18, align:'center', lineGap:0 });
    doc.font('b').fontSize(8.6).fillColor(C.ink).text(it, x + 7, y + 30, { width: w - 14, align:'center', lineGap:1.4 });
    if (i < n - 1) {
      const ax = x + w + aw / 2;
      doc.moveTo(ax - 4, y + hh / 2).lineTo(ax + 3, y + hh / 2).strokeColor(color).lineWidth(1.3).stroke();
      doc.moveTo(ax, y + hh / 2 - 3.4).lineTo(ax + 3.6, y + hh / 2).lineTo(ax, y + hh / 2 + 3.4)
         .fillColor(color).fill();
    }
  });
  y += hh + 15;
}

/* deux encadrés côte à côte, même hauteur visuelle */
function boxes2(a, b) {
  const w = (CW - 12) / 2, y0 = y;
  const h1 = box(a.t, a.l, a.c, { w, x:ML, tint:a.tint, after:0 });
  const y1 = y; y = y0;
  const h2 = box(b.t, b.l, b.c, { w, x:ML + w + 12, tint:b.tint, after:0 });
  y = Math.max(y1, y) ; y = y0 + Math.max(h1, h2) + 13;
}

/* ════════════════════════════════════════════════════════════════════
   Contenu
   ════════════════════════════════════════════════════════════════════ */
const RED = C.etiquette, PIN = '#7c3aed', OK = C.solde;

/* capture à gauche + légende numérotée à droite */
function shotSide(file, w, items, o = {}) {
  const f = SHOT(file), dim = doc.openImage(f), hh = dim.height * w / dim.width;
  const y0 = y;
  pill(ML - 3, y0 - 3, w + 6, hh + 6, 8, C.soft, C.line);
  doc.save().roundedRect(ML, y0, w, hh, 5).clip(); doc.image(f, ML, y0, { width:w }); doc.restore();
  const x = ML + w + 22, tw = MR - x - 22;
  let ly = y0 + (o.top || 4);
  items.forEach((it, i) => {
    badge(i + 1, x + 8, ly + 7, 8, PIN);
    txt(it[0], x + 22, ly, { f:'b', s:9.8, c:C.ink, w:tw, lg:1 });
    ly = doc.y + 2;
    if (it[1]) { txt(it[1], x + 22, ly, { s:9, c:C.mute, w:tw, lg:2 }); ly = doc.y; }
    ly += 11;
  });
  y = Math.max(y0 + hh, ly) + 16;
}

/* ── PAGE 1 — Présentation et connexion ─────────────────────────────── */
page(null);
doc.rect(0, 0, PW, 172).fillColor(C.navy).fill();
doc.rect(0, 168, PW, 4).fillColor(RED).fill();
doc.roundedRect(ML, 34, 46, 46, 13).fillColor(RED).fill();
doc.font('x').fontSize(23).fillColor('#fff').text('C', ML, 47, { width:46, align:'center', lineGap:0 });
doc.font('x').fontSize(24).fillColor('#fff').text('Campagnes promo', ML + 60, 38, { width: CW - 60, lineGap:1 });
doc.font('m').fontSize(11.5).fillColor('#93a4c8')
   .text('Tutoriel — Directeur de magasin', ML + 60, 68, { width: CW - 60, lineGap:0 });
doc.font('r').fontSize(9.8).fillColor('#8fa0c4')
   .text("Vous imprimez vous-même les affiches de vos campagnes, quand vous le décidez : PEM, TV, Produits Star, CETELEM et 1er Prix. Plus aucun mail le matin : vous gardez la main.",
     ML, 100, { width: CW - 10, lineGap:3.2 });
doc.font('m').fontSize(9).fillColor('#6f82ab').text(SITE, ML, 144, { width: CW, lineGap:0 });
y = 192;

flow(['Connexion', 'Valorisation à jour', 'Choix de la campagne', 'Format A4 / A5 (et période)', 'Préparer et imprimer'], RED, 'Le parcours en 5 étapes');

heading('1. Se connecter', "Le même compte que pour le site Ventes privées & Soldes", RED);
shotSide('campagnes-connexion.jpg', 220, [
  ['Identifiant', "Celui de votre espace directeur (ex. butlongwy). Votre compte est rattaché tout seul au magasin du même nom."],
  ['Mot de passe', 'Le vôtre, personnel.'],
  ['Se connecter', "Vous arrivez sur l'accueil : valorisation, puis campagnes."],
  ['Pas encore de compte ?', "Onglet « Créer un compte » : le nom du magasin comme identifiant, un mot de passe de 8 caractères minimum."],
]);

box('Ce qui change', [
  "Plus d'affiches reçues par mail à 6 h : c'est vous qui choisissez quoi imprimer, et quand.",
  "Vous voyez toujours la date de publication de chaque plan : vous savez si vous imprimez le dernier.",
  "Format au choix pour chaque campagne : par exemple la TV en A5 et le PEM en A4.",
], RED, { tint:'#fff4f4' });

/* ── PAGE 2 — Accueil ───────────────────────────────────────────────── */
page({ name:'Accueil', color:RED, step:'Valorisation · campagnes' });
heading('2. Votre accueil', "La valorisation d'abord, puis les campagnes disponibles", RED);
purpose("L'accueil vous dit en un coup d'œil si votre valorisation est à jour, quelles campagnes l'administrateur a publiées, quand, et si un plan plus récent est sorti depuis votre dernière impression.", RED);
shot('campagnes-accueil.jpg', { after:8 });
legend([
  "Valorisation : date de mise en ligne, nombre de références, date limite. « Mettre à jour » pour en déposer une nouvelle.",
  "Nouveau plan publié depuis votre dernière impression : réimprimez pour être à jour.",
  "Date et heure de publication du plan par l'administrateur. Pas encore imprimée par votre magasin.",
  "Campagne pas encore publiée : la case est grisée.",
  "Déjà imprimée, et aucun plan plus récent depuis.",
], PIN, 2);

box('La date de publication, toujours visible', [
  "Chaque case affiche « Publié le … à … » : c'est la date de mise en ligne du plan par l'administrateur.",
  "Exemple : vous avez imprimé le lundi, l'administrateur publie un plan corrigé le mardi : la case passe en bleu, « Nouveau plan publié depuis votre impression du … ».",
  "Revenir sur l'onglet du site suffit à rafraîchir l'accueil.",
], RED, { tint:'#fff4f4' });

/* ── PAGE 3 — Valorisation de plus de 20 jours ──────────────────────── */
page({ name:'Valorisation', color:RED, step:'Règle des 20 jours' });
heading('Valorisation de plus de 20 jours', 'Aucune campagne accessible tant qu\'elle n\'est pas mise à jour', RED);
purpose("Les affiches sont croisées avec votre valorisation : seuls les produits présents dans votre magasin sont imprimés. Une valorisation trop ancienne donnerait des affiches fausses : au-delà de 20 jours, toutes les campagnes sont verrouillées.", RED);
shot('campagnes-verrou.jpg', { w:440, x:ML + (CW - 440) / 2, after:8 });
legend([
  "L'alerte rouge indique l'âge de la valorisation.",
  'Déposez ici votre valorisation à jour.',
  'Les campagnes sont verrouillées jusque-là.',
], PIN, 3);
steps([
  { n:1, t:'Éditez votre valorisation dans NOSICA', d:'« Valorisation du stock », en PDF (ou XPS : il est converti tout seul).' },
  { n:2, t:'Glissez le fichier dans la zone en pointillés', d:"Ou cliquez dessus pour le choisir. Le nombre de références lues s'affiche." },
  { n:3, t:'Les campagnes se déverrouillent aussitôt', d:'La nouvelle valorisation est valable 20 jours.' },
], RED);

/* ── PAGE 4 — PEM et TV ─────────────────────────────────────────────── */
page({ name:'PEM & TV', color:RED, step:'Format · période · impression' });
heading('3. Imprimer le PEM ou la TV', 'Vous choisissez le format et la période', RED);
shotSide('campagnes-pem.jpg', 288, [
  ['Le plan et sa date', "Titre de la campagne et date de publication par l'administrateur."],
  ['Nouveau plan', "Rappel si le plan a changé depuis votre dernière impression."],
  ['Format', "A4 (1 affiche par feuille) ou A5 (2 par feuille A4). Mémorisé pour cette campagne : la TV peut rester en A5 et le PEM en A4."],
  ['Période', 'Voir ci-dessous.'],
  ['Préparer mes affiches', 'Quelques secondes : le site croise le plan avec votre valorisation.'],
  ['Ouvrir et imprimer', 'Ou télécharger le PDF. « Voir les produits » liste ce qui a été retenu.'],
], { top:2 });

txt('LES TROIS CHOIX DE PÉRIODE', ML, y, { f:'x', s:9.6, c:RED, lg:1, opt:{ characterSpacing:0.4 } });
y = doc.y + 8;
const pw = (CW - 20) / 3, py = y;
[['Plan complet', "Toutes les offres du plan en ligne : celles déjà lancées et celles à venir. Le choix par défaut."],
 ['À venir uniquement', "Seulement les offres qui démarrent après aujourd'hui : idéal quand les affiches en cours sont déjà en place."],
 ['Une période', "Les offres actives entre deux dates (du … au …) : pour préparer une semaine précise."]].forEach((p, i) => {
  const x = ML + i * (pw + 10);
  pill(x, py, pw, 92, 10, tint(RED, 0.95), tint(RED, 0.7));
  txt(p[0], x + 11, py + 10, { f:'x', s:10.2, c:C.ink, w: pw - 22, lg:1 });
  txt(p[1], x + 11, py + 28, { s:8.8, c:C.body, w: pw - 22, lg:2 });
});
y = py + 92 + 14;
box('Bon à savoir', [
  "Le masque (PROMO DU MOMENT ou BON PLAN) est choisi tout seul pour chaque produit, selon l'opération commerciale en cours.",
  "TV : jamais de prix barré. PEM : prix barré seulement si le prix promo est inférieur au prix habituel.",
  "Les affiches fournies par la centrale sont reprises telles quelles. Un produit dont le prix est à vérifier est écarté et signalé.",
], RED);

/* ── PAGE 5 — Star, CETELEM, 1er Prix + mémo ───────────────────────── */
page({ name:'Star · CETELEM · 1er Prix', color:RED, step:'Toute la campagne' });
heading('4. Produits Star, CETELEM et 1er Prix', 'Toute la campagne, vous choisissez seulement le format', RED);
shotSide('campagnes-cetelem.jpg', 250, [
  ['La campagne et sa date', 'Pour CETELEM, le numéro de média publié est rappelé.'],
  ['Toute la campagne', "Pas de choix de période : toutes les affiches de la campagne, pour les produits présents dans votre valorisation."],
], { top:6 });
boxes2(
  { t:'Produits Star', l:["Affiches BON PLAN ou PROMO DU MOMENT selon le produit.", "En A5, jamais deux masques différents sur la même feuille."], c:RED },
  { t:'1er Prix', l:["Affiches 1ER PRIX avec code-barres.", "JAMAIS de prix barré, quoi qu'il arrive."], c:RED },
);
box('CETELEM', [
  "Seules les pages du dépliant dont le produit est dans votre magasin sont gardées.",
  "A4 : une affiche par page. A5 : deux affiches par feuille A4 paysage.",
], RED);
box('Mémo 30 secondes', [
  "Connexion avec votre identifiant directeur.",
  "Valorisation verte ? Sinon, déposez-la (plus de 20 jours = tout est verrouillé).",
  "Repérez les cases en bleu : un nouveau plan a été publié depuis votre dernière impression.",
  "Cliquez la campagne, choisissez A4 ou A5 (et la période pour PEM et TV).",
  "Préparer mes affiches, puis Ouvrir et imprimer.",
], OK, { tint:'#f1fbf4' });

checkFit();
doc.end();
console.log('✓ ' + OUT);
