/* ════════════════════════════════════════════════════════════════
   CONSOLE ADMIN — « Masques Literie »
   ────────────────────────────────────────────────────────────────
   L'administrateur gère ici les zip de masques Literie de la centrale
   (FDR, promo, pub/spots, masques N1–N8, déstockage) :
     · dépôt d'un ou plusieurs .zip : chaque PDF est analysé (masque,
       fond de rayon, promo, pub, ignoré) et ses produits listés ;
     · « Ajouter et publier » : les PDF du zip partent un par un dans le
       bucket Supabase « literie » (sources/<zip>/ — un zip de plus de
       50 Mo dépasserait la limite d'un fichier Supabase), puis la bibliothèque est reconstruite à
       partir de TOUS les zip en ligne (moteur campagnes/js/literie-build.js)
       et publiée (build/) : les magasins la reçoivent à leur prochaine
       ouverture de l'onglet Literie du site Campagnes ;
     · suppression d'un zip : retiré du bucket, bibliothèque reconstruite.
   Un même nom de PDF présent dans plusieurs zip : le zip le plus récent
   l'emporte. Sans aucun zip en ligne, le site Campagnes utilise sa copie
   intégrée (campagnes/literie/).
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const BUCKET = 'literie';
  const A = () => window.GefecAdmin;
  const sb = () => A().sb;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, err) => { try { A().toast(m, err); } catch (e) {} };
  const frDate = (d) => d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const mo = (n) => (n / 1048576).toFixed(1).replace('.', ',') + ' Mo';
  const TYPE_LABEL = { masque: 'Masques', fdr: 'Fond de rayon', promo: 'Promo', pub: 'Pub (spots)', ignore: 'Ignorés' };
  const TYPE_TAG = { masque: 'is-info', fdr: 'is-ok', promo: 'is-warn', pub: 'is-info', ignore: 'is-bad' };

  /* ── Bibliothèques chargées à la demande ─────────────────────── */
  const charges = {};
  function script(src) {
    if (!charges[src]) charges[src] = new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => ko(new Error('chargement impossible : ' + src));
      document.head.appendChild(s);
    });
    return charges[src];
  }
  async function moteurs() {
    await Promise.all([script('vendor/jszip.min.js'), script('vendor/pdf-lib.min.js'), script('campagnes/js/literie-build.js')]);
  }

  /* ── État ────────────────────────────────────────────────────── */
  const ST = { manifest: null, attente: [], busy: false, etape: '' };

  async function lireManifest() {
    const { data: l } = await sb().storage.from(BUCKET).list('build', { limit: 100, search: 'manifest' });
    if (!l || !l.some(o => o.name === 'manifest.json')) return { sources: [], build: null };
    const { data, error } = await sb().storage.from(BUCKET).download('build/manifest.json');
    if (error || !data) return { sources: [], build: null };
    try { return JSON.parse(await data.text()); } catch (e) { return { sources: [], build: null }; }
  }

  // PDF d'un zip (dossiers ignorés, fichiers système macOS exclus)
  async function pdfsDuZip(blob) {
    const zip = await JSZip.loadAsync(blob);
    const out = [];
    for (const e of Object.values(zip.files)) {
      if (e.dir || /(^|\/)(__MACOSX|\._)/.test(e.name) || !/\.pdf$/i.test(e.name)) continue;
      out.push({ nom: e.name.split('/').pop(), chemin: e.name, octets: await e.async('uint8array') });
    }
    return out;
  }
  const resume = (fichiers) => {
    const n = { masque: 0, fdr: 0, promo: 0, pub: 0, ignore: 0 };
    for (const f of fichiers) n[f.type] = (n[f.type] || 0) + 1;
    return n;
  };
  // dossier des PDF d'un zip dans le bucket : sources/<nom du zip sans .zip>/
  const dossierDe = (nomZip) => 'sources/' + nomSur(String(nomZip).replace(/\.zip$/i, '')) + '/';
  const nomSur = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_');

  /* ── Écran ───────────────────────────────────────────────────── */
  function html() {
    return `<header class="k_toolhead">
        <div class="k_toolhead-icon" aria-hidden="true">🛏️</div>
        <div class="k_toolhead-text">
          <h1 class="k_toolhead-title">Masques Literie</h1>
          <div class="k_toolhead-sub">Les zip de la centrale (fond de rayon, promo, pub, masques N1–N8) alimentent l'onglet Literie du site Campagnes. Chaque zip déposé est analysé, puis la bibliothèque est reconstruite et publiée pour tous les magasins.</div>
        </div>
      </header>
      <div class="page_container">
        <label class="drop_component" id="litDrop">
          <input type="file" id="litInput" multiple accept=".zip,application/zip" hidden>
          <div class="drop_title">Glissez ici les .zip de masques Literie</div>
          <div class="drop_hint">ou cliquez pour les choisir — chaque PDF est reconnu : masque, fond de rayon, promo, pub</div>
        </label>
        <div id="litAttente" style="display:flex;flex-direction:column;gap:14px"></div>
        <div class="lit_adm-prog" id="litProg" hidden>
          <div class="lit_adm-prog-head"><span id="litEtape"></span><b id="litPct"></b></div>
          <div class="lit_adm-prog-bar"><span id="litBar"></span></div>
        </div>
        <div class="section_title">En ligne chez les magasins</div>
        <div id="litEnLigne" style="display:flex;flex-direction:column;gap:14px"><div class="status_line">Chargement…</div></div>
      </div>`;
  }

  function bind(root) {
    const drop = $('#litDrop', root), input = $('#litInput', root);
    input.addEventListener('change', () => { if (input.files.length) ajouter([...input.files]); input.value = ''; });
    ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('is-over'); }));
    drop.addEventListener('drop', e => { if (e.dataTransfer.files.length) ajouter([...e.dataTransfer.files]); });
    root.addEventListener('click', onClick);
  }

  function etape(t, frac) {
    ST.etape = t || '';
    const box = $('#litProg'); if (!box) return;
    box.hidden = !t;
    $('#litEtape').textContent = t || '';
    // frac : avancement 0..1 de l'étape ; absent = étape sans mesure (barre animée)
    const bar = $('#litBar'), pct = $('#litPct');
    const mesure = typeof frac === 'number' && isFinite(frac);
    box.classList.toggle('is-indet', !!t && !mesure);
    bar.style.width = mesure ? Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%' : '';
    pct.textContent = mesure ? Math.round(frac * 100) + ' %' : '';
  }

  /* Tableau d'analyse d'un zip : comptes par type, puis fichiers par type */
  function analyseHtml(fichiers, ouvert) {
    const n = resume(fichiers);
    const tags = Object.keys(TYPE_LABEL).filter(t => n[t]).map(t => `<span class="tag_component ${TYPE_TAG[t]}">${n[t]} ${esc(TYPE_LABEL[t])}</span>`).join(' ');
    const parType = Object.keys(TYPE_LABEL).filter(t => n[t]).map(t => {
      const fs = fichiers.filter(f => f.type === t);
      return `<div class="lit_adm-type"><b>${esc(TYPE_LABEL[t])}</b> (${fs.length})<ul>${fs.map(f =>
        `<li>${esc(f.nom)}${f.id ? ` — <b>${esc(f.id)}</b>` : ''}${f.promo ? ' <span class="tag_component is-warn">prix barré</span>' : ''}` +
        `${f.produits && f.produits.length ? `<div class="fix_reason">${esc(f.produits.join(' · '))}</div>` : ''}` +
        `${f.raison ? `<div class="fix_reason">${esc(f.raison)}</div>` : ''}</li>`).join('')}</ul></div>`;
    }).join('');
    return `<div class="lit_adm-tags">${tags || '<span class="tag_component is-bad">aucun PDF</span>'}</div>
      <details${ouvert ? ' open' : ''}><summary>Détail des ${fichiers.length} fichier(s)</summary><div class="lit_adm-detail">${parType}</div></details>`;
  }

  function renderAttente() {
    const host = $('#litAttente'); if (!host) return;
    if (!ST.attente.length) { host.innerHTML = ''; return; }
    const pret = ST.attente.every(z => z.fichiers);
    host.innerHTML = `<div class="page_head"><div class="section_title" style="margin:0">À ajouter</div>
        <div class="plan_actions"><button class="button_component" data-lit-annuler type="button"${ST.busy ? ' disabled' : ''}>Annuler</button>
        <button class="button_component is-primary" data-lit-publier type="button"${!pret || ST.busy ? ' disabled' : ''}>Ajouter et publier</button></div></div>` +
      ST.attente.map((z, i) => {
        const deja = (ST.manifest && ST.manifest.sources || []).some(s => s.chemin === dossierDe(z.file.name));
        return `<div class="plan_card"><div class="plan_head"><span class="plan_name">🗜️ ${esc(z.file.name)}</span>
          <span class="plan_meta">${mo(z.file.size)}${deja ? ' · remplace le zip du même nom' : ''}</span>
          <div class="plan_actions"><button class="button_component is-small" data-lit-retirer="${i}" type="button"${ST.busy ? ' disabled' : ''}>✕</button></div></div>
          <div class="plan_body">${z.erreur ? `<div class="status_line is-bad">${esc(z.erreur)}</div>` : z.fichiers ? analyseHtml(z.fichiers, true) : '<div class="status_line">Analyse…</div>'}</div></div>`;
      }).join('');
  }

  function renderEnLigne() {
    const host = $('#litEnLigne'); if (!host) return;
    const m = ST.manifest;
    if (!m) { host.innerHTML = '<div class="status_line">Chargement…</div>'; return; }
    const b = m.build;
    let h = '';
    if (b) {
      h += `<div class="plan_card"><div class="plan_head"><span class="plan_name">Bibliothèque publiée</span>
        <span class="plan_meta">le ${esc(frDate(b.date))} · ${b.matelas} matelas · ${b.sommiers} sommiers · ${b.ensembles} ensembles · masques ${esc((b.masques || []).join(', '))} · ${mo(b.taille || 0)}</span>
        <div class="plan_actions"><button class="button_component is-small" data-lit-rebuild type="button"${ST.busy || !m.sources.length ? ' disabled' : ''}>Reconstruire</button></div></div>` +
        (b.alertes && b.alertes.length ? `<div class="plan_body"><details><summary>${b.alertes.length} remarque(s) de la construction</summary><ul class="plan_issues">${b.alertes.map(a => `<li class="warn">${esc(a)}</li>`).join('')}</ul></details></div>` : '') +
        '</div>';
    } else {
      h += '<div class="status_line">Aucun zip en ligne : le site Campagnes utilise la bibliothèque intégrée au site (masques livrés avec l\'outil).</div>';
    }
    for (const s of m.sources || []) {
      h += `<div class="plan_card"><div class="plan_head"><span class="plan_name">🗜️ ${esc(s.nom)}</span>
        <span class="plan_meta">ajouté le ${esc(frDate(s.ajoute))} · ${mo(s.taille || 0)}</span>
        <div class="plan_actions"><button class="button_component is-small" data-lit-suppr="${esc(s.chemin)}" type="button"${ST.busy ? ' disabled' : ''}>Supprimer</button></div></div>
        <div class="plan_body">${analyseHtml(s.fichiers || [], false)}</div></div>`;
    }
    host.innerHTML = h;
  }

  /* ── Dépôt : analyse locale de chaque zip ─────────────────────── */
  async function ajouter(files) {
    const zips = files.filter(f => /\.zip$/i.test(f.name));
    if (zips.length < files.length) toast('Seuls les fichiers .zip sont acceptés ici', true);
    if (!zips.length) return;
    for (const f of zips) ST.attente.push({ file: f, fichiers: null });
    renderAttente();
    try { await moteurs(); } catch (e) { toast(e.message, true); return; }
    for (const z of ST.attente.filter(x => !x.fichiers && !x.erreur)) {
      try {
        etape(`Ouverture de ${z.file.name} (${mo(z.file.size)})…`);
        const pdfs = await pdfsDuZip(z.file);
        if (!pdfs.length) throw new Error('aucun PDF dans ce zip');
        z.pdfs = pdfs;
        const res = [];
        for (let i = 0; i < pdfs.length; i++) {
          etape(`Analyse de ${z.file.name} : ${i + 1}/${pdfs.length} — ${pdfs[i].nom}`, i / pdfs.length);
          res.push(Object.assign({ chemin: pdfs[i].chemin }, await LiterieBuild.analyserPdf(PDFLib, pdfs[i].nom, pdfs[i].octets)));
        }
        z.fichiers = res;
      } catch (e) { z.erreur = 'Zip illisible : ' + ((e && e.message) || e); }
      renderAttente();
    }
    if (!ST.busy) etape('');
  }

  /* ── Reconstruction et publication ────────────────────────────── */
  async function reconstruire(sources, nouveaux) {
    // nouveaux : Map chemin -> Blob déjà en mémoire (zip qu'on vient d'ajouter)
    const tous = [];
    const parNom = new Map();
    // du plus ancien au plus récent : un même PDF est pris dans le zip le plus récent
    const ordre = sources.slice().sort((a, b) => String(a.ajoute).localeCompare(String(b.ajoute)));
    for (let i = 0; i < ordre.length; i++) {
      const s = ordre[i];
      etape(`Lecture des fichiers en ligne (${i + 1}/${ordre.length}) : ${s.nom}…`, i / ordre.length);
      let pdfs = nouveaux && nouveaux.get(s.chemin);
      if (!pdfs) {
        pdfs = [];
        if (s.chemin.endsWith('/')) {
          // PDF déposés un par un (sources/<zip>/…)
          for (const chemin of s.pdfs || []) {
            const { data, error } = await sb().storage.from(BUCKET).download(chemin);
            if (error || !data) throw new Error('PDF introuvable dans le bucket : ' + chemin);
            pdfs.push({ nom: chemin.split('/').pop(), chemin, octets: new Uint8Array(await data.arrayBuffer()) });
          }
        } else {
          // ancien format : zip entier
          const { data, error } = await sb().storage.from(BUCKET).download(s.chemin);
          if (error || !data) throw new Error('zip introuvable dans le bucket : ' + s.nom);
          pdfs = await pdfsDuZip(data);
        }
      }
      for (const p of pdfs) parNom.set(p.nom.toLowerCase(), p);
    }
    tous.push(...parNom.values());
    if (!tous.length) throw new Error('aucun PDF dans les zip en ligne');
    const res = await LiterieBuild.construire(PDFLib, tous, {
      progres: (i, n, nom) => i < n ? etape(`Construction de la bibliothèque : ${i + 1}/${n} — ${nom}`, i / n) : etape('Assemblage et dédoublonnage…'),
    });
    if (!res.catalogue.matelas.length && !res.catalogue.ensembles.length) throw new Error('aucune affiche Literie reconnue');
    etape('Publication de la bibliothèque (' + mo(res.pdf.length) + ')…');
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    const pdfPath = `build/bibliotheque-${stamp}.pdf`;
    let r = await sb().storage.from(BUCKET).upload(pdfPath, new Blob([res.pdf], { type: 'application/pdf' }), { upsert: true, contentType: 'application/pdf', cacheControl: '31536000' });
    if (r.error) throw new Error('envoi de la bibliothèque : ' + r.error.message);
    const catalogue = Object.assign({}, res.catalogue, { bibliotheque: pdfPath });
    const manifest = {
      maj: new Date().toISOString(),
      sources,
      build: {
        date: catalogue.genere, pdf: pdfPath, taille: res.pdf.length,
        matelas: catalogue.matelas.length, sommiers: catalogue.sommiers.length, ensembles: catalogue.ensembles.length,
        masques: Object.keys(catalogue.masques), alertes: res.alertes,
      },
    };
    const json = (o) => new Blob([JSON.stringify(o)], { type: 'application/json' });
    r = await sb().storage.from(BUCKET).upload('build/catalogue.json', json(catalogue), { upsert: true, contentType: 'application/json', cacheControl: '0' });
    if (r.error) throw new Error('envoi du catalogue : ' + r.error.message);
    r = await sb().storage.from(BUCKET).upload('build/manifest.json', json(manifest), { upsert: true, contentType: 'application/json', cacheControl: '0' });
    if (r.error) throw new Error('envoi du manifeste : ' + r.error.message);
    // anciennes bibliothèques
    const { data: liste } = await sb().storage.from(BUCKET).list('build', { limit: 200 });
    const vieux = (liste || []).map(o => 'build/' + o.name).filter(p => /^build\/bibliotheque-.*\.pdf$/.test(p) && p !== pdfPath);
    if (vieux.length) await sb().storage.from(BUCKET).remove(vieux);
    return manifest;
  }

  async function publier() {
    if (ST.busy) return;
    ST.busy = true; renderAttente(); renderEnLigne();
    try {
      await moteurs();
      const m = ST.manifest || await lireManifest();
      const sources = (m.sources || []).slice();
      const nouveaux = new Map();
      const aRetirer = [];
      for (const z of ST.attente.filter(x => x.fichiers)) {
        const chemin = dossierDe(z.file.name);
        // seuls les PDF utiles sont gardés (les fichiers « ignorés » ne servent pas)
        const utiles = new Set(z.fichiers.filter(f => f.type !== 'ignore').map(f => f.chemin));
        const pdfs = z.pdfs.filter(p => utiles.has(p.chemin));
        const trop = pdfs.find(p => p.octets.length > 49 * 1048576);
        if (trop) throw new Error(`« ${trop.nom} » fait ${mo(trop.octets.length)} : un fichier ne peut pas dépasser 50 Mo`);
        // un même nom de PDF peut exister dans deux dossiers du zip : nom unique
        const vus = new Set(), chemins = [];
        for (const p of pdfs) {
          let n = nomSur(p.nom), k = 2;
          while (vus.has(n.toLowerCase())) n = nomSur(p.nom).replace(/(\.pdf)?$/i, '-' + (k++) + '.pdf');
          vus.add(n.toLowerCase()); chemins.push(chemin + n);
        }
        // envoi 4 par 4, barre au poids envoyé
        const total = pdfs.reduce((t, p) => t + p.octets.length, 0) || 1;
        let fait = 0, octets = 0;
        const avance = () => etape(`Envoi de ${z.file.name} : ${fait}/${pdfs.length} PDF (${mo(octets)} / ${mo(total)})`, octets / total);
        avance();
        for (let i = 0; i < pdfs.length; i += 4) {
          await Promise.all(pdfs.slice(i, i + 4).map(async (p, j) => {
            const r = await sb().storage.from(BUCKET).upload(chemins[i + j], new Blob([p.octets], { type: 'application/pdf' }), { upsert: true, contentType: 'application/pdf', cacheControl: '0' });
            if (r.error) throw new Error('envoi de ' + p.nom + ' : ' + r.error.message);
            fait++; octets += p.octets.length; avance();
          }));
        }
        nouveaux.set(chemin, pdfs);
        const i = sources.findIndex(x => x.chemin === chemin);
        // zip du même nom remplacé : ses anciens PDF absents du nouveau seront retirés
        if (i >= 0) aRetirer.push(...(sources[i].pdfs || []).filter(c => !chemins.includes(c)));
        const s = { nom: z.file.name, chemin, pdfs: chemins, taille: z.file.size, ajoute: new Date().toISOString(), resume: resume(z.fichiers), fichiers: z.fichiers };
        if (i >= 0) sources[i] = s; else sources.push(s);
      }
      ST.manifest = await reconstruire(sources, nouveaux);
      if (aRetirer.length) await sb().storage.from(BUCKET).remove(aRetirer);
      ST.attente = [];
      toast('Bibliothèque Literie publiée ✓ — ' + ST.manifest.build.matelas + ' matelas, ' + ST.manifest.build.sommiers + ' sommiers');
    } catch (e) {
      toast('Échec : ' + ((e && e.message) || e), true);
      ST.manifest = await lireManifest().catch(() => ST.manifest);
    } finally {
      ST.busy = false; etape(''); renderAttente(); renderEnLigne();
    }
  }

  async function supprimer(chemin) {
    const m = ST.manifest; if (!m || ST.busy) return;
    const s = (m.sources || []).find(x => x.chemin === chemin); if (!s) return;
    if (!confirm(`Supprimer « ${s.nom} » ?\nLa bibliothèque Literie sera reconstruite sans ce zip pour tous les magasins.`)) return;
    ST.busy = true; renderAttente(); renderEnLigne();
    try {
      await moteurs();
      const reste = m.sources.filter(x => x.chemin !== chemin);
      if (reste.length) ST.manifest = await reconstruire(reste);
      else {
        // plus aucun zip : on retire la bibliothèque publiée (copie du site utilisée)
        const { data: liste } = await sb().storage.from(BUCKET).list('build', { limit: 200 });
        const tout = (liste || []).map(o => 'build/' + o.name);
        if (tout.length) await sb().storage.from(BUCKET).remove(tout);
        ST.manifest = { sources: [], build: null };
      }
      const r = await sb().storage.from(BUCKET).remove(chemin.endsWith('/') ? (s.pdfs || []) : [chemin]);
      if (r.error) throw new Error(r.error.message);
      toast('« ' + s.nom + ' » supprimé ✓');
    } catch (e) {
      toast('Échec : ' + ((e && e.message) || e), true);
      ST.manifest = await lireManifest().catch(() => ST.manifest);
    } finally {
      ST.busy = false; etape(''); renderAttente(); renderEnLigne();
    }
  }

  async function rebuild() {
    const m = ST.manifest; if (!m || !m.sources.length || ST.busy) return;
    ST.busy = true; renderEnLigne();
    try { await moteurs(); ST.manifest = await reconstruire(m.sources); toast('Bibliothèque Literie reconstruite ✓'); }
    catch (e) { toast('Échec : ' + ((e && e.message) || e), true); }
    finally { ST.busy = false; etape(''); renderAttente(); renderEnLigne(); }
  }

  function onClick(e) {
    const t = e.target.closest('[data-lit-publier],[data-lit-annuler],[data-lit-retirer],[data-lit-suppr],[data-lit-rebuild]');
    if (!t || t.disabled) return;
    if (t.hasAttribute('data-lit-publier')) publier();
    else if (t.hasAttribute('data-lit-annuler')) { ST.attente = []; renderAttente(); }
    else if (t.hasAttribute('data-lit-retirer')) { ST.attente.splice(+t.dataset.litRetirer, 1); renderAttente(); }
    else if (t.hasAttribute('data-lit-suppr')) supprimer(t.dataset.litSuppr);
    else if (t.hasAttribute('data-lit-rebuild')) rebuild();
  }

  async function refresh() {
    if (ST.busy) return;
    try { ST.manifest = await lireManifest(); } catch (e) { ST.manifest = { sources: [], build: null }; }
    renderEnLigne(); renderAttente();
  }

  window.AdminLiterie = { html, bind, refresh };
})();
