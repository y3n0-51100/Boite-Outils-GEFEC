-- Point 6 : consentement opt-in et historique des affiches préparées/envoyées.
alter table public.campagne_abonnements add column if not exists rappel_fin boolean not null default false;
create table if not exists public.campagne_offres_a_retirer (
  store_id text not null references public.stores(id) on delete cascade,
  plan text not null check (plan in ('pem','tv')),
  ean text not null check (ean ~ '^[0-9]{8,14}$'),
  date_from date not null, date_to date not null check (date_to >= date_from),
  libelle text not null default '' check (length(libelle) <= 250),
  prix numeric(12,2),
  source text not null check (source in ('prepare','mail')),
  primary key (store_id,plan,ean,date_from,date_to)
);
create index if not exists offres_a_retirer_date_idx on public.campagne_offres_a_retirer(date_to,store_id);
alter table public.campagne_offres_a_retirer enable row level security;
revoke all on public.campagne_offres_a_retirer from anon;
grant select,insert,update on public.campagne_offres_a_retirer to authenticated;
grant select,insert,update,delete on public.campagne_offres_a_retirer to service_role;
drop policy if exists "offres_retirer_read" on public.campagne_offres_a_retirer;
create policy "offres_retirer_read" on public.campagne_offres_a_retirer for select to authenticated
using (store_id = (select public.app_store()) or (select public.app_role()) = 'admin');
drop policy if exists "offres_retirer_insert" on public.campagne_offres_a_retirer;
create policy "offres_retirer_insert" on public.campagne_offres_a_retirer for insert to authenticated
with check (store_id = (select public.app_store()) or (select public.app_role()) = 'admin');
drop policy if exists "offres_retirer_update" on public.campagne_offres_a_retirer;
create policy "offres_retirer_update" on public.campagne_offres_a_retirer for update to authenticated
using (store_id = (select public.app_store()) or (select public.app_role()) = 'admin')
with check (store_id = (select public.app_store()) or (select public.app_role()) = 'admin');

-- Passage du matin à 8 h Paris (hiver / été) ; le workflow de secours est
-- également planifié dans GitHub. Garder les tâches de 18 h existantes.
select cron.unschedule(jobname) from cron.job where jobname in ('rappels-fin-offres-6h-utc','rappels-fin-offres-7h-utc');
select cron.schedule(j.name,j.spec,$job$
 select net.http_post(
 url := 'https://wtqqjsfctyzgawfgjfvf.supabase.co/functions/v1/cron-mails-campagnes',
 headers := jsonb_build_object('Content-Type','application/json','x-cron-token',public.new_cron_token()),
 body := '{}'::jsonb,timeout_milliseconds := 20000);
$job$)
from (values ('rappels-fin-offres-6h-utc','0 6 * * *'),('rappels-fin-offres-7h-utc','0 7 * * *')) as j(name,spec);
