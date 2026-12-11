-- ============================================================
--  Administrateur = directeur d'un magasin (Conflans)
--  Le profil admin porte le code de son magasin : sa valorisation est
--  celle du magasin (bucket « valorisations », <code>/valorisation.pdf),
--  déposée avec les droits existants (app_store()), et sert à la fois ses
--  outils et la tournée de 6 h de ce magasin.
--  Appliqué le 11/12/2026 (magasin « conflansmag »).
-- ============================================================
update public.profiles
   set store_id = 'conflansmag'
 where role = 'admin' and display_name = 'Administrateur' and store_id is null;
