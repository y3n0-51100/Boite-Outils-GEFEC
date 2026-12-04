// Edge Function : création de compte « directeur Ventes privées & Soldes »
// (site vp-soldes-but). Publique : appelée SANS session depuis l'écran de
// connexion du site directeurs. Crée en service_role :
//   1. l'utilisateur Auth  <identifiant>@vps.gefec.local
//      (identifiant normalisé : « BUT Reims » -> « but-reims ») ;
//   2. le profil, rôle « vps_director » (aucun accès à la Boîte à Outils).
// Si le profil échoue, l'utilisateur est supprimé : pas de compte à moitié créé.
//
// Corps attendu : JSON { login, password }
// À déployer avec verify_jwt = false (aucun utilisateur n'est encore connecté).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, obj: unknown) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const DOMAIN = "vps.gefec.local";
const RESERVED = new Set(["admin", "administrateur", "robot", "robot-affiches"]);

// même normalisation que l'écran de connexion (directeurs/js/app.js : slug)
function slugify(s: string) {
  return String(s ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Méthode non autorisée." });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let body: { login?: string; password?: string };
  try { body = await req.json(); }
  catch { return json(400, { error: "Requête illisible." }); }

  const display = String(body.login ?? "").trim().replace(/\s+/g, " ");
  const password = String(body.password ?? "");
  const slug = slugify(display);

  if (display.length < 2 || display.length > 60 || slug.length < 2)
    return json(400, { error: "Identifiant invalide (2 à 60 caractères)." });
  if (RESERVED.has(slug))
    return json(400, { error: "Cet identifiant n'est pas disponible." });
  if (password.length < 8)
    return json(400, { error: "Le mot de passe doit faire au moins 8 caractères." });

  const username = "vps-" + slug;
  const { data: exProf } = await admin.from("profiles").select("user_id").eq("username", username).maybeSingle();
  if (exProf) return json(409, { error: "Un compte existe déjà avec cet identifiant." });

  const { data: created, error: cerr } = await admin.auth.admin.createUser({
    email: `${slug}@${DOMAIN}`, password, email_confirm: true,
    user_metadata: { username, display_name: display },
  });
  if (cerr || !created?.user) {
    const already = /already|registered|exists/i.test(cerr?.message || "");
    return json(already ? 409 : 400, {
      error: already ? "Un compte existe déjà avec cet identifiant." : (cerr?.message || "Compte non créé."),
    });
  }

  const { error: perr } = await admin.from("profiles").insert({
    user_id: created.user.id, username, role: "vps_director", store_id: null, display_name: display,
  });
  if (perr) {
    try { await admin.auth.admin.deleteUser(created.user.id); } catch { /* */ }
    return json(400, { error: "Profil : " + perr.message });
  }

  return json(200, { ok: true, login: slug });
});
