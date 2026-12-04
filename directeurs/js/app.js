/* ════════════════════════════════════════════════════════════════
   SITE DIRECTEURS — connexion, création de compte, navigation.
   Comptes : <identifiant>@vps.gefec.local, rôle « vps_director »
   (fonction Edge « vps-signup »). L'administrateur de la Boîte à Outils
   se connecte aussi (admin@gefec.local) et peut publier les médias.
   Navigation par ancre : #vp, #soldes (le bouton Retour du navigateur marche).
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const cfg = window.VPS_CONFIG;
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vps-directeurs-auth' },
  });

  const CAMPAGNES = {
    vp:     { id: 'vp',     nom: 'Ventes privées', docId: 'medias-vp',     visuel: 'assets/ventes-privees.png' },
    soldes: { id: 'soldes', nom: 'Soldes',         docId: 'medias-soldes', visuel: 'assets/soldes.png' },
  };
  const actives = (cfg.CAMPAGNES || ['vp']).filter(id => CAMPAGNES[id]);
  const ROLES_OK = { vps_director: 'Directeur', admin: 'Administrateur' };

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  let toastTimer = null;
  function toast(msg, bad) {
    const t = $('toast');
    t.textContent = msg; t.classList.toggle('is-bad', !!bad); t.classList.remove('hide');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hide'), 4200);
  }

  window.VPS = { sb, cfg, CAMPAGNES, actives, user: null, toast };

  // même normalisation que la fonction « vps-signup » : « BUT Reims » -> but-reims
  const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  /* ── Écrans ───────────────────────────────────────────────── */
  const ECRANS = ['ecranChargement', 'ecranAuth', 'ecranChoix', 'ecranOutil'];
  function montrer(id) { ECRANS.forEach(e => $(e).classList.toggle('hide', e !== id)); window.scrollTo(0, 0); }

  function themer(campId) {
    if (campId) document.body.dataset.campagne = campId; else delete document.body.dataset.campagne;
    const nomSite = actives.map(id => CAMPAGNES[id].nom).join(' & ');
    $('navTitre').textContent = campId ? CAMPAGNES[campId].nom : nomSite;
    $('navSous').textContent = 'Espace directeurs BUT';
    document.title = 'BUT — ' + (campId ? CAMPAGNES[campId].nom : nomSite) + ' · Directeurs';
  }

  // site mono-opération : thème fixe dès la connexion
  const themeDefaut = () => themer(actives.length === 1 ? actives[0] : null);

  /* ── Authentification ─────────────────────────────────────── */
  function preparerAuth() {
    $('authVisuels').classList.toggle('is-single', actives.length === 1);
    $('authVisuels').innerHTML = actives.map(id => '<img class="auth_visual" src="' + CAMPAGNES[id].visuel + '" alt="' + esc(CAMPAGNES[id].nom) + '">').join('');
    $('authTitre').textContent = 'Espace directeurs';
    $('authSousTitre').textContent = 'Listing ' + actives.map(id => CAMPAGNES[id].nom).join(' et ') + ' : connectez-vous, ou créez votre compte en 30 secondes.';
    document.querySelectorAll('[data-auth-tab]').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('[data-auth-tab]').forEach(x => x.classList.toggle('is-active', x === b));
      $('formLogin').classList.toggle('hide', b.dataset.authTab !== 'login');
      $('formSignup').classList.toggle('hide', b.dataset.authTab !== 'signup');
    }));
    $('formLogin').addEventListener('submit', onLogin);
    $('formSignup').addEventListener('submit', onSignup);
  }
  function erreur(id, msg) { const e = $(id); e.textContent = msg; e.classList.toggle('hide', !msg); }

  async function onLogin(ev) {
    ev.preventDefault();
    erreur('loginErr', '');
    const btn = $('loginBtn'); btn.disabled = true; btn.textContent = 'Connexion…';
    const raw = ($('loginId').value || '').trim().toLowerCase();
    const password = $('loginPass').value || '';
    try {
      let res;
      if (raw.includes('@')) res = await sb.auth.signInWithPassword({ email: raw, password });
      else {
        // compte directeur d'abord, puis compte administrateur de la Boîte à Outils
        res = await sb.auth.signInWithPassword({ email: slug(raw) + '@' + cfg.DOMAINE_DIRECTEURS, password });
        if (res.error) res = await sb.auth.signInWithPassword({ email: slug(raw) + '@' + cfg.DOMAINE_ADMIN, password });
      }
      if (res.error) throw res.error;
      await apresConnexion();
    } catch (e) {
      erreur('loginErr', 'Identifiant ou mot de passe incorrect.');
    } finally {
      btn.disabled = false; btn.textContent = 'Se connecter';
    }
  }

  async function onSignup(ev) {
    ev.preventDefault();
    erreur('signupErr', '');
    const login = ($('signupId').value || '').trim();
    const password = $('signupPass').value || '';
    if (slug(login).length < 2) return erreur('signupErr', 'Indiquez un identifiant (2 caractères minimum).');
    if (password.length < 8) return erreur('signupErr', 'Le mot de passe doit faire au moins 8 caractères.');
    if (password !== $('signupPass2').value) return erreur('signupErr', 'Les deux mots de passe ne correspondent pas.');
    const btn = $('signupBtn'); btn.disabled = true; btn.textContent = 'Création…';
    try {
      const r = await fetch(cfg.SUPABASE_URL + '/functions/v1/vps-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_KEY, Authorization: 'Bearer ' + cfg.SUPABASE_KEY },
        body: JSON.stringify({ login, password }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || !out.ok) throw new Error(out.error || 'Création impossible (HTTP ' + r.status + ').');
      btn.textContent = 'Connexion…';
      const { error } = await sb.auth.signInWithPassword({ email: out.login + '@' + cfg.DOMAINE_DIRECTEURS, password });
      if (error) throw new Error('Compte créé — connectez-vous avec votre identifiant.');
      toast('Compte créé ✓');
      await apresConnexion();
    } catch (e) {
      erreur('signupErr', e.message || String(e));
    } finally {
      btn.disabled = false; btn.textContent = 'Créer mon compte';
    }
  }

  async function apresConnexion() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) { afficherAuth(); return; }
    let prof = null;
    try {
      const { data } = await sb.from('profiles').select('role, display_name, username').eq('user_id', user.id).single();
      prof = data;
    } catch (e) {}
    if (!prof || !ROLES_OK[prof.role]) {
      await sb.auth.signOut();
      afficherAuth();
      erreur('loginErr', prof
        ? "Ce compte est un compte de la Boîte à Outils : créez votre compte directeur (onglet « Créer un compte »)."
        : "Compte sans profil — contactez l'administrateur.");
      return;
    }
    window.VPS.user = { id: user.id, role: prof.role, nom: prof.display_name || prof.username || user.email };
    $('navUser').classList.remove('hide');
    $('navNom').textContent = window.VPS.user.nom;
    $('navRole').textContent = ROLES_OK[prof.role];
    router();
  }

  function afficherAuth() {
    window.VPS.user = null;
    $('navUser').classList.add('hide');
    themeDefaut();
    montrer('ecranAuth');
  }

  /* ── Choix de l'opération ─────────────────────────────────── */
  async function afficherChoix() {
    themer(null);
    $('btnRetourChoix').classList.add('hide');
    const grille = $('choixGrille');
    grille.innerHTML = actives.map(id =>
      '<button class="choix_card is-' + id + '" data-choix="' + id + '" type="button">' +
        '<img class="choix_visual" src="' + CAMPAGNES[id].visuel + '" alt="">' +
        '<div class="choix_body"><div class="choix_name">' + esc(CAMPAGNES[id].nom) + '</div>' +
        '<div class="choix_status" id="statut-' + id + '"><span class="busy_spinner"></span>Médias…</div></div>' +
      '</button>').join('');
    montrer('ecranChoix');
    // l'utilisateur sait tout de suite si l'administrateur a publié les médias
    for (const id of actives) {
      Outil.statutMedias(id).then(s => {
        const el = $('statut-' + id); if (!el) return;
        el.innerHTML = s.publie
          ? '✅ <span>Médias publiés par l\'administrateur le ' + esc(new Date(s.date).toLocaleDateString('fr-FR')) + (s.nom ? ' · ' + esc(s.nom) : '') + '</span>'
          : '⏳ <span>Médias pas encore publiés par l\'administrateur</span>';
      });
    }
  }

  /* ── Routage ──────────────────────────────────────────────── */
  function router() {
    if (!window.VPS.user) { afficherAuth(); return; }
    const h = location.hash.replace('#', '');
    const camp = actives.includes(h) ? h : actives.length === 1 ? actives[0] : null;
    if (!camp) { afficherChoix(); return; }
    themer(camp);
    $('btnRetourChoix').classList.toggle('hide', actives.length < 2);
    montrer('ecranOutil');
    Outil.ouvrir(camp);
  }

  /* ── Démarrage ────────────────────────────────────────────── */
  preparerAuth();
  themeDefaut();
  $('choixGrille').addEventListener('click', e => {
    const c = e.target.closest('[data-choix]');
    if (c) location.hash = c.dataset.choix;
  });
  $('btnRetourChoix').addEventListener('click', () => { location.hash = ''; });
  $('btnDeconnexion').addEventListener('click', async () => {
    try { await sb.auth.signOut(); } catch (e) {}
    location.hash = '';
    afficherAuth();
  });
  window.addEventListener('hashchange', () => { if (window.VPS.user) router(); });

  sb.auth.getSession().then(({ data }) => {
    if (data && data.session) apresConnexion(); else afficherAuth();
  }).catch(afficherAuth);
})();
