/* Configuration du site directeurs « Campagnes » — clé PUBLIQUE (publishable),
   sans danger. Ne jamais mettre ici la clé service_role / secret.
   Le site est servi DANS la Boîte à Outils (dossier campagnes/) : il utilise
   le générateur d'affiches ../etiquette.html?export=1 du même site. */
window.CAMP_CONFIG = {
  SUPABASE_URL: 'https://wtqqjsfctyzgawfgjfvf.supabase.co',
  SUPABASE_KEY: 'sb_publishable_Bp4QZnB86mStgMxhwGosMw_ZDlfxxLU',
  DOMAINE_DIRECTEURS: 'vps.gefec.local',   // comptes directeurs (site Ventes privées & Soldes)
  DOMAINE_MAGASINS: 'gefec.local',         // comptes de la Boîte à Outils (magasin, admin)
  VALO_MAX_JOURS: 20,                      // au-delà : aucune campagne accessible
  GENERATEUR_URL: '../etiquette.html?export=1',
};
