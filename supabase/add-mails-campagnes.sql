-- ============================================================
--  PLANS PROMO PAR MAIL — abonnements des magasins (site Campagnes)
--  ------------------------------------------------------------
--  · campagne_abonnements : choix du magasin (jusqu'à 3 adresses, plans
--                           reçus avec leur format A4/A5, notification
--                           de mise en ligne)
--  · campagne_publications: plans dont l'admin a VALIDÉ l'annonce
--                           (bouton « Prévenir les magasins »)
--  · campagne_envois      : journal — un même envoi ne part jamais deux fois
--  À exécuter UNE FOIS dans Supabase : SQL Editor -> coller -> Run.
-- ============================================================

-- ---------- 1. Abonnements ----------
create table if not exists public.campagne_abonnements (
  store_id          text primary key references public.stores(id) on delete cascade,
  actif             boolean not null default false,          -- plans par mail : oui / non
  emails            text[]  not null default '{}',
  plans             jsonb   not null default '{}'::jsonb,    -- { "pem":"a4", "tv":"a5", "star":"a4", "cetelem":"a4", "premier":"a5" }
  notif_publication boolean not null default false,          -- prévenu quand l'admin annonce un plan
  created_at        timestamptz default now(),
  updated_at        timestamptz default now(),
  updated_by        uuid references auth.users(id) on delete set null,
  constraint campagne_abonnements_emails_chk check (cardinality(emails) <= 3)
);

alter table public.campagne_abonnements enable row level security;

drop policy if exists "camp_abo_select" on public.campagne_abonnements;
create policy "camp_abo_select" on public.campagne_abonnements
  for select using (store_id = public.app_store() or public.app_role() = 'admin');
drop policy if exists "camp_abo_insert" on public.campagne_abonnements;
create policy "camp_abo_insert" on public.campagne_abonnements
  for insert with check (store_id = public.app_store() or public.app_role() = 'admin');
drop policy if exists "camp_abo_update" on public.campagne_abonnements;
create policy "camp_abo_update" on public.campagne_abonnements
  for update using (store_id = public.app_store() or public.app_role() = 'admin')
            with check (store_id = public.app_store() or public.app_role() = 'admin');
drop policy if exists "camp_abo_delete" on public.campagne_abonnements;
create policy "camp_abo_delete" on public.campagne_abonnements
  for delete using (store_id = public.app_store() or public.app_role() = 'admin');

-- ---------- 2. Publications annoncées par l'admin ----------
create table if not exists public.campagne_publications (
  doc_id        text not null,                 -- shared_docs.id (plan-promo-star, …)
  published_at  timestamptz not null,          -- shared_docs.updated_at de la version annoncée
  valide_at     timestamptz default now(),
  valide_par    uuid references auth.users(id) on delete set null,
  notifies      int default 0,                 -- magasins prévenus par mail
  primary key (doc_id, published_at)
);

alter table public.campagne_publications enable row level security;

drop policy if exists "camp_pub_admin_all" on public.campagne_publications;
create policy "camp_pub_admin_all" on public.campagne_publications
  for all using (public.app_role() = 'admin') with check (public.app_role() = 'admin');

-- ---------- 3. Journal des envois ----------
create table if not exists public.campagne_envois (
  id        bigserial primary key,
  store_id  text not null references public.stores(id) on delete cascade,
  type      text not null,        -- 'offres' (PEM/TV) | 'plan' (Star, CETELEM, 1er Prix) | 'rappel' | 'notif' | 'confirmation'
  plan      text not null default '',
  ref       text not null default '',   -- date de début des offres, ou version publiée
  emails    text[] default '{}',
  details   jsonb default '{}'::jsonb,
  sent_at   timestamptz default now(),
  unique (store_id, type, plan, ref)
);
create index if not exists campagne_envois_store_idx on public.campagne_envois (store_id, sent_at desc);

alter table public.campagne_envois enable row level security;

drop policy if exists "camp_envois_admin_all" on public.campagne_envois;
create policy "camp_envois_admin_all" on public.campagne_envois
  for all using (public.app_role() = 'admin') with check (public.app_role() = 'admin');
drop policy if exists "camp_envois_store_select" on public.campagne_envois;
create policy "camp_envois_store_select" on public.campagne_envois
  for select using (store_id = public.app_store());

-- ---------- 4. Déclencheur de 18 h (heure de Paris) ----------
-- pg_cron appelle la fonction Edge « cron-mails-campagnes » à 16 h et 17 h UTC
-- (heure d'été / d'hiver) ; seule celle qui tombe à 18 h à Paris lance le robot.
-- (cron_tokens et new_cron_token() existent déjà sur le projet.)
select cron.unschedule(jobname) from cron.job where jobname in ('mails-campagnes-16h-utc', 'mails-campagnes-17h-utc');
select cron.schedule(j.name, j.spec, $job$
  select net.http_post(
    url := 'https://wtqqjsfctyzgawfgjfvf.supabase.co/functions/v1/cron-mails-campagnes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token', public.new_cron_token()),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$job$)
from (values ('mails-campagnes-16h-utc', '0 16 * * *'), ('mails-campagnes-17h-utc', '0 17 * * *')) as j(name, spec);
