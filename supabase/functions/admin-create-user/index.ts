// Edge Function : gestion des comptes magasins (réservée à l'administrateur).
// Actions : create | list | delete_account_v2 | delete_valuation | reset_password.
// Le service_role n'est JAMAIS exposé au navigateur : il vit ici, côté serveur.
// Supabase injecte automatiquement SUPABASE_URL / SUPABASE_ANON_KEY /
// SUPABASE_SERVICE_ROLE_KEY dans l'environnement de la fonction.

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Méthode non autorisée." });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // 1) Vérifier que l'appelant est bien un administrateur connecté
    const authHeader = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: uerr } = await caller.auth.getUser();
    if (uerr || !user) return json(401, { error: "Non authentifié." });

    const admin = createClient(url, serviceKey);
    const { data: prof } = await admin
      .from("profiles").select("role").eq("user_id", user.id).single();
    if (!prof || prof.role !== "admin")
      return json(403, { error: "Action réservée à l'administrateur." });

    const body = await req.json().catch(() => ({}));
    const action = body.action ?? "create";

    if (action === "list") {
      const { data, error } = await admin
        .from("profiles")
        .select("user_id, username, role, store_id, display_name, created_at")
        .order("role").order("store_id");
      if (error) return json(400, { error: error.message });
      return json(200, { users: data });
    }

    if (action === "create") {
      const { username, password, role, store_id, store_name, region, display_name } = body;
      if (!username || !password || !role)
        return json(400, { error: "Champs requis : username, password, role." });
      if (!["admin", "director", "store"].includes(role))
        return json(400, { error: "Rôle invalide." });
      if (role === "store" && !store_id)
        return json(400, { error: "Un magasin requiert un code magasin (store_id)." });

      if (role === "store") {
        const { error: serr } = await admin.from("stores")
          .upsert({ id: store_id, name: store_name ?? store_id, region: region ?? null });
        if (serr) return json(400, { error: "Magasin : " + serr.message });
      }

      const email = `${String(username).toLowerCase().trim()}@gefec.local`;
      const { data: created, error: cerr } = await admin.auth.admin.createUser({
        email, password, email_confirm: true,
        user_metadata: { username, display_name: display_name ?? username },
      });
      if (cerr) return json(400, { error: cerr.message });

      const { error: perr } = await admin.from("profiles").insert({
        user_id: created.user.id, username, role,
        store_id: role === "store" ? store_id : null,
        display_name: display_name ?? username,
      });
      if (perr) {
        await admin.auth.admin.deleteUser(created.user.id); // rollback
        return json(400, { error: "Profil : " + perr.message });
      }
      return json(200, { ok: true, user_id: created.user.id });
    }

    if (action === "delete_valuation") {
      const { store_id, expected_updated_at, expected_file_updated_at } = body;
      if (typeof store_id !== "string" || !store_id || /[\/\\]/.test(store_id) || store_id === "." || store_id === "..")
        return json(400, { error: "Code magasin invalide." });
      if (!Object.hasOwn(body, "expected_updated_at") || !Object.hasOwn(body, "expected_file_updated_at"))
        return json(400, { error: "Actualisez la liste avant de supprimer." });
      const { data: store, error: serr } = await admin.from("stores").select("id").eq("id", store_id).maybeSingle();
      if (serr) return json(400, { error: serr.message });
      if (!store) return json(404, { error: "Magasin introuvable." });
      const path = store_id + "/valorisation.pdf";
      const { data: meta, error: merr } = await admin.from("valorisations").select("file_path, updated_at").eq("store_id", store_id).maybeSingle();
      if (merr) return json(400, { error: merr.message });
      if (meta && meta.file_path !== path) return json(409, { error: "Chemin de valorisation inhabituel : contrôle manuel nécessaire." });
      const bucket = admin.storage.from("valorisations");
      const { data: files, error: ferr } = await bucket.list(store_id, { search: "valorisation.pdf", limit: 100 });
      if (ferr) return json(400, { error: ferr.message });
      const file = (files || []).find(f => f.name === "valorisation.pdf");
      if ((meta?.updated_at ?? null) !== expected_updated_at || (file?.updated_at ?? file?.created_at ?? null) !== expected_file_updated_at)
        return json(409, { error: "Valorisation modifiée depuis l’affichage : actualisez et confirmez à nouveau." });
      if (file) {
        const { error } = await bucket.remove([path]);
        if (error) return json(400, { error: "Fichier : " + error.message });
      }
      if (meta) {
        let q = admin.from("valorisations").delete().eq("store_id", store_id);
        q = meta.updated_at == null ? q.is("updated_at", null) : q.eq("updated_at", meta.updated_at);
        const { data: removed, error } = await q.select("store_id");
        if (error || !removed?.length) return json(409, { error: "Fichier retiré, métadonnées non supprimées. Actualisez puis réessayez : " + (error?.message || "modification concurrente") });
      }
      return json(200, { ok: true });
    }

    if (action === "delete" || action === "delete_account_v2") {
      const { user_id, confirmation } = body;
      if (typeof user_id !== "string" || !user_id) return json(400, { error: "user_id requis." });
      if (user_id === user.id) return json(403, { error: "Impossible de supprimer votre propre compte." });
      const { data: target, error: terr } = await admin.from("profiles").select("user_id, username, role").eq("user_id", user_id).maybeSingle();
      if (terr) return json(400, { error: terr.message });
      if (!target) return json(404, { error: "Compte introuvable." });
      if (target.role === "admin") return json(403, { error: "Les comptes administrateurs sont protégés." });
      if (action === "delete_account_v2" && confirmation !== target.username)
        return json(400, { error: "Identifiant de confirmation incorrect." });
      // Auth d'abord : ne pas faire disparaître un profil si la suppression
      // Auth échoue (objet Storage détenu par l'utilisateur, FK, etc.).
      const { error } = await admin.auth.admin.deleteUser(user_id);
      if (error && !/not.*found/i.test(error.message || ""))
        return json(409, { error: "Compte conservé. Vérifiez les fichiers détenus par ce compte et les références en base : " + error.message });
      // Fallback pour les projets historiques sans cascade sur profiles.
      const { error: perr } = await admin.from("profiles").delete().eq("user_id", user_id);
      if (perr) return json(409, { error: "Accès supprimé mais profil résiduel : " + perr.message });
      return json(200, { ok: true });
    }

    if (action === "reset_password") {
      const { user_id, password } = body;
      if (!user_id || !password) return json(400, { error: "user_id et password requis." });
      const { error } = await admin.auth.admin.updateUserById(user_id, { password });
      if (error) return json(400, { error: error.message });
      return json(200, { ok: true });
    }

    return json(400, { error: "Action inconnue." });
  } catch (e) {
    return json(500, { error: String(e) });
  }
});
