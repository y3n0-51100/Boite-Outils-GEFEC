/* ════════════════════════════════════════════════════════════════
   SITE DIRECTEURS « CAMPAGNES » — impression à la demande des affiches
   PEM, TV, Produits Star, CETELEM et 1er Prix, selon la valorisation du
   magasin. Remplace les envois de mails automatiques.

   Parcours :
     1. connexion (compte directeur VP/Soldes ou compte magasin) ;
     2. valorisation du magasin : date + nombre de références ; au-delà de
        VALO_MAX_JOURS jours, aucune campagne n'est accessible tant qu'elle
        n'est pas remplacée ;
     3. choix de la campagne : chaque case affiche la DATE DE PUBLICATION du
        plan par l'administrateur, et signale un plan publié depuis la
        dernière impression du magasin ;
     4. format A4 / A5 (mémorisé par campagne), période pour PEM / TV
        (plan complet, à venir, ou du … au …), Star / CETELEM / 1er Prix :
        toute la campagne ;
     5. génération du PDF dans un cadre caché ../etiquette.html?export=1
        (gefecBuildCampagne / gefecBuildCetelem), puis ouverture / téléchargement.

   Données (Supabase) :
     · shared_docs + bucket 'shared'          fichiers publiés par l'admin
     · valorisations + bucket 'valorisations' <magasin>/valorisation.pdf
     · operations, shared/masks/manifest.json masques par période (TV / PEM)
     · campagne_impressions                   dernière impression par campagne
     · rpc campagne_link_store()              compte directeur -> magasin
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const cfg = window.CAMP_CONFIG;
  /* Session PARTAGÉE avec la Boîte à Outils (même site, même clé de
     stockage que app-auth.js) : connecté sur l'outil, on arrive ici sans
     ressaisir identifiant et mot de passe — et inversement. Une ancienne
     session propre au site Campagnes est reprise une fois. */
  const SESSION_KEY = 'sb-' + new URL(cfg.SUPABASE_URL).hostname.split('.')[0] + '-auth-token';
  try {
    const old = localStorage.getItem('gefec-campagnes-auth');
    if (old && !localStorage.getItem(SESSION_KEY)) localStorage.setItem(SESSION_KEY, old);
    if (old) localStorage.removeItem('gefec-campagnes-auth');
  } catch (e) {}
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: SESSION_KEY },
  });
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = '../vendor/pdf.worker.min.js';
  window.campSb = sb;   // outil Literie : catalogue publié par l'admin (bucket « literie »)

  const CAMPAGNES = [
    { id: 'pem',     nom: 'PEM',           long: 'Plan promo Petit électroménager', docId: 'plan-promo-pem',    icon: '🔌', periode: true },
    { id: 'tv',      nom: 'TV',            long: 'Plan promo Téléviseurs',          docId: 'plan-promo-tv',     icon: '📺', periode: true },
    { id: 'star',    nom: 'Produits Star', long: 'Produits Star',                   docId: 'plan-promo-star',   icon: '🌟' },
    { id: 'cetelem', nom: 'CETELEM',       long: 'Affiches financement CETELEM',    docId: 'affiches-cetelem',  icon: '💳' },
    { id: 'premier', nom: '1er Prix',      long: 'Affiches 1er Prix',               docId: 'plan-premier-prix', icon: '🥇' },
  ];
  const CAMP = Object.fromEntries(CAMPAGNES.map(c => [c.id, c]));

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const dFr = d => new Date(d).toLocaleDateString('fr-FR');
  const dhFr = d => { const x = new Date(d); return x.toLocaleDateString('fr-FR') + ' à ' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
  const isoLocal = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const isoFr = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';

  let toastTimer = null;
  window.campToast = (msg, bad) => toast(msg, bad);
  function toast(msg, bad) {
    const t = $('toast');
    t.textContent = msg; t.classList.toggle('is-bad', !!bad); t.classList.remove('hide');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hide'), 4200);
  }

  const S = { user: null, valo: null, metas: {}, imps: {}, gen: null, result: null };

  /* ── Écrans ───────────────────────────────────────────────── */
  const ECRANS = ['ecranChargement', 'ecranAuth', 'ecranBoard', 'ecranCamp', 'ecranLiterie'];
  function montrer(id) { ECRANS.forEach(e => $(e).classList.toggle('hide', e !== id)); window.scrollTo(0, 0); }
  function erreur(id, msg) { const e = $(id); e.textContent = msg; e.classList.toggle('hide', !msg); }

  /* ── Authentification ─────────────────────────────────────── */
  document.querySelectorAll('[data-auth-tab]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-auth-tab]').forEach(x => x.classList.toggle('is-active', x === b));
    $('formLogin').classList.toggle('hide', b.dataset.authTab !== 'login');
    $('formSignup').classList.toggle('hide', b.dataset.authTab !== 'signup');
  }));

  $('formLogin').addEventListener('submit', async ev => {
    ev.preventDefault();
    erreur('loginErr', '');
    const btn = $('loginBtn'); btn.disabled = true; btn.textContent = 'Connexion…';
    const raw = ($('loginId').value || '').trim().toLowerCase();
    const password = $('loginPass').value || '';
    try {
      let res;
      if (raw.includes('@')) res = await sb.auth.signInWithPassword({ email: raw, password });
      else {
        // compte directeur (site VP/Soldes) d'abord, puis compte de la Boîte à Outils
        res = await sb.auth.signInWithPassword({ email: slug(raw) + '@' + cfg.DOMAINE_DIRECTEURS, password });
        if (res.error) res = await sb.auth.signInWithPassword({ email: slug(raw) + '@' + cfg.DOMAINE_MAGASINS, password });
      }
      if (res.error) throw res.error;
      await apresConnexion();
    } catch (e) {
      erreur('loginErr', 'Identifiant ou mot de passe incorrect.');
    } finally { btn.disabled = false; btn.textContent = 'Se connecter'; }
  });

  $('formSignup').addEventListener('submit', async ev => {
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
      const { error } = await sb.auth.signInWithPassword({ email: out.login + '@' + cfg.DOMAINE_DIRECTEURS, password });
      if (error) throw new Error('Compte créé — connectez-vous avec votre identifiant.');
      toast('Compte créé ✓');
      await apresConnexion();
    } catch (e) {
      erreur('signupErr', e.message || String(e));
    } finally { btn.disabled = false; btn.textContent = 'Créer mon compte'; }
  });

  async function apresConnexion() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) { afficherAuth(); return; }
    let prof = null, store = null;
    try {
      const { data } = await sb.from('profiles').select('role, display_name, username, store_id').eq('user_id', user.id).single();
      prof = data;
      // compte directeur VP/Soldes : rattaché au magasin du même identifiant
      const { data: st } = await sb.rpc('campagne_link_store');
      store = st || (prof && prof.store_id) || null;
    } catch (e) {}
    if (!prof || !store) {
      await sb.auth.signOut();
      afficherAuth();
      erreur('loginErr', prof ? "Ce compte n'est rattaché à aucun magasin — contactez l'administrateur." : "Compte sans profil — contactez l'administrateur.");
      return;
    }
    S.user = { id: user.id, role: prof.role, nom: prof.display_name || prof.username || store, storeId: store };
    // magasin : l'accueil du site (Boîte à Outils) renverra ici directement
    try { if (prof.role === 'store') localStorage.setItem('gefec-accueil', 'campagnes'); else localStorage.removeItem('gefec-accueil'); } catch (e) {}
    $('navUser').classList.remove('hide');
    $('navNom').textContent = S.user.nom;
    $('boardMag').textContent = S.user.nom;
    await chargerTout();
    router();
  }

  function afficherAuth() {
    S.user = null;
    $('navUser').classList.add('hide');
    montrer('ecranAuth');
  }

  /* ── Données ──────────────────────────────────────────────── */
  async function chargerTout() {
    const ids = CAMPAGNES.filter(c => c.docId).map(c => c.docId);
    const [valo, docs, imps] = await Promise.all([
      sb.from('valorisations').select('file_path, file_name, ean_count, updated_at').eq('store_id', S.user.storeId).maybeSingle(),
      sb.from('shared_docs').select('id, file_path, file_name, updated_at').in('id', ids),
      sb.from('campagne_impressions').select('campagne, printed_at, published_at, details').eq('store_id', S.user.storeId),
      sb.from('campagne_abonnements').select('*').eq('store_id', S.user.storeId).maybeSingle().then(r => { S.abo = r.data || null; }, () => { S.abo = null; }),
    ]);
    S.valo = valo.data || null;
    S.metas = {};
    (docs.data || []).forEach(d => { if (d.file_path) S.metas[d.id] = d; });
    S.imps = {};
    (imps.data || []).forEach(r => { S.imps[r.campagne] = r; });
  }

  function valoEtat() {
    if (!S.valo || !S.valo.updated_at) return { ok: false, jamais: true };
    const age = Math.floor((Date.now() - new Date(S.valo.updated_at).getTime()) / 864e5);
    return { ok: age <= cfg.VALO_MAX_JOURS, age, limite: new Date(new Date(S.valo.updated_at).getTime() + cfg.VALO_MAX_JOURS * 864e5) };
  }

  /* état de publication d'une campagne pour le magasin */
  function etatCampagne(c) {
    const meta = S.metas[c.docId] || null;
    const imp = S.imps[c.id] || null;
    const pub = meta ? meta.updated_at : null;
    const nouveau = !!(pub && imp && imp.published_at && new Date(pub) > new Date(imp.published_at));
    const media = c.id === 'cetelem' && meta ? (String(meta.file_name || '').match(/M[ée]dia\s*(\d+)/i) || [])[1] || '' : '';
    return { meta, imp, pub, nouveau, media };
  }

  /* ── Tableau de bord ──────────────────────────────────────── */
  function renderBoard() {
    $('btnAccueil').classList.add('hide');
    $('btnLiterie').classList.remove('hide');
    const v = valoEtat();
    const body = $('valoBody'), drop = $('valoDrop');
    $('valoStep').className = 'card_step' + (v.ok ? ' is-done' : ' is-bad');
    if (v.jamais) {
      body.innerHTML = '<div class="alert_component is-bad"><b>Aucune valorisation enregistrée pour votre magasin.</b><br>Déposez-la ci-dessous : les campagnes seront accessibles juste après.</div>';
      drop.classList.remove('hide');
    } else if (!v.ok) {
      body.innerHTML = '<div class="alert_component is-bad"><b>Valorisation trop ancienne : ' + v.age + ' jours</b> (mise en ligne le ' + dFr(S.valo.updated_at) + ').<br>' +
        'Au-delà de ' + cfg.VALO_MAX_JOURS + ' jours, aucune campagne n\'est accessible : mettez votre valorisation à jour pour imprimer vos affiches.</div>';
      drop.classList.remove('hide');
    } else {
      body.innerHTML = '<div class="alert_component is-ok"><b>Valorisation à jour</b> — mise en ligne le ' + dhFr(S.valo.updated_at) +
        ' (il y a ' + (v.age === 0 ? "moins d'un jour" : v.age + ' jour' + (v.age > 1 ? 's' : '')) + ')' +
        (S.valo.ean_count != null ? ' · ' + Number(S.valo.ean_count).toLocaleString('fr-FR') + ' références' : '') +
        '.<br><span class="text-size-small">Valable jusqu\'au ' + dFr(v.limite) + '.</span> ' +
        '<button class="button is-link" id="btnValoMaj" type="button">Mettre à jour</button></div>';
      drop.classList.add('hide');
      $('btnValoMaj').addEventListener('click', () => drop.classList.toggle('hide'));
    }
    $('campStep').className = 'card_step' + (v.ok ? '' : ' is-off');

    $('campGrid').innerHTML = CAMPAGNES.map(c => {
      const e = etatCampagne(c);
      const off = !v.ok || !e.pub;
      let statut;
      if (!e.pub) statut = '<div class="camp_status is-off">⏳ Pas encore publiée par l\'administrateur</div>';
      else if (e.nouveau) statut = '<div class="camp_status is-new">🆕 Nouveau plan publié depuis votre impression du ' + dFr(e.imp.printed_at) + '</div>';
      else if (e.imp) statut = '<div class="camp_status is-ok">✓ Imprimée le ' + dFr(e.imp.printed_at) + '</div>';
      else statut = '<div class="camp_status">Pas encore imprimée</div>';
      return '<button class="camp_card' + (e.nouveau ? ' is-new' : '') + '" data-camp="' + c.id + '" type="button"' + (off ? ' disabled' : '') + '>' +
        '<span class="camp_card-icon">' + c.icon + '</span>' +
        '<span class="camp_card-name">' + esc(c.nom) + (e.media ? ' <small>Média ' + esc(e.media) + '</small>' : '') + '</span>' +
        '<span class="camp_card-pub">' + (e.pub ? 'Publié le <b>' + esc(dhFr(e.pub)) + '</b>' : '—') + '</span>' +
        statut +
        (!v.ok && e.pub ? '<div class="camp_status is-bad">🔒 Valorisation à mettre à jour</div>' : '') +
      '</button>';
    }).join('');
    renderMail();
    montrer('ecranBoard');
  }

  /* ── Étapes 4 et 5 : mails ─────────────────────────────────
     4 : affiches PEM / TV (la veille à 18 h) et Star / CETELEM / 1er Prix
         (quand l'admin les envoie), au format choisi ;
     5 : mail « mise à jour » des 1er Prix / Produits Star / CETELEM.
     Une seule ligne campagne_abonnements par magasin, adresses communes. */
  const MAIL_PLANS = ['pem', 'tv', 'star', 'cetelem', 'premier'];
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const mail = { choix: null, plans: {}, notif: null, fin: null };   // plans : { pem:'a4', … } (cochés uniquement)
  const adresses = pre => [1, 2, 3].map(i => $(pre + i).value.trim().toLowerCase()).filter(Boolean);
  const remplirAdr = pre => [1, 2, 3].forEach(i => { $(pre + i).value = (S.abo && S.abo.emails && S.abo.emails[i - 1]) || ''; });
  function verifAdr(emails) {
    if (emails.some(x => !EMAIL_RE.test(x))) return 'Une adresse mail n\'est pas valide.';
    if (new Set(emails).size !== emails.length) return 'La même adresse est saisie deux fois.';
    return '';
  }

  function renderMail() {
    const a = S.abo;
    mail.choix = a ? (a.actif ? 'oui' : 'non') : null;
    mail.notif = a ? (a.notif_publication ? 'oui' : 'non') : null;
    mail.fin = a ? (a.rappel_fin ? 'oui' : 'non') : null;
    mail.plans = Object.assign({}, (a && a.plans) || {});
    remplirAdr('mailAdr'); remplirAdr('notifAdr'); remplirAdr('finAdr');
    erreur('mailErr', ''); erreur('notifErr', ''); erreur('finErr', '');
    for (const id of ['mail','notif','fin']) { if ($(id+'Dialog').open) $(id+'Dialog').close(); $(id+'Form').classList.add('hide'); }
    $('mailForm').classList.add('hide'); $('notifForm').classList.add('hide');
    renderMailChoix(); renderNotifChoix(); renderFinChoix();
    renderMailEtat(); renderNotifEtat(); renderFinEtat();
  }
  function renderMailChoix() {
    document.querySelectorAll('[data-mail]').forEach(b => b.classList.toggle('is-active', b.dataset.mail === mail.choix));
    $('mailAdrBlock').classList.toggle('hide', mail.choix !== 'oui');
    $('mailPlansBlock').classList.toggle('hide', mail.choix !== 'oui');
    $('mailPlans').innerHTML = MAIL_PLANS.map(id => {
      const c = CAMP[id], f = mail.plans[id];
      return '<div class="mail_plan' + (f ? ' is-on' : '') + '" data-plan="' + id + '">' +
        '<label class="mail_plan-check"><input type="checkbox"' + (f ? ' checked' : '') + '> ' + c.icon + ' ' + esc(c.nom) + '</label>' +
        '<div class="mail_fmt">' + ['a4', 'a5'].map(x => '<button type="button" data-mailfmt="' + x + '" class="' + ((f || 'a4') === x ? 'is-active' : '') + '">' + x.toUpperCase() + '</button>').join('') + '</div>' +
      '</div>';
    }).join('');
  }
  function renderNotifChoix() {
    document.querySelectorAll('[data-notif]').forEach(b => b.classList.toggle('is-active', b.dataset.notif === mail.notif));
    $('notifAdrBlock').classList.toggle('hide', mail.notif !== 'oui');
  }
  function renderFinChoix() {
    document.querySelectorAll('[data-fin]').forEach(b => b.classList.toggle('is-active', b.dataset.fin === mail.fin));
    $('finAdrBlock').classList.toggle('hide', mail.fin !== 'oui');
  }
  function renderFinEtat() {
    const a = S.abo, el = $('finEtat');
    $('finStep').className = 'card_step' + (a?.rappel_fin ? ' is-done' : '');
    if (!$('finForm').classList.contains('hide') || !a) { el.innerHTML = ''; return; }
    el.innerHTML = a.rappel_fin
      ? '<div class="alert_component is-ok"><b>Rappels activés</b> · ' + (a.emails || []).map(esc).join(', ') + lienModif('finModif') + '</div>'
      : '<div class="alert_component">Pas de rappel de fin d’offre.' + lienModif('finModif') + '</div>';
    $('finModif').addEventListener('click', () => ouvrirFin(mail.fin || 'non'));
  }
  function ouvrirFin(choix) {
    mail.fin = choix; remplirAdr('finAdr'); erreur('finErr','');
    $('finForm').classList.remove('hide'); renderFinChoix(); renderFinEtat();
    $('finDialog').showModal();
  }
  document.querySelectorAll('[data-pref-close]').forEach(b => b.addEventListener('click', renderMail));
  for (const id of ['mail','notif','fin']) $(id+'Dialog').addEventListener('cancel', e => { e.preventDefault(); renderMail(); });
  document.querySelectorAll('[data-fin]').forEach(b => b.addEventListener('click', () => ouvrirFin(b.dataset.fin)));
  const lienModif = id => ' <button class="button is-link" id="' + id + '" type="button">Modifier</button>';
  function renderMailEtat() {
    const a = S.abo, el = $('mailEtat');
    $('mailStep').className = 'card_step' + (a && a.actif ? ' is-done' : '');
    if (!$('mailForm').classList.contains('hide') || !a) { el.innerHTML = ''; return; }
    const plans = Object.keys(a.plans || {}).filter(k => CAMP[k]).map(k => esc(CAMP[k].nom) + ' (' + String(a.plans[k]).toUpperCase() + ')');
    el.innerHTML = a.actif && plans.length
      ? '<div class="alert_component is-ok"><b>Affiches par mail :</b> ' + plans.join(', ') + '.<br>Adresses : ' + (a.emails || []).map(esc).join(', ') + '.' + lienModif('mailModif') + '</div>'
      : '<div class="alert_component">Pas d\'affiches par mail.' + lienModif('mailModif') + '</div>';
    $('mailModif').addEventListener('click', () => ouvrirMail(mail.choix || 'non'));
  }
  function renderNotifEtat() {
    const a = S.abo, el = $('notifEtat');
    $('notifStep').className = 'card_step' + (a && a.notif_publication ? ' is-done' : '');
    if (!$('notifForm').classList.contains('hide') || !a) { el.innerHTML = ''; return; }
    el.innerHTML = a.notif_publication
      ? '<div class="alert_component is-ok"><b>Affiches en PDF à chaque mise à jour</b> (A4 ; Produits Star et 1er Prix : petit électroménager en A5, le reste en A4).<br>Adresses : ' + (a.emails || []).map(esc).join(', ') + '.' + lienModif('notifModif') + '</div>'
      : '<div class="alert_component">Pas de mail de mise à jour.' + lienModif('notifModif') + '</div>';
    $('notifModif').addEventListener('click', () => ouvrirNotif(mail.notif || 'non'));
  }
  function ouvrirMail(choix) {
    mail.choix = choix;
    remplirAdr('mailAdr');
    $('mailForm').classList.remove('hide');
    renderMailChoix(); renderMailEtat(); $('mailDialog').showModal();
  }
  function ouvrirNotif(choix) {
    mail.notif = choix;
    remplirAdr('notifAdr');
    $('notifForm').classList.remove('hide');
    renderNotifChoix(); renderNotifEtat(); $('notifDialog').showModal();
  }
  document.querySelectorAll('[data-mail]').forEach(b => b.addEventListener('click', () => ouvrirMail(b.dataset.mail)));
  document.querySelectorAll('[data-notif]').forEach(b => b.addEventListener('click', () => ouvrirNotif(b.dataset.notif)));
  $('mailPlans').addEventListener('click', e => {
    const row = e.target.closest('[data-plan]'); if (!row) return;
    const id = row.dataset.plan;
    const fb = e.target.closest('[data-mailfmt]');
    if (fb) { mail.plans[id] = fb.dataset.mailfmt; renderMailChoix(); return; }
    if (e.target.matches('input[type=checkbox]')) {
      if (e.target.checked) mail.plans[id] = mail.plans[id] || 'a4'; else delete mail.plans[id];
      renderMailChoix();
    }
  });

  // enregistre la ligne complète (les réglages de l'autre point sont repris tels quels)
  async function enregistrer(champs, btn, errId, msgSans) {
    const a = S.abo || {};
    const row = Object.assign({ store_id: S.user.storeId, actif: !!a.actif, plans: a.plans || {}, emails: a.emails || [],
      notif_publication: !!a.notif_publication, rappel_fin: !!a.rappel_fin }, champs, { updated_at: new Date().toISOString(), updated_by: S.user.id });
    btn.disabled = true; btn.textContent = 'Enregistrement…';
    try {
      const { data, error } = await sb.from('campagne_abonnements').upsert(row, { onConflict: 'store_id' }).select().single();
      if (error) throw error;
      S.abo = data;
      renderMail();
      if (row.actif || row.notif_publication || row.rappel_fin) {
        // mail de confirmation aux adresses (sans bloquer si la messagerie ne répond pas)
        const { data: r } = await sb.functions.invoke('campagne-mail', { body: { action: 'confirmation' } }).catch(() => ({ data: null }));
        toast(r && r.ok && r.sent ? 'Enregistré ✓ — mail de confirmation envoyé' : 'Enregistré ✓');
      } else toast(msgSans);
    } catch (e) {
      erreur(errId, 'Enregistrement impossible : ' + (e.message || e));
    } finally { btn.disabled = false; btn.textContent = 'OK'; }
  }
  $('mailForm').addEventListener('submit', ev => {
    ev.preventDefault();
    erreur('mailErr', '');
    const actif = mail.choix === 'oui';
    if (!actif) return enregistrer({ actif: false, plans: {} }, $('mailOk'), 'mailErr', 'Enregistré ✓ — pas d\'affiches par mail');
    const emails = adresses('mailAdr');
    const plans = Object.fromEntries(MAIL_PLANS.filter(k => mail.plans[k]).map(k => [k, mail.plans[k]]));
    const bad = verifAdr(emails);
    if (bad) return erreur('mailErr', bad);
    if (!Object.keys(plans).length) return erreur('mailErr', 'Cochez au moins un plan à recevoir.');
    if (!emails.length) return erreur('mailErr', 'Indiquez au moins une adresse mail.');
    enregistrer({ actif: true, plans, emails }, $('mailOk'), 'mailErr');
  });
  $('notifForm').addEventListener('submit', ev => {
    ev.preventDefault();
    erreur('notifErr', '');
    if (mail.notif !== 'oui') return enregistrer({ notif_publication: false }, $('notifOk'), 'notifErr', 'Enregistré ✓ — pas de mail de mise à jour');
    const emails = adresses('notifAdr');
    const bad = verifAdr(emails);
    if (bad) return erreur('notifErr', bad);
    if (!emails.length) return erreur('notifErr', 'Indiquez au moins une adresse mail.');
    enregistrer({ notif_publication: true, emails }, $('notifOk'), 'notifErr');
  });
  $('finForm').addEventListener('submit', ev => {
    ev.preventDefault(); erreur('finErr', '');
    if (mail.fin !== 'oui') return enregistrer({ rappel_fin: false }, $('finOk'), 'finErr', 'Enregistré ✓ — pas de rappel');
    const emails = adresses('finAdr'), bad = verifAdr(emails);
    if (bad) return erreur('finErr', bad);
    if (!emails.length) return erreur('finErr', 'Indiquez au moins une adresse mail.');
    enregistrer({ rappel_fin: true, emails }, $('finOk'), 'finErr');
  });
  $('campGrid').addEventListener('click', e => {
    const c = e.target.closest('[data-camp]');
    if (c && !c.disabled) location.hash = c.dataset.camp;
  });

  /* ── Valorisation : dépôt ─────────────────────────────────── */
  async function compterEans(file) {
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const eans = new Set();
    const re = /(?:^|[^0-9])(\d{13})(?:[^0-9]|$)/g;
    for (let i = 1; i <= pdf.numPages; i++) {
      const tc = await (await pdf.getPage(i)).getTextContent();
      for (const t of [tc.items.map(x => x.str).join(' '), tc.items.map(x => x.str).join('')]) {
        re.lastIndex = 0; let m;
        while ((m = re.exec(t))) eans.add(m[1]);
      }
    }
    try { await pdf.destroy(); } catch (e) {}
    return eans.size;
  }
  function valoMsg(txt, kind) { const m = $('valoMsg'); m.textContent = txt; m.className = 'valo_drop-msg' + (kind ? ' is-' + kind : ''); }
  async function deposerValo(file) {
    if (!file) return;
    try {
      if (window.GefecXps && GefecXps.isXps(file)) { valoMsg('Conversion XPS → PDF…', 'wait'); file = await GefecXps.toPdf(file); }
      if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''))) throw new Error('un PDF (ou XPS) est attendu');
      valoMsg('Vérification de la valorisation…', 'wait');
      let n;
      try { n = await compterEans(file); } catch (e) { throw new Error('ce PDF est illisible'); }
      if (!n) throw new Error("ce PDF ne contient aucun code EAN : ce n'est pas une valorisation du stock");
      valoMsg('Envoi…', 'wait');
      const path = S.user.storeId + '/valorisation.pdf';
      const up = await sb.storage.from('valorisations').upload(path, file, { upsert: true, contentType: 'application/pdf' });
      if (up.error) throw new Error(up.error.message);
      const row = { store_id: S.user.storeId, file_path: path, file_name: file.name, ean_count: n, updated_at: new Date().toISOString(), updated_by: S.user.id };
      const { error } = await sb.from('valorisations').upsert(row);
      if (error) throw new Error(error.message);
      S.valo = row;
      valoMsg('', '');
      toast('Valorisation enregistrée ✓ — ' + n + ' références');
      renderBoard();
    } catch (e) { valoMsg('Échec : ' + (e.message || e), 'bad'); }
  }
  const drop = $('valoDrop');
  drop.addEventListener('click', () => $('valoInput').click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('valoInput').click(); } });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('is-over'); deposerValo(e.dataTransfer.files[0]); });
  $('valoInput').addEventListener('change', e => { deposerValo(e.target.files[0]); e.target.value = ''; });

  /* ── Écran campagne ───────────────────────────────────────── */
  let C = null;
  const choix = { fmt: 'a4', per: 'all', pap: 'avec' };   // pap : avec / sans masque (TV / PEM)
  const prefKey = id => 'gefec-campagnes-fmt-' + id;
  const papKey = id => 'gefec-campagnes-pap-' + id;

  function ouvrirCampagne(c) {
    C = c;
    S.result = null;
    const e = etatCampagne(c);
    $('btnAccueil').classList.remove('hide');
    $('campIcon').textContent = c.icon;
    $('campTitre').textContent = c.long + (e.media ? ' — Média ' + e.media : '');
    $('campPub').innerHTML = 'Plan publié par l\'administrateur le <b>' + esc(dhFr(e.pub)) + '</b>';
    $('campNotice').innerHTML = e.nouveau
      ? '<div class="alert_component is-new">🆕 <b>Nouveau plan</b> : il a été publié le ' + esc(dhFr(e.pub)) + ', après votre dernière impression du ' + esc(dhFr(e.imp.printed_at)) + '. Réimprimez vos affiches pour être à jour.</div>'
      : e.imp ? '<div class="alert_component">Vous avez déjà imprimé ce plan le ' + esc(dhFr(e.imp.printed_at)) + '.</div>' : '';
    choix.fmt = localStorage.getItem(prefKey(c.id)) === 'a5' ? 'a5' : 'a4';
    choix.per = 'all';
    choix.pap = c.periode && localStorage.getItem(papKey(c.id)) === 'sans' ? 'sans' : 'avec';
    $('papBlock').classList.toggle('hide', !c.periode);
    const today = isoLocal(Date.now());
    $('perFrom').value = today;
    $('perTo').value = isoLocal(Date.now() + 14 * 864e5);
    $('perCard').classList.toggle('hide', !c.periode);
    $('fullCard').classList.toggle('hide', !!c.periode);
    $('fullTxt').textContent = c.id === 'cetelem'
      ? "Toutes les affiches du dépliant CETELEM publié, pour les produits présents dans votre valorisation."
      : c.id === 'premier'
      ? "Toute la liste 1er Prix publiée, pour les produits présents dans votre valorisation. Jamais de prix barré."
      : "Toute la campagne Produits Star publiée, pour les produits présents dans votre valorisation.";
    $('fmtHint').textContent = 'Votre choix est mémorisé pour la campagne ' + c.nom + '.';
    $('genResult').innerHTML = '';
    $('genProg').classList.add('hide');
    $('genStep').className = 'card_step';
    renderChoix();
    montrer('ecranCamp');
  }
  function renderChoix() {
    document.querySelectorAll('#fmtGrid [data-fmt]').forEach(b => b.classList.toggle('is-active', b.dataset.fmt === choix.fmt));
    document.querySelectorAll('#perGrid [data-per]').forEach(b => b.classList.toggle('is-active', b.dataset.per === choix.per));
    $('perRange').classList.toggle('hide', choix.per !== 'range');
    document.querySelectorAll('#papGrid [data-camp-pap]').forEach(b => b.classList.toggle('is-active', b.dataset.campPap === choix.pap));
  }
  // avec / sans masque (papier pré-imprimé) : mémorisé par campagne
  $('papGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-camp-pap]'); if (!b) return;
    choix.pap = b.dataset.campPap;
    try { localStorage.setItem(papKey(C.id), choix.pap); } catch (x) {}
    renderChoix(); invalider();
  });
  $('fmtGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-fmt]'); if (!b) return;
    choix.fmt = b.dataset.fmt;
    try { localStorage.setItem(prefKey(C.id), choix.fmt); } catch (x) {}
    renderChoix(); invalider();
  });
  $('perGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-per]'); if (!b) return;
    choix.per = b.dataset.per; renderChoix(); invalider();
  });
  ['perFrom', 'perTo'].forEach(id => $(id).addEventListener('change', invalider));
  function invalider() { if (S.result) { S.result = null; $('genResult').innerHTML = ''; $('genStep').className = 'card_step'; } }

  /* ── Fichiers publiés ─────────────────────────────────────── */
  async function fichiersPublies(meta) {
    let paths = [meta.file_path];
    if (meta.file_path.endsWith('/')) {
      const dir = meta.file_path.replace(/\/$/, '');
      const { data } = await sb.storage.from('shared').list(dir, { limit: 200 });
      paths = (data || []).filter(f => f && f.name && f.id !== null).map(f => dir + '/' + f.name).sort();
    }
    const out = [];
    for (const p of paths) {
      const { data, error } = await sb.storage.from('shared').download(p);
      if (error || !data) throw new Error('téléchargement de « ' + p.split('/').pop() + ' » impossible');
      out.push({ data: await data.arrayBuffer(), name: (p.split('/').pop() || 'fichier').replace(/^\d+_/, '') });
    }
    if (!out.length) throw new Error('aucun fichier publié pour cette campagne');
    return out;
  }
  const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
  let masksCache = null;
  async function masquesPublies() {
    if (masksCache) return masksCache;
    const out = [];
    try {
      const { data } = await sb.storage.from('shared').download('masks/manifest.json');
      const j = data ? JSON.parse(await data.text()) : {};
      for (const m of (Array.isArray(j.masks) ? j.masks : [])) {
        try {
          const a4 = m.a4 ? await sb.storage.from('shared').download(m.a4) : null;
          const a5 = m.a5 ? await sb.storage.from('shared').download(m.a5) : null;
          if (!a4 || a4.error || !a4.data) continue;
          out.push({ id: m.id, name: m.name, calage: m.calage || 'promo', a4: await blobToDataURL(a4.data),
            a5: a5 && !a5.error && a5.data ? await blobToDataURL(a5.data) : null });
        } catch (e) {}
      }
    } catch (e) {}
    masksCache = out;
    return out;
  }

  /* ── Générateur : etiquette.html?export=1 dans un cadre caché ── */
  let genP = null;
  function generateur() {
    if (!genP) {
      genP = new Promise((res, rej) => {
        const fr = document.createElement('iframe');
        fr.title = "Générateur d'affiches";
        fr.setAttribute('aria-hidden', 'true');
        fr.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;height:1600px;border:0;z-index:-1';
        fr.addEventListener('load', () => res(fr));
        fr.src = cfg.GENERATEUR_URL;
        document.body.appendChild(fr);
        setTimeout(() => rej(new Error("le générateur d'affiches n'a pas démarré")), 90000);
      }).catch(e => { genP = null; throw e; });
    }
    return genP.then(fr => {
      const w = fr.contentWindow;
      if (!w || typeof w.gefecBuildCampagne !== 'function') throw new Error("générateur d'affiches indisponible");
      return w;
    });
  }

  const ETAPES = { libs: 'Préparation…', valo: 'Lecture de votre valorisation…', plans: 'Lecture du plan publié…', match: 'Croisement avec votre stock…' };
  function progression(step, i, n) {
    $('genProg').classList.remove('hide');
    if (step === 'pdf') {
      $('genTxt').textContent = 'Création des affiches : page ' + (i || 0) + ' / ' + (n || '?');
      $('genBar').style.width = (n ? 30 + Math.round(70 * (i || 0) / n) : 30) + '%';
    } else {
      $('genTxt').textContent = ETAPES[step] || 'Préparation…';
      $('genBar').style.width = ({ libs: 4, valo: 10, plans: 18, match: 26 }[step] || 4) + '%';
    }
  }

  $('btnGen').addEventListener('click', async () => {
    if (!C) return;
    const e = etatCampagne(C);
    const v = valoEtat();
    if (!v.ok) { location.hash = ''; return; }
    const period = { mode: choix.per, today: isoLocal(Date.now()) };
    if (C.periode && choix.per === 'range') {
      period.from = $('perFrom').value; period.to = $('perTo').value;
      if (!period.from || !period.to || period.to < period.from) { toast('Période invalide : vérifiez les dates.', true); return; }
    }
    const btn = $('btnGen'); btn.disabled = true;
    $('genResult').innerHTML = '';
    progression('libs');
    try {
      const vp = (S.valo.file_path || S.user.storeId + '/valorisation.pdf');
      const [valoDl, files, masks, ops, w] = await Promise.all([
        sb.storage.from('valorisations').download(vp),
        fichiersPublies(e.meta),
        C.periode ? masquesPublies() : Promise.resolve([]),
        C.periode ? sb.from('operations').select('*').order('date_from') : Promise.resolve({ data: [] }),
        generateur(),
      ]);
      if (valoDl.error || !valoDl.data) throw new Error('valorisation introuvable dans le stockage');
      const base = {
        valo: await valoDl.data.arrayBuffer(), valoName: 'valorisation-' + S.user.storeId + '.pdf',
        files, fmt: choix.fmt, onProgress: progression,
      };
      const r = C.id === 'cetelem'
        ? await w.gefecBuildCetelem(base)
        : await w.gefecBuildCampagne(Object.assign(base, {
            plan: C.id, plansToken: e.pub, masks, operations: (ops && ops.data) || [], period,
            printBg: !C.periode || choix.pap !== 'sans',
          }));
      // le PDF est recopié dans cette page (objet venu du cadre)
      const blob = r.blob ? new Blob([await r.blob.arrayBuffer()], { type: 'application/pdf' }) : null;
      S.result = { blob, r, period: Object.assign({}, period), fmt: choix.fmt, pap: C.periode ? choix.pap : 'avec' };
      if (blob) await noterImpression(e, r);
      renderResultat();
    } catch (err) {
      $('genResult').innerHTML = '<div class="alert_component is-bad">Échec : ' + esc(err.message || err) + '</div>';
    } finally {
      btn.disabled = false;
      $('genProg').classList.add('hide');
    }
  });

  async function noterImpression(e, r) {
    const row = {
      store_id: S.user.storeId, campagne: C.id, printed_at: new Date().toISOString(), published_at: e.pub,
      printed_by: S.user.id, details: { fmt: choix.fmt, period: C.periode ? choix.per : 'tout', masque: !C.periode || choix.pap !== 'sans', products: r.products, pages: r.pages },
    };
    try {
      const { error } = await sb.from('campagne_impressions').upsert(row);
      if (!error) S.imps[C.id] = row;
    } catch (x) {}
    if (C.periode && r.items?.length) {
      // Un PDF préparé est mémorisé : le navigateur ne sait pas si le papier a réellement été imprimé.
      const offers = window.GefecRappels.rows(S.user.storeId, C.id, r.items, 'prepare');
      try {
        for (let i=0;i<offers.length;i+=200) {
          const { error } = await sb.from('campagne_offres_a_retirer').upsert(offers.slice(i,i+200), { onConflict:'store_id,plan,ean,date_from,date_to' });
          if (error) throw error;
        }
      } catch (x) { toast('Affiches prêtes, mais historique des rappels non enregistré. Réessayez si nécessaire.', true); }
    }
  }

  function nomFichier() {
    const p = S.result.period;
    const per = !C.periode ? '' : p.mode === 'upcoming' ? '-a-venir' : p.mode === 'range' ? '-' + p.from + '-au-' + p.to : '-plan-complet';
    return 'affiches-' + C.id + per + '-' + S.result.fmt + (S.result.pap === 'sans' ? '-sans-masque' : '') + '-' + slug(S.user.nom) + '.pdf';
  }

  function renderResultat() {
    const { blob, r, period } = S.result;
    const alertes = [];
    for (const a of (r.alerts || [])) {
      if (a.type === 'offres_a_verifier') alertes.push(a.n + ' produit(s) écarté(s) : prix à vérifier par l\'administrateur.');
      else if (a.type === 'offres_sans_dates') alertes.push(a.n + ' offre(s) sans dates dans le plan, non imprimée(s).');
      else if (a.type === 'plan_vide') alertes.push('Le fichier publié ne contient aucun produit lisible.');
    }
    const alHtml = alertes.length ? '<div class="alert_component is-warn">' + alertes.map(esc).join('<br>') + '</div>' : '';
    if (!blob) {
      const quoi = C.periode && period.mode === 'upcoming' ? ' pour les offres à venir'
        : C.periode && period.mode === 'range' ? ' entre le ' + isoFr(period.from) + ' et le ' + isoFr(period.to) : '';
      $('genResult').innerHTML = '<div class="alert_component">Aucun produit de votre magasin dans cette campagne' + esc(quoi) + '.</div>' + alHtml;
      return;
    }
    $('genStep').className = 'card_step is-done';
    const url = URL.createObjectURL(blob);
    $('genResult').innerHTML =
      '<div class="result_box">' +
        '<div class="result_count">' + r.products + '<span> affiche' + (r.products > 1 ? 's' : '') + '</span></div>' +
        '<div class="text-color-secondary">' + r.pages + ' page' + (r.pages > 1 ? 's' : '') + ' · format ' + S.result.fmt.toUpperCase() + '</div>' +
        '<div class="result_actions">' +
          '<a class="button is-primary" href="' + url + '" target="_blank" rel="noopener">🖨️ Ouvrir et imprimer</a>' +
          '<a class="button" href="' + url + '" download="' + esc(nomFichier()) + '">⬇️ Télécharger le PDF</a>' +
        '</div>' +
      '</div>' + alHtml +
      (r.items && r.items.length ? '<details class="details_component"><summary>Voir les ' + r.items.length + ' produits</summary><div class="table_wrap"><table class="table_component"><thead><tr><th>EAN</th><th>Produit</th>' +
        (C.id !== 'cetelem' ? '<th>Prix</th>' : '') + (C.periode ? '<th>Offre</th>' : '') + '</tr></thead><tbody>' +
        r.items.map(i => '<tr><td>' + esc(i.ean) + '</td><td>' + esc(i.name || '') + '</td>' +
          (C.id !== 'cetelem' ? '<td>' + (i.price != null ? Number(i.price).toFixed(2).replace('.', ',') + ' €' : '') + '</td>' : '') +
          (C.periode ? '<td>' + esc(isoFr(i.from)) + ' → ' + esc(isoFr(i.to)) + '</td>' : '') + '</tr>').join('') +
        '</tbody></table></div></details>' : '');
  }

  /* ── Routage ──────────────────────────────────────────────── */
  async function router() {
    if (!S.user) { afficherAuth(); return; }
    const c = CAMP[location.hash.replace('#', '')];
    if (location.hash === '#literie') {
      $('btnAccueil').classList.remove('hide');
      montrer('ecranChargement');
      document.title = 'BUT — Affiches Literie';
      document.querySelector('.nav_brand-title').textContent = 'Affiches Literie';
      $('btnLiterie').classList.add('hide');
      try { await CampLiterie.ouvrir(); } catch(e) { $('litNotice').textContent = e.message || String(e); }
      if (S.user && location.hash === '#literie') montrer('ecranLiterie');
      return;
    }
    document.title = 'BUT — Campagnes · Directeurs';
    document.querySelector('.nav_brand-title').textContent = 'Campagnes promo';
    $('btnLiterie').classList.remove('hide');
    const e = c ? etatCampagne(c) : null;
    if (!c || !valoEtat().ok || !e.pub) { if (location.hash) history.replaceState(null, '', location.pathname); renderBoard(); return; }
    ouvrirCampagne(c);
  }
  window.addEventListener('hashchange', () => { if (S.user) router(); });
  $('btnAccueil').addEventListener('click', async () => {
    location.hash = '';
    try { await chargerTout(); } catch (e) {}
    renderBoard();
  });
  $('btnDeconnexion').addEventListener('click', async () => {
    try { await sb.auth.signOut(); } catch (e) {}
    try { localStorage.removeItem('gefec-accueil'); } catch (e) {}
    history.replaceState(null, '', location.pathname);
    afficherAuth();
  });
  // retour sur l'onglet : une publication a pu arriver entre-temps
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !S.user || !$('ecranCamp').classList.contains('hide') || !$('ecranLiterie').classList.contains('hide')) return;
    try { await chargerTout(); renderBoard(); } catch (e) {}
  });

  sb.auth.getSession().then(({ data }) => {
    if (data && data.session) apresConnexion().catch(afficherAuth); else afficherAuth();
  }).catch(afficherAuth);
})();
