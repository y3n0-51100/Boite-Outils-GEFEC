// Edge Function : lance l'envoi des plans promo par mail à 18 h (heure de Paris).
//
// pg_cron (exact à la minute) appelle cette fonction à 16 h et 17 h UTC
// (heure d'été / d'hiver) ; seul le passage qui tombe à 18 h à Paris lance
// le workflow GitHub « envoi-mails-campagnes.yml » à la demande : les tâches
// programmées de GitHub, elles, partent avec des heures de retard.
//
// Sécurité : jeton à usage unique (en-tête x-cron-token) créé par
// public.new_cron_token(), que seul le planificateur de la base peut appeler.
// Secret requis (déjà utilisé par trigger-base-update) : GH_DISPATCH_TOKEN.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const WORKFLOW = "envoi-mails-campagnes.yml";
const json = (status: number, obj: unknown) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
const parisHour = () =>
  +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(new Date());

Deno.serve(async (req) => {
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = req.headers.get("x-cron-token") || "";
    if (!/^[0-9a-f-]{36}$/i.test(token)) return json(401, { error: "jeton absent" });
    const { data: row } = await db.from("cron_tokens").delete().eq("token", token)
      .gt("expires_at", new Date().toISOString()).select("token").maybeSingle();
    if (!row) return json(401, { error: "jeton invalide ou expiré" });

    const h = parisHour();
    if (h !== 18 && h !== 8) return json(200, { skipped: `il est ${h} h à Paris : envoi à 8 h ou 18 h` });

    // personne d'abonné : inutile de lancer le robot
    const { count } = await db.from("campagne_abonnements").select("store_id", { count: "exact", head: true }).or(h === 8 ? "rappel_fin.eq.true" : "actif.eq.true,notif_publication.eq.true,rappel_fin.eq.true");
    if (!count) return json(200, { skipped: "aucun magasin abonné" });

    const gh = Deno.env.get("GH_DISPATCH_TOKEN");
    if (!gh) return json(500, { error: "secret GH_DISPATCH_TOKEN absent" });
    const repo = Deno.env.get("GH_REPO") || "y3n0-51100/Boite-Outils-GEFEC";
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${gh}`, Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "boite-outils-gefec", "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: Deno.env.get("GH_REF") || "main", inputs: { rappels: String(h === 8) } }),
    });
    if (r.status !== 204) return json(502, { error: `GitHub a refusé le lancement (HTTP ${r.status}) : ${(await r.text()).slice(0, 200)}` });
    return json(200, { ok: true, started_at: new Date().toISOString() });
  } catch (e) {
    return json(500, { error: String(e) });
  }
});
