/* ════════════════════════════════════════════════════════════════
   SITE CAMPAGNES — onglet « Literie »

   Les masques de la centrale associent toujours un matelas ET un sommier,
   alors qu'en magasin le matelas n'est pas forcément exposé sur le sommier
   de l'affiche. Ici, le directeur associe librement :
     1. type d'affiche : fond de rayon, promo (masque PROMO ou DÉSTOCKAGE),
        pub (spot), ensembles & relax ;
     2. un ou plusieurs matelas × un ou plusieurs sommiers (associations) ;
     3. la liste des affiches (mélange de types possible) ;
     4. format A3 / A4 / A5, papier blanc (masque imprimé) ou pré-imprimé.
   Le bon masque est choisi seul : promo si l'une des deux moitiés est en
   promo, fond de rayon sinon. Aucune valorisation n'est nécessaire.

   Données : literie/catalogue.js (window.LITERIE_CATALOGUE) et
   literie/bibliotheque.pdf, générés par scripts/build-literie.js.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const CAT = window.LITERIE_CATALOGUE || null;
  const C = window.LiterieCompose;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const eur = n => n == null ? '' : Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const dims = c => String(c || '').split('x').slice(0, 2).join('x');

  const PREF = 'gefec-literie-v1';
  const ST = { type: 'fdr', variante: 'promo', fmt: 'a4', pap: 'blanc', selM: new Set(), selS: new Set(), qM: '', qS: '', qE: '', panier: [] };
  try {
    const p = JSON.parse(localStorage.getItem(PREF) || '{}');
    ['type', 'variante', 'fmt', 'pap'].forEach(k => { if (p[k]) ST[k] = p[k]; });
    if (Array.isArray(p.panier)) ST.panier = p.panier;
  } catch (e) {}
  const sauver = () => { try { localStorage.setItem(PREF, JSON.stringify({ type: ST.type, variante: ST.variante, fmt: ST.fmt, pap: ST.pap, panier: ST.panier })); } catch (e) {} };

  const M = CAT ? new Map(CAT.matelas.map(x => [x.key, x])) : new Map();
  const S = CAT ? new Map(CAT.sommiers.map(x => [x.key, x])) : new Map();
  const E = CAT ? new Map(CAT.ensembles.map(x => [x.key, x])) : new Map();

  /* ── Version de prix d'une moitié selon le type d'affiche ──── */
  function versionMatelas(m, type) {
    const v = m.versions;
    if (type === 'fdr') return v.fdr || null;
    if (type === 'promo') return v.promo || v.fdr || null;
    if (type === 'pub') return v.pub || null;
    return null;
  }
  function versionSommier(s, type) {
    const v = s.versions;
    if (type === 'fdr') return v.fdr || null;
    if (type === 'promo') return v.promo || v.fdr || null;
    if (type === 'pub') return v.pub || v.fdr || v.promo || null;
    return null;
  }
  const LABEL_TYPE = { fdr: 'Fond de rayon', promo: 'Promo', pub: 'Pub', ens: 'Ensemble' };
  const LABEL_VERS = { fdr: 'Fond de rayon', promo: 'Promo', pub: 'Pub' };
  const LABEL_MASQUE = { N1: 'n°1 Fond de rayon', N2: 'n°2 Promo', N2D: 'n°2 Déstockage', N2D2: 'n°2 Déstockage V2',
    N3: 'n°3 FDR 3 colonnes', N4: 'n°4 Promo 3 colonnes', N5: 'n°5 FDR pack', N6: 'n°6 Promo pack', N7: 'n°7 FDR relax', N8: 'n°8 Promo relax' };

  /* Résolution d'une ligne du panier : calques + masque + libellés */
  function resoudre(l) {
    if (l.kind === 'pair') {
      const m = M.get(l.m), s = S.get(l.s);
      if (!m || !s) return null;
      const vm = versionMatelas(m, l.type), vs = versionSommier(s, l.type);
      if (!vm || !vs) return null;
      const promo = !!(vm.promo || vs.promo);
      const masque = C.masquePour('gamme', promo, l.type === 'promo' ? l.variante : null);
      return { masque, calques: [vm.page, vs.page], promo, vm, vs, m, s };
    }
    const e = E.get(l.e);
    const v = e && e.versions[l.v];
    if (!v) return null;
    return { masque: C.masquePour(v.famille, v.promo), calques: [v.page], promo: v.promo, ve: v, e };
  }

  /* prix principal d'une version (1re case) */
  function prixHtml(v) {
    if (!v || !v.cases || !v.cases.length) return '';
    const c = v.cases[0];
    return '<div class="lit_item-price">' + (c.barre != null ? '<s>' + esc(eur(c.barre)) + '</s>' : '') + esc(eur(c.prix)) +
      '<div class="lit_item-sub">' + esc(c.dim) + '</div></div>';
  }

  /* ── Listes ───────────────────────────────────────────────── */
  function filtre(q, ...txt) { if (!q) return true; const t = norm(txt.join(' ')); return norm(q).split(/\s+/).every(w => t.includes(w)); }

  function renderListes() {
    const t = ST.type;
    const pair = t !== 'ens';
    $('litPickPair').classList.toggle('hide', !pair);
    $('litPairActions').classList.toggle('hide', !pair);
    $('litPickEns').classList.toggle('hide', pair);
    $('litStep2Title').textContent = pair ? 'Matelas et sommiers' : 'Ensembles, packs et relax';
    if (!pair) { renderEnsembles(); return; }

    // matelas, groupés par marque
    let html = '', groupe = null, nM = 0;
    for (const m of CAT.matelas) {
      const v = versionMatelas(m, t);
      if (t === 'pub' && !v) continue;
      if (!filtre(ST.qM, m.nom, m.marque, m.couchage)) continue;
      if (m.marque !== groupe) { groupe = m.marque; html += '<div class="lit_group">' + esc(groupe || 'Autres') + '</div>'; }
      const off = !v;
      const on = !off && ST.selM.has(m.key);
      let badge = '';
      if (t === 'promo') badge = m.versions.promo ? '<span class="lit_badge is-promo">PROMO</span>' : (m.versions.fdr ? '<span class="lit_badge">pas en promo</span>' : '');
      if (off) badge = '<span class="lit_badge">' + (m.versions.promo ? 'promo uniquement' : m.versions.pub ? 'pub uniquement' : 'indisponible') + '</span>';
      html += '<label class="lit_item' + (on ? ' is-checked' : '') + (off ? ' is-off' : '') + '">' +
        '<input type="checkbox" data-lit-m="' + esc(m.key) + '"' + (on ? ' checked' : '') + (off ? ' disabled' : '') + '>' +
        '<span class="lit_item-main"><span class="lit_item-name">' + esc(m.nom) + badge + '</span>' +
        '<span class="lit_item-sub"> · ' + esc(m.couchage) + ' cm' + (m.avec && m.avec.length ? ' · affiche d\'origine avec ' + esc(m.avec.join(', ')) : '') + '</span></span>' +
        prixHtml(v || m.versions.fdr || m.versions.promo || m.versions.pub) + '</label>';
      nM++;
    }
    $('litListM').innerHTML = html || '<div class="lit_empty">Aucun matelas</div>';
    $('litCountM').textContent = ST.selM.size ? ST.selM.size + ' coché' + (ST.selM.size > 1 ? 's' : '') : nM + ' matelas';

    html = ''; let nS = 0;
    for (const s of CAT.sommiers) {
      const v = versionSommier(s, t);
      if (!filtre(ST.qS, s.nom, s.couchage, (s.avec || []).join(' '))) continue;
      const off = !v;
      const on = !off && ST.selS.has(s.key);
      let badge = '';
      if (t === 'promo') badge = s.versions.promo ? '<span class="lit_badge is-promo">PROMO</span>' : (s.versions.fdr ? '<span class="lit_badge">pas en promo</span>' : '');
      if (off) badge = '<span class="lit_badge">' + (s.versions.promo ? 'promo uniquement' : 'indisponible') + '</span>';
      if (s.variante) badge += '<span class="lit_badge is-warn" title="La centrale affiche ce sommier à des prix différents selon l\'affiche">prix ' + s.variante.n + '/' + s.variante.total + '</span>';
      html += '<label class="lit_item' + (on ? ' is-checked' : '') + (off ? ' is-off' : '') + '">' +
        '<input type="checkbox" data-lit-s="' + esc(s.key) + '"' + (on ? ' checked' : '') + (off ? ' disabled' : '') + '>' +
        '<span class="lit_item-main"><span class="lit_item-name">' + esc(s.nom) + badge + '</span>' +
        '<span class="lit_item-sub"> · ' + esc(dims(s.couchage)) + (s.avec && s.avec.length ? ' · vu avec ' + esc(s.avec.join(', ')) : '') + '</span></span>' +
        prixHtml(v || s.versions.fdr || s.versions.promo || s.versions.pub) + '</label>';
      nS++;
    }
    $('litListS').innerHTML = html || '<div class="lit_empty">Aucun sommier</div>';
    $('litCountS').textContent = ST.selS.size ? ST.selS.size + ' coché' + (ST.selS.size > 1 ? 's' : '') : nS + ' sommiers';
    majAssocier();
  }

  function majAssocier() {
    const n = ST.selM.size * ST.selS.size;
    const b = $('litAssocier');
    b.disabled = !n;
    b.textContent = n ? '➕ Associer (' + n + ' affiche' + (n > 1 ? 's' : '') + ')' : '➕ Associer';
  }

  function renderEnsembles() {
    let html = '';
    const FAM = { pack: 'Pack / ensemble', relax: 'Relax', '3col': '3 colonnes' };
    for (const e of CAT.ensembles) {
      if (!filtre(ST.qE, e.nom, e.marque, (e.contenu || []).join(' '))) continue;
      const vs = ['fdr', 'promo', 'pub'].filter(v => e.versions[v]);
      const fam = [...new Set(vs.map(v => FAM[e.versions[v].famille] || ''))].join(' · ');
      html += '<div class="lit_item"><span class="lit_item-main">' +
        '<span class="lit_item-name">' + esc(e.nom) + '</span>' +
        '<span class="lit_item-sub"> · ' + esc([e.marque, fam].filter(Boolean).join(' · ')) + '</span>' +
        (e.contenu && e.contenu.length ? '<div class="lit_item-sub">' + esc(e.contenu.join(' · ')) + '</div>' : '') +
        '<div class="lit_ens-versions">' + vs.map(v => {
          const x = e.versions[v];
          return '<button class="lit_chip" type="button" data-lit-e="' + esc(e.key) + '" data-lit-v="' + v + '">➕ ' + LABEL_VERS[v] +
            (x.dates ? ' <small>(' + esc(x.dates.replace(/^Prix valable /i, '')) + ')</small>' : '') + '</button>';
        }).join('') + '</div></span>' +
        prixHtml(e.versions.promo || e.versions.pub || e.versions.fdr) + '</div>';
    }
    $('litListE').innerHTML = html || '<div class="lit_empty">Aucun ensemble</div>';
  }

  /* ── Panier ───────────────────────────────────────────────── */
  function renderPanier() {
    const P = ST.panier;
    $('litCountP').textContent = P.length ? '(' + P.length + ')' : '';
    $('litVider').classList.toggle('hide', !P.length);
    $('litStep3').className = 'card_step' + (P.length ? ' is-done' : '');
    $('litGen').disabled = !P.length;
    if (!P.length) {
      $('litPanier').innerHTML = '<div class="lit_empty">Aucune affiche. Cochez des matelas et des sommiers puis « Associer », ou ajoutez un ensemble.</div>';
      return;
    }
    let html = '<div class="table_wrap"><table class="lit_basket"><thead><tr><th>#</th><th>Type</th><th>Matelas</th><th>Sommier</th><th>Masque</th><th></th></tr></thead><tbody>';
    P.forEach((l, i) => {
      const r = resoudre(l);
      if (!r) {
        html += '<tr><td>' + (i + 1) + '</td><td colspan="4"><span class="lit_badge is-warn">introuvable dans le catalogue actuel</span></td><td><button class="lit_del" data-lit-del="' + i + '" type="button" aria-label="Retirer">✕</button></td></tr>';
        return;
      }
      const cell = (nom, sub, v) => '<b>' + esc(nom) + '</b>' + (v && v.cases && v.cases[0] ? '<div class="lit_item-sub">' + esc(v.cases[0].dim) + ' · ' +
        (v.cases[0].barre != null ? '<s>' + esc(eur(v.cases[0].barre)) + '</s> ' : '') + esc(eur(v.cases[0].prix)) + (v.promo ? ' <span class="lit_badge is-promo">PROMO</span>' : '') + '</div>' : '') +
        (sub ? '<div class="lit_item-sub">' + esc(sub) + '</div>' : '');
      html += '<tr><td>' + (i + 1) + '</td><td>' + esc(LABEL_TYPE[l.type] || '') + '</td>' +
        (l.kind === 'pair'
          ? '<td>' + cell(r.m.nom, r.m.marque, r.vm) + '</td><td>' + cell(r.s.nom, r.s.variante ? 'prix ' + r.s.variante.n + '/' + r.s.variante.total + ' (vu avec ' + (r.s.avec || []).join(', ') + ')' : '', r.vs) + '</td>'
          : '<td colspan="2">' + cell(r.e.nom + ' — ' + LABEL_VERS[l.v], (r.e.contenu || []).join(' · '), r.ve) + '</td>') +
        '<td><span class="lit_mask' + (r.promo ? ' is-promo' : '') + '">' + esc(LABEL_MASQUE[r.masque] || r.masque) + '</span></td>' +
        '<td><button class="lit_del" data-lit-del="' + i + '" type="button" aria-label="Retirer">✕</button></td></tr>';
    });
    html += '</tbody></table></div>';
    $('litPanier').innerHTML = html;
  }
  function invalider() { $('litResult').innerHTML = ''; }

  /* ── Choix (type, variante, format, papier) ─────────────────── */
  function renderChoix() {
    document.querySelectorAll('[data-lit-type]').forEach(b => b.classList.toggle('is-active', b.dataset.litType === ST.type));
    document.querySelectorAll('[data-lit-var]').forEach(b => b.classList.toggle('is-active', b.dataset.litVar === ST.variante));
    document.querySelectorAll('[data-lit-fmt]').forEach(b => b.classList.toggle('is-active', b.dataset.litFmt === ST.fmt));
    document.querySelectorAll('[data-lit-pap]').forEach(b => b.classList.toggle('is-active', b.dataset.litPap === ST.pap));
    $('litVariant').classList.toggle('hide', ST.type !== 'promo');
    // une variante absente de la bibliothèque n'est pas proposée
    document.querySelectorAll('[data-lit-var]').forEach(b => { b.disabled = !CAT.masques[C.VARIANTES[b.dataset.litVar]]; });
  }

  /* ── Bibliothèque PDF (chargée une fois) ──────────────────── */
  let libP = null;
  function bibliotheque() {
    if (!libP) {
      libP = fetch('literie/bibliotheque.pdf', { cache: 'no-cache' })
        .then(r => { if (!r.ok) throw new Error('bibliothèque Literie introuvable (HTTP ' + r.status + ')'); return r.arrayBuffer(); })
        .then(b => PDFLib.PDFDocument.load(b))
        .catch(e => { libP = null; throw e; });
    }
    return libP;
  }

  async function apercu(bytes, zone) {
    if (!window.pdfjsLib) return;
    const pdf = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
    const n = Math.min(pdf.numPages, 12);
    for (let i = 1; i <= n; i++) {
      const page = await pdf.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const scale = 300 / vp.height * (window.devicePixelRatio || 1);
      const v2 = page.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = Math.round(v2.width); cv.height = Math.round(v2.height);
      cv.style.height = '300px';
      zone.appendChild(cv);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: v2 }).promise;
    }
    if (pdf.numPages > n) zone.insertAdjacentHTML('beforeend', '<div class="text-size-small text-color-secondary" style="align-self:center">+ ' + (pdf.numPages - n) + ' page(s)</div>');
    try { await pdf.destroy(); } catch (e) {}
  }

  async function generer() {
    const btn = $('litGen'); btn.disabled = true;
    const prog = $('litProg'); prog.classList.remove('hide');
    const txt = t => { $('litProgTxt').textContent = t; };
    $('litResult').innerHTML = '';
    try {
      $('litBar').style.width = '15%'; txt('Chargement des masques officiels…');
      const lib = await bibliotheque();
      const affiches = [], ko = [];
      ST.panier.forEach((l, i) => { const r = resoudre(l); if (r) affiches.push({ masque: r.masque, calques: r.calques }); else ko.push(i + 1); });
      if (!affiches.length) throw new Error('aucune affiche valide');
      $('litBar').style.width = '55%'; txt('Composition de ' + affiches.length + ' affiche(s)…');
      const bytes = await C.composer(PDFLib, lib, CAT, affiches, { format: ST.fmt, avecMasque: ST.pap === 'blanc' });
      $('litBar').style.width = '100%';
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const nomF = 'affiches-literie-' + ST.fmt + (ST.pap === 'pre' ? '-preimprime' : '') + '-' + new Date().toISOString().slice(0, 10) + '.pdf';
      const pages = ST.fmt === 'a5' ? Math.ceil(affiches.length / 2) : affiches.length;
      $('litResult').innerHTML =
        '<div class="result_box">' +
          '<div class="result_count">' + affiches.length + '<span> affiche' + (affiches.length > 1 ? 's' : '') + '</span></div>' +
          '<div class="text-color-secondary">' + pages + ' page' + (pages > 1 ? 's' : '') + ' · format ' + ST.fmt.toUpperCase() +
            ' · ' + (ST.pap === 'blanc' ? 'papier blanc (masque inclus)' : 'masque pré-imprimé') + '</div>' +
          '<div class="result_actions">' +
            '<a class="button is-primary" href="' + url + '" target="_blank" rel="noopener">🖨️ Ouvrir et imprimer</a>' +
            '<a class="button" href="' + url + '" download="' + esc(nomF) + '">⬇️ Télécharger le PDF</a>' +
          '</div>' +
          (ST.fmt === 'a3' ? '' : '<div class="text-size-small text-color-secondary margin-top">À l\'impression, choisissez « Taille réelle » (pas « Ajuster »).</div>') +
        '</div>' +
        (ko.length ? '<div class="alert_component is-warn">Ligne(s) ' + ko.join(', ') + ' ignorée(s) : produit absent du catalogue actuel.</div>' : '') +
        '<div class="lit_preview" id="litPreview"></div>';
      await apercu(bytes, $('litPreview'));
    } catch (e) {
      $('litResult').innerHTML = '<div class="alert_component is-bad">Échec : ' + esc(e.message || e) + '</div>';
    } finally {
      prog.classList.add('hide');
      btn.disabled = !ST.panier.length;
    }
  }

  /* ── Événements ───────────────────────────────────────────── */
  let lie = false;
  function lier() {
    if (lie) return; lie = true;
    $('litTypeGrid').addEventListener('click', e => {
      const b = e.target.closest('[data-lit-type]'); if (!b) return;
      ST.type = b.dataset.litType;
      // la sélection reste, sauf ce qui n'existe pas dans ce type
      for (const k of [...ST.selM]) { const m = M.get(k); if (!m || !versionMatelas(m, ST.type)) ST.selM.delete(k); }
      for (const k of [...ST.selS]) { const s = S.get(k); if (!s || !versionSommier(s, ST.type)) ST.selS.delete(k); }
      sauver(); renderChoix(); renderListes();
    });
    $('litVariantChips').addEventListener('click', e => {
      const b = e.target.closest('[data-lit-var]'); if (!b || b.disabled) return;
      ST.variante = b.dataset.litVar; sauver(); renderChoix();
    });
    $('litFmtGrid').addEventListener('click', e => {
      const b = e.target.closest('[data-lit-fmt]'); if (!b) return;
      ST.fmt = b.dataset.litFmt; sauver(); renderChoix(); invalider();
    });
    $('litPapGrid').addEventListener('click', e => {
      const b = e.target.closest('[data-lit-pap]'); if (!b) return;
      ST.pap = b.dataset.litPap; sauver(); renderChoix(); invalider();
    });
    $('litListM').addEventListener('change', e => {
      const k = e.target.dataset.litM; if (!k) return;
      if (e.target.checked) ST.selM.add(k); else ST.selM.delete(k);
      e.target.closest('.lit_item').classList.toggle('is-checked', e.target.checked);
      $('litCountM').textContent = ST.selM.size ? ST.selM.size + ' coché' + (ST.selM.size > 1 ? 's' : '') : '';
      majAssocier();
    });
    $('litListS').addEventListener('change', e => {
      const k = e.target.dataset.litS; if (!k) return;
      if (e.target.checked) ST.selS.add(k); else ST.selS.delete(k);
      e.target.closest('.lit_item').classList.toggle('is-checked', e.target.checked);
      $('litCountS').textContent = ST.selS.size ? ST.selS.size + ' coché' + (ST.selS.size > 1 ? 's' : '') : '';
      majAssocier();
    });
    let tq = null;
    [['litSearchM', 'qM'], ['litSearchS', 'qS'], ['litSearchE', 'qE']].forEach(([id, k]) => $(id).addEventListener('input', e => {
      ST[k] = e.target.value; clearTimeout(tq); tq = setTimeout(renderListes, 120);
    }));
    $('litAssocier').addEventListener('click', () => {
      let n = 0;
      for (const m of CAT.matelas) {            // ordre du catalogue
        if (!ST.selM.has(m.key)) continue;
        for (const s of CAT.sommiers) {
          if (!ST.selS.has(s.key)) continue;
          const l = { kind: 'pair', type: ST.type, variante: ST.type === 'promo' ? ST.variante : null, m: m.key, s: s.key };
          if (ST.panier.some(x => x.kind === 'pair' && x.type === l.type && x.m === l.m && x.s === l.s && x.variante === l.variante)) continue;
          ST.panier.push(l); n++;
        }
      }
      ST.selM.clear(); ST.selS.clear();
      sauver(); renderListes(); renderPanier(); invalider();
      if (window.campToast) window.campToast(n ? n + ' affiche(s) ajoutée(s) ✓' : 'Ces associations sont déjà dans la liste.');
    });
    $('litListE').addEventListener('click', e => {
      const b = e.target.closest('[data-lit-e]'); if (!b) return;
      const l = { kind: 'ens', type: 'ens', e: b.dataset.litE, v: b.dataset.litV };
      if (!ST.panier.some(x => x.kind === 'ens' && x.e === l.e && x.v === l.v)) { ST.panier.push(l); sauver(); renderPanier(); invalider(); }
      if (window.campToast) window.campToast('Ajoutée ✓');
    });
    $('litPanier').addEventListener('click', e => {
      const b = e.target.closest('[data-lit-del]'); if (!b) return;
      ST.panier.splice(+b.dataset.litDel, 1); sauver(); renderPanier(); invalider();
    });
    $('litVider').addEventListener('click', () => { ST.panier = []; sauver(); renderPanier(); invalider(); });
    $('litGen').addEventListener('click', generer);
  }

  window.CampLiterie = {
    disponible: () => !!(CAT && C && window.PDFLib),
    ouvrir() {
      if (!CAT || !C || !window.PDFLib) {
        $('litNotice').innerHTML = '<div class="alert_component is-bad">Outil Literie indisponible : catalogue ou bibliothèque non chargés.</div>';
        return;
      }
      lier();
      $('litNotice').innerHTML = '';
      renderChoix(); renderListes(); renderPanier();
      bibliotheque().catch(() => {});          // préchargement
    },
  };
})();
