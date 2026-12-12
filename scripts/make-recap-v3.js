#!/usr/bin/env node
/* Récapitulatif « Claude s'en charge » — version 3 (docs/v3/Recapitulatif-Version-3.pdf).
   Captures : docs/v3/captures (tests/browser.js avec GEFEC_SHOTS + captures v3). */
'use strict';
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const ROOT = path.resolve(__dirname, '..');
const CAP = path.join(ROOT, 'docs', 'v3', 'captures');
const OUT = path.join(ROOT, 'docs', 'v3', 'Recapitulatif-Version-3.pdf');
const FONT = (w) => path.join(__dirname, 'fonts', `Manrope-${w}.ttf`);
const C = { red: '#e30613', ink: '#101828', ink2: '#475467', ink3: '#8591a3', line: '#e4e9f1', soft: '#f5f7fb', blue: '#2f5bea', ok: '#12803c' };

const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: 'Boîte à Outils GEFEC — Version 3 — Récapitulatif', Author: 'Boîte à Outils GEFEC' } });
doc.pipe(fs.createWriteStream(OUT));
doc.registerFont('R', FONT(400)); doc.registerFont('M', FONT(600)); doc.registerFont('B', FONT(700)); doc.registerFont('X', FONT(800));
const W = 595.28, H = 841.89, M = 50, CW = W - 2 * M;
let y = 0, page = 0;

function newPage() {
  doc.addPage(); page++;
  doc.rect(0, 0, W, 6).fill(C.red);
  doc.font('R').fontSize(8).fillColor(C.ink3).text(`Boîte à Outils GEFEC — Version 3 · ${page}`, M, H - 32, { width: CW, align: 'right', lineBreak: false });
  y = 44;
}
const need = (h) => { if (y + h > H - 56) newPage(); };
function h1(t, kicker) {
  newPage();
  if (kicker) { doc.font('X').fontSize(10).fillColor(C.red).text(kicker.toUpperCase(), M, y, { characterSpacing: 1.2 }); y += 16; }
  doc.font('X').fontSize(22).fillColor(C.ink).text(t, M, y, { width: CW }); y = doc.y + 12;
}
function h2(t) { need(40); doc.font('X').fontSize(14).fillColor(C.ink).text(t, M, y, { width: CW }); y = doc.y + 6; }
function p(t) { doc.font('R').fontSize(10.5).fillColor(C.ink2); need(doc.heightOfString(t, { width: CW, lineGap: 2 }) + 6); doc.text(t, M, y, { width: CW, lineGap: 2 }); y = doc.y + 8; }
function bullets(list) {
  for (const t of list) {
    doc.font('R').fontSize(10.5);
    const h = doc.heightOfString(t, { width: CW - 16, lineGap: 2 });
    need(h + 4);
    doc.circle(M + 4, y + 6, 2.2).fill(C.red);
    doc.fillColor(C.ink2).text(t, M + 14, y, { width: CW - 14, lineGap: 2 }); y = doc.y + 4;
  }
  y += 4;
}
function shot(file, caption, maxH) {
  const f = path.join(CAP, file + '.png'); if (!fs.existsSync(f)) return;
  const img = doc.openImage(f);
  let w = CW, h = img.height * w / img.width;
  if (h > (maxH || 360)) { h = maxH || 360; w = img.width * h / img.height; }
  need(h + 30);
  const x = M + (CW - w) / 2;
  doc.roundedRect(x - 1, y - 1, w + 2, h + 2, 6).lineWidth(1).stroke(C.line);
  doc.image(img, x, y, { width: w, height: h }); y += h + 6;
  if (caption) { doc.font('M').fontSize(9).fillColor(C.ink3).text(caption, M, y, { width: CW, align: 'center' }); y = doc.y + 12; }
}
function table(rows, widths) {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], head = i === 0;
    doc.font(head ? 'B' : 'R').fontSize(9.5);
    const hh = Math.max(...r.map((c, j) => doc.heightOfString(c, { width: widths[j] - 12 }))) + 10;
    need(hh);
    if (head) doc.rect(M, y, CW, hh).fill(C.soft);
    let x = M;
    r.forEach((c, j) => { doc.fillColor(head ? C.ink : C.ink2).text(c, x + 6, y + 5, { width: widths[j] - 12 }); x += widths[j]; });
    y += hh; doc.moveTo(M, y).lineTo(M + CW, y).lineWidth(.6).stroke(C.line);
  }
  y += 10;
}

