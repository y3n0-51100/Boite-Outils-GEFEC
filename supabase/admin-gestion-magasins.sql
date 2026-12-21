-- Préserve la valorisation lorsque son dernier déposant est supprimé.
-- Migration idempotente pour le schéma historique GEFEC.
begin;
alter table public.valorisations drop constraint if exists valorisations_updated_by_fkey;
alter table public.valorisations add constraint valorisations_updated_by_fkey
  foreign key (updated_by) references auth.users(id) on delete set null;
commit;
