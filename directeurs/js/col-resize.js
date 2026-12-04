/* GEFEC — colonnes de tableau redimensionnables, dans tous les outils.
   Chaque en-tête de colonne reçoit une poignée sur son bord droit : on la
   glisse pour élargir ou rétrécir la colonne, un double-clic rend la largeur
   automatique. Les largeurs sont mémorisées dans le navigateur, par tableau
   (page + en-têtes), et réappliquées à chaque nouvel affichage : les outils
   redessinent souvent leurs tableaux (innerHTML), un observateur s'en charge.
   Une fois une colonne réglée, le tableau passe en largeurs fixes : les
   champs de saisie occupent toute la largeur de leur colonne.
   Copie identique : directeurs/js/col-resize.js (site directeurs). */
(function () {
  'use strict';
  if (window.__gefecColResize) return;
  window.__gefecColResize = true;

  var KEY = 'GEFEC_COLW';
  var MIN = 36;          // largeur minimale d'une colonne (px)

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
  function save(all) { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {} }

  // styles injectés une seule fois
  function css() {
    if (document.getElementById('colrs-style')) return;
    var s = document.createElement('style');
    s.id = 'colrs-style';
    s.textContent =
      // :where() = aucune priorité : un en-tête « sticky » reste sticky
      ':where(th.colrs-th){position:relative}' +
      '.colrs-grip{position:absolute;top:0;right:0;width:7px;height:100%;cursor:col-resize;z-index:3;user-select:none;touch-action:none}' +
      '.colrs-grip::after{content:"";position:absolute;top:20%;bottom:20%;left:3px;width:1px;background:currentColor;opacity:.25}' +
      '.colrs-grip:hover::after,.colrs-grip.is-drag::after{top:0;bottom:0;width:2px;left:2px;opacity:.9;background:#e30613}' +
      'table.colrs-fixed{table-layout:fixed}' +
      'table.colrs-fixed th,table.colrs-fixed td{overflow:hidden;text-overflow:ellipsis}' +
      'table.colrs-fixed td input:not([type=checkbox]):not([type=radio]),table.colrs-fixed td select,table.colrs-fixed td textarea{width:100%!important;min-width:0!important;max-width:100%!important;box-sizing:border-box}' +
      'body.colrs-dragging,body.colrs-dragging *{cursor:col-resize!important;user-select:none!important}';
    (document.head || document.documentElement).appendChild(s);
  }

  function headCells(table) {
    var row = table.tHead && table.tHead.rows[0];
    return row ? Array.prototype.slice.call(row.cells) : [];
  }
  // identifiant du tableau : page + en-têtes (insensible aux lignes affichées)
  function keyOf(table, ths) {
    var host = table.id || (table.parentElement && table.parentElement.id) || table.className || 'table';
    return location.pathname.split('/').pop() + '|' + host + '|' + ths.map(function (th) { return th.textContent.trim(); }).join('¦');
  }

  // passe le tableau en largeurs fixes : chaque colonne prend la largeur voulue
  function fix(table, ths, widths) {
    var total = 0;
    ths.forEach(function (th, i) {
      var w = widths[i] != null ? widths[i] : th.getBoundingClientRect().width;
      w = Math.max(MIN, Math.round(w));
      th.style.width = w + 'px';
      total += w;
    });
    table.classList.add('colrs-fixed');
    table.style.width = total + 'px';
    table.style.minWidth = total + 'px';
  }
  function unfix(table, ths) {
    ths.forEach(function (th) { th.style.width = ''; });
    table.classList.remove('colrs-fixed');
    table.style.width = ''; table.style.minWidth = '';
  }

  function enhance(table) {
    if (table.__colrs || table.classList.contains('no-resize')) return;
    var ths = headCells(table);
    if (ths.length < 2) return;
    table.__colrs = true;
    css();
    var key = keyOf(table, ths);
    var saved = load()[key];
    if (saved) fix(table, ths, saved);

    ths.forEach(function (th, i) {
      th.classList.add('colrs-th');
      var g = document.createElement('span');
      g.className = 'colrs-grip';
      g.title = 'Glisser pour régler la largeur · double-clic : largeur automatique';
      th.appendChild(g);
      g.addEventListener('click', function (e) { e.stopPropagation(); });
      g.addEventListener('dblclick', function (e) {
        e.preventDefault(); e.stopPropagation();
        var all = load(); delete all[key]; save(all);
        unfix(table, ths);
      });
      g.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        // largeurs actuelles figées avant de commencer
        var widths = ths.map(function (h) { return h.getBoundingClientRect().width; });
        fix(table, ths, widths);
        var startX = e.clientX, startW = widths[i];
        g.classList.add('is-drag');
        document.body.classList.add('colrs-dragging');
        try { g.setPointerCapture(e.pointerId); } catch (x) {}
        function move(ev) {
          widths[i] = Math.max(MIN, startW + ev.clientX - startX);
          fix(table, ths, widths);
        }
        function up() {
          g.removeEventListener('pointermove', move);
          g.removeEventListener('pointerup', up);
          g.removeEventListener('pointercancel', up);
          g.classList.remove('is-drag');
          document.body.classList.remove('colrs-dragging');
          var all = load();
          all[key] = ths.map(function (h) { return Math.round(h.getBoundingClientRect().width); });
          save(all);
        }
        g.addEventListener('pointermove', move);
        g.addEventListener('pointerup', up);
        g.addEventListener('pointercancel', up);
      });
    });
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.tagName === 'TABLE') enhance(root);
    var list = root.querySelectorAll('table');
    for (var i = 0; i < list.length; i++) enhance(list[i]);
  }

  function start() {
    scan(document.body);
    // les outils redessinent leurs tableaux : chaque nouveau tableau est équipé
    new MutationObserver(function (muts) {
      for (var m = 0; m < muts.length; m++) {
        var added = muts[m].addedNodes;
        for (var n = 0; n < added.length; n++) if (added[n].nodeType === 1) scan(added[n]);
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
