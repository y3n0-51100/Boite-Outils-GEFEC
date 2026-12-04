-- ============================================================
--  SITE DIRECTEURS « VENTES PRIVÉES & SOLDES » (vp-soldes-but)
--  ------------------------------------------------------------
--  · nouveau rôle « vps_director » : compte simple (identifiant +
--    mot de passe), créé par le directeur lui-même via la fonction
--    Edge « vps-signup ». Ce compte n'ouvre QUE le site directeurs.
--  · médias de la centrale séparés : shared_docs id 'medias-vp'
--    (Ventes privées) et 'medias-soldes' (Soldes), bucket 'shared'.
--  · sauvegarde : derniers regroupements déposés (bucket privé
--    'vps-regroupements') + historique des listings générés.
--
--  À exécuter UNE FOIS dans Supabase : SQL Editor -> coller -> Run.
--  Idempotent. (Nécessite schema.sql et update-plan-promo.sql.)
-- ============================================================

-- ---------- 1. Nouveau rôle ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','director','store','vps_director'));

-- ---------- 2. Derniers regroupements déposés ----------
-- Une ligne par directeur, par opération (vp / soldes) et par place
-- (verrou / vieux). Le PDF lui-même est dans le bucket 'vps-regroupements'
-- sous <user_id>/<campagne>/<slot>.pdf
create table if not exists public.vps_regroupements (
  user_id       uuid not null references auth.users(id) on delete cascade,
  campagne      text not null check (campagne in ('vp','soldes')),
  slot          text not null check (slot in ('verrou','vieux')),
  file_path     text not null,
  file_name     text,
  magasin       text,
  regroupement  text,
  date_solde    text,
  nb_produits   int,
  updated_at    timestamptz not null default now(),
  primary key (user_id, campagne, slot)
);
alter table public.vps_regroupements enable row level security;

drop policy if exists "vps_rg_read" on public.vps_regroupements;
create policy "vps_rg_read" on public.vps_regroupements
  for select using (user_id = auth.uid() or public.app_role() = 'admin');
drop policy if exists "vps_rg_insert" on public.vps_regroupements;
create policy "vps_rg_insert" on public.vps_regroupements
  for insert with check (user_id = auth.uid());
drop policy if exists "vps_rg_update" on public.vps_regroupements;
create policy "vps_rg_update" on public.vps_regroupements
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "vps_rg_delete" on public.vps_regroupements;
create policy "vps_rg_delete" on public.vps_regroupements
  for delete using (user_id = auth.uid());

-- ---------- 3. Historique des listings générés ----------
-- Les lignes du listing sont gardées (jsonb) : le directeur peut
-- re-télécharger un ancien listing en Excel ou PDF sans rien redéposer.
create table if not exists public.vps_listings (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  campagne        text not null check (campagne in ('vp','soldes')),
  signature       text,                 -- médias + regroupements utilisés (évite les doublons)
  magasin         text,
  nb_a_integrer   int not null default 0,
  stats           jsonb,
  medias          jsonb,                -- [{ titre, media, name }]
  regroupements   jsonb,                -- [{ label, regroupement, dateSolde, fileName }]
  lignes          jsonb,                -- produits à intégrer
  created_at      timestamptz not null default now()
);
create index if not exists vps_listings_user_idx on public.vps_listings (user_id, campagne, created_at desc);
alter table public.vps_listings enable row level security;

drop policy if exists "vps_ls_read" on public.vps_listings;
create policy "vps_ls_read" on public.vps_listings
  for select using (user_id = auth.uid() or public.app_role() = 'admin');
drop policy if exists "vps_ls_insert" on public.vps_listings;
create policy "vps_ls_insert" on public.vps_listings
  for insert with check (user_id = auth.uid());
drop policy if exists "vps_ls_delete" on public.vps_listings;
create policy "vps_ls_delete" on public.vps_listings
  for delete using (user_id = auth.uid());

-- ---------- 4. Bucket privé des regroupements ----------
insert into storage.buckets (id, name, public)
values ('vps-regroupements', 'vps-regroupements', false)
on conflict (id) do nothing;

-- chemin = '<user_id>/...' : chacun ne touche que son dossier
drop policy if exists "vps_files_read" on storage.objects;
create policy "vps_files_read" on storage.objects
  for select using (
    bucket_id = 'vps-regroupements' and (
      (storage.foldername(name))[1] = auth.uid()::text or public.app_role() = 'admin'
    )
  );
drop policy if exists "vps_files_insert" on storage.objects;
create policy "vps_files_insert" on storage.objects
  for insert with check (
    bucket_id = 'vps-regroupements' and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "vps_files_update" on storage.objects;
create policy "vps_files_update" on storage.objects
  for update using (
    bucket_id = 'vps-regroupements' and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "vps_files_delete" on storage.objects;
create policy "vps_files_delete" on storage.objects
  for delete using (
    bucket_id = 'vps-regroupements' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------- 5. Médias Ventes privées ----------
-- Fiche vide créée d'avance (« non publié ») : l'administrateur la remplit
-- depuis la Boîte à Outils (⚙️ Documents) ou depuis le site directeurs.
insert into public.shared_docs (id, file_path, file_name)
values ('medias-vp', '', '')
on conflict (id) do nothing;

-- ---------- 6. Prix Vente Privée (affiches sur masque Vente Privée) ----------
-- Les remises VP ne s'intègrent pas dans NOSICA : le directeur saisit ses
-- prix dans Promo Perso (mode Vente Privée, étape 4 du site) ; un prix par
-- directeur et par EAN, rechargé à chaque ouverture.
create table if not exists public.vps_prix (
  user_id     uuid not null references auth.users(id) on delete cascade,
  ean         text not null,
  prix        numeric(10,2),
  ancien_prix numeric(10,2),
  updated_at  timestamptz not null default now(),
  primary key (user_id, ean)
);
alter table public.vps_prix enable row level security;
drop policy if exists "vps_prix_read" on public.vps_prix;
create policy "vps_prix_read" on public.vps_prix
  for select using (user_id = auth.uid() or public.app_role() = 'admin');
drop policy if exists "vps_prix_insert" on public.vps_prix;
create policy "vps_prix_insert" on public.vps_prix
  for insert with check (user_id = auth.uid());
drop policy if exists "vps_prix_update" on public.vps_prix;
create policy "vps_prix_update" on public.vps_prix
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "vps_prix_delete" on public.vps_prix;
create policy "vps_prix_delete" on public.vps_prix
  for delete using (user_id = auth.uid());
