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

   Prix : chaque matelas / sommier peut recevoir un nouveau prix par
   dimension, avec ou sans remise (montant en € ou pourcentage, prix
   remisé calculé seul). Écran de confirmation avant enregistrement.
   Avec une remise, l'affiche passe sur le gabarit promo (prix barré,
   pastille « -xx % ») ; sans remise, sur le gabarit fond de rayon.
   Prix enregistrés sur ce poste (localStorage).

   Données : bucket Supabase « literie » (build/catalogue.json et la
   bibliothèque PDF qu'il nomme, publiés depuis la console admin). À
   défaut : literie/catalogue.js + literie/bibliotheque.pdf du site.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  let CAT = window.LITERIE_CATALOGUE || null;
  let SOURCE = { type: 'site', pdf: 'literie/bibliotheque.pdf' };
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

  let M, S, E;
  function indexer() {
    M = CAT ? new Map(CAT.matelas.map(x => [x.key, x])) : new Map();
    S = CAT ? new Map(CAT.sommiers.map(x => [x.key, x])) : new Map();
    E = CAT ? new Map(CAT.ensembles.map(x => [x.key, x])) : new Map();
  }
  indexer();

  /* ── Prix du magasin (saisis dans l'outil) ─────────────────────
     ST.prix['m:clé' | 's:clé'][dimension] = { prix, rt: ''|'eur'|'pct', rv }
       prix : prix de vente (prix de référence quand il y a une remise)
       rt/rv : remise en euros ou en pourcentage */
  const PRIX_KEY = 'gefec-literie-prix-v1';
  try { ST.prix = JSON.parse(localStorage.getItem(PRIX_KEY) || '{}') || {}; } catch (e) { ST.prix = {}; }
  const sauverPrix = () => { try { localStorage.setItem(PRIX_KEY, JSON.stringify(ST.prix)); } catch (e) {} };
  const dk = d => String(d || '').replace(/\s+/g, '').toLowerCase();
  const arr = n => Math.round(n * 100) / 100;
  const aRemise = o => !!(o && o.rt && o.rv > 0);
  const ovDe = (kind, line) => ST.prix[kind + ':' + line.key] || null;
  // prix affiché, prix barré et pourcentage d'une saisie
  function calcul(o) {
    if (!aRemise(o)) return { prix: arr(o.prix), barre: null, pct: null };
    const final = o.rt === 'pct' ? arr(o.prix * (1 - o.rv / 100)) : arr(o.prix - o.rv);
    const pct = o.rt === 'pct' ? Math.round(o.rv) : Math.round((o.prix - final) / o.prix * 100);
    return { prix: final, barre: arr(o.prix), pct: '-' + pct };
  }
  // cases (dimensions) d'une version, prix du magasin appliqués
  function casesAff(v, ov) {
    return (v && v.cases || []).map(c => {
      const o = ov && ov[dk(c.dim)];
      return o ? Object.assign({ dim: c.dim, n: c.n, modif: true }, calcul(o)) : c;
    });
  }
  const promoAff = (v, ov) => casesAff(v, ov).some(c => c.barre != null || c.pct);
  const aBarre = v => !!(v && v.champs && v.champs.some(c => c.r === 'pb'));
  // gabarit selon les prix saisis : remise -> promo (prix barré), sinon fond de rayon
  function gabarit(line, kind, base, type) {
    const ov = ovDe(kind, line);
    if (!ov || !Object.keys(ov).length || !base) return base;
    const V = line.versions;
    if (Object.values(ov).some(aRemise)) return (type === 'pub' ? [V.pub, V.promo] : [V.promo, V.pub]).find(aBarre) || base;
    return aBarre(base) ? (V.fdr || base) : base;
  }
  // textes des champs prix d'une moitié
  const ent = n => String(Math.floor(n + 1e-6));
  const cts = n => String(Math.round((n - Math.floor(n + 1e-6)) * 100)).padStart(2, '0');
  function textes(v, ov) {
    if (!v || !v.champs) return [];
    const parCase = new Map(casesAff(v, ov).map(c => [c.n, c]));
    return v.champs.map(ch => {
      const c = parCase.get(ch.n);
      if (!c || !c.modif) return { champ: ch, texte: ch.v };
      const t = ch.r === 'p' ? ent(c.prix) : ch.r === 'c' ? cts(c.prix)
        : ch.r === 'pb' ? (c.barre != null ? ent(c.barre) : '') : ch.r === 'cb' ? (c.barre != null ? cts(c.barre) : '')
        : ch.r === 'pct' ? (c.pct || '') : ch.v;
      return { champ: ch, texte: t };
    });
  }

  /* ── Version de prix d'une moitié selon le type d'affiche ──── */
  const versionMatelas = (m, type) => gabarit(m, 'm', versionMatelasBase(m, type), type);
  const versionSommier = (s, type) => gabarit(s, 's', versionSommierBase(s, type), type);
  function versionMatelasBase(m, type) {
    const v = m.versions;
    if (type === 'fdr') return v.fdr || null;
    if (type === 'promo') return v.promo || v.fdr || null;
    if (type === 'pub') return v.pub || null;
    return null;
  }
  function versionSommierBase(s, type) {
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
      const om = ovDe('m', m), os = ovDe('s', s);
      const promo = promoAff(vm, om) || promoAff(vs, os);
      const masque = C.masquePour('gamme', promo, l.type === 'promo' || promo ? l.variante : null);
      return { masque, calques: [{ page: vm.page, textes: textes(vm, om) }, { page: vs.page, textes: textes(vs, os) }],
        promo, vm, vs, m, s, om, os };
    }
    const e = E.get(l.e);
    const v = e && e.versions[l.v];
    if (!v) return null;
    return { masque: C.masquePour(v.famille, v.promo), calques: [v.page], promo: v.promo, ve: v, e };
  }

  /* prix principal d'une version (1re case) */
  function prixHtml(v, ov) {
    const cs = casesAff(v, ov);
    if (!cs.length) return '';
    const c = cs[0];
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
      if (ovDe('m', m)) badge += '<span class="lit_badge is-mine">prix magasin</span>';
      html += '<label class="lit_item' + (on ? ' is-checked' : '') + (off ? ' is-off' : '') + '">' +
        '<input type="checkbox" data-lit-m="' + esc(m.key) + '"' + (on ? ' checked' : '') + (off ? ' disabled' : '') + '>' +
        '<span class="lit_item-main"><span class="lit_item-name">' + esc(m.nom) + badge + '</span>' +
        '<span class="lit_item-sub"> · ' + esc(m.couchage) + ' cm' + (m.avec && m.avec.length ? ' · affiche d\'origine avec ' + esc(m.avec.join(', ')) : '') + '</span></span>' +
        prixHtml(v || m.versions.fdr || m.versions.promo || m.versions.pub, ovDe('m', m)) + boutonPrix('m', m) + '</label>';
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
      if (ovDe('s', s)) badge += '<span class="lit_badge is-mine">prix magasin</span>';
      html += '<label class="lit_item' + (on ? ' is-checked' : '') + (off ? ' is-off' : '') + '">' +
        '<input type="checkbox" data-lit-s="' + esc(s.key) + '"' + (on ? ' checked' : '') + (off ? ' disabled' : '') + '>' +
        '<span class="lit_item-main"><span class="lit_item-name">' + esc(s.nom) + badge + '</span>' +
        '<span class="lit_item-sub"> · ' + esc(dims(s.couchage)) + (s.avec && s.avec.length ? ' · vu avec ' + esc(s.avec.join(', ')) : '') + '</span></span>' +
        prixHtml(v || s.versions.fdr || s.versions.promo || s.versions.pub, ovDe('s', s)) + boutonPrix('s', s) + '</label>';
      nS++;
    }
    $('litListS').innerHTML = html || '<div class="lit_empty">Aucun sommier</div>';
    $('litCountS').textContent = ST.selS.size ? ST.selS.size + ' coché' + (ST.selS.size > 1 ? 's' : '') : nS + ' sommiers';
    majAssocier();
  }

  function boutonPrix(kind, line) {
    return '<button class="lit_edit" type="button" data-lit-prix="' + kind + ':' + esc(line.key) + '" title="Modifier les prix de ' + esc(line.nom) + '" aria-label="Modifier les prix de ' + esc(line.nom) + '">✎ Prix</button>';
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
      const cell = (nom, sub, v, ov) => {
        const c = casesAff(v, ov)[0];
        return '<b>' + esc(nom) + '</b>' + (c ? '<div class="lit_item-sub">' + esc(c.dim) + ' · ' +
          (c.barre != null ? '<s>' + esc(eur(c.barre)) + '</s> ' : '') + esc(eur(c.prix)) + (promoAff(v, ov) ? ' <span class="lit_badge is-promo">PROMO</span>' : '') +
          (ov ? ' <span class="lit_badge is-mine">prix magasin</span>' : '') + '</div>' : '') +
          (sub ? '<div class="lit_item-sub">' + esc(sub) + '</div>' : '');
      };
      html += '<tr><td>' + (i + 1) + '</td><td>' + esc(LABEL_TYPE[l.type] || '') + '</td>' +
        (l.kind === 'pair'
          ? '<td>' + cell(r.m.nom, r.m.marque, r.vm, r.om) + '</td><td>' + cell(r.s.nom, r.s.variante ? 'prix ' + r.s.variante.n + '/' + r.s.variante.total + ' (vu avec ' + (r.s.avec || []).join(', ') + ')' : '', r.vs, r.os) + '</td>'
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

  /* ── Modification des prix (saisie puis confirmation) ──────── */
  let PX = null;   // { kind, line, lignes: [{ dim, ref, prix, rt, rv }] }
  const num = v => { const n = Number(String(v == null ? '' : v).replace(/\s|€|%/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };
  const saisie = v => v == null || v === '' ? '' : String(v).replace('.', ',');
  // prix de référence d'une dimension (fond de rayon, à défaut prix barré de la promo)
  function refsDe(line) {
    const out = new Map();
    for (const vk of ['fdr', 'promo', 'pub']) {
      const v = line.versions[vk];
      for (const c of (v && v.cases) || []) {
        const k = dk(c.dim);
        if (!out.has(k)) out.set(k, { dim: c.dim, ref: c.barre != null ? c.barre : c.prix, promo: c.barre != null ? c.prix : null, pct: c.pct });
        else if (vk !== 'fdr' && c.barre != null && out.get(k).promo == null) Object.assign(out.get(k), { promo: c.prix, pct: c.pct });
      }
    }
    return [...out.values()];
  }
  function ouvrirPrix(kind, key) {
    const line = (kind === 'm' ? M : S).get(key);
    if (!line) return;
    const ov = ovDe(kind, line) || {};
    PX = { kind, line, lignes: refsDe(line).map(r => {
      const o = ov[dk(r.dim)];
      return Object.assign({}, r, o ? { prix: o.prix, rt: o.rt || '', rv: o.rv || '' } : { prix: r.ref, rt: '', rv: '' });
    }) };
    renderPrixSaisie();
    const d = $('litPrixDlg');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  function fermerPrix() { const d = $('litPrixDlg'); if (d.close) d.close(); else d.removeAttribute('open'); PX = null; }
  // contrôle d'une ligne : message d'erreur ou résultat
  function verifLigne(l) {
    const prix = num(l.prix);
    if (!(prix > 0)) return { err: 'prix invalide' };
    if (!l.rt || l.rv === '' || l.rv == null) return { res: calcul({ prix }) };
    const rv = num(l.rv);
    if (!(rv > 0)) return { err: 'remise invalide' };
    if (l.rt === 'pct' && rv >= 100) return { err: 'remise ≥ 100 %' };
    if (l.rt === 'eur' && rv >= prix) return { err: 'remise ≥ prix' };
    return { res: calcul({ prix, rt: l.rt, rv }) };
  }
  function resultatHtml(l) {
    const v = verifLigne(l);
    if (v.err) return '<span class="lit_px-err">⚠ ' + esc(v.err) + '</span>';
    const r = v.res;
    return r.barre != null
      ? '<b>' + esc(eur(r.prix)) + '</b> <s>' + esc(eur(r.barre)) + '</s> <span class="lit_badge is-promo">' + esc(r.pct) + ' %</span>'
      : '<b>' + esc(eur(r.prix)) + '</b>';
  }
  function renderPrixSaisie() {
    const { line, kind, lignes } = PX;
    $('litPrixTitre').textContent = (kind === 'm' ? 'Matelas ' : 'Sommier ') + line.nom;
    $('litPrixBody').innerHTML =
      '<p class="text-size-small text-color-secondary">Saisissez le prix de vente. Avec une remise (en € ou en %), le prix saisi devient le prix barré et le prix remisé est calculé : l\'affiche passe sur le masque promo.</p>' +
      '<div class="table_wrap"><table class="lit_basket lit_px"><thead><tr><th>Dimension</th><th>Prix centrale</th><th>Prix de vente</th><th>Remise</th><th>Sur l\'affiche</th></tr></thead><tbody>' +
      lignes.map((l, i) => '<tr>' +
        '<td><b>' + esc(l.dim) + '</b></td>' +
        '<td>' + esc(eur(l.ref)) + (l.promo != null ? '<div class="lit_item-sub">promo ' + esc(eur(l.promo)) + '</div>' : '') + '</td>' +
        '<td><input class="form_input lit_px-in" data-px="prix" data-i="' + i + '" inputmode="decimal" value="' + esc(saisie(l.prix)) + '" aria-label="Prix de vente ' + esc(l.dim) + '"></td>' +
        '<td><div class="lit_px-rem"><input class="form_input lit_px-in" data-px="rv" data-i="' + i + '" inputmode="decimal" placeholder="—" value="' + esc(saisie(l.rv)) + '" aria-label="Remise ' + esc(l.dim) + '">' +
          '<select class="form_input" data-px="rt" data-i="' + i + '" aria-label="Type de remise"><option value="eur"' + (l.rt !== 'pct' ? ' selected' : '') + '>€</option><option value="pct"' + (l.rt === 'pct' ? ' selected' : '') + '>%</option></select></div></td>' +
        '<td data-px-res="' + i + '">' + resultatHtml(l) + '</td></tr>').join('') +
      '</tbody></table></div>';
    $('litPrixReset').classList.toggle('hide', !ovDe(kind, line));
    $('litPrixRetour').classList.add('hide');
    $('litPrixOk').classList.add('hide');
    $('litPrixValider').classList.remove('hide');
  }
  // lignes réellement modifiées (différentes du prix centrale ou avec remise)
  function changements() {
    return PX.lignes.map(l => {
      const v = verifLigne(l);
      if (v.err) return { l, err: v.err };
      const prix = arr(num(l.prix)), rv = l.rt && l.rv !== '' ? num(l.rv) : 0;
      const modif = rv > 0 || Math.abs(prix - l.ref) > 0.004;
      return { l, res: v.res, modif, o: modif ? { prix, rt: rv > 0 ? l.rt : '', rv: rv > 0 ? rv : 0 } : null };
    });
  }
  function renderPrixConfirm() {
    const ch = changements();
    const errs = ch.filter(c => c.err);
    if (errs.length) { if (window.campToast) window.campToast('Corrigez les prix signalés ⚠'); return; }
    const mods = ch.filter(c => c.modif);
    const avant = ovDe(PX.kind, PX.line) || {};
    $('litPrixBody').innerHTML =
      '<div class="alert_component is-warn"><b>Vérifiez les nouveaux prix.</b> Ils seront imprimés tels quels sur les affiches de ce produit.</div>' +
      (mods.length
        ? '<ul class="lit_px-list">' + mods.map(c => {
            const o = avant[dk(c.l.dim)];
            const ancien = o ? calcul(o).prix : (c.l.promo != null && ST.type === 'promo' ? c.l.promo : c.l.ref);
            return '<li><b>' + esc(c.l.dim) + '</b> : <s>' + esc(eur(ancien)) + '</s> → <b class="lit_px-new">' + esc(eur(c.res.prix)) + '</b>' +
              (c.res.barre != null ? ' <span class="text-color-secondary">au lieu de ' + esc(eur(c.res.barre)) + ' (' + esc(c.res.pct) + ' %)</span>' : '') + '</li>';
          }).join('') + '</ul>'
        : '<p>Aucun changement : les prix de la centrale seront utilisés.</p>') +
      (ch.length - mods.length && mods.length ? '<p class="text-size-small text-color-secondary">Autres dimensions : prix de la centrale.</p>' : '');
    $('litPrixValider').classList.add('hide');
    $('litPrixRetour').classList.remove('hide');
    $('litPrixOk').classList.remove('hide');
    $('litPrixOk').textContent = mods.length ? '✔ Confirmer les nouveaux prix' : '✔ Confirmer';
  }
  function enregistrerPrix() {
    const mods = changements().filter(c => c.modif);
    const k = PX.kind + ':' + PX.line.key;
    if (mods.length) ST.prix[k] = Object.fromEntries(mods.map(c => [dk(c.l.dim), c.o]));
    else delete ST.prix[k];
    sauverPrix();
    const nom = PX.line.nom;
    fermerPrix();
    renderListes(); renderPanier(); invalider();
    if (window.campToast) window.campToast(mods.length ? 'Prix de ' + nom + ' enregistrés ✓' : 'Prix de la centrale rétablis pour ' + nom);
  }
  function lierPrix() {
    $('litPrixBody').addEventListener('input', e => {
      const t = e.target, i = t.dataset.i; if (i == null || !PX) return;
      PX.lignes[+i][t.dataset.px] = t.value;
      const cell = document.querySelector('[data-px-res="' + i + '"]');
      if (cell) cell.innerHTML = resultatHtml(PX.lignes[+i]);
    });
    $('litPrixBody').addEventListener('change', e => {
      const t = e.target, i = t.dataset.i; if (i == null || !PX) return;
      PX.lignes[+i][t.dataset.px] = t.value;
      const cell = document.querySelector('[data-px-res="' + i + '"]');
      if (cell) cell.innerHTML = resultatHtml(PX.lignes[+i]);
    });
    $('litPrixValider').addEventListener('click', renderPrixConfirm);
    $('litPrixRetour').addEventListener('click', renderPrixSaisie);
    $('litPrixOk').addEventListener('click', enregistrerPrix);
    $('litPrixAnnuler').addEventListener('click', fermerPrix);
    $('litPrixReset').addEventListener('click', () => {
      if (!PX) return;
      PX.lignes.forEach(l => { l.prix = l.ref; l.rt = ''; l.rv = ''; });
      renderPrixConfirm();
    });
    $('litPrixDlg').addEventListener('cancel', () => { PX = null; });
    const ouvre = e => {
      const b = e.target.closest('[data-lit-prix]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const [kind, ...key] = b.dataset.litPrix.split(':');
      ouvrirPrix(kind, key.join(':'));
    };
    $('litListM').addEventListener('click', ouvre, true);
    $('litListS').addEventListener('click', ouvre, true);
  }

  let libP = null;
  /* ── Catalogue publié par l'administrateur (bucket « literie ») ── */
  let chargeP = null;
  function chargerCatalogue() {
    if (chargeP) return chargeP;
    chargeP = (async () => {
      const sb = window.campSb;
      if (!sb) return;
      try {
        // liste d'abord : pas de requête en erreur quand rien n'est publié
        const { data: l } = await sb.storage.from('literie').list('build', { limit: 100, search: 'catalogue' });
        if (!l || !l.some(o => o.name === 'catalogue.json')) return;
        const { data, error } = await sb.storage.from('literie').download('build/catalogue.json');
        if (error || !data) return;
        const cat = JSON.parse(await data.text());
        if (!cat || !cat.matelas || !cat.bibliotheque) return;
        CAT = cat; window.LITERIE_CATALOGUE = cat; indexer();
        SOURCE = { type: 'supabase', pdf: cat.bibliotheque };
        libP = null;
      } catch (e) { /* copie du site */ }
    })();
    return chargeP;
  }

  /* ── Bibliothèque PDF (chargée une fois) ──────────────────── */
  function bibliotheque() {
    if (!libP) {
      libP = (SOURCE.type === 'supabase'
        ? window.campSb.storage.from('literie').download(SOURCE.pdf).then(({ data, error }) => {
            if (error || !data) throw new Error('bibliothèque Literie introuvable (' + ((error && error.message) || 'vide') + ')');
            return data.arrayBuffer();
          })
        : fetch(SOURCE.pdf, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('bibliothèque Literie introuvable (HTTP ' + r.status + ')'); return r.arrayBuffer(); }))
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
      if (!CAT.police) affiches.forEach(a => a.calques.forEach(c => { if (c.textes) c.textes = []; }));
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
    lierPrix();
  }

  window.CampLiterie = {
    disponible: () => !!(CAT && C && window.PDFLib),
    charger: () => chargerCatalogue(),
    async ouvrir() {
      await chargerCatalogue();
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