/* ── Couverture ── */
doc.addPage(); page++;
doc.rect(0, 0, W, H).fill('#c4000b');
doc.rect(0, 0, W, H * .62).fill(C.red);
const icon = path.join(ROOT, 'icons', 'icon-512.png');
if (fs.existsSync(icon)) doc.image(icon, M, 120, { width: 84 });
doc.font('X').fontSize(12).fillColor('#ffd23f').text("BRANCHE « CLAUDE S'EN CHARGE »", M, 236, { characterSpacing: 1.5 });
doc.font('X').fontSize(36).fillColor('#fff').text('Boîte à Outils GEFEC', M, 258);
doc.font('X').fontSize(36).fillColor('#fff').text('Version 3', M, 302);
doc.font('M').fontSize(14).fillColor('#ffe3e5').text('Récapitulatif de la refonte : ce qui change, comment le mettre en ligne sur outil-promo-vc.pages.dev.', M, 360, { width: CW - 40 });
doc.font('R').fontSize(10.5).fillColor('#ffe3e5').text(`Décembre 2026 · branche claude-s-en-charge`, M, H - 80);

/* ── Résumé ── */
h1("En une page", 'Résumé');
p("La version 3 garde intact tout ce qui fonctionne (lecture des plans, affiches, tournée de 6 h, base article, comptes, Supabase) et travaille la façon dont on s'en sert au quotidien : trouver plus vite, voir plus loin, travailler de partout.");
table([
  ['Sujet', 'Avant (v2)', 'Version 3'],
  ['Tableau de bord', 'Bloc « Demain » seul', 'Les 7 prochains jours : démarrages, fins d\'offres, lignes bloquées ; un clic sur un jour donne le détail produit par produit'],
  ['Trouver un écran ou un produit', 'Menu + champ de recherche', 'Palette de commandes Ctrl+K : écrans, actions et produits des plans publiés (prix, dates, plan) au même endroit'],
  ['Clavier', 'Souris uniquement', '/ recherche · Alt+1…9 écrans · Alt+R actualiser · Alt+B menu replié · Alt+T thème · ? aide'],
  ['Mobile / tablette', 'Menu latéral figé, écran écrasé', 'Menu en tiroir (bouton menu (trois traits)), semaine sur 2 ou 4 colonnes, recherche pleine largeur'],
  ['Adresse des écrans', 'Toujours le tableau de bord', '…/#publier, …/#histo, …/#etiquette : favoris et liens directs'],
  ['Installation', 'Site web', 'Application installable (bureau, téléphone), bibliothèques en cache, icône dédiée'],
  ['Thème', 'Clair par défaut', 'Suit le thème de l\'ordinateur tant qu\'aucun choix n\'est fait'],
  ['Hébergement', 'outil-promo.pages.dev (main)', 'outil-promo-vc.pages.dev (branche v3), base article relue sur main en direct'],
], [120, 120, CW - 240]);

/* ── Tableau de bord ── */
h1('La semaine en un coup d\'œil', 'Tableau de bord');
p("Le bloc « Demain » devient « Les 7 prochains jours ». Chaque jour affiche le nombre d'offres TV et PEM qui démarrent (barre proportionnelle), les fins d'offres (affiches à retirer) et les lignes bloquées en rouge. Demain est sélectionné par défaut ; un clic sur un autre jour montre la liste des produits qui démarrent et qui se terminent ce jour-là, avec leur prix.");
p("Les informations de « Demain » restent sous la semaine : lignes bloquées à corriger et magasins qui ne recevront rien (valorisation trop ancienne, mail coupé, pas d'adresse). Pendant la lecture des plans, des squelettes animés remplacent le texte « Lecture… ».");
shot('avant-dashboard', 'Avant : le tableau de bord v2', 250);
shot('console-dashboard', 'Après : la semaine sur 7 jours, nouvel en-tête « Conflans · Administrateur » et bouton Rechercher', 300);

/* ── Palette ── */
h1('Palette de commandes et raccourcis', 'Aller plus vite');
p("Ctrl+K (Cmd+K sur Mac), ou le bouton « Rechercher… » en haut à droite, ouvre la palette. On y tape indifféremment :");
bullets([
  "un écran : « publier », « histo », « stocks », « comptes »… ;",
  "une action : thème sombre, actualiser les données, raccourcis, quoi de neuf, aide, déconnexion ;",
  "un produit : EAN, libellé ou marque. Les produits des plans publiés s'affichent avec leur plan, leur prix et leurs dates ; Entrée ouvre la fiche dans la recherche (correction du prix ou du libellé, ouverture dans l'outil Plan Promo).",
]);
p("La palette s'ouvre aussi quand le curseur est dans un outil (Plan Promo, SISTO…). Les magasins y retrouvent leurs onglets et les actions qui les concernent.");
shot('v3-palette', 'Palette : un EAN tapé, le produit retrouvé dans le Plan Promo TV', 280);
shot('v3-raccourcis', 'La liste des raccourcis (touche ?)', 250);

