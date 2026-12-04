/* Faux client Supabase (navigateur) pour tester le site directeurs sans réseau.
   Remplace vendor/supabase.js pendant les tests (tests/directeurs.js).
   Base, fichiers et session gardés dans sessionStorage : ils survivent à un
   rechargement de page, comme la vraie sauvegarde. RLS non simulée. */
(function () {
  const KEY = '__mockdb';
  const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
  const unb64 = s => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const load = () => JSON.parse(sessionStorage.getItem(KEY) || 'null');
  let DB = load() || (window.__MOCK_SEED ? window.__MOCK_SEED() : { users: [], tables: {}, files: {}, session: null });
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(DB));
  save();
  window.__mock = { get db() { return DB; }, save };
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  const PK = { shared_docs: ['id'], profiles: ['user_id'], vps_regroupements: ['user_id', 'campagne', 'slot'], vps_listings: ['id'], vps_prix: ['user_id', 'ean'] };
  const same = (t, a, b) => (PK[t] || ['id']).every(k => a[k] === b[k]);

  function from(t) {
    const rows = () => (DB.tables[t] = DB.tables[t] || []);
    const filt = []; let op = 'select', payload = null, single = 0, order = null, lim = null, rng = null, ret = false;
    const match = r => filt.every(([k, v]) => r[k] === v);
    const q = {
      select() { if (op !== 'select') ret = true; return q; },
      eq(k, v) { filt.push([k, v]); return q; },
      order(k, o) { order = [k, !!(o && o.ascending === false)]; return q; },
      limit(n) { lim = n; return q; },
      range(a, b) { rng = [a, b]; return q; },
      insert(p) { op = 'insert'; payload = p; return q; },
      upsert(p) { op = 'upsert'; payload = p; return q; },
      update(p) { op = 'update'; payload = p; return q; },
      delete() { op = 'delete'; return q; },
      single() { single = 1; return q; },
      maybeSingle() { single = 2; return q; },
      then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
    };
    function out(list) {
      if (!single) return { data: list, error: null };
      if (!list.length) return single === 1 ? { data: null, error: { message: 'aucune ligne' } } : { data: null, error: null };
      return { data: list[0], error: null };
    }
    function run() {
      let res = [];
      if (op === 'select') {
        res = rows().filter(match);
        if (order) res.sort((a, b) => (a[order[0]] < b[order[0]] ? -1 : 1) * (order[1] ? -1 : 1));
        if (lim) res = res.slice(0, lim);
        if (rng) res = res.slice(rng[0], rng[1] + 1);
        res = JSON.parse(JSON.stringify(res));
      } else if (op === 'insert' || op === 'upsert') {
        for (const p0 of [].concat(payload)) {
          const p = Object.assign({}, p0);
          if (t === 'vps_listings') { p.id = p.id || uuid(); p.created_at = p.created_at || new Date().toISOString(); }
          const i = op === 'upsert' ? rows().findIndex(r => same(t, r, p)) : -1;
          if (i >= 0) rows()[i] = Object.assign(rows()[i], p); else rows().push(p);
          res.push(p);
        }
      } else if (op === 'update') {
        rows().filter(match).forEach(r => { Object.assign(r, payload); res.push(r); });
      } else if (op === 'delete') {
        DB.tables[t] = rows().filter(r => !match(r));
      }
      save();
      return out(op === 'select' || ret ? res : []);
    }
    return q;
  }

  const storage = {
    from(bucket) {
      const key = p => bucket + '::' + p;
      return {
        async list(dir) {
          const pre = key(dir + '/');
          return { data: Object.keys(DB.files).filter(k => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(k => ({ name: k.slice(pre.length), id: k })), error: null };
        },
        async download(p) {
          const f = DB.files[key(p)];
          return f ? { data: new Blob([unb64(f.b64)], { type: f.type }), error: null } : { data: null, error: { message: 'introuvable' } };
        },
        async upload(p, file, opts) {
          DB.files[key(p)] = { b64: b64(await file.arrayBuffer()), type: (opts && opts.contentType) || file.type || '' };
          save(); return { data: { path: p }, error: null };
        },
        async remove(paths) { paths.forEach(p => delete DB.files[key(p)]); save(); return { data: [], error: null }; },
      };
    },
  };

  const auth = {
    async signInWithPassword({ email, password }) {
      const u = DB.users.find(x => x.email === email && x.password === password);
      if (!u) return { data: null, error: { message: 'Invalid login credentials' } };
      DB.session = { user: { id: u.id, email: u.email } }; save();
      return { data: DB.session, error: null };
    },
    async getSession() { return { data: { session: DB.session }, error: null }; },
    async getUser() { return { data: { user: DB.session ? DB.session.user : null }, error: null }; },
    async signOut() { DB.session = null; save(); return { error: null }; },
  };

  // fonction Edge « vps-signup » simulée
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, init) => {
    if (String(url).includes('/functions/v1/vps-signup')) {
      const { login, password } = JSON.parse(init.body);
      const slug = login.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const email = slug + '@vps.gefec.local';
      if (DB.users.some(u => u.email === email)) return new Response(JSON.stringify({ error: 'Un compte existe déjà avec cet identifiant.' }), { status: 409 });
      const id = uuid();
      DB.users.push({ id, email, password });
      (DB.tables.profiles = DB.tables.profiles || []).push({ user_id: id, username: 'vps-' + slug, role: 'vps_director', display_name: login });
      save();
      return new Response(JSON.stringify({ ok: true, login: slug }), { status: 200 });
    }
    return realFetch(url, init);
  };

  window.supabase = { createClient: () => ({ auth, from, storage }) };
})();
