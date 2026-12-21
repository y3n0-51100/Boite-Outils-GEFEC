# Mise en place du backend Supabase (gratuit)

Objectif : connexion par magasin, stockage des valorisations dans le cloud, et
accès « tout magasin » pour l'admin + les directeurs régionaux. Tout est gratuit
(plan Free de Supabase, sans carte bancaire).

Rôles : **admin** (Rémi), **director** (2 directeurs régionaux, voient tout),
**store** (16 magasins, voient seulement leur valorisation).

---

## 1. Créer le projet Supabase
1. Aller sur https://supabase.com → **Start your project** → se connecter (GitHub).
2. **New project** : nom `gefec`, mot de passe base de données (à garder), région
   **EU (Paris ou Francfort)**. Attendre ~2 min la création.
3. Dans **Project Settings → API**, noter :
   - **Project URL** (ex : `https://xxxx.supabase.co`)
   - **anon public** key (clé publique, sans danger à mettre dans le site)

   👉 **Ce sont ces deux valeurs qu'il faut me transmettre** pour câbler l'interface.

## 2. Créer le schéma + les règles de sécurité
1. Menu **SQL Editor → New query**.
2. Coller tout le contenu de [`schema.sql`](./schema.sql) → **Run**.
   (Crée les tables, les règles d'accès et le bucket privé `valorisations`.)

## 3. Créer le compte administrateur
1. Menu **Authentication → Users → Add user → Create new user**.
   - Email : `admin@gefec.local`
   - Password : `Remi51100$$`
   - Cocher **Auto Confirm User**.
2. Retourner dans **SQL Editor**, exécuter (bloc « BOOTSTRAP » en bas de `schema.sql`) :
   ```sql
   insert into public.profiles (user_id, username, role, display_name)
   select id, 'admin', 'admin', 'Administrateur'
   from auth.users where email = 'admin@gefec.local'
   on conflict (user_id) do update set role = 'admin';
   ```

## 4. Déployer la fonction de création de comptes
Cette fonction permet à l'admin de créer les comptes magasins **depuis l'onglet
Réglages** (la clé secrète `service_role` reste côté serveur, jamais dans le site).

**Option A — via l'interface web (le plus simple)**
1. Menu **Edge Functions → Deploy a new function** (éditeur dans le navigateur).
2. Nom : `admin-create-user`.
3. Coller le contenu de
   [`functions/admin-create-user/index.ts`](./functions/admin-create-user/index.ts) → **Deploy**.

**Option B — via la CLI** (si vous l'utilisez)
```bash
supabase functions deploy admin-create-user --project-ref <ref-du-projet>
```

> Les variables `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY`
> sont fournies **automatiquement** à la fonction — rien à configurer.

## 5. Autoriser le site (CORS / URL)
Dans **Authentication → URL Configuration**, ajouter l'URL du site GitHub Pages
dans **Site URL** et **Redirect URLs** (ex : `https://<vous>.github.io/Boite-Outils-GEFEC/`).

## 6. Opérations commerciales

SQL Editor → coller [`add-envoi-auto.sql`](./add-envoi-auto.sql) → **Run**
(table `operations` ; les anciennes tables d'envoi qu'il crée restent en
historique). Idempotent. Les opérations se saisissent dans la console
administrateur → **📅 Opérations commerciales** : elles décident du masque des
affiches TV / PEM.

---

## 7. Site directeurs « Campagnes promo » (`campagnes/`)

SQL Editor → coller [`add-campagnes-directeurs.sql`](./add-campagnes-directeurs.sql)
→ **Run**. Il ajoute :
- `campagne_link_store()` — rattache un compte directeur VP/Soldes au magasin
  du même identifiant (fiche `stores` créée si besoin) ;
- la lecture des `operations` pour tout compte connecté ;
- `campagne_impressions` — la dernière impression de chaque campagne par
  magasin, avec la date de publication du plan imprimé (« nouveau plan »).
- l'arrêt de la tournée de 6 h (tâches pg_cron `tournee-affiches%`).

Les comptes se créent avec la fonction Edge `vps-signup` (étape 11). Le site
est servi tel quel par Cloudflare Pages, à l'adresse `/campagnes/`.

---

## 8. Plans promo par mail (case 4 de l'accueil Campagnes)

Le directeur choisit sur l'accueil Campagnes : jusqu'à 3 adresses, les plans
reçus (PEM, TV, Star, CETELEM, 1er Prix) avec leur format A4 / A5, et/ou la
notification « mise à jour » des 1er Prix / Produits Star / CETELEM. Déjà installé sur le projet :

- tables `campagne_abonnements`, `campagne_publications`, `campagne_envois`
  et tâches pg_cron de 16 h / 17 h UTC
  ([`add-mails-campagnes.sql`](./add-mails-campagnes.sql)) ;
- fonction Edge `campagne-mail` (tous les mails, en SMTP) ;
- fonction Edge `cron-mails-campagnes` (lance le robot à 18 h, heure de Paris) ;
- workflow GitHub `envoi-mails-campagnes.yml` → `scripts/envoi-mails.js`.

Fonctionnement :
- **18 h** : affiches des offres PEM / TV qui démarrent le lendemain, au
  format choisi ; plan complet Star / CETELEM / 1er Prix pour chaque version
  **annoncée** par l'admin. Valorisation de plus de 20 jours : mail de rappel
  à la place des affiches. Pièces jointes jusqu'à 15 Mo, liens au-delà.
- **Console admin → Publier → En ligne** : bouton « 📧 Prévenir les
  magasins » par plan. Publier ne prévient personne ; ce bouton marque la
  version comme annoncée et lance tout de suite le robot (input `doc`) :
  chaque magasin inscrit (point 5, ou point 4 avec ce plan coché) reçoit ses
  affiches en PDF, fabriquées avec sa valorisation (bouton présent seulement
  sur Star, CETELEM et 1er Prix). Le passage de 18 h rattrape un envoi manqué.
- Le journal `campagne_envois` empêche tout doublon.

Secrets à vérifier :
- **Supabase → Edge Functions → Secrets** : `SMTP_USER` (adresse Gmail) et
  `SMTP_PASS` (mot de passe d'application). Par défaut : `SMTP_HOST`
  smtp.gmail.com, `SMTP_PORT` 465, `MAIL_FROM` « Boîte à Outils GEFEC
  <SMTP_USER> » (à définir seulement pour changer). `GH_DISPATCH_TOKEN` existe déjà.
- **GitHub → Settings → Secrets and variables → Actions** :
  `GEFEC_ROBOT_USER` / `GEFEC_ROBOT_PASS` (compte admin `robot-affiches`).
- Essai manuel : Actions → « Plans promo par mail (18 h) » → Run workflow
  (cocher « Forcer », éventuellement « Essai »).

Les anciennes fonctions `send-campagne-mail`, `send-affiches-mail` et
`cron-auto-run` répondent toujours **410** et peuvent être supprimées.

---

## 9. Comptes magasins en autonomie

1. SQL Editor → coller [`comptes-autonomes.sql`](./comptes-autonomes.sql) → **Run**
   (les colonnes d'adresses mail qu'il ajoute ne servent plus).
2. Edge Functions → déployer [`functions/store-signup/index.ts`](./functions/store-signup/index.ts)
   sous le nom `store-signup`, **sans vérification JWT** (`verify_jwt = false`) :
   personne n'est connecté au moment de la création du compte.
   (CLI : `supabase functions deploy store-signup --no-verify-jwt --project-ref <ref>`.)

---

## 10. Bouton « Mise à jour de la base NOSICA » (administrateur)

Le bouton relance le workflow GitHub `update-base.yml` via la fonction Edge
[`trigger-base-update`](./functions/trigger-base-update/index.ts) (vérification JWT activée).

1. GitHub → **Settings → Developer settings → Fine-grained tokens → Generate new token** :
   dépôt **Boite-Outils-GEFEC** uniquement, permission **Actions : Read and write**.
2. Supabase → **Edge Functions → Secrets** → ajouter `GH_DISPATCH_TOKEN` = ce jeton.

---

## 11. Site directeurs « Ventes privées & Soldes » (vp-soldes-but)

1. SQL Editor → coller [`add-vp-soldes-directeurs.sql`](./add-vp-soldes-directeurs.sql) → **Run**
   (rôle `vps_director`, tables `vps_regroupements` / `vps_listings`, bucket
   `vps-regroupements`, fiche `medias-vp`).
2. Edge Functions → déployer [`functions/vps-signup/index.ts`](./functions/vps-signup/index.ts)
   sous le nom `vps-signup`, **sans vérification JWT** :
   `supabase functions deploy vps-signup --no-verify-jwt --project-ref <ref>`.
3. Cloudflare → **Workers & Pages → Create → Pages → Connect to Git** → dépôt
   **Boite-Outils-GEFEC** :
   - Project name : `vp-soldes-but` (→ `vp-soldes-but.pages.dev`)
   - Production branch : `VP-SOLDES-DIRECTEUR`
   - Framework preset : *None* · Build command : *(vide)* · Build output directory : `directeurs`
4. Médias : l'administrateur publie séparément les médias **VENTES PRIVÉES**
   (`medias-vp`) et **SOLDES** (`medias-soldes`), depuis ⚙️ Documents de la
   Boîte à Outils ou depuis le site directeurs (connexion `admin`).

---

## Ce que vous me transmettez ensuite
- **Project URL**
- **anon public key**

Avec ça, je câble dans l'outil : l'écran de connexion, le chargement/sauvegarde
automatique de la valorisation par magasin, et l'onglet **Réglages admin**
(création des 16 magasins + 2 directeurs, vue sur toutes les valorisations).

> La clé `service_role` (Project Settings → API) ne doit **jamais** être copiée dans
> le site : elle ne sert qu'à la fonction Edge. Ne me la transmettez pas.

## 12. Gestion dynamique des magasins (console admin)

Avant de publier la branche, exécuter `supabase/admin-gestion-magasins.sql` dans SQL Editor et redéployer la fonction Edge `admin-create-user` (étape 4). Les nouveaux boutons appellent des actions dédiées : une ancienne version de la fonction ne les exécutera pas.

- **Valorisations des magasins** : recherche, filtres (dont sans compte et fichier/métadonnées incomplets), actualisation, suppression du PDF et de ses métadonnées après confirmation. Le compte reste actif ; un nouveau dépôt est nécessaire pour les campagnes.
- **Comptes utilisateurs** : recherche par nom/code, filtres par rôle, suppression après saisie de l’identifiant. Les comptes admin sont protégés côté serveur. Les valorisations et fiches magasins sont conservées ; les magasins sans compte sortent des alertes du tableau de bord mais restent consultables. Les historiques et abonnements mail existants ne sont pas supprimés.
- Si Auth refuse la suppression car un utilisateur détient encore un objet Storage, supprimer la valorisation concernée séparément si elle est obsolète, puis réessayer ; les autres objets nécessitent une intervention d’administration. Les erreurs ne masquent pas le profil et restent visibles.
- La suppression Storage et celle des métadonnées ne sont pas une transaction unique : en cas d’échec partiel, la ligne apparaît « À nettoyer » et permet de réessayer. Éviter les dépôts simultanés pendant une suppression.

## 13. Rappels de fin d’offre (point 6)

Exécuter `supabase/add-rappels-fin-offres.sql` puis redéployer `campagne-mail` et `cron-mails-campagnes` (conserver la configuration JWT existante). Publier le workflow associé. Le consentement `rappel_fin` est désactivé par défaut et indépendant des points 4/5 ; les adresses restent communes.

À 8 h (Paris), le robot croise les plans PEM/TV encore en ligne avec la dernière valorisation et ajoute l’historique des affiches préparées/envoyées dont la date de fin est aujourd'hui. Le journal `campagne_envois` déduplique chaque rappel par magasin et date. Le passage de 18 h rattrape un échec éventuel. Le navigateur ne peut pas vérifier l’impression papier : préparer un PDF crée une entrée historique. Les anciennes impressions détaillées antérieures à la migration ne sont pas reconstructibles si leur plan n’est plus publié.