/* ── Mobile ── */
h1('Sur téléphone, tablette et grand écran', 'Partout');
p("Sous 900 px de large, le menu latéral se range dans un tiroir ouvert par le bouton menu (trois traits) et refermé dès qu'on choisit un écran. Sur ordinateur, Alt+B replie le menu en colonne d'icônes (le choix est mémorisé) ; les badges restent visibles.");
need(330);
{
  const a = doc.openImage(path.join(CAP, 'v3-mobile.png')), b = doc.openImage(path.join(CAP, 'v3-mobile-menu.png'));
  const h = 320, w1 = a.width * h / a.height, w2 = b.width * h / b.height, gap = 30, x = M + (CW - w1 - w2 - gap) / 2;
  doc.image(a, x, y, { height: h }); doc.image(b, x + w1 + gap, y, { height: h });
  y += h + 6; doc.font('M').fontSize(9).fillColor(C.ink3).text('Tableau de bord sur téléphone · menu en tiroir', M, y, { width: CW, align: 'center' }); y = doc.y + 12;
}
shot('v3-menu-replie', 'Menu replié en icônes (Alt+B)', 260);

/* ── Finitions ── */
h1('Identité, thème et finitions', 'Design');
bullets([
  "Nouvelle icône d'application (étiquette prix sur fond rouge BUT), reprise dans l'en-tête, l'onglet du navigateur et l'écran d'accueil du téléphone.",
  "En-tête de l'administrateur : « Conflans · Administrateur ».",
  "Thème : sans choix mémorisé, l'outil suit le thème clair ou sombre de l'ordinateur, en direct.",
  "Navigation au clavier : contour de focus visible partout, fenêtres fermées par Échap, focus rendu à l'élément d'origine.",
  "Barres de défilement fines, cartes en léger relief au survol, animations coupées si l'ordinateur demande « réduire les animations ».",
  "« Quoi de neuf » : présenté une seule fois à l'administrateur après la mise à jour, rouvrable depuis la palette.",
]);
shot('v3-sombre', 'Thème sombre', 280);
shot('v3-nouveautes', 'Fenêtre « Quoi de neuf »', 260);

/* ── Technique ── */
h1('Sous le capot', 'Technique');
h2('Fichiers ajoutés');
table([
  ['Fichier', 'Rôle'],
  ['gefec-app.js / gefec-app.css', 'Palette de commandes, raccourcis, fenêtres (raccourcis, nouveautés), notification légère, enregistrement du service worker'],
  ['manifest.webmanifest, icons/', 'Application installable : nom, couleurs, icônes 180/192/512 et SVG, raccourcis « Publier » et « Plan Promo »'],
  ['sw.js', 'Service worker : vendor/ et icons/ en cache ; pages, code et base article en réseau d\'abord (une mise à jour n\'est jamais masquée), Supabase jamais touché'],
  ['functions/_middleware.js, _routes.json', 'Cloudflare Pages : base article relue sur main (cache 10 min), fichiers internes (tests, scripts, supabase…) jamais servis'],
  ['_headers', 'En-têtes de sécurité, cache long pour vendor/, revalidation du code'],
], [170, CW - 170]);
h2('Fichiers modifiés');
bullets([
  "admin-console.js / .css : semaine 7 jours, adresse par écran (#…), tiroir mobile, menu replié, API pour la palette (nav, products, openSearch).",
  "index.html : manifest, icône, en-tête v3, chargement de gefec-app.",
  "gefec-ui.js : thème qui suit l'ordinateur.",
  "tests/browser.js : 5 vérifications de plus (semaine, adresse #publier, palette par EAN, commande exécutée, Alt+1).",
]);
h2('Ce qui ne change pas');
p("Aucune table, aucun bucket, aucune fonction Supabase n'est modifiée : la version 3 lit et écrit exactement les mêmes données que la version en production. La tournée de 6 h et la mise à jour de la base continuent de tourner depuis main.");
h2('Vérifications');
p("npm test : 151 vérifications réussies. npm run test:navigateur : 91 vérifications réussies (86 avant). Aucune erreur JavaScript.");

/* ── Mise en ligne ── */
h1('Mettre en ligne outil-promo-vc.pages.dev', 'Cloudflare Pages');
p("Le site se publie depuis la branche claude-s-en-charge, sans étape de construction. Une fois, dans le tableau de bord Cloudflare :");
bullets([
  "Workers & Pages → Create → Pages → Connect to Git → dépôt y3n0-51100/Boite-Outils-GEFEC.",
  "Project name : outil-promo-vc (donne l'adresse outil-promo-vc.pages.dev).",
  "Production branch : claude-s-en-charge.",
  "Framework preset : None · Build command : vide · Build output directory : / (racine).",
  "Save and Deploy. Chaque envoi sur la branche republie le site en une minute.",
]);
p("Le dossier functions/ est reconnu tout seul : la base article affichée est toujours celle de main, mise à jour chaque jour. Les comptes et les données sont ceux de la production (même Supabase) : on se connecte avec ses identifiants habituels.");
h2('Pour basculer la production sur la version 3');
p("Quand la version 3 vous convient : « merge sur main ». L'adresse habituelle outil-promo.pages.dev passe alors en version 3, et le projet outil-promo-vc peut être supprimé ou gardé comme banc d'essai.");

doc.end();
console.log('PDF : ' + OUT);
