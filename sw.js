/* ════════════════════════════════════════════════════════════════
   Service worker — application installable et démarrage rapide
   ────────────────────────────────────────────────────────────────
   · bibliothèques, polices, icônes (vendor/, icons/) : servies depuis le
     cache, téléchargées une seule fois ;
   · tout le reste du site (pages, code, base article) : RÉSEAU D'ABORD,
     le cache ne sert que hors connexion — une mise à jour publiée est
     donc vue au premier rechargement, jamais masquée par une vieille copie ;
   · Supabase et tout autre domaine : jamais touchés.
   Changer VERSION purge les anciens caches.
   ════════════════════════════════════════════════════════════════ */
const VERSION = 'gefec-v3.0.0';
const STATIC = /\/(vendor|icons)\//;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (STATIC.test(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) c.put(req, r.clone());
      return r;
    })());
    return;
  }
  e.respondWith((async () => {
    try {
      const r = await fetch(req);
      if (r.ok && r.type === 'basic') (await caches.open(VERSION)).put(req, r.clone());
      return r;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      throw err;
    }
  })());
});
