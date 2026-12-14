/* ════════════════════════════════════════════════════════════════
   GEFEC — couche « application » de la coque (version 3)
   ────────────────────────────────────────────────────────────────
   · Palette de commandes (Ctrl+K / ⌘K) : aller à n'importe quel écran,
     retrouver un produit des plans publiés par EAN, libellé ou marque,
     lancer une action (thème, actualiser, aide, déconnexion…).
   · Raccourcis clavier (« ? » pour la liste), actifs aussi quand le
     curseur est dans un outil (cadres de même origine).
   · « Quoi de neuf » : présenté une fois à l'administrateur après une
     mise à jour, toujours accessible depuis la palette.
   · Application installable (manifest + service worker sw.js).
   Aucune donnée n'est écrite ici : tout passe par window.GefecConsole
   (admin-console.js) ou par les boutons existants de la coque.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const VERSION = '3.0.0';
  const NEWS_KEY = 'gefec.news.seen';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
  const MOD = isMac ? '⌘' : 'Ctrl';
  const C = () => window.GefecConsole;
  const inConsole = () => document.body.dataset.console === '1';
  const euro = (n) => n == null || !isFinite(n) ? '' : (+n).toFixed(2).replace('.', ',') + ' €';
  const dm = (iso) => { const m = String(iso || '').match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${m[2]}/${m[1]}` : ''; };

  /* ════════════════ PALETTE ════════════════ */
  let pal = null, items = [], sel = 0;

  function build() {
    if (pal) return pal;
    pal = document.createElement('div');
    pal.className = 'palette_component';
    pal.hidden = true;
    pal.setAttribute('role', 'dialog');
    pal.setAttribute('aria-modal', 'true');
    pal.setAttribute('aria-label', 'Palette de commandes');
    pal.innerHTML = `<div class="palette_backdrop" data-close></div>
      <div class="palette_card">
        <div class="palette_field">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input class="palette_input" id="paletteInput" type="text" autocomplete="off" spellcheck="false"
            placeholder="Écran, action, EAN, libellé, marque…" aria-label="Rechercher une commande ou un produit" aria-controls="paletteList">
          <kbd class="kbd_component">Échap</kbd>
        </div>
        <div class="palette_list" id="paletteList" role="listbox"></div>
        <div class="palette_foot"><span><kbd class="kbd_component">↑</kbd><kbd class="kbd_component">↓</kbd> choisir</span><span><kbd class="kbd_component">Entrée</kbd> ouvrir</span><span><kbd class="kbd_component">?</kbd> raccourcis</span></div>
      </div>`;
    document.body.appendChild(pal);
    const inp = $('#paletteInput');
    inp.addEventListener('input', () => { sel = 0; render(); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); run(items[sel]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    pal.addEventListener('mousedown', (e) => { if (e.target.closest('[data-close]')) close(); });
    $('#paletteList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]'); if (b) run(items[+b.dataset.i]);
    });
    $('#paletteList').addEventListener('mousemove', (e) => {
      const b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== sel) { sel = +b.dataset.i; mark(); }
    });
    return pal;
  }

  // toutes les commandes possibles selon le profil connecté
  function commands() {
    const list = [];
    const c = C();
    if (inConsole() && c && c.nav) {
      c.nav.forEach(g => g.items.forEach(i => list.push({ group: 'Aller à', icon: i.icon, label: i.label, hint: g.group, run: () => c.go(i.id) })));
    } else {
      list.push({ group: 'Aller à', icon: '🏠', label: 'Accueil', run: () => window.switchView && window.switchView('home') });
      document.querySelectorAll('#tabNav .tab').forEach(t => list.push({
        group: 'Aller à', icon: '›', label: t.textContent.trim(), run: () => window.switchView && window.switchView(t.dataset.tab) }));
    }
    const dark = document.documentElement.dataset.theme === 'dark';
    list.push({ group: 'Actions', icon: dark ? '☀️' : '🌙', label: dark ? 'Passer en thème clair' : 'Passer en thème sombre', keys: 'Alt T', run: toggleTheme });
    if (inConsole() && c && c.refresh) list.push({ group: 'Actions', icon: '↻', label: 'Actualiser le tableau de bord et les plans', keys: 'Alt R', run: () => { c.refresh(); toast('Données relues'); } });
    if (inConsole() && c && c.openSearch) list.push({ group: 'Actions', icon: '🔍', label: 'Rechercher un produit dans les plans publiés', keys: '/', run: () => c.openSearch('') });
    list.push({ group: 'Actions', icon: '⌨️', label: 'Raccourcis clavier', keys: '?', run: shortcuts });
    if (inConsole()) list.push({ group: 'Actions', icon: '✨', label: `Quoi de neuf dans la version ${VERSION}`, run: news });
    const help = $('#acHelp'); if (help) list.push({ group: 'Actions', icon: '❔', label: 'Aide et support', run: () => help.click() });
    const out = $('#acLogout'); if (out && $('#authChip') && !$('#authChip').hidden) list.push({ group: 'Actions', icon: '⎋', label: 'Se déconnecter', run: () => out.click() });
    return list;
  }

  // produits des plans publiés (console seulement), filtrés par la saisie
  function products(q) {
    const c = C();
    if (!inConsole() || !c || !c.products || q.length < 2) return [];
    const words = norm(q).split(/\s+/).filter(Boolean);
    const out = [];
    for (const p of c.products()) {
      const hay = norm(`${p.ean} ${p.name} ${p.brand}`);
      if (words.every(w => hay.includes(w))) out.push(p);
      if (out.length >= 30) break;
    }
    return out.slice(0, 8).map(p => ({
      group: 'Produits des plans publiés', icon: '🏷',
      label: `${p.name || p.ean}${p.brand ? ' · ' + p.brand : ''}`,
      hint: `${p.planLabel} · ${euro(p.price)}${p.from ? ` · du ${dm(p.from)} au ${dm(p.to)}` : ''}`,
      sub: p.ean, run: () => c.openSearch(p.ean),
    }));
  }

  function render() {
    const q = $('#paletteInput').value.trim();
    const words = norm(q).split(/\s+/).filter(Boolean);
    const cmds = commands().filter(c => words.every(w => norm(c.label + ' ' + (c.hint || '')).includes(w)));
    items = cmds.concat(products(q));
    const list = $('#paletteList');
    if (!items.length) {
      list.innerHTML = `<div class="palette_empty">Rien ne correspond à « ${esc(q)} ».${inConsole() ? '<br>Astuce : tapez au moins 2 caractères d\'un EAN, d\'un libellé ou d\'une marque.' : ''}</div>`;
      return;
    }
    let html = '', grp = '';
    items.forEach((it, i) => {
      if (it.group !== grp) { grp = it.group; html += `<div class="palette_group">${esc(grp)}</div>`; }
      html += `<button class="palette_item" data-i="${i}" role="option" type="button">
        <span class="palette_icon" aria-hidden="true">${esc(it.icon || '›')}</span>
        <span class="palette_text"><span class="palette_label">${esc(it.label)}</span>${it.hint ? `<span class="palette_hint">${esc(it.hint)}</span>` : ''}</span>
        ${it.sub ? `<span class="palette_sub">${esc(it.sub)}</span>` : ''}${it.keys ? `<kbd class="kbd_component">${esc(it.keys)}</kbd>` : ''}</button>`;
    });
    list.innerHTML = html;
    if (sel >= items.length) sel = 0;
    mark();
  }
  function mark() {
    document.querySelectorAll('.palette_item').forEach(b => {
      const on = +b.dataset.i === sel;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) b.scrollIntoView({ block: 'nearest' });
    });
  }
  function move(d) { if (!items.length) return; sel = (sel + d + items.length) % items.length; mark(); }
  function run(it) { if (!it) return; close(); setTimeout(() => it.run(), 0); }
  let lastFocus = null;
  function open(q) {
    build();
    lastFocus = document.activeElement;
    pal.hidden = false;
    document.body.classList.add('is-palette');
    const inp = $('#paletteInput');
    inp.value = q || '';
    sel = 0; render();
    setTimeout(() => inp.focus(), 0);
  }
  function close() {
    if (!pal || pal.hidden) return;
    pal.hidden = true;
    document.body.classList.remove('is-palette');
    try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (e) {}
  }

  /* ════════════════ FENÊTRES : raccourcis, nouveautés ════════════════ */
  function sheet(title, html) {
    const d = document.createElement('div');
    d.className = 'sheet_component';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.innerHTML = `<div class="palette_backdrop" data-close></div><div class="sheet_card">
      <div class="sheet_head"><div class="sheet_title">${title}</div><button class="sheet_close" data-close type="button" aria-label="Fermer">✕</button></div>
      <div class="sheet_body">${html}</div></div>`;
    document.body.appendChild(d);
    const shut = () => { d.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
    document.addEventListener('keydown', onKey, true);
    d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) shut(); });
    setTimeout(() => { const b = $('.sheet_close', d); if (b) b.focus(); }, 0);
    return d;
  }
  function shortcuts() {
    const row = (k, t) => `<div class="keys_row"><span>${t}</span><span>${k.split(' ').map(x => `<kbd class="kbd_component">${esc(x)}</kbd>`).join('')}</span></div>`;
    sheet('⌨️ Raccourcis clavier', `<div class="keys_list">
      ${row(MOD + ' K', 'Ouvrir la palette de commandes')}
      ${inConsole() ? row('/', 'Rechercher un produit dans les plans publiés') : ''}
      ${inConsole() ? row('Alt 1…9', 'Aller directement à un écran du menu') : ''}
      ${inConsole() ? row('Alt R', 'Actualiser le tableau de bord') : ''}
      ${inConsole() ? row('Alt B', 'Replier / déplier le menu latéral') : ''}
      ${row('Alt T', 'Thème clair / sombre')}
      ${row('?', 'Afficher cette liste')}
      ${row('Échap', 'Fermer une fenêtre')}</div>`);
  }
  function news() {
    try { localStorage.setItem(NEWS_KEY, VERSION); } catch (e) {}
    const li = (i, t, d) => `<div class="news_item"><span class="news_icon" aria-hidden="true">${i}</span><div><div class="news_title">${t}</div><div class="news_text">${d}</div></div></div>`;
    sheet(`✨ Quoi de neuf — version ${VERSION}`, `<div class="news_list">
      ${li('🗓', 'La semaine en un coup d\'œil', 'Le tableau de bord montre les 7 prochains jours : offres qui démarrent, offres qui finissent (affiches à retirer), lignes bloquées. Cliquez un jour pour voir le détail.')}
      ${li('⌘', `Palette de commandes (${MOD} K)`, 'Tapez un écran, une action ou un EAN : l\'outil vous y emmène. Les produits des plans publiés s\'affichent avec leur prix et leurs dates.')}
      ${li('⌨️', 'Raccourcis clavier', '« / » pour chercher un produit, Alt + 1…9 pour changer d\'écran, « ? » pour la liste complète.')}
      ${li('📱', 'Sur mobile et tablette', 'Le menu se replie dans un tiroir ; sur ordinateur, Alt + B le replie en icônes pour gagner de la place.')}
      ${li('⬇️', 'Application installable', 'Ajoutez l\'outil à l\'écran d\'accueil ou au bureau : démarrage plus rapide, bibliothèques gardées en cache.')}
      ${li('🔗', 'Liens directs', 'Chaque écran a son adresse (…/#publier, …/#operations) : un favori ouvre directement le bon écran.')}
      ${li('🎨', 'Finitions', 'Nouvelle identité, thème qui suit celui de l\'ordinateur, contrastes et navigation au clavier revus.')}
    </div>`);
  }

  /* ════════════════ RACCOURCIS ════════════════ */
  function toggleTheme() {
    if (window.GefecUI) window.GefecUI.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }
  function typing(t) {
    return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  }
  function onKey(e) {
    const k = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'k') {
      e.preventDefault();
      if (pal && !pal.hidden) close(); else open();
      return;
    }
    if (pal && !pal.hidden) return;
    if (document.querySelector('.sheet_component, .gmodal.open, .gmodal.show')) return;
    const c = C();
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.code === 'KeyT') { e.preventDefault(); toggleTheme(); return; }
      if (inConsole() && c) {
        if (e.code === 'KeyR' && c.refresh) { e.preventDefault(); c.refresh(); toast('Données relues'); return; }
        if (e.code === 'KeyB') { e.preventDefault(); document.body.classList.toggle('is-rail'); try { localStorage.setItem('gefec.rail', document.body.classList.contains('is-rail') ? '1' : ''); } catch (er) {} return; }
        const m = (e.code || '').match(/^Digit([1-9])$/);
        if (m && c.nav) {
          const flat = c.nav.flatMap(g => g.items);
          const it = flat[+m[1] - 1];
          if (it) { e.preventDefault(); c.go(it.id); }
          return;
        }
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || typing(e.target)) return;
    if (e.key === '?') { e.preventDefault(); shortcuts(); return; }
    if (e.key === '/' && inConsole() && c && c.openSearch) { e.preventDefault(); c.openSearch(''); }
  }
  document.addEventListener('keydown', onKey);
  // le curseur dans un outil (cadre de même origine) : les raccourcis suivent
  function hookFrame(f) {
    try {
      const w = f.contentWindow;
      if (!w || w.__gefecKeys) return;
      w.__gefecKeys = true;
      w.addEventListener('keydown', (e) => {
        const k = (e.key || '').toLowerCase();
        if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'k') { e.preventDefault(); open(); }
      });
    } catch (e) { /* cadre d'une autre origine */ }
  }
  function hookFrames() { document.querySelectorAll('iframe').forEach(f => { hookFrame(f); f.addEventListener('load', () => hookFrame(f)); }); }

  /* ════════════════ NOTIFICATION LÉGÈRE ════════════════ */
  function toast(msg) {
    let t = $('#gefecAppToast');
    if (!t) { t = document.createElement('div'); t.id = 'gefecAppToast'; t.className = 'apptoast_component'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('is-show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('is-show'), 2200);
  }

  /* ════════════════ EN-TÊTE ════════════════ */
  function mountTrigger() {
    const right = $('.hero-right');
    if (!right || $('#paletteBtn')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'paletteBtn'; b.className = 'palette_trigger';
    b.setAttribute('aria-label', 'Ouvrir la palette de commandes');
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="palette_trigger-txt">Rechercher…</span><kbd class="kbd_component">${MOD} K</kbd>`;
    b.addEventListener('click', () => open());
    const slot = $('[data-theme-slot]', right);
    right.insertBefore(b, slot || null);
  }

  /* ════════════════ INSTALLATION (PWA) ════════════════ */
  function registerSW() {
    if (!('serviceWorker' in navigator) || navigator.webdriver) return;
    if (!/^https:$/.test(location.protocol) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  function init() {
    mountTrigger();
    hookFrames();
    try { if (localStorage.getItem('gefec.rail') === '1') document.body.classList.add('is-rail'); } catch (e) {}
    // nouveautés : une fois par version, pour l'administrateur
    document.addEventListener('gefec:admin-ready', () => {
      if (navigator.webdriver) return;
      let seen = null; try { seen = localStorage.getItem(NEWS_KEY); } catch (e) {}
      if (seen !== VERSION) setTimeout(news, 900);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  registerSW();

  window.GefecApp = { version: VERSION, open, close, shortcuts, news, toast };
})();
