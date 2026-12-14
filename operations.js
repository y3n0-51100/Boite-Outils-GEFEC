/* ════════════════════════════════════════════════════════════════
   OPÉRATIONS COMMERCIALES — outil administrateur
   ────────────────────────────────────────────────────────────────
   Périodes commerciales (nom, du, au, masque PROMO, masque BON PLAN).
   Une offre TV / PEM prend le masque de l'opération qui couvre sa date de
   début : utilisé à l'impression (site directeurs « Campagnes »,
   etiquette.html → gefecBuildCampagne).
   Table Supabase : operations (lecture : tout compte connecté ; écriture :
   administrateur).
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const cfg = window.GEFEC_CONFIG || {};
  let sb = null, ME = null;
  let OPS = [], MASKS = [];

  /* ---------- Outils ---------- */
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const frDate = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
  const parisDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  function addDays(iso, n) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  let toastTimer = null;
  function toast(msg, err) {
    const t = el('toast');
    t.textContent = msg;
    t.classList.toggle('is-error', !!err);
    t.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-show'), 3600);
  }
  function setMsg(id, cls, txt) { const m = el(id); m.className = 'msg' + (cls ? ' is-' + cls : ''); m.textContent = txt || ''; }
  function guard(html) { const g = el('guard'); g.innerHTML = html; g.hidden = false; el('pane').hidden = true; }

  /* La coque a déjà un client Supabase authentifié : on le réutilise. */
  function getSb() {
    try {
      if (window.parent && window.parent !== window && window.parent.GEFEC_SB) return window.parent.GEFEC_SB;
    } catch (e) {}
    if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_KEY) return null;
    return window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: false } });
  }

  /* ---------- Masques (officiels + perso publiés) ---------- */
  async function loadMasks() {
    try {
      const { data, error } = await sb.storage.from('shared').download('masks/manifest.json');
      if (error || !data) return [];
      const j = JSON.parse(await data.text());
      return (Array.isArray(j.masks) ? j.masks : []).map(m => ({ id: m.id, name: m.name, a5: !!m.a5 }));
    } catch (e) { return []; }
  }
  const maskName = (id) => id === 'promo' ? 'PROMO DU MOMENT' : id === 'bonplan' ? 'BON PLAN'
    : ((MASKS.find(m => m.id === id) || {}).name || id + ' (introuvable)');
  function fillMaskSelect(sel, def) {
    const prev = sel.value;
    sel.innerHTML = [['promo', 'PROMO DU MOMENT'], ['bonplan', 'BON PLAN'],
      ...MASKS.map(m => [m.id, m.name + (m.a5 ? '' : ' (A4 seul)')])]
      .map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
    sel.value = [...sel.options].some(o => o.value === prev) ? prev : def;
  }

  /* ---------- Opérations ---------- */
  async function loadOps() {
    const { data, error } = await sb.from('operations').select('*').order('date_from', { ascending: true });
    if (error) { el('opList').innerHTML = `<div class="empty">Erreur : ${esc(error.message)}</div>`; return; }
    OPS = data || [];
    renderOps();
  }
  function opState(op, today) {
    if (op.date_to < today) return ['Terminée', ''];
    if (op.date_from <= today) return ['En cours', 'is-ok'];
    return ['À venir', 'is-info'];
  }
  function renderOps() {
    const today = parisDate();
    renderTimeline(today);
    if (!OPS.length) {
      el('opList').innerHTML = '<div class="empty">Aucune opération : les affiches sortent sur PROMO DU MOMENT / BON PLAN.</div>';
      return;
    }
    // à venir et en cours d'abord, terminées ensuite
    const list = [...OPS].sort((a, b) => (a.date_to < today) - (b.date_to < today) || a.date_from.localeCompare(b.date_from));
    el('opList').innerHTML = list.map(op => {
      const [st, cls] = opState(op, today);
      const overlap = OPS.some(o => o.id !== op.id && o.date_from <= op.date_to && op.date_from <= o.date_to);
      return `<div class="op_item" data-id="${op.id}">
        <div>
          <div class="op_name">${esc(op.name)}</div>
          <div class="op_dates">du ${frDate(op.date_from)} au ${frDate(op.date_to)}${overlap ? ' · <span style="color:var(--warn)">chevauche une autre opération</span>' : ''}</div>
        </div>
        <span class="tag ${cls}">${st}</span>
        <div class="op_masks">
          <span class="tag is-promo" title="Masque des offres PROMO">PROMO → ${esc(maskName(op.mask_promo))}</span>
          <span class="tag is-bonplan" title="Masque des offres BON PLAN">BON PLAN → ${esc(maskName(op.mask_bonplan))}</span>
        </div>
        <div class="op_actions">
          <button class="button is-small" data-edit type="button">Modifier</button>
          <button class="button is-small is-danger" data-del type="button" aria-label="Supprimer">🗑</button>
        </div>
      </div>`;
    }).join('');
    el('opList').querySelectorAll('.op_item').forEach(row => {
      const op = OPS.find(o => String(o.id) === row.dataset.id);
      row.querySelector('[data-edit]').addEventListener('click', () => editOp(op));
      row.querySelector('[data-del]').addEventListener('click', () => delOp(op));
    });
  }
  /* frise : de J-7 à J+60 */
  function renderTimeline(today) {
    const start = addDays(today, -7), span = 68;
    const pos = (iso) => {
      const d = (new Date(iso + 'T12:00:00Z') - new Date(start + 'T12:00:00Z')) / 864e5;
      return Math.max(0, Math.min(100, d / span * 100));
    };
    const visible = OPS.filter(o => o.date_to >= start && o.date_from <= addDays(start, span));
    let ticks = '';
    for (let i = 0; i <= span; i += 7) {
      const d = addDays(start, i);
      ticks += `<span class="timeline_tick" style="left:${i / span * 100}%">${d.slice(8, 10)}/${d.slice(5, 7)}</span>`;
    }
    // une ligne par opération qui chevauche la précédente
    const lanes = [];
    const bars = visible.map(op => {
      let lane = lanes.findIndex(end => end < op.date_from);
      if (lane < 0) { lane = lanes.length; lanes.push(op.date_to); } else lanes[lane] = op.date_to;
      const l = pos(op.date_from), r = pos(addDays(op.date_to, 1));
      return `<div class="timeline_bar ${op.date_to < today ? 'is-past' : ''}" data-id="${op.id}"
        style="left:${l}%;width:${Math.max(r - l, 1.2)}%;top:${7 + lane * 32}px"
        title="${esc(op.name)} — du ${frDate(op.date_from)} au ${frDate(op.date_to)}">${esc(op.name)}</div>`;
    }).join('');
    const h = Math.max(40, 14 + lanes.length * 32);
    el('timeline').innerHTML = `<div class="timeline_scale">${ticks}</div>
      <div class="timeline_track" style="height:${h}px">${bars}
        <div class="timeline_today" style="left:${pos(today)}%"><span class="timeline_today-label">Aujourd'hui</span></div>
      </div>`;
    el('timeline').querySelectorAll('.timeline_bar').forEach(b =>
      b.addEventListener('click', () => editOp(OPS.find(o => String(o.id) === b.dataset.id))));
  }
  function resetOpForm() {
    el('opId').value = ''; el('opName').value = '';
    el('opFrom').value = ''; el('opTo').value = '';
    el('opMaskPromo').value = 'promo'; el('opMaskBonplan').value = 'bonplan';
    el('opSave').textContent = "＋ Ajouter l'opération";
    el('opCancel').hidden = true;
  }
  function editOp(op) {
    if (!op) return;
    el('opId').value = op.id; el('opName').value = op.name;
    el('opFrom').value = op.date_from; el('opTo').value = op.date_to;
    el('opMaskPromo').value = op.mask_promo; el('opMaskBonplan').value = op.mask_bonplan;
    el('opSave').textContent = '✓ Enregistrer les modifications';
    el('opCancel').hidden = false;
    setMsg('opMsg', '', '');
    el('opName').focus();
    el('opForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function saveOp() {
    const id = el('opId').value ? +el('opId').value : null;
    const row = {
      name: String(el('opName').value || '').trim(), date_from: el('opFrom').value, date_to: el('opTo').value,
      mask_promo: el('opMaskPromo').value || 'promo', mask_bonplan: el('opMaskBonplan').value || 'bonplan',
      updated_at: new Date().toISOString(), updated_by: ME.userId,
    };
    try {
      if (!row.name) throw new Error("nom de l'opération manquant");
      if (!row.date_from || !row.date_to) throw new Error('dates manquantes');
      if (row.date_to < row.date_from) throw new Error('la date de fin précède la date de début');
      const { error } = id ? await sb.from('operations').update(row).eq('id', id) : await sb.from('operations').insert(row);
      if (error) throw new Error('opération non enregistrée : ' + error.message);
      setMsg('opMsg', 'ok', id ? 'Opération modifiée ✓' : 'Opération ajoutée ✓');
      resetOpForm();
      await loadOps();
    } catch (e) { setMsg('opMsg', 'err', e.message); }
  }
  async function delOp(op) {
    if (!op || !confirm(`Supprimer l'opération « ${op.name} » ?`)) return;
    const { error } = await sb.from('operations').delete().eq('id', op.id);
    if (error) { toast('Suppression impossible : ' + error.message, true); return; }
    toast('Opération supprimée');
    await loadOps();
  }

  async function reloadAll() {
    MASKS = await loadMasks();
    fillMaskSelect(el('opMaskPromo'), 'promo');
    fillMaskSelect(el('opMaskBonplan'), 'bonplan');
    await loadOps();
  }

  async function init() {
    el('btnReload').addEventListener('click', reloadAll);
    el('opSave').addEventListener('click', saveOp);
    el('opCancel').addEventListener('click', () => { resetOpForm(); setMsg('opMsg', '', ''); });
    el('opForm').addEventListener('submit', (e) => { e.preventDefault(); saveOp(); });
    el('opFrom').addEventListener('change', () => { if (!el('opTo').value || el('opTo').value < el('opFrom').value) el('opTo').value = el('opFrom').value; });

    sb = getSb();
    if (!sb) { guard('<b>Configuration Supabase manquante.</b><br>Vérifiez <code>app-config.js</code>.'); return; }
    let user = null;
    try { ({ data: { user } } = await sb.auth.getUser()); } catch (e) {}
    if (!user) { guard('<b>Session expirée.</b><br>Reconnectez-vous depuis la page d’accueil.'); return; }
    let prof = null;
    try { ({ data: prof } = await sb.from('profiles').select('role').eq('user_id', user.id).single()); } catch (e) {}
    if (!prof || prof.role !== 'admin') { guard("<b>Outil réservé à l'administrateur.</b>"); return; }
    ME = { userId: user.id };
    if (new URLSearchParams(location.search).get('console') === '1') document.body.classList.add('is-console');
    el('pane').hidden = false;
    resetOpForm();
    await reloadAll();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
