-- ============================================================
--  Site directeurs « Campagnes » (dossier campagnes/)
--  À exécuter une fois : SQL Editor → coller → Run (idempotent).
--
--  · campagne_link_store() : rattache un compte directeur VP/Soldes
--    (vps-<identifiant>) au magasin <identifiant> (créé s'il n'existe
--    pas) : sa valorisation est alors celle du magasin, partagée avec le
--    compte magasin de la Boîte à Outils du même identifiant.
--  · operations : lecture pour tout utilisateur connecté (masque par période).
--  · campagne_impressions : dernière impression de chaque campagne, pour
--    signaler au directeur qu'un plan plus récent a été publié depuis.
--  · coupe la tournée automatique (pg_cron) : plus aucun envoi de mail.
--    Les tables d'historique (auto_sent, auto_runs…) sont conservées.
-- ============================================================

create or replace function public.campagne_link_store() returns text
  language plpgsql security definer set search_path = public as $$
declare
  v_role  text;
  v_store text;
  v_user  text;
  v_disp  text;
begin
  select role, store_id, username, display_name into v_role, v_store, v_user, v_disp
    from public.profiles where user_id = auth.uid();
  if v_role is null then return null; end if;
  if v_store is not null then return v_store; end if;
  if v_role <> 'vps_director' then return null; end if;
  v_store := regexp_replace(v_user, '^vps-', '');
  if coalesce(v_store, '') = '' then return null; end if;
  insert into public.stores (id, name) values (v_store, coalesce(nullif(v_disp, ''), v_store))
    on conflict (id) do nothing;
  update public.profiles set store_id = v_store where user_id = auth.uid();
  return v_store;
end $$;
revoke all on function public.campagne_link_store() from public;
grant execute on function public.campagne_link_store() to authenticated;

drop policy if exists "operations_read" on public.operations;
create policy "operations_read" on public.operations
  for select using (auth.role() = 'authenticated');

create table if not exists public.campagne_impressions (
  store_id      text not null references public.stores(id) on delete cascade,
  campagne      text not null check (campagne in ('tv','pem','star','cetelem','premier')),
  printed_at    timestamptz not null default now(),
  published_at  timestamptz,
  printed_by    uuid references auth.users(id) on delete set null,
  details       jsonb,
  primary key (store_id, campagne)
);
alter table public.campagne_impressions enable row level security;
drop policy if exists "camp_imp_read" on public.campagne_impressions;
create policy "camp_imp_read" on public.campagne_impressions
  for select using (store_id = public.app_store() or public.app_role() = 'admin');
drop policy if exists "camp_imp_insert" on public.campagne_impressions;
create policy "camp_imp_insert" on public.campagne_impressions
  for insert with check (store_id = public.app_store());
drop policy if exists "camp_imp_update" on public.campagne_impressions;
create policy "camp_imp_update" on public.campagne_impressions
  for update using (store_id = public.app_store()) with check (store_id = public.app_store());

-- plus de tournée automatique (mails de 6 h)
do $$
declare j record;
begin
  for j in select jobname from cron.job where jobname like 'tournee-affiches%' loop
    perform cron.unschedule(j.jobname);
  end loop;
exception when undefined_table or invalid_schema_name then null;
end $$;
