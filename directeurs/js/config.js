/* Configuration du site directeurs — clé PUBLIQUE (publishable), sans danger.
   Ne jamais mettre ici la clé service_role / secret.
   CAMPAGNES : opérations servies par ce site.
     ['vp']            → branche VP-DIRECTEUR (Ventes privées seules)
     ['soldes']        → branche SOLDES-DIRECTEUR (Soldes seules)
     ['vp', 'soldes']  → site vp-soldes-but : écran de choix entre les deux */
window.VPS_CONFIG = {
  SUPABASE_URL: 'https://wtqqjsfctyzgawfgjfvf.supabase.co',
  SUPABASE_KEY: 'sb_publishable_Bp4QZnB86mStgMxhwGosMw_ZDlfxxLU',
  DOMAINE_DIRECTEURS: 'vps.gefec.local',   // identifiant -> identifiant@vps.gefec.local
  DOMAINE_ADMIN: 'gefec.local',            // le compte admin de la Boîte à Outils
  CAMPAGNES: ['vp', 'soldes'],
  // Promo Perso de la Boîte à Outils en mode Vente Privée (prix + affiches
  // sur le masque Vente Privée) : cadre intégré à l'étape 4 des Ventes privées
  ETIQUETTE_URL: 'https://outil-promo.pages.dev/etiquette?plan=perso&op=vp',
  INTEGRATION_EAN_URL: 'https://github.com/y3n0-51100/Boite-Outils-GEFEC/raw/main/IntegrationEAN.exe',
};
