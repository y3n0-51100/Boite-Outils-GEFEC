/* ════════════════════════════════════════════════════════════════
   Cloudflare Pages — site outil-promo-vc.pages.dev
   ────────────────────────────────────────────────────────────────
   1. Base article toujours fraîche : la mise à jour quotidienne
      (GitHub Actions) écrit base-eco.js / base-checked.js sur la branche
      main uniquement. Ce site étant publié depuis une autre branche, ces
      deux fichiers sont relus sur main (dépôt public), avec un cache de
      10 minutes ; en cas d'échec, la copie de la branche est servie.
   2. Fichiers internes du dépôt (tests, scripts, fonctions Supabase…)
      jamais servis.
   ════════════════════════════════════════════════════════════════ */
const RAW = 'https://raw.githubusercontent.com/y3n0-51100/Boite-Outils-GEFEC/main/';
const LIVE = new Set(['/base-eco.js', '/base-checked.js']);
const PRIVATE = /^\/(tests|scripts|supabase|functions|node_modules|tools|\.github)(\/|$)|^\/(package(-lock)?\.json|bun\.lock|server\.js|README\.md|metadata\.json)$/i;

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);
  const path = decodeURIComponent(url.pathname);
  if (PRIVATE.test(path)) return new Response('Introuvable', { status: 404 });
  if (LIVE.has(path)) {
    try {
      const r = await fetch(RAW + path.slice(1), { cf: { cacheTtl: 600, cacheEverything: true } });
      if (r.ok) {
        return new Response(r.body, { headers: {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
          'X-Gefec-Source': 'main',
        } });
      }
    } catch (e) { /* copie de la branche ci-dessous */ }
  }
  return ctx.next();
}
