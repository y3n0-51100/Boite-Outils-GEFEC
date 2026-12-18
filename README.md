# Boîte à Outils GEFEC — Suite (Magasin BUT)

Suite d'outils PDF pour le magasin, réunis dans une interface unique à la charte
claire et professionnelle. Fusion des deux outils existants (Outil-Promo-GEFEC +
Étiquettes 2.0) : l'ancien outil **Plan Promo** a été **remplacé par Étiquettes 2.0**.

## Version 2 — ce qui change

| Sujet | Version 2 |
| --- | --- |
| **Plan promo dont la mise en page change** | Le PDF est lu **deux fois** par `plan-parser.js` : le lecteur historique (format habituel) et un lecteur **adaptatif** qui reconnaît les colonnes à leur intitulé (synonymes compris : « Code EAN », « Prix de vente promo TTC », « Période de validité », « PA HT », « Remise arrière »…), où qu'elles soient. Le meilleur des deux fait foi, l'autre sert de contre-lecture. |
| **Contrôle de lecture** | Chaque plan affiche ce que l'outil a compris : produits, prix et dates lus, colonnes reconnues, anomalies. Chaque prix est confronté au prix NOSICA (un « prix promo » à 42 € sur un produit à 899 € est bloqué). |
| **Lignes douteuses** | Classées *sûre / à vérifier / à corriger*. Une ligne « à corriger » (prix illisible, contradictoire ou incohérent) n'est **jamais cochée ni imprimée sur le site Campagnes** : elle attend une correction dans le tableau. |
| **ZIP de la centrale** | Plan promo + affiches déjà faites, dans un seul ZIP (sous-dossiers acceptés). Les affiches sont **rattachées à leur produit** (EAN imprimé, EAN dans le nom du fichier, ou référence + prix) et **remplacent obligatoirement** l'affiche générée : aperçu, impression, PDF téléchargé et site Campagnes. Une affiche non reconnue se rattache à la main. |
| **Plan en Excel / CSV** | Accepté aussi, avec les mêmes contrôles. |
| **Contrôle avant publication** | Dans ⚙️ Plans promo & documents, le fichier choisi est lu avant d'être publié : l'administrateur voit le rapport et doit confirmer s'il reste des points bloquants. |
| **Interface** | Charte commune claire / sombre (bouton en haut à droite, mémorisé), en-tête compact, onglets TV / PEM / Star, tableau filtrable (à vérifier, affiche centrale, non cochés) avec recherche, aperçu à côté des réglages avec zoom, téléchargement du PDF des affiches, export CSV. |
| **Fiabilité** | Plus aucune bibliothèque chargée depuis un CDN : tout est servi depuis `vendor/` (pdf.js, SheetJS, JSZip, pdf-lib, html2canvas, jsPDF, Supabase, polices). Le mot de passe « admin123 » écrit dans le code a disparu : les réglages de l'outil sont réservés au compte administrateur connecté. |
| **Tests** | `npm test` (lecteur de plan, 9 mises en page) et `npm run test:navigateur` (outil complet dans Chromium, masques comparés pixel à pixel avec la version d'origine via `GEFEC_REF`). Lancés par GitHub Actions à chaque envoi (`.github/workflows/tests.yml`). |

Rapport détaillé : [`docs/v2/Rapport-Version-2.pdf`](./docs/v2/Rapport-Version-2.pdf)
(`node scripts/make-rapport-v2.js`, captures : `node scripts/shoot-v2.js`).

## Deux profils d'accès

Le rôle du compte connecté (table `profiles`) décide de l'interface servie —
`app-auth.js` appelle `applyUserMode()` **avant** que la coque ne charge le
moindre outil, pour qu'aucun cadre ne démarre dans le mauvais mode.

| | **Magasin** (`role = store`) | **Administrateur / directeur régional** |
| --- | --- | --- |
| Valorisation | **Obligatoire et de moins de 4 semaines** : un portail bloque tout accès tant qu'elle n'est pas déposée | Aucun barrage |
| Outils servis | Affiches CETELEM · Plan Promo TV, PEM & Star · Soldes Magasin | Les outils magasin + **Opérations commerciales** (administrateur seul) |
| Plan Promo | Onglets TV / PEM / Star, **trois choix** (type d'affiche, format, papier) et l'aperçu — croisement automatique, ni fichiers ni tableau produits ni réglages | Outil complet (étapes 1 à 4) |
| Promo Perso · SISTO Checker | Hors périmètre : carte, onglet et vue retirés du document | Accessibles |
| Soldes Magasin | Fichiers Média Centrale **publiés par l'administrateur** (lecture seule) ; le magasin n'apporte que son regroupement | Dépôt libre des deux jeux de fichiers |
| Affiches des campagnes | Imprimées par le directeur, quand il le décide, sur le **site Campagnes** (`campagnes/`) — plus aucun mail | Publication des plans ; le directeur imprime lui-même |
| Ruban d'état (valorisation, documents) | Masqué | Remplacé par la console administrateur |
| Accueil | Cartes des outils | **Cases de réglages** : documents, valorisations, opérations, comptes, masques — les outils restent sur la barre d'onglets |
| Pop-ups | Aucun | Rappels « document partagé » à l'ouverture d'un outil |

Le cloisonnement est **côté interface** : il retire ce qui n'a pas lieu d'être
pour un magasin, il ne remplace pas les politiques RLS Supabase, qui restent la
seule barrière sur les données (valorisations, documents partagés, comptes).

## Outils inclus

| Outil | Rôle | Valorisation requise |
| --- | --- | --- |
| **Affiches CETELEM** | Sélectionne et imprime les affiches de financement sur les produits exposés (PDF valorisation + ZIP des affiches `EAN_*.pdf`). | Oui |
| **Plan Promo TV, PEM & Star** | Trois onglets — **Plan Promo TV**, **Plan Promo PEM** et **Produits Star** — croisent chaque plan national avec le stock magasin et impriment les affiches prix **BON PLAN** / **PROMO DU MOMENT** (A4 et A5), fidèles à la charte BUT. Les plans TV et PEM sont publiés en PDF, le plan **Produits Star** en **Excel** (fichier « récapitulatif des stars ») ; le masque est choisi **automatiquement par produit** — BON PLAN sans promo, PROMO DU MOMENT (prix fond de rayon barré + pastille de remise) dès qu'une promo existe — avec un repère ★ à côté de la référence. | Oui |
| **Affiches 1er Prix** | Outil **dédié** (`etiquette.html?plan=premier`). L'administrateur publie les **listes 1er Prix** de la centrale (Excel, une par univers : Électro, Meuble & Déco…) depuis « Publier les plans » ; chaque magasin les voit **croisées avec sa valorisation** et imprime les affiches **1ER PRIX** (A4 / A5, papier blanc ou pré-imprimé) : titre (sous-famille en Électro, famille ailleurs), marque / référence, prix de la liste, code-barres EAN-13, éco-participation. **Jamais de prix barré** : verrou au rendu (`NO_CROSSED_PLANS`), colonne « ancien prix » neutralisée, masque sans emplacement de prix barré. Les références de l'onglet « à retirer » sont signalées. | Oui |
| **Promo Perso** | Outil **dissocié** du plan promo national : le magasin compose lui-même sa sélection (recherche dans la base article, import d'une liste de codes EAN, ou **récupération des EAN filtrés dans SISTO Checker**), saisit ses prix promo et imprime les mêmes affiches. | Non |
| **Soldes Magasin** | Déduplique le listing magasin vs Média Centrale, imprimable. | Non |
| **Opérations commerciales** | **Administrateur uniquement.** Les opérations (nom, du, au, masque des offres PROMO, masque des offres BON PLAN), sur une frise et en liste : elles décident du masque des affiches TV / PEM imprimées sur le site Campagnes. | Non |
| **SISTO Checker** | Relit l'édition PDF « Situation Stocks des Encours Fournisseurs » du magasin et permet de **filtrer et trier** les références sur tous leurs critères : stock expo / dépôt, disponible à la vente, disponible à terme, commandes, média, gamme, famille, marque, verrouillage, ventes M à M-3, prix, marge… Export CSV et impression. Le bouton **« ⭐ Envoyer vers Promo Perso »** enregistre les EAN du filtre courant pour les récupérer d'un clic dans **Promo Perso**. | Non |

## Architecture

- `index.html` — la **coque** : page d'accueil (cartes outils + dépôt de la
  valorisation partagée), navigation par onglets, et chargement de chaque outil
  dans une iframe. Charte claire commune ; les outils hérités (CETELEM, Soldes)
  sont automatiquement rebasculés en charte claire par injection de variables CSS.
- `etiquette.html` — le moteur d'étiquettes complet et autonome (polices et
  masques officiels intégrés). Chargé en iframe par la coque, dans **deux modes**
  qui ne partagent rien à l'écran : `etiquette.html` = **Plan Promo TV, PEM &
  Star** (onglets TV / PEM / Star — le plan **Star** est publié en **Excel**,
  pas en PDF comme TV/PEM ; le masque est choisi automatiquement par produit
  — BON PLAN sans promo, PROMO DU MOMENT avec prix barré et pastille de
  remise dès qu'une promo existe —, avec un repère ★ à côté de la
  référence), `etiquette.html?plan=perso` = **Promo
  Perso** (outil à part, sa propre carte sur l'accueil, chargé seulement à la
  première ouverture).
  Le paramètre `?mode=simple`, ajouté par la coque pour les comptes magasin,
  réduit l'outil à l'écran d'impression : barre d'étapes, panneau fichiers,
  tableau produits et réglages sont masqués (les nœuds restent en place, le
  moteur continue d'y écrire), `goStep()` ramène toujours aux étiquettes et le
  croisement se fait tout seul dès que plan promo et valorisation sont là.
- `operations.html` + `operations.js` — les **Opérations commerciales**, réservées
  à l'administrateur. Chargé en iframe par la coque, à la première ouverture
  seulement.
- `sisto.html` — l'outil **SISTO Checker**, complet et autonome. Chargé en iframe
  par la coque. Il ne dépend ni de la valorisation ni d'un document publié par
  l'administrateur : chaque utilisateur y dépose son propre SISTO.
- `base-eco.js` — base article NOSICA (éco-participations, libellés, prix de
  vente), **seule source de la base** : régénérée chaque nuit par GitHub Actions
  depuis la base en ligne et chargée automatiquement au démarrage, partout (outils
  et site Campagnes). Aucun fichier ne peut être déposé à la main. L'administrateur
  peut relancer la mise à jour à tout moment (case **Base NOSICA** de l'accueil).

### SISTO Checker → Promo Perso

Le passage d'un outil à l'autre se fait par le **stockage local du navigateur**
(même origine, clé `GEFEC_SISTO_PROMO`) : SISTO Checker y dépose les références
affichées par le filtre courant (EAN, libellé, marque, prix de vente magasin),
Promo Perso les reprend à la demande. Une référence absente de la base article
reste exploitable : son libellé et son prix viennent alors du SISTO.

### SISTO Checker — lecture du PDF

L'édition SISTO est un état à colonnes fixes : chaque référence occupe un bloc de
**3 lignes logiques**, et chaque colonne occupe une **bande horizontale constante**
(en points PDF, page A4 paysage). L'analyseur reconstruit donc chaque référence
**par position**, jamais par ordre d'apparition des mots :

| Ligne | Contenu |
| --- | --- |
| 0 | RVC (V = verrouillé, R = réapprovisionné) · EAN 13 · libellé · « A stocker » · famille · Px vnt moy · PV Mag · **STK expo.** · DV Expo · Qté indis. Mag · information commande · DAT+Prop. · ventes M à M-3 · Qté vente année · DEEE · UCDE |
| 1 | Gamme · marque · typologie · « A exposer » · marge moy % · PADE · **STK HE (dépôt)** · DV HE · réglage STK Min/Max · prévisions M à M+3 · DEA · CDT |
| 2 | Liste clé · indice stock · IDV (index de vendabilité) · étoile · **Média** + code média · date DEEE/DEA |

Les bandes de colonnes sont déclarées en tête du script de `sisto.html`
(`CB` colonnes centrées, `RB` alignées à droite, `LB` alignées à gauche) : c'est
le seul endroit à ajuster si la mise en forme de l'édition évolue. Dans cet état,
une case chiffrée laissée vide vaut **zéro** ; filtres et totaux la comptent comme telle.

La **valorisation** est déposée une seule fois sur l'accueil et transmise
automatiquement aux outils qui en ont besoin (Affiches CETELEM et Étiquettes).
Pour Plan Promo TV & PEM, il ne reste qu'à déposer les plans promo (TV et/ou PEM,
reconnus automatiquement) dans l'outil — ou à les publier depuis le compte
administrateur pour tous les magasins. **Promo Perso**, **Soldes Magasin** et
**SISTO Checker** s'ouvrent sans valorisation.

## Console administrateur (`admin-console.js`, `admin-console.css`)

L'administrateur est aussi directeur d'un magasin (Conflans : `profiles.store_id`
= `conflansmag`). Il n'a ni accueil à cases ni barre d'onglets : un **menu
latéral** fixe, une **recherche produit** en tête du menu et un **tableau de
bord** d'arrivée.

| Menu | Contenu |
| --- | --- |
| **Pilotage** | 🏠 **Tableau de bord** : bloc **Demain** (offres qui démarrent, lignes bloquées), 7 prochains jours, plans publiés (date et heure de publication), valorisations des magasins, valorisation de Conflans, alertes cliquables · 📤 **Publier les plans** |
| **Mon magasin** | Plan Promo TV · PEM · Star, Affiches CETELEM, **Gestion des Stocks de Conflans** (SISTO Checker + Promo Perso, une barre pour passer de l'un à l'autre ; « Envoyer vers Promo Perso » dans SISTO y bascule seul) |
| **Réglages** | 📅 Opérations commerciales · fenêtres Valorisations des magasins, Comptes, Base NOSICA, Masques |

**Publier les plans** : le seul endroit où l'on publie. Une zone de dépôt ;
chaque fichier est lu par le moteur d'étiquettes (cadre caché
`etiquette.html?export=1`, `gefecInspect`) et rangé seul en Plan TV, Plan PEM,
Produits Star, CETELEM, médias Soldes ou médias Ventes privées (ces deux-là
d'après le nom du fichier ; tout reste modifiable). Un plan TV, PEM ou Star lu
**sans ligne bloquante est publié automatiquement** ; sinon les lignes à
corriger s'affichent sur le même écran. La section « En ligne chez les
magasins » montre chaque document publié (bouton Retirer) et les lignes à
corriger des plans en ligne.

**Corrections en fin de travail** : un prix ou un libellé corrigé (écran
Publier, recherche produit ou outil Plan Promo) est mis en attente, sans relire
le plan ; le bouton flottant **💾 Enregistrer (n)** les écrit d'un bloc dans
`99_gefec-corrections.json`. Quitter la page avec des corrections en attente
demande confirmation.

**Recherche produit** : EAN, libellé ou marque, dans tous les plans publiés —
plan, dates, prix, statut ; ✎ Corriger, 🏷 Ouvrir dans l'outil Plan Promo.

**Rapidité** : la lecture de chaque plan publié est gardée en mémoire locale
tant que le plan n'est pas republié ou corrigé.

**Valorisation de Conflans** : celle de l'administrateur, déposée dans le dépôt
des magasins (bucket `valorisations`, `conflansmag/valorisation.pdf`) — un seul
fichier sert ses outils et le site Campagnes de Conflans.

Les directeurs régionaux gardent l'interface habituelle ; l'outil Plan Promo
n'a plus de dépôt manuel (les plans n'arrivent que par la publication).

### Espace magasin

La valorisation affiche son statut (**À jour** / **À remplacer** au-delà de
20 jours : les campagnes sont alors verrouillées) ; la zone de dépôt n'apparaît
que lorsqu'il faut déposer. Le bouton **Imprimer mes affiches** ouvre le site
Campagnes.

## Site directeurs « Campagnes promo » (`campagnes/`)

Plus aucun envoi de mail : le directeur **garde la main** et imprime ce qu'il
veut, quand il le veut. Site autonome, sur le modèle du site Ventes privées &
Soldes.

| Étape | Fonctionnement |
| --- | --- |
| Connexion | Identifiant + mot de passe. Les comptes directeurs VP/Soldes (`<identifiant>@vps.gefec.local`) sont **rattachés automatiquement** au magasin du même identifiant (`campagne_link_store()`) ; les comptes magasin (`<identifiant>@gefec.local`) et l'administrateur fonctionnent aussi. Création de compte : fonction Edge `vps-signup`. |
| 1. Valorisation | Affichée **en premier** : date de mise en ligne, âge, références, date limite. **Plus de 20 jours (ou absente) : aucune campagne accessible**, le directeur dépose sa valorisation à jour (PDF ou XPS) sur place. |
| 2. Campagne | Cinq cases : **PEM**, **TV**, **Produits Star**, **CETELEM**, **1er Prix**. Chacune affiche la **date et l'heure de publication** du plan par l'administrateur ; si un plan a été publié **après la dernière impression** du magasin, la case l'annonce (« 🆕 Nouveau plan publié depuis votre impression du … »). Une campagne non publiée est verrouillée. |
| 3. Format | **A4 ou A5, campagne par campagne** (ex. TV en A5, PEM en A4) ; le choix est mémorisé. |
| 4. Période (PEM, TV) | **Plan complet** (offres déjà lancées + à venir), **à venir uniquement**, ou **une période** (du … au … : offres actives sur la période). Star, CETELEM et 1er Prix : **toute la campagne**. |
| 5. Affiches | PDF prêt à imprimer (ouvrir / télécharger) et liste des produits. Seuls les produits présents dans la valorisation sortent ; les lignes bloquées du plan sont écartées et signalées. L'impression est notée (`campagne_impressions`, avec la date de publication du plan imprimé). |

Règles conservées : masque par produit (PROMO si le prix du plan est sous le
prix NOSICA, sinon BON PLAN ; masque de l'**opération commerciale** qui couvre
le début de l'offre), prix NOSICA barré **PEM uniquement**, **jamais de prix
barré en TV ni en 1er Prix**, affiches de la centrale reprises telles quelles,
corrections du plan publié appliquées.

Architecture : `campagnes/index.html`, `campagnes/js/app.js`,
`campagnes/js/config.js` (clé publique seulement) ; le moteur reste
`etiquette.html?export=1` (`gefecBuildCampagne()`, `gefecBuildCetelem()`),
chargé dans un cadre caché. Base : [`supabase/add-campagnes-directeurs.sql`](./supabase/add-campagnes-directeurs.sql).

Un compte **magasin** qui se connecte sur la Boîte à Outils arrive
directement sur Campagnes (même session Supabase) ; aux visites suivantes,
l'accueil du site l'y renvoie avant tout chargement (repère `gefec-accueil`).

### Onglet « Literie » (3e onglet, sans valorisation)

Les masques de la centrale associent toujours un matelas et un sommier : ici
le directeur associe librement les matelas et sommiers exposés (sélections
multiples), choisit le type (fond de rayon, promo / déstockage, pub,
ensembles), le format (A3, A4, A5) et le papier (blanc ou masque
pré-imprimé). Le masque officiel est choisi seul.

- **Prix magasin** : bouton « ✎ Prix » sur chaque matelas / sommier. Prix de
  vente par dimension, remise en € ou en % (prix remisé et pourcentage
  calculés), **écran de confirmation** avant enregistrement (sur le poste).
  Avec une remise : gabarit promo (prix barré, pastille « -xx % »), sinon
  fond de rayon. Les prix sont redessinés dans leur cadre d'origine, police
  d'origine (CircularStd), alignement recalculé.
- **Bibliothèque** : `campagnes/js/literie-build.js` (navigateur et Node)
  découpe chaque affiche en moitié matelas / moitié sommier vectorielles,
  met à part les champs prix, garde les masques N1–N8 et déstockage.
- **Masques gérés par l'admin** : console → **Masques Literie**. Dépôt de
  `.zip` (analyse de chaque PDF : masque, FDR, promo, pub, ignoré, produits
  lus), suppression d'un zip ; la bibliothèque est reconstruite dans le
  navigateur et publiée dans le bucket `literie`
  ([`supabase/add-literie.sql`](./supabase/add-literie.sql)). Sans zip en
  ligne, le site utilise sa copie `campagnes/literie/`
  (`node scripts/build-literie.js <dossier des PDF>`).

### Points 4 et 5 « Plans promo par mail »

- Sur l'accueil, le directeur répond à « Souhaitez-vous recevoir vos plans
  promo automatiquement par mail le jour où une offre débute ? ».
  - **Oui** : jusqu'à 3 adresses, choix des plans (PEM, TV, Star, CETELEM,
    1er Prix) et du format A4 / A5 pour chacun, puis **OK**. Un mail de
    confirmation part tout de suite.
- Point 5, à côté (facultatif) : recevoir ses affiches en PDF (A4) quand les
  1er Prix, les Produits Star ou les affiches CETELEM sont mis à jour. Le
  bouton admin « 📧 Prévenir les magasins » lance tout de suite le robot :
  chaque magasin reçoit le PDF fabriqué avec SA valorisation (point 4 avec
  ce plan coché : au format choisi). Produits Star : toujours 2 PDF, PEM et
  accessoires en A5 (repérés par la sous-famille), le reste en A4.
  1er Prix : 2 PDF aussi, petit électroménager (rayon « PEM… » de la liste)
  en A5, le reste en A4. Les
  adresses sont communes aux points 4 et 5.
- Impression manuelle PEM / TV : au point 3, choix « Avec masque » (papier
  blanc) ou « Sans masque » (masque pré-imprimé), mémorisé par campagne.
- Chaque soir vers 18 h, le robot (`scripts/envoi-mails.js`, workflow
  `envoi-mails-campagnes.yml`) envoie :
  - les affiches PEM / TV des offres qui démarrent le lendemain ;
  - en secours, le plan Star / CETELEM / 1er Prix annoncé par l'admin s'il
    n'est pas encore parti.
  - Si la valorisation a plus de 20 jours, un mail de rappel part à la place.
- L'annonce d'un plan se fait dans la console admin, onglet Publier, sur la
  carte « En ligne » : bouton **📧 Prévenir les magasins**. Publier un plan
  seul ne prévient personne.
- Installation et secrets : [`supabase/SETUP.md`](./supabase/SETUP.md), § 8.

## Site directeurs « Ventes privées & Soldes » (`directeurs/`)

Site autonome (servi tel quel par Cloudflare Pages, dossier `directeurs/`),
réservé aux directeurs de magasin : le même outil que l'onglet Soldes, pour
les **Ventes privées** et pour les **Soldes**.

| Sujet | Fonctionnement |
| --- | --- |
| Comptes | Identifiant + mot de passe, créés par le directeur (fonction Edge `vps-signup`, rôle `vps_director`, `<identifiant>@vps.gefec.local`). Ces comptes n'ouvrent pas la Boîte à Outils. L'administrateur se connecte avec son compte habituel. |
| Médias | Publiés par l'administrateur, **séparément** : `medias-vp` (Ventes privées) et `medias-soldes` (Soldes), depuis ⚙️ Documents ou depuis le site. Le directeur voit d'emblée quels médias sont publiés, et quand. |
| Regroupements | Verrou + Vieux stock (« Liste des produits soldes » Nosica). Un produit présent dans les deux est compté une fois. Sauvegardés sur le compte (`vps_regroupements` + bucket `vps-regroupements`) et rechargés à la connexion. |
| Listing | Produits **en stock** absents de tous les médias publiés : Excel, PDF, PDF des EAN (Intégration EAN). Chaque listing complet est gardé dans l'historique (`vps_listings`) et re-téléchargeable. |
| Branches | `VP-DIRECTEUR` (Ventes privées seules), `SOLDES-DIRECTEUR` (Soldes seules), `VP-SOLDES-DIRECTEUR` (les deux, écran de choix — déployée sur `vp-soldes-but.pages.dev`). Seul `directeurs/js/config.js` (`CAMPAGNES`) change de l'une à l'autre. |
| Moteur | `directeurs/js/solde-engine.js` est la copie exacte de `solde-engine.js` (contrôlé par `node tests/directeurs.js`). |

Mise en place : étape 11 de [`supabase/SETUP.md`](./supabase/SETUP.md).

## Documentation

| Document | Public | Régénération |
| --- | --- | --- |
| `docs/Tutoriel-Directeurs-GEFEC.pdf` | **Directeurs de magasin** — 9 pages : une page de présentation, puis deux pages par outil (à quoi il sert, la marche à suivre, une capture annotée, un mémo « 30 secondes »). | `node scripts/make-tutoriel.js` |
| `docs/Guide-Utilisation-GEFEC.pdf` | Magasins & directeurs régionaux — connexion, valorisation, principes généraux. | `node scripts/make-guide.js` |
| `docs/Guide-Outil-Promo-GEFEC.pdf` | Outil promo (historique). | `node scripts/make-flyer.js` |

Les captures annotées du tutoriel vivent dans `docs/captures/`. Elles sont
produites par un navigateur réel, les pastilles numérotées étant injectées sur
les éléments avant la capture — elles suivent donc la mise en page :

```bash
python3 -m http.server 8099 &                     # servir le dépôt
SISTO_PDF=/chemin/vers/un-sisto.pdf \
  node scripts/shoot-captures.js                  # régénère docs/captures/
node scripts/make-tutoriel.js                     # régénère le PDF
```

`scripts/fonts/` contient Manrope (OFL), la police de la charte, embarquée dans
le PDF pour qu'il soit identique partout.

## Tests

```bash
npm install                 # dépendances de test (pdf.js, JSZip, pdf-lib, pdfkit)
npm test                    # lecteur de plan promo
npm run test:navigateur     # outil complet dans Chromium (Playwright requis)
npm run test:literie        # onglet Literie (Campagnes) + console « Masques Literie »
npm run test:mails          # points 4 et 5 « Plans promo par mail » (Campagnes)
GEFEC_REF=/chemin/ancien/etiquette.html npm run test:navigateur   # + comparaison des masques
```

## Démarrage

Servir le dossier (les outils étant chargés en iframe + `base-eco.js` en relatif,
il faut un serveur, pas un simple `file://`) :

```bash
python3 -m http.server 8080   # puis ouvrir http://localhost:8080
```

Ou publier le dépôt sur **GitHub Pages** (Settings → Pages → branche `main`).
Les polices et bibliothèques sont dans `vendor/` : seule la connexion à Supabase
(comptes, documents publiés) demande internet.

## Charte graphique

Charte claire, moderne et neutre, commune à l'accueil et aux trois outils
(variables CSS partagées : fond clair, surfaces blanches, accents par outil —
orange CETELEM, rouge BUT Étiquettes, vert Soldes, cyan SISTO). Les **affiches imprimées**
par Étiquettes conservent obligatoirement la charte BUT rouge/jaune (fidélité
d'impression).
