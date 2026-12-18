-- ════════════════════════════════════════════════════════════════
--  Outil Literie (site Campagnes) : masques gérés par l'administrateur
--  Bucket privé « literie » :
--    sources/<fichier>.zip      zip de masques déposés par l'admin
--    build/bibliotheque.pdf     bibliothèque recomposable (générée)
--    build/catalogue.json       catalogue des matelas / sommiers / ensembles
--    build/manifest.json        liste des zip + analyse de chacun
--  Lecture : tout compte connecté ayant un profil. Écriture : admin.
-- ════════════════════════════════════════════════════════════════
insert into storage.buckets (id, name, public)
values ('literie', 'literie', false)
on conflict (id) do nothing;

drop policy if exists "literie_read" on storage.objects;
create policy "literie_read" on storage.objects for select
  using (bucket_id = 'literie' and public.app_role() is not null);

drop policy if exists "literie_admin_insert" on storage.objects;
create policy "literie_admin_insert" on storage.objects for insert
  with check (bucket_id = 'literie' and public.app_role() = 'admin');

drop policy if exists "literie_admin_update" on storage.objects;
create policy "literie_admin_update" on storage.objects for update
  using (bucket_id = 'literie' and public.app_role() = 'admin');

drop policy if exists "literie_admin_delete" on storage.objects;
create policy "literie_admin_delete" on storage.objects for delete
  using (bucket_id = 'literie' and public.app_role() = 'admin');
