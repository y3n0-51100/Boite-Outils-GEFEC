/* ════════════════════════════════════════════════════════════════
   OUTIL — regroupements du directeur vs médias de la centrale.
   Même moteur que l'onglet Soldes de la Boîte à Outils (solde-engine.js) :
   les deux regroupements (Verrou + Vieux stock) sont fusionnés (un produit
   présent dans les deux n'est compté qu'une fois), puis on garde les
   produits EN STOCK qui ne sont dans AUCUN média publié par l'administrateur.

   Données (Supabase) :
     · médias      : shared_docs 'medias-vp' | 'medias-soldes' → bucket 'shared'
     · sauvegarde  : vps_regroupements + bucket 'vps-regroupements'
                     (<user_id>/<campagne>/<slot>.pdf)
     · historique  : vps_listings (lignes du listing gardées en jsonb)
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const E = window.SoldeEngine;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  const SLOTS = { verrou: 'Verrou', vieux: 'Vieux stock' };
  // fichiers déposés par le directeur (la place garde son nom Verrou / Vieux stock
  // dans le listing, les doublons et les deux PDF des EAN)
  const SLOT_UI = {
    verrou: { titre: 'Valorisation complète', aide: 'PDF Nosica « Valorisation du stock » : les produits verrouillés (sigle V) sont détectés tout seuls' },
    vieux:  { titre: 'Stock ancien (+ 1 an)', aide: 'PDF Bi4BUT « Détails de la valorisation Stock Ancien »' },
  };
  const BUCKET_RG = 'vps-regroupements';
  const $ = id => document.getElementById(id);
  const V = () => window.VPS;
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = n => Number(n || 0).toLocaleString('fr-FR');
  const dateHeure = d => { const x = new Date(d); return x.toLocaleDateString('fr-FR') + ' à ' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
  const safeName = n => String(n || 'fichier').replace(/[^\w.\-]+/g, '_');

  const ICON_FILE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 12 15 15"/></svg>';
  const ICON_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const ICON_DL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';

  let C = null;   // opération ouverte (définition VPS.CAMPAGNES[id])
  let S = null;   // état de l'outil pour cette opération
  const cacheMedias = {};   // id opération -> { updatedAt, lu }

  function etatVide() {
    return {
      mediasMeta: null, medias: null, mediasBusy: true, mediasErreur: '',
      slots: { verrou: null, vieux: null },          // { file, meta, products, savedAt, saving }
      busy: { verrou: false, vieux: false },
      alertes: [], result: null,
      histo: [], histoBusy: true, histoErreur: '',
    };
  }

  /* ── Lecture des fichiers ─────────────────────────────────── */
  // déballe les ZIP : renvoie la liste des PDF
  async function flattenPdfs(files) {
    const out = [];
    for (const f of files) {
      const n = (f.name || '').toLowerCase();
      if (n.endsWith('.zip')) {
        const z = await JSZip.loadAsync(await f.arrayBuffer());
        const names = Object.keys(z.files).filter(k => !z.files[k].dir && /\.pdf$/i.test(k) && !/(^|\/)__MACOSX\//.test(k)).sort();
        for (const k of names) out.push(new File([await z.files[k].async('blob')], k.split('/').pop(), { type: 'application/pdf' }));
      } else if (n.endsWith('.pdf') || f.type === 'application/pdf') out.push(f);
    }
    return out;
  }
  async function readItems(file) {
    const { items } = await E.extractItems(pdfjsLib, new Uint8Array(await file.arrayBuffer()));
    return items;
  }
  // lit un jeu de fichiers médias : listes reconnues + clés EAN réunies
  async function lireMedias(files) {
    const pdfs = await flattenPdfs(files);
    const list = [], keys = new Set();
    let rejet = 0;
    for (const f of pdfs) {
      const items = await readItems(f);
      if (E.detectKind(items) === 'regroupement') { rejet++; continue; }
      const c = E.parseCentrale(items, f.name);
      if (!c.keys.size) { rejet++; continue; }
      c.keys.forEach(k => keys.add(k));
      list.push({ name: f.name, media: c.media, titre: c.titre, n: c.keys.size });
    }
    return { files: list, keys, rejet };
  }

  /* ── 1. Médias publiés par l'administrateur ───────────────── */
  async function metaMedias(camp) {
    const { data, error } = await V().sb.from('shared_docs').select('file_path, file_name, updated_at').eq('id', camp.docId).maybeSingle();
    if (error) throw error;
    return data && data.file_path ? data : null;
  }
  async function listerDossier(prefix) {
    const dir = prefix.replace(/\/$/, '');
    const { data } = await V().sb.storage.from('shared').list(dir, { limit: 200 });
    return (data || []).filter(f => f && f.name && f.id !== null).map(f => dir + '/' + f.name).sort();
  }
  async function telechargerMedias(meta) {
    const paths = meta.file_path.endsWith('/') ? await listerDossier(meta.file_path) : [meta.file_path];
    const out = [];
    for (const p of paths) {
      const { data, error } = await V().sb.storage.from('shared').download(p);
      if (error || !data) throw new Error('téléchargement de « ' + p.split('/').pop() + ' » impossible');
      // le préfixe d'ordre « NN_ » ajouté au stockage n'est pas affiché
      out.push(new File([data], (p.split('/').pop() || 'media').replace(/^\d+_/, ''), { type: data.type || '' }));
    }
    return out;
  }

  // pour l'écran de choix : état de publication sans rien télécharger
  async function statutMedias(campId) {
    try {
      const meta = await metaMedias(V().CAMPAGNES[campId]);
      return meta ? { publie: true, date: meta.updated_at, nom: meta.file_name || '' } : { publie: false };
    } catch (e) { return { publie: false, erreur: e.message || String(e) }; }
  }

  async function chargerMedias() {
    const etat = S;
    etat.mediasBusy = true; etat.mediasErreur = ''; renderMedias();
    try {
      const meta = await metaMedias(C);
      if (etat !== S) return;
      etat.mediasMeta = meta;
      if (!meta) { etat.medias = null; }
      else {
        const c = cacheMedias[C.id];
        if (c && c.updatedAt === meta.updated_at) etat.medias = c.lu;
        else {
          const lu = await lireMedias(await telechargerMedias(meta));
          if (etat !== S) return;
          cacheMedias[C.id] = { updatedAt: meta.updated_at, lu };
          etat.medias = lu.files.length ? lu : null;
          if (!lu.files.length) etat.mediasErreur = "Les fichiers publiés ne contiennent aucune liste de la centrale lisible.";
        }
      }
    } catch (e) {
      if (etat !== S) return;
      etat.medias = null; etat.mediasErreur = 'Médias illisibles : ' + (e.message || e);
    }
    etat.mediasBusy = false;
    renderMedias(); maybeRun();
  }

  function renderMedias() {
    const body = $('mediasBody');
    $('mediasTitre').textContent = 'Médias ' + C.nom + ' de la centrale';
    $('stepMedias').className = 'card_step' + (S.medias ? ' is-done' : '');
    if (S.mediasBusy) {
      body.innerHTML = '<div class="busy_component"><div class="busy_spinner"></div>Lecture des médias publiés par l\'administrateur…</div>';
      return;
    }
    if (S.mediasErreur) {
      body.innerHTML = '<div class="medias_notice is-bad"><div class="medias_notice-icon">⚠️</div><div><div class="medias_notice-main">' + esc(S.mediasErreur) + '</div>' +
        '<div class="medias_notice-sub">Prévenez l\'administrateur.</div></div></div>';
      return;
    }
    if (!S.medias) {
      body.innerHTML = '<div class="medias_notice is-wait"><div class="medias_notice-icon">⏳</div><div>' +
        '<div class="medias_notice-main">Les médias ' + esc(C.nom) + ' ne sont pas encore publiés par l\'administrateur</div>' +
        '<div class="medias_notice-sub">Vous pouvez déjà déposer vos regroupements : ils sont sauvegardés. Le listing sera disponible dès la publication des médias (rechargez la page).</div></div></div>';
      return;
    }
    const m = S.medias;
    body.innerHTML =
      '<div class="medias_notice is-ok"><div class="medias_notice-icon">✅</div><div>' +
        '<div class="medias_notice-main">Médias déjà publiés par l\'administrateur — vous n\'avez rien à déposer ici</div>' +
        '<div class="medias_notice-sub">' + m.files.length + ' média(s) · ' + fmt(m.keys.size) + ' produits pilotés par la centrale · publié(s) le ' + esc(dateHeure(S.mediasMeta.updated_at)) + '</div>' +
      '</div></div>' +
      '<div class="medias_list">' + m.files.map(f =>
        '<span class="medias_item"><b>' + esc(f.titre || f.name.replace(/\.pdf$/i, '')) + '</b>' +
        (f.media ? '<span class="medias_item-num">média ' + esc(f.media) + '</span>' : '') +
        '<span class="medias_item-num">· ' + fmt(f.n) + ' produits</span></span>').join('') + '</div>';
  }

  /* ── Administrateur : publication des médias de CETTE opération ── */
  async function adminPublier(files) {
    const box = $('adminCheck');
    box.innerHTML = '<div class="busy_component"><div class="busy_spinner"></div>Contrôle des fichiers…</div>';
    let lu;
    try { lu = await lireMedias(files); }
    catch (e) { box.innerHTML = '<div class="alert_component is-bad">Fichiers illisibles : ' + esc(e.message || e) + '</div>'; return; }
    if (!lu.files.length) { box.innerHTML = '<div class="alert_component is-bad">Aucune liste de la centrale reconnue : rien n\'est publié.</div>'; return; }

    // contrôle croisé : un média de l'autre opération glissé ici par erreur
    const autre = C.id === 'vp' ? /sold/i : /\bvp\b|ventes?\s*priv/i;
    const suspects = lu.files.filter(f => autre.test(f.titre || f.name));
    box.innerHTML = '<div class="alert_component ' + (suspects.length ? 'is-warn' : 'is-ok') + '">' +
      '<b>' + lu.files.length + ' liste(s) reconnue(s)</b> · ' + fmt(lu.keys.size) + ' produits' + (lu.rejet ? ' · ' + lu.rejet + ' fichier(s) ignoré(s)' : '') +
      '<ul>' + lu.files.map(f => '<li>' + esc(f.titre || f.name) + (f.media ? ' (média ' + esc(f.media) + ')' : '') + (suspects.includes(f) ? ' — <b>⚠ semble être un média ' + (C.id === 'vp' ? 'SOLDES' : 'VENTES PRIVÉES') + '</b>' : '') + '</li>').join('') + '</ul></div>';

    const msg = 'Publier ces ' + lu.files.length + ' liste(s) comme médias ' + C.nom.toUpperCase() + ' pour tous les directeurs ?' +
      (suspects.length ? '\n\n⚠ ' + suspects.length + ' liste(s) semblent appartenir à l\'autre opération.' : '') +
      (S.mediasMeta ? '\n\nLes médias publiés actuellement seront remplacés.' : '');
    if (!confirm(msg)) return;

    const btn = $('adminChoisir'); btn.disabled = true; btn.textContent = 'Publication…';
    try {
      const sb = V().sb, dir = C.docId + '/';
      // même rangement que la Boîte à Outils : un dossier par document, « NN_nom »
      const old = await listerDossier(dir);
      if (old.length) await sb.storage.from('shared').remove(old);
      let i = 0;
      for (const f of files) {
        const p = dir + String(i++).padStart(2, '0') + '_' + safeName(f.name);
        const { error } = await sb.storage.from('shared').upload(p, f, { upsert: true, contentType: f.type || undefined });
        if (error) throw error;
      }
      const { error } = await sb.from('shared_docs').upsert({
        id: C.docId, file_path: dir, file_name: files.length + ' fichier(s)',
        updated_at: new Date().toISOString(), updated_by: V().user.id,
      });
      if (error) throw error;
      delete cacheMedias[C.id];
      box.innerHTML = '';
      V().toast('Médias ' + C.nom + ' publiés pour tous les directeurs ✓');
      chargerMedias();
    } catch (e) {
      V().toast('Échec de la publication : ' + (e.message || e), true);
    } finally {
      btn.disabled = false; btn.textContent = 'Choisir les fichiers…';
    }
  }

  async function adminRetirer() {
    if (!S.mediasMeta) { V().toast('Aucun média ' + C.nom + ' publié.'); return; }
    if (!confirm('Retirer les médias ' + C.nom.toUpperCase() + ' pour tous les directeurs ?')) return;
    try {
      const sb = V().sb;
      const fp = S.mediasMeta.file_path;
      const toRemove = fp.endsWith('/') ? await listerDossier(fp) : [fp];
      if (toRemove.length) await sb.storage.from('shared').remove(toRemove);
      // fiche vidée plutôt que supprimée (même convention que la Boîte à Outils)
      const { data, error } = await sb.from('shared_docs')
        .update({ file_path: '', file_name: '', updated_at: new Date().toISOString(), updated_by: V().user.id })
        .eq('id', C.docId).select();
      if (error) throw error;
      if (!data || !data.length) throw new Error('retrait refusé par la base (droits administrateur requis)');
      delete cacheMedias[C.id];
      V().toast('Médias ' + C.nom + ' retirés.');
      chargerMedias();
    } catch (e) { V().toast('Échec du retrait : ' + (e.message || e), true); }
  }

  /* ── 2. Regroupements (+ sauvegarde) ──────────────────────── */
  function addAlerte(kind, msg) { S.alertes.push({ kind, msg }); renderAlertes(); }
  function renderAlertes() {
    const out = S.alertes.slice();
    const a = S.slots.verrou, b = S.slots.vieux;
    if (a && b && a.meta.magasin && b.meta.magasin && a.meta.magasin !== b.meta.magasin)
      out.push({ kind: 'warn', msg: 'Attention : les deux fichiers ne viennent pas du même magasin (' + a.meta.magasin + ' / ' + b.meta.magasin + ').' });
    if (b && b.ancien && !(a && a.tous))
      out.push({ kind: 'warn', msg: 'Le stock ancien ne donne pas de quantités : le stock de ces produits est lu dans la valorisation complète. Déposez-la pour les voir en stock.' });
    $('rgAlertes').innerHTML = out.map(x => '<div class="alert_component is-' + x.kind + '">' + esc(x.msg) + '</div>').join('');
  }

  // lit un fichier du directeur ; null + alerte si ce n'est pas un format attendu
  //   · valorisation complète Nosica → place Verrou (seuls les produits V)
  //   · stock ancien Bi4BUT          → place Vieux stock (stock lu dans la valorisation)
  //   · ancien format « Liste des produits soldes » toujours accepté
  async function parserRegroupement(f) {
    const items = await readItems(f);
    const kind = E.detectKind(items);
    if (kind === 'centrale') {
      addAlerte('bad', '« ' + f.name + ' » est un média de la centrale : les médias sont déjà publiés par l\'administrateur. Déposez votre valorisation complète et votre stock ancien.');
      return null;
    }
    if (kind === 'valorisation') {
      const v = E.parseValorisation(items, f.name);
      if (!v.tous.length) { addAlerte('bad', 'Aucun produit lu dans la valorisation « ' + f.name + ' ».'); return null; }
      if (!v.products.length) addAlerte('warn', 'Aucun produit verrouillé (sigle V) dans « ' + f.name + ' ».');
      if (v.issues.length) addAlerte('warn', v.issues.length + ' produit(s) de « ' + f.name + ' » ont un stock illisible : ils sont comptés sans stock.');
      return v;
    }
    if (kind === 'ancien') {
      const a = E.parseStockAncien(items, f.name);
      if (!a.products.length) { addAlerte('bad', 'Aucun produit lu dans le stock ancien « ' + f.name + ' ».'); return null; }
      a.ancien = a.products;
      return a;
    }
    const g = E.parseRegroupement(items, f.name);
    // même édition Nosica pour tous : si l'intitulé diffère, on accepte tant que des produits sont lus
    if (kind !== 'regroupement' && !g.products.length) { addAlerte('bad', '« ' + f.name + ' » n\'est ni une valorisation complète Nosica (« Valorisation du stock ») ni un stock ancien Bi4BUT (« Détails de la valorisation Stock Ancien »).'); return null; }
    if (!g.products.length) { addAlerte('bad', 'Aucun produit lu dans « ' + f.name + ' ».'); return null; }
    if (g.issues.length) addAlerte('warn', g.issues.length + ' produit(s) de « ' + f.name + ' » ont un stock illisible : ils sont comptés sans stock.');
    return g;
  }

  async function loadRegroupements(files, slotVise) {
    const etat = S;
    etat.alertes = [];
    let pdfs;
    try { pdfs = await flattenPdfs(files); }
    catch (e) { addAlerte('bad', 'ZIP illisible : ' + (e.message || e)); return; }
    if (!pdfs.length) { addAlerte('bad', 'Déposez vos deux PDF : la valorisation complète et le stock ancien.'); return; }
    for (const f of pdfs) {
      const temp = slotVise && !etat.slots[slotVise] ? slotVise : (!etat.slots.verrou ? 'verrou' : !etat.slots.vieux ? 'vieux' : slotVise || 'verrou');
      etat.busy[temp] = true; renderSlots();
      try {
        const g = await parserRegroupement(f);
        if (etat !== S || !g) continue;
        // le contenu décide de la place : VER → Verrou, ANC → Vieux stock
        const slot = g.meta.type === 'verrou' || g.meta.type === 'vieux' ? g.meta.type : temp;
        g.meta.label = SLOTS[slot];
        if (etat.slots[slot] && etat.slots[slot].file.name !== f.name)
          addAlerte('warn', SLOT_UI[slot].titre + ' remplacé(e) par « ' + f.name + ' ».');
        etat.slots[slot] = { file: f, meta: g.meta, products: g.products, tous: g.tous, ancien: g.ancien, savedAt: null, saving: true };
        sauverSlot(etat, slot);
      } catch (e) {
        addAlerte('bad', '« ' + f.name + ' » illisible : ' + (e.message || e));
      } finally {
        etat.busy[temp] = false;
      }
    }
    if (etat !== S) return;
    S.result = null;
    renderSlots(); renderAlertes(); maybeRun();
  }

  async function sauverSlot(etat, slot) {
    const g = etat.slots[slot], sb = V().sb, uid = V().user.id;
    const path = uid + '/' + C.id + '/' + slot + '.pdf';
    try {
      const { error: e1 } = await sb.storage.from(BUCKET_RG).upload(path, g.file, { upsert: true, contentType: 'application/pdf' });
      if (e1) throw e1;
      const now = new Date().toISOString();
      const { error: e2 } = await sb.from('vps_regroupements').upsert({
        user_id: uid, campagne: C.id, slot, file_path: path, file_name: g.file.name,
        magasin: g.meta.magasin || null, regroupement: g.meta.regroupement || null, date_solde: g.meta.dateSolde || null,
        nb_produits: g.products.length, updated_at: now,
      });
      if (e2) throw e2;
      g.savedAt = now;
    } catch (e) {
      if (etat === S) addAlerte('warn', 'Sauvegarde du fichier ' + SLOT_UI[slot].titre + ' impossible : ' + (e.message || e) + '. Le listing reste utilisable.');
    } finally {
      g.saving = false;
      if (etat === S) renderSlots();
    }
  }

  async function retirerSlot(slot) {
    S.slots[slot] = null; S.result = null; S.alertes = [];
    renderSlots(); renderAlertes(); renderResult();
    const sb = V().sb, uid = V().user.id;
    try {
      await sb.storage.from(BUCKET_RG).remove([uid + '/' + C.id + '/' + slot + '.pdf']);
      await sb.from('vps_regroupements').delete().eq('user_id', uid).eq('campagne', C.id).eq('slot', slot);
    } catch (e) { /* le prochain dépôt écrasera de toute façon */ }
    maybeRun();
  }

  // à l'ouverture : les derniers regroupements sauvegardés reviennent à leur place
  async function restaurer() {
    const etat = S, sb = V().sb;
    let rows = [];
    try {
      const { data, error } = await sb.from('vps_regroupements').select('*').eq('user_id', V().user.id).eq('campagne', C.id);
      if (error) throw error;
      rows = data || [];
    } catch (e) { addAlerte('warn', 'Sauvegarde inaccessible : ' + (e.message || e)); return; }
    for (const row of rows) {
      if (!SLOTS[row.slot] || etat.slots[row.slot]) continue;
      etat.busy[row.slot] = true; renderSlots();
      try {
        const { data, error } = await sb.storage.from(BUCKET_RG).download(row.file_path);
        if (error || !data) throw error || new Error('fichier absent');
        const f = new File([data], row.file_name || row.slot + '.pdf', { type: 'application/pdf' });
        const g = await parserRegroupement(f);
        if (etat !== S || !g || etat.slots[row.slot]) continue;
        g.meta.label = SLOTS[row.slot];
        etat.slots[row.slot] = { file: f, meta: g.meta, products: g.products, tous: g.tous, ancien: g.ancien, savedAt: row.updated_at, saving: false, restaure: true };
      } catch (e) {
        if (etat === S) addAlerte('warn', 'Le fichier ' + SLOT_UI[row.slot].titre + ' sauvegardé n\'a pas pu être rechargé : déposez-le à nouveau.');
      } finally {
        etat.busy[row.slot] = false;
      }
    }
    if (etat !== S) return;
    renderSlots(); maybeRun();
  }

  // stock ancien : quantités prises dans la valorisation complète (même EAN)
  function lierVieux() {
    const a = S.slots.vieux, v = S.slots.verrou;
    if (!a || !a.ancien) return;
    a.products = v && v.tous ? E.lierStock(a.ancien, v.tous) : a.ancien.map(p => Object.assign({}, p));
  }

  function renderSlots() {
    lierVieux();
    document.querySelectorAll('.slot_component').forEach(el => {
      const k = el.dataset.slot, g = S.slots[k];
      el.classList.toggle('is-filled', !!g);
      el.classList.toggle('is-busy', S.busy[k]);
      if (S.busy[k]) {
        el.innerHTML = '<div class="busy_component"><div class="busy_spinner"></div>Lecture du fichier…</div>';
      } else if (g) {
        const n = g.products.length, enStock = g.products.filter(p => p.ttl > 0).length;
        const lignes = g.tous
          ? fmt(g.tous.length) + ' produits en stock · <b>' + fmt(n) + ' verrouillés</b>'
          : g.ancien
            ? fmt(n) + ' produits de plus d\'un an · ' + (S.slots.verrou && S.slots.verrou.tous ? fmt(enStock) + ' encore en stock' : 'stock lu dans la valorisation')
            : fmt(n) + ' produits · ' + fmt(enStock) + ' en stock';
        const sauve = g.saving ? '<span class="slot_saved" style="color:var(--c-text-3)">Sauvegarde…</span>'
          : g.savedAt ? '<span class="slot_saved">✓ Sauvegardé le ' + esc(dateHeure(g.savedAt)) + '</span>' : '';
        el.innerHTML =
          '<div class="slot_icon">' + ICON_OK + '</div>' +
          '<div class="slot_label">' + (g.tous || g.ancien ? SLOT_UI[k].titre : SLOTS[k]) + '</div>' +
          '<div class="slot_meta"><b>' + esc(g.meta.regroupement || g.file.name) + '</b><br>' +
            (g.meta.magasin ? esc(g.meta.magasin) + '<br>' : '') +
            (g.meta.dateSolde ? 'Date : ' + esc(g.meta.dateSolde) + '<br>' : '') +
            lignes + '<br>' + sauve + '</div>' +
          '<button class="button is-link slot_remove" type="button" data-remove="' + k + '" title="Retirer ce fichier">✕ Retirer</button>';
      } else {
        el.innerHTML =
          '<div class="slot_icon">' + ICON_FILE + '</div>' +
          '<div class="slot_label">' + SLOT_UI[k].titre + '</div>' +
          '<div class="slot_hint">' + SLOT_UI[k].aide + '</div>' +
          '<div class="slot_hint">Glissez le PDF ici ou cliquez pour le choisir</div>';
      }
    });
    $('stepRg').className = 'card_step' + (S.slots.verrou && S.slots.vieux ? ' is-done' : '');
  }

  /* ── 3. Comparaison & résultat ────────────────────────────── */
  const groupes = () => Object.keys(SLOTS).map(k => S.slots[k]).filter(Boolean);
  const alleger = p => ({ ean: p.ean, libelle: p.libelle, famille: p.famille, marque: p.marque, secteur: p.secteur, sources: p.sources, hexp: p.hexp, expo: p.expo, ttl: p.ttl, prixRef: p.prixRef });

  function maybeRun() {
    lierVieux();
    const gs = groupes();
    if (!S.medias || !gs.length || S.mediasBusy) { S.result = null; renderResult(); return; }
    S.result = E.compare(S.medias.keys, gs);
    renderResult();
    // listing complet (les deux regroupements) : gardé dans l'historique
    if (S.slots.verrou && S.slots.vieux) enregistrerHisto();
  }

  function listingCourant() {
    const r = S.result, gs = groupes();
    return {
      campagne: C.id, campNom: C.nom,
      magasin: (gs.find(g => g.meta.magasin) || { meta: {} }).meta.magasin || '',
      date: new Date().toISOString(),
      lignes: r.aGarder.map(alleger), stats: r.stats,
      medias: S.medias.files.map(f => ({ titre: f.titre, media: f.media, name: f.name })),
      regroupements: gs.map(g => ({ label: g.meta.label, regroupement: g.meta.regroupement, dateSolde: g.meta.dateSolde, fileName: g.file.name })),
    };
  }

  // regroupement d'origine d'un produit : Verrou, Vieux stock ou doublon (les deux)
  const regLabel = p => (p.sources || []).length > 1 ? 'Doublon (Verrou + Vieux stock)' : ((p.sources || [])[0] || '');
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  /* Barre de recherche de l'étape 3 : recherche dynamique par EAN (complet
     ou partiel) ou référence / libellé, dans TOUTES les listes (à intégrer,
     déjà dans les médias, sans stock) ; en Ventes privées, s'ajoutent
     secteur, famille, marque, regroupement et expo. Le filtrage masque les
     lignes (et les titres de secteur vidés) sans redessiner les tableaux ;
     une liste repliée qui contient des résultats s'ouvre toute seule. */
  function filtresHtml(list, complet, nListing) {
    const opts = (cle, label) => {
      const vals = [...new Set(list.map(p => (cle === 'regroupement' ? regLabel(p) : p[cle]) || '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
      return '<select class="form_input listf_select" data-f="' + cle + '"><option value="">' + label + '</option>' +
        vals.map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('') + '</select>';
    };
    return '<div class="listf_bar" id="listFiltres">' +
      '<input class="form_input listf_search" data-f="q" type="search" autocomplete="off" placeholder="Rechercher partout : EAN (complet ou partiel) ou référence…">' +
      (complet ? opts('secteur', 'Secteur (tous)') + opts('famille', 'Famille (toutes)') + opts('marque', 'Marque (toutes)') + opts('regroupement', 'Regroupement (tous)') +
      '<select class="form_input listf_select" data-f="expo"><option value="">Expo (toutes)</option><option value="oui">Avec expo</option><option value="non">Sans expo</option></select>' : '') +
      '<button class="button is-small" data-f-reset type="button">✕ Effacer</button>' +
      '<span class="listf_count" id="listFiltresCount">' + fmt(nListing) + ' / ' + fmt(nListing) + ' produits</span>' +
    '</div>';
  }
  function filtrerListing() {
    const bar = $('listFiltres'); if (!bar) return;
    const f = {};
    bar.querySelectorAll('[data-f]').forEach(el => { f[el.dataset.f] = el.value; });
    const q = norm(f.q).trim();
    // un EAN tapé avec des espaces (« 3045 387 ») se cherche sans eux
    const qEan = /^[\d\s]+$/.test(q) ? q.replace(/\s+/g, '') : null;
    const actif = Object.values(f).some(v => String(v).trim());
    $('resultBody').querySelectorAll('table[data-liste]').forEach(table => {
      let n = 0, total = 0, sectRow = null, sectVus = 0;
      const fermer = () => { if (sectRow) sectRow.classList.toggle('hide', !sectVus); };
      table.querySelectorAll('tbody tr').forEach(tr => {
        if (tr.classList.contains('table_sect')) { fermer(); sectRow = tr; sectVus = 0; return; }
        total++;
        const d = tr.dataset;
        const ok = (!q || d.q.includes(q) || (qEan && d.ean.includes(qEan))) && (!f.secteur || d.secteur === f.secteur) && (!f.famille || d.famille === f.famille) &&
          (!f.marque || d.marque === f.marque) && (!f.regroupement || d.reg === f.regroupement) &&
          (!f.expo || (f.expo === 'oui') === (d.expo === '1'));
        tr.classList.toggle('hide', !ok);
        if (ok) { n++; sectVus++; }
      });
      fermer();
      if (table.id === 'listTable') { $('listFiltresCount').textContent = fmt(n) + ' / ' + fmt(total) + ' produits'; return; }
      // liste repliée : nombre de résultats dans le titre, ouverte s'il y en a
      const det = table.closest('details'); if (!det) return;
      const sum = det.querySelector('summary');
      sum.textContent = sum.dataset.titre + (actif ? ' — ' + (n ? fmt(n) + ' résultat' + (n > 1 ? 's' : '') : 'aucun résultat') : '');
      if (actif && n) { if (!det.open) { det.open = true; det.dataset.auto = '1'; } }
      else if (det.dataset.auto) { det.open = false; delete det.dataset.auto; }
    });
  }

  function tableHtml(list, liste) {
    let rows = '', sect = null;
    for (const p of list) {
      if (p.secteur !== sect) { sect = p.secteur; rows += '<tr class="table_sect"><td colspan="8">' + esc(sect || 'SANS SECTEUR') + '</td></tr>'; }
      const deux = p.sources.length > 1 ? '<span class="table_badge" title="Présent dans les deux regroupements, compté une fois">×2</span>' : '';
      const data = ' data-q="' + esc(norm(p.ean + ' ' + p.libelle)) + '" data-ean="' + esc(p.ean) + '" data-secteur="' + esc(p.secteur || '') + '" data-famille="' + esc(p.famille || '') +
        '" data-marque="' + esc(p.marque || '') + '" data-reg="' + esc(regLabel(p)) + '" data-expo="' + (p.expo > 0 ? '1' : '0') + '"';
      rows += '<tr' + data + '><td class="is-ean">' + esc(p.ean) + '</td><td>' + esc(p.libelle) + '</td><td>' + esc(p.famille) + '</td><td>' + esc(p.marque) + '</td>' +
        '<td>' + esc(p.sources.join(' + ')) + deux + '</td>' +
        '<td class="is-num">' + (p.expo === null ? '' : p.expo) + '</td><td class="is-num"><b>' + (p.ttl === null ? '?' : p.ttl) + '</b></td><td class="is-num">' + esc(p.prixRef) + '</td></tr>';
    }
    return '<div class="table_wrap"><table class="table_component" data-liste="' + liste + '"' + (liste === 'listing' ? ' id="listTable"' : '') + '><thead><tr><th>EAN</th><th>Libellé</th><th>Famille</th><th>Marque</th><th>Regroupement</th>' +
      '<th class="is-num">Expo</th><th class="is-num">Stock total</th><th class="is-num">Prix réf. TTC</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  const detailsHtml = (list, liste, titre) => list.length
    ? '<details class="details_component"><summary data-titre="' + esc(titre) + '">' + esc(titre) + '</summary>' + tableHtml(list, liste) + '</details>' : '';

  function renderResult() {
    const card = $('resultCard'), body = $('resultBody');
    const r = S.result;
    if (!r) { card.classList.add('hide'); body.innerHTML = ''; majAffiches(); return; }
    card.classList.remove('hide');
    const st = r.stats, dis = st.aGarder ? '' : ' disabled';
    // deux PDF des EAN Nosica sans doublon : Vieux stock complet (doublons compris), Verrou hors Vieux stock
    const lc = { lignes: r.aGarder }, nV = window.VpsExports.eansDe(lc, 'verrou').length, nA = window.VpsExports.eansDe(lc, 'vieux').length;
    const btnEan = (part, nom, n) => '<button class="button" data-export="pdfEan" data-part="' + part + '" type="button"' + (n ? '' : ' disabled') + '>' + ICON_DL + 'EAN Nosica ' + nom + ' (' + fmt(n) + ')</button>';
    const seul = !(S.slots.verrou && S.slots.vieux);
    body.innerHTML =
      (seul ? '<div class="alert_component is-warn" style="margin:0 0 14px">Un seul fichier déposé : ajoutez le second pour un listing complet.</div>' : '') +
      '<div class="result_top">' +
        '<div><div class="result_count">' + fmt(st.aGarder) + '</div><div class="result_count-label">produits en stock absents des médias ' + esc(C.nom) + '</div></div>' +
        '<div class="result_actions">' +
          '<button class="button is-primary" data-export="excel" type="button"' + dis + '>' + ICON_DL + 'Excel</button>' +
          '<button class="button is-primary" data-export="pdf" type="button"' + dis + '>' + ICON_DL + 'Listing PDF</button>' +
          btnEan('verrou', 'Verrou', nV) + btnEan('vieux', 'Vieux stock', nA) +
        '</div>' +
      '</div>' +
      // le calcul détaillé, étape par étape, jusqu'au nombre à intégrer
      '<div class="result_calc">' +
        '<div class="result_calc-row">' +
          (S.slots.verrou ? '<span class="result_chip"><b>' + fmt(S.slots.verrou.products.length) + '</b> verrouillés</span>' : '') +
          (S.slots.verrou && S.slots.vieux ? '<span class="result_op">+</span>' : '') +
          (S.slots.vieux ? '<span class="result_chip"><b>' + fmt(S.slots.vieux.products.length) + '</b> vieux stock</span>' : '') +
          (st.doublons ? '<span class="result_op">−</span><span class="result_chip"><b>' + fmt(st.doublons) + '</b> en double (verrouillés ET vieux stock, comptés une fois)</span>' : '') +
          '<span class="result_op">=</span><span class="result_chip is-total"><b>' + fmt(st.uniques) + '</b> produits différents</span>' +
        '</div>' +
        '<div class="result_calc-row">' +
          '<span class="result_chip is-total"><b>' + fmt(st.uniques) + '</b> produits différents</span>' +
          '<span class="result_op">−</span><span class="result_chip"><b>' + fmt(st.centrale) + '</b> déjà dans les médias</span>' +
          '<span class="result_op">−</span><span class="result_chip"><b>' + fmt(st.sansStock) + '</b> sans stock</span>' +
          '<span class="result_op">=</span><span class="result_chip is-total"><b>' + fmt(st.aGarder) + '</b> à intégrer</span>' +
        '</div>' +
      '</div>' +
      '<div class="result_next"><span>Ensuite : ouvrez l\'<b>outil Intégration EAN</b> avec chaque PDF des EAN Nosica — il saisit les EAN dans votre regroupement libre Nosica. Un produit présent dans les deux regroupements (doublon) n\'est que dans le fichier <b>Vieux stock</b> : aucun EAN en double.' +
        (isVp() ? ' Puis saisissez vos <b>prix Vente Privée</b> et imprimez vos affiches à l\'<b>étape 4</b> ci-dessous (les remises ne s\'intègrent pas dans NOSICA).' : '') + '</span>' +
        '<a class="button is-small" href="' + esc(V().cfg.INTEGRATION_EAN_URL) + '" download="IntegrationEAN.exe" target="_blank" rel="noopener">' + ICON_DL + 'Outil Intégration EAN</a></div>' +
      ((st.aGarder || r.centrale.length || r.sansStock.length) ? filtresHtml(r.aGarder.concat(r.centrale, r.sansStock), isVp(), st.aGarder) : '') +
      (st.aGarder ? tableHtml(r.aGarder, 'listing') : '') +
      detailsHtml(r.centrale, 'centrale', 'Voir les ' + fmt(r.centrale.length) + ' produits déjà dans les médias') +
      detailsHtml(r.sansStock, 'sansStock', 'Voir les ' + fmt(r.sansStock.length) + ' produits sans stock');
    body.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', () => {
      window.VpsExports[b.dataset.export](listingCourant(), b.dataset.part);
    }));
    const bar = $('listFiltres');
    if (bar) {
      bar.addEventListener('input', filtrerListing);
      bar.addEventListener('change', filtrerListing);
      bar.querySelector('[data-f-reset]').addEventListener('click', () => {
        bar.querySelectorAll('[data-f]').forEach(el => { el.value = ''; });
        filtrerListing();
      });
    }
    majAffiches();
  }

  /* ── 4. Ventes privées : prix & affiches ─────────────────────
     Promo Perso de la Boîte à Outils (cfg.ETIQUETTE_URL, mode op=vp) dans
     un cadre. Le site lui envoie le listing, le masque « Vente Privée » et
     les prix déjà saisis. Rien n'est enregistré à chaque saisie : l'outil
     signale seulement « modifié » ; le bouton « Enregistrer mes prix » lui
     demande ses prix et enregistre en une fois ceux qui ont changé dans
     vps_prix (un prix par directeur et par EAN). */
  const AFF = { frame: null, origin: '', ready: false, sentSig: '', masks: null, prix: null, uid: null, dirty: false, attente: null };
  const isVp = () => !!(C && C.id === 'vp');
  // « 1 299,00 » -> 1299
  const prixNum = v => { const n = parseFloat(String(v || '').replace(/[\s  ]/g, '').replace(',', '.')); return n > 0 ? n : null; };
  const sansAccent = x => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function setSave(msg, kind) {
    const el = $('affichesSave');
    el.textContent = msg || '';
    el.className = 'affiches_save text-size-small' + (kind ? ' is-' + kind : '');
  }
  const blobUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

  // masque « Vente Privée » publié par l'administrateur (masks/manifest.json du bucket shared)
  async function masqueVp() {
    if (AFF.masks && AFF.masks.length) return AFF.masks;
    const sb = V().sb;
    let arr = null;
    try {
      const s = await sb.storage.from('shared').createSignedUrl('masks/manifest.json', 60);
      if (s && s.data && s.data.signedUrl) {
        const r = await fetch(s.data.signedUrl + '&t=' + Date.now(), { cache: 'no-store' });
        if (r.ok) arr = await r.json();
      }
    } catch (e) { /* repli sur download() */ }
    if (!arr) {
      const { data } = await sb.storage.from('shared').download('masks/manifest.json');
      if (data) arr = JSON.parse(await data.text());
    }
    const list = arr && Array.isArray(arr.masks) ? arr.masks : [];
    const m = list.find(x => /vente.?priv/.test(sansAccent(x.id)) || /vente.?priv/.test(sansAccent(x.name)));
    if (!m) return [];
    const img = async p => {
      if (!p) return null;
      const { data, error } = await sb.storage.from('shared').download(p);
      return error || !data ? null : blobUrl(data);
    };
    AFF.masks = [{ id: m.id, name: m.name, calage: m.calage || 'promo', a4: await img(m.a4), a5: await img(m.a5) }];
    return AFF.masks;
  }

  // prix déjà saisis par ce directeur : { ean: { price, oldPrice } }
  async function chargerPrix() {
    if (AFF.prix) return AFF.prix;
    const out = {}, uid = V().user.id;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await V().sb.from('vps_prix').select('ean, prix, ancien_prix')
        .eq('user_id', uid).order('ean').range(from, from + 999);
      if (error) throw error;
      for (const r of data || []) out[r.ean] = { price: r.prix == null ? null : +r.prix, oldPrice: r.ancien_prix == null ? null : +r.ancien_prix };
      if (!data || data.length < 1000) break;
    }
    AFF.prix = out;
    return out;
  }

  function setDirty(v) {
    AFF.dirty = v;
    $('btnSavePrix').disabled = !AFF.ready;
    $('btnSavePrix').classList.toggle('is-pulse', v);
    if (v) setSave('Modifications non enregistrées', 'warn');
  }

  // bouton « Enregistrer mes prix » : on demande les prix à l'outil, puis on
  // enregistre en une seule requête ceux qui ont changé
  async function enregistrerPrix() {
    if (!AFF.ready || !AFF.prix || AFF.attente) return;
    const btn = $('btnSavePrix');
    btn.disabled = true; btn.textContent = 'Enregistrement…';
    try {
      const prices = await new Promise((res, rej) => {
        const t = setTimeout(() => { AFF.attente = null; rej(new Error('l\'outil ne répond pas')); }, 8000);
        AFF.attente = p => { clearTimeout(t); AFF.attente = null; res(p); };
        AFF.frame.contentWindow.postMessage({ type: 'gefec:vp-save-request' }, AFF.origin);
      });
      const uid = V().user.id, now = new Date().toISOString(), rows = [], maj = {};
      for (const ean of Object.keys(prices)) {
        const v = prices[ean] || {}, o = AFF.prix[ean];
        const price = v.price == null ? null : +v.price, oldPrice = v.oldPrice == null ? null : +v.oldPrice;
        if (o && o.price === price && o.oldPrice === oldPrice) continue;
        rows.push({ user_id: uid, ean, prix: price, ancien_prix: oldPrice, updated_at: now });
        maj[ean] = { price, oldPrice };
      }
      if (rows.length) {
        const { error } = await V().sb.from('vps_prix').upsert(rows);
        if (error) throw error;
        Object.assign(AFF.prix, maj);
      }
      setDirty(false);
      setSave('✓ ' + (rows.length ? rows.length + ' prix enregistré(s)' : 'Aucun changement') + ' — ' + dateHeure(now), 'ok');
    } catch (e) {
      setSave('⚠ Prix non enregistrés : ' + (e.message || e) + ' — réessayez.', 'bad');
    } finally {
      btn.textContent = '💾 Enregistrer mes prix';
      btn.disabled = !AFF.ready;
    }
  }

  async function envoyerListing() {
    if (!AFF.ready || !S || !S.result || !isVp()) return;
    const items = S.result.aGarder.map(p => ({ ean: p.ean, name: p.libelle, brand: p.marque, famille: p.famille, regroupement: regLabel(p), price: prixNum(p.prixRef) }));
    const sig = items.map(i => i.ean).join(',');
    if (sig === AFF.sentSig) return;
    AFF.sentSig = sig;
    setSave('Chargement du masque Vente Privée et de vos prix…');
    let masks = [], prices = {}, alerte = '';
    try { masks = await masqueVp(); } catch (e) { alerte = 'Masque Vente Privée illisible : ' + (e.message || e); }
    try { prices = await chargerPrix(); } catch (e) { alerte = 'Prix sauvegardés inaccessibles : ' + (e.message || e); }
    if (!masks.length && !alerte) alerte = 'Masque Vente Privée non publié : impression impossible, prévenez l\'administrateur.';
    if (sig !== AFF.sentSig || !AFF.frame) return;   // listing changé entre-temps
    AFF.frame.contentWindow.postMessage({ type: 'gefec:vp-load', masks, items, prices }, AFF.origin);
    AFF.dirty = false;
    setSave(alerte ? '⚠ ' + alerte : '', alerte ? 'bad' : '');
  }

  function majAffiches() {
    const on = isVp() && !!(S && S.result && S.result.aGarder.length);
    $('affichesCard').classList.toggle('hide', !on);
    if (!on) return;
    $('stepAffiches').className = 'card_step is-done';
    if (!AFF.frame) {
      AFF.origin = new URL(V().cfg.ETIQUETTE_URL, location.href).origin;
      const f = document.createElement('iframe');
      f.className = 'affiches_frame';
      f.title = 'Prix et affiches Vente Privée';
      f.allow = 'clipboard-read; clipboard-write';
      AFF.frame = f;
      $('affichesWrap').appendChild(f);
      f.src = V().cfg.ETIQUETTE_URL;
    }
    envoyerListing();
  }

  window.addEventListener('message', e => {
    if (!AFF.frame || e.source !== AFF.frame.contentWindow || e.origin !== AFF.origin) return;
    const d = e.data || {};
    if (d.type === 'gefec:vp-ready') { AFF.ready = true; AFF.sentSig = ''; $('btnSavePrix').disabled = false; envoyerListing(); }
    else if (d.type === 'gefec:vp-dirty') setDirty(true);
    else if (d.type === 'gefec:vp-prices' && d.prices && AFF.attente) AFF.attente(d.prices);
  });
  $('btnSavePrix').addEventListener('click', enregistrerPrix);
  // prix saisis mais pas enregistrés : on prévient avant de quitter la page
  window.addEventListener('beforeunload', e => { if (AFF.dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ── Historique ───────────────────────────────────────────── */
  function signature() {
    const part = k => { const g = S.slots[k]; return g ? g.file.name + ':' + g.file.size : '-'; };
    return [S.mediasMeta ? S.mediasMeta.updated_at : '-', part('verrou'), part('vieux')].join('|');
  }

  let histoEnCours = false;
  async function enregistrerHisto() {
    const etat = S, sig = signature();
    if (histoEnCours || etat.histoBusy) return;
    if (etat.histo[0] && etat.histo[0].signature === sig) return;   // déjà gardé
    histoEnCours = true;
    try {
      const l = listingCourant();
      const { data, error } = await V().sb.from('vps_listings').insert({
        user_id: V().user.id, campagne: C.id, signature: sig, magasin: l.magasin,
        nb_a_integrer: l.lignes.length, stats: l.stats, medias: l.medias, regroupements: l.regroupements, lignes: l.lignes,
      }).select('id, created_at, signature, magasin, nb_a_integrer, medias, regroupements').single();
      if (error) throw error;
      if (etat === S) { S.histo.unshift(data); renderHisto(); }
    } catch (e) {
      if (etat === S) { S.histoErreur = 'Historique non enregistré : ' + (e.message || e); renderHisto(); }
    } finally { histoEnCours = false; }
  }

  async function chargerHisto() {
    const etat = S;
    try {
      const { data, error } = await V().sb.from('vps_listings')
        .select('id, created_at, signature, magasin, nb_a_integrer, medias, regroupements')
        .eq('user_id', V().user.id).eq('campagne', C.id).order('created_at', { ascending: false }).limit(30);
      if (error) throw error;
      if (etat !== S) return;
      etat.histo = data || [];
    } catch (e) {
      if (etat !== S) return;
      etat.histoErreur = 'Historique inaccessible : ' + (e.message || e);
    }
    etat.histoBusy = false;
    renderHisto(); maybeRun();
  }

  function renderHisto() {
    const body = $('histoBody');
    if (S.histoBusy) { body.innerHTML = '<div class="busy_component"><div class="busy_spinner"></div>Chargement…</div>'; return; }
    const err = S.histoErreur ? '<div class="alert_component is-warn" style="margin:0 0 10px">' + esc(S.histoErreur) + '</div>' : '';
    if (!S.histo.length) { body.innerHTML = err + '<div class="histo_empty">Aucun listing pour l\'instant : il s\'enregistre tout seul dès que vos deux regroupements sont déposés.</div>'; return; }
    body.innerHTML = err + '<div class="histo_list">' + S.histo.map(h =>
      '<div class="histo_item">' +
        '<div class="histo_date">' + esc(dateHeure(h.created_at)) + '</div>' +
        '<div class="histo_info"><b>' + fmt(h.nb_a_integrer) + ' produits</b> à intégrer' + (h.magasin ? ' · ' + esc(h.magasin) : '') +
          '<br>' + esc((h.regroupements || []).map(g => g.label + ' : ' + (g.regroupement || g.fileName || '')).join(' + ')) + '</div>' +
        '<div class="histo_actions">' +
          '<button class="button is-small" data-histo="excel" data-id="' + h.id + '" type="button">Excel</button>' +
          '<button class="button is-small" data-histo="pdf" data-id="' + h.id + '" type="button">PDF</button>' +
          '<button class="button is-small" data-histo="pdfEan" data-part="verrou" data-id="' + h.id + '" type="button">EAN Nosica Verrou</button>' +
          '<button class="button is-small" data-histo="pdfEan" data-part="vieux" data-id="' + h.id + '" type="button">EAN Nosica Vieux stock</button>' +
          '<button class="button is-small is-danger" data-histo="suppr" data-id="' + h.id + '" type="button" title="Supprimer de l\'historique">✕</button>' +
        '</div>' +
      '</div>').join('') + '</div>';
  }

  async function actionHisto(action, id, part) {
    const sb = V().sb;
    if (action === 'suppr') {
      if (!confirm('Supprimer ce listing de l\'historique ?')) return;
      const { error } = await sb.from('vps_listings').delete().eq('id', id);
      if (error) { V().toast('Suppression impossible : ' + error.message, true); return; }
      S.histo = S.histo.filter(h => h.id !== id); renderHisto();
      return;
    }
    const { data, error } = await sb.from('vps_listings').select('*').eq('id', id).single();
    if (error || !data) { V().toast('Listing introuvable : ' + (error ? error.message : ''), true); return; }
    window.VpsExports[action]({
      campagne: data.campagne, campNom: V().CAMPAGNES[data.campagne].nom, magasin: data.magasin, date: data.created_at,
      lignes: data.lignes || [], stats: data.stats || {}, medias: data.medias || [], regroupements: data.regroupements || [],
    }, part);
  }

  /* ── Branchements (une seule fois) ────────────────────────── */
  let branche = false;
  function brancher() {
    if (branche) return; branche = true;
    let slotCible = null;
    document.querySelectorAll('.slot_component').forEach(el => {
      const open = () => { if (S.slots[el.dataset.slot] || S.busy[el.dataset.slot]) return; slotCible = el.dataset.slot; $('rgInput').click(); };
      el.addEventListener('click', e => {
        const rm = e.target.closest('[data-remove]');
        if (rm) { retirerSlot(rm.dataset.remove); return; }
        open();
      });
      el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('is-dragover'); });
      el.addEventListener('dragleave', () => el.classList.remove('is-dragover'));
      el.addEventListener('drop', e => {
        e.preventDefault(); e.stopPropagation(); el.classList.remove('is-dragover');
        loadRegroupements([...e.dataTransfer.files], el.dataset.slot);
      });
    });
    $('rgInput').addEventListener('change', e => {
      const files = [...e.target.files]; e.target.value = '';
      if (files.length) loadRegroupements(files, slotCible);
    });
    // dépôt n'importe où sur l'écran de l'outil : rangé automatiquement
    document.addEventListener('dragover', e => e.preventDefault());
    document.addEventListener('drop', e => {
      e.preventDefault();
      if (!S || $('ecranOutil').classList.contains('hide')) return;
      if (e.dataTransfer.files.length) loadRegroupements([...e.dataTransfer.files], null);
    });
    $('histoBody').addEventListener('click', e => {
      const b = e.target.closest('[data-histo]');
      if (b) actionHisto(b.dataset.histo, b.dataset.id, b.dataset.part);
    });
    $('adminChoisir').addEventListener('click', () => $('adminInput').click());
    $('adminInput').addEventListener('change', e => {
      const files = [...e.target.files]; e.target.value = '';
      if (files.length) adminPublier(files);
    });
    $('adminRetirer').addEventListener('click', adminRetirer);
  }

  /* ── Ouverture d'une opération ────────────────────────────── */
  function ouvrir(campId) {
    brancher();
    C = V().CAMPAGNES[campId];
    S = etatVide();
    $('outilTitre').textContent = C.nom + ' — listing à intégrer';
    $('outilVisuel').src = C.visuel; $('outilVisuel').alt = C.nom;
    $('dlIntegration').href = V().cfg.INTEGRATION_EAN_URL;
    if (AFF.uid !== V().user.id) { AFF.uid = V().user.id; AFF.prix = null; AFF.sentSig = ''; }
    setSave('');
    $('adminPanel').classList.toggle('hide', V().user.role !== 'admin');
    $('adminCampNom').textContent = C.nom.toUpperCase();
    $('adminCheck').innerHTML = '';
    renderMedias(); renderSlots(); renderAlertes(); renderResult(); renderHisto();
    chargerMedias(); restaurer(); chargerHisto();
  }

  window.Outil = { ouvrir, statutMedias };
})();
