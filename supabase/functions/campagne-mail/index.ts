// Edge Function « campagne-mail » : tous les mails du site Campagnes,
// envoyés par la messagerie de l'administrateur (SMTP, client ./smtp.ts).
//
//   action "confirmation" (magasin connecté) : confirme l'abonnement
//          aux adresses saisies sur l'accueil Campagnes.
//   action "notif"   (administrateur) : annonce la mise à jour des 1er Prix,
//          Produits Star ou affiches CETELEM et lance tout de suite le robot
//          (workflow GitHub, input doc) : chaque magasin inscrit reçoit le PDF
//          fabriqué avec SA valorisation. Rien ne part sans ce clic : publier
//          un plan ne prévient personne.
//   action "envoi"   (administrateur = robot de 18 h) : envoie à un magasin
//          les affiches déjà fabriquées et déposées dans le bucket
//          « affiches » (pièces jointes, ou liens si c'est trop lourd),
//          ou le mail de rappel « valorisation à mettre à jour ».
//          Type "maj" : affiches Star / CETELEM / 1er Prix après le bouton
//          « Prévenir les magasins » (point 5, ou point 4 avec le plan coché).
//
// Chaque envoi est inscrit dans campagne_envois (clé unique magasin / type /
// plan / référence) : un même envoi ne part jamais deux fois.
//
// Secrets (Edge Functions -> Secrets) :
//   SMTP_USER (adresse), SMTP_PASS (mot de passe d'application) — obligatoires ;
//   SMTP_HOST (défaut smtp.gmail.com), SMTP_PORT (défaut 465 ; 587 = STARTTLS),
//   MAIL_FROM (défaut « Boîte à Outils GEFEC <SMTP_USER> »), MAIL_REPLY_TO,
//   SITE_URL (facultatif, défaut https://outil-promo.pages.dev),
//   GH_DISPATCH_TOKEN (lancement du robot, déjà utilisé par cron-mails-campagnes).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { envoyerSmtp as smtp, type PieceJointe } from "./smtp.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, obj: unknown) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const PLANS: Record<string, { nom: string; doc: string }> = {
  pem: { nom: "Plan promo PEM", doc: "plan-promo-pem" },
  tv: { nom: "Plan promo TV", doc: "plan-promo-tv" },
  star: { nom: "Produits Star", doc: "plan-promo-star" },
  cetelem: { nom: "Affiches CETELEM", doc: "affiches-cetelem" },
  premier: { nom: "Affiches 1er Prix", doc: "plan-premier-prix" },
};
const planDeDoc = (doc: string) => Object.entries(PLANS).find(([, p]) => p.doc === doc)?.[0] ?? "";
const dFr = (d: string | Date) =>
  new Date(d).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" });

const SITE = () => (Deno.env.get("SITE_URL") ?? "https://outil-promo.pages.dev").replace(/\/$/, "") + "/campagnes/";
const MAX_PJ = 15 * 1024 * 1024; // au-delà : liens de téléchargement plutôt que pièces jointes

// Gabarit commun : paragraphes HTML + bouton vers le site
function gabarit(titre: string, paras: string[], bouton?: { txt: string; url: string }, liste?: string[]) {
  const html = `<div style="font-family:system-ui,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.55;color:#111827;max-width:580px">
  <p style="font-size:18px;font-weight:700;margin:0 0 14px">${esc(titre)}</p>
  ${paras.map((p) => `<p>${p}</p>`).join("\n  ")}
  ${liste && liste.length ? `<ul style="padding-left:18px">${liste.map((l) => `<li>${l}</li>`).join("")}</ul>` : ""}
  ${bouton ? `<p style="margin:24px 0"><a href="${esc(bouton.url)}" style="background:#e6071a;color:#fff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:10px;display:inline-block">${esc(bouton.txt)}</a></p>` : ""}
  <p style="font-size:13px;color:#6b7280">— Boîte à Outils GEFEC<br>Pour modifier ou arrêter ces mails : accueil Campagnes, case « Plans promo par mail ».</p>
</div>`;
  const strip = (s: string) => s.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const text = [titre, "", ...paras.map(strip), ...(liste || []).map((l) => "• " + strip(l)), "",
    bouton ? bouton.txt + " : " + bouton.url : "", "", "— Boîte à Outils GEFEC"].join("\n");
  return { html, text };
}

type PJ = PieceJointe;

async function envoyerSmtp(to: string[], subject: string, corps: { html: string; text: string }, pj: PJ[] = []) {
  // par défaut : Gmail en TLS direct, expéditeur « Boîte à Outils GEFEC <SMTP_USER> »
  const user = Deno.env.get("SMTP_USER") ?? "";
  const pass = Deno.env.get("SMTP_PASS") ?? "";
  if (!user || !pass) throw Object.assign(new Error("Messagerie non configurée (secrets SMTP_USER / SMTP_PASS)."), { code: "mail_not_configured" });
  await smtp({
    host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com",
    port: Number(Deno.env.get("SMTP_PORT") || 465),
    user, pass,
    from: Deno.env.get("MAIL_FROM") || `Boîte à Outils GEFEC <${user}>`,
    replyTo: Deno.env.get("MAIL_REPLY_TO") || undefined,
    to, subject, text: corps.text, html: corps.html, pj,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json(401, { error: "Non authentifié." });
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: prof } = await db.from("profiles").select("role, store_id").eq("user_id", user.id).single();
    if (!prof) return json(403, { error: "Compte sans profil." });
    const admin = prof.role === "admin";

    const b = await req.json().catch(() => ({}));
    const action = String(b.action ?? "");

    // nom affiché du plan (CETELEM : numéro de Média tiré du nom de fichier)
    const nomDuPlan = async (plan: string) => {
      if (plan !== "cetelem") return PLANS[plan]?.nom ?? plan;
      const { data: d } = await db.from("shared_docs").select("file_name").eq("id", PLANS.cetelem.doc).maybeSingle();
      const media = (String(d?.file_name ?? "").match(/M[ée]dia\s*(\d+)/i) || [])[1];
      return PLANS.cetelem.nom + (media ? " (Média " + media + ")" : "");
    };

    // ── journal : déjà envoyé ? / noter l'envoi ──
    const dejaEnvoye = async (store: string, type: string, plan: string, ref: string) => {
      const { data } = await db.from("campagne_envois").select("id").eq("store_id", store).eq("type", type).eq("plan", plan).eq("ref", ref).maybeSingle();
      return !!data;
    };
    const noter = (store: string, type: string, plan: string, ref: string, emails: string[], details: unknown = {}) =>
      db.from("campagne_envois").upsert({ store_id: store, type, plan, ref, emails, details, sent_at: new Date().toISOString() },
        { onConflict: "store_id,type,plan,ref" });

    /* ═══ 1. Confirmation d'abonnement (magasin) ═══ */
    if (action === "confirmation") {
      const store = admin && b.store_id ? String(b.store_id) : prof.store_id;
      if (!store) return json(403, { error: "Compte non rattaché à un magasin." });
      const { data: abo } = await db.from("campagne_abonnements").select("*").eq("store_id", store).maybeSingle();
      const emails = (abo?.emails ?? []).filter((e: string) => EMAIL_RE.test(e));
      if (!abo || !emails.length || (!abo.actif && !abo.notif_publication && !abo.rappel_fin)) return json(200, { ok: true, skipped: true });
      const plans = Object.entries(abo.plans ?? {}).filter(([k]) => PLANS[k])
        .map(([k, f]) => `${esc(PLANS[k].nom)} — format <b>${esc(String(f).toUpperCase())}</b>`);
      const paras: string[] = [`Bonjour,`, `Vos préférences de mails ont bien été enregistrées pour le magasin <b>${esc(store)}</b>.`];
      if (abo.actif && plans.length) {
        paras.push(`<b>Plans promo par mail :</b> la veille vers 18 h du démarrage d'une offre, vous recevrez les affiches correspondantes, prêtes à imprimer, pour :`);
      }
      const corps = gabarit("Plans promo par mail : c'est noté ✓",
        abo.actif && plans.length ? paras : paras.concat(["Vous ne recevrez pas d'affiches automatiquement."]),
        { txt: "Ouvrir mes campagnes", url: SITE() },
        abo.actif && plans.length ? plans : []);
      if (abo.notif_publication) {
        const phrase = "Vous recevrez aussi un mail, avec vos affiches en PDF, quand les 1er Prix, les Produits Star ou les affiches CETELEM seront mis à jour par l'administrateur.";
        corps.html = corps.html.replace("<p style=\"font-size:13px", `<p>${phrase}</p>\n  <p style="font-size:13px`);
        corps.text += "\n" + phrase;
      }
      if (abo.rappel_fin) {
        const phrase = "Vous recevrez le matin un rappel des offres PEM / TV qui se terminent le jour même et dont les affiches sont à retirer en fin de validité.";
        corps.html = corps.html.replace("<p style=\"font-size:13px", `<p>${phrase}</p>\n  <p style="font-size:13px`);
        corps.text += "\n" + phrase;
      }
      corps.html = corps.html.replace("<p style=\"font-size:13px", `<p>Les affiches ne contiennent que les produits de votre valorisation : pensez à la mettre à jour au moins tous les 20 jours.</p>\n  <p style="font-size:13px`);
      await envoyerSmtp(emails, "Plans promo par mail — inscription confirmée", corps);
      await noter(store, "confirmation", "", new Date().toISOString(), emails);
      return json(200, { ok: true, sent: emails.length });
    }

    if (!admin) return json(403, { error: "Action réservée à l'administrateur." });

    /* ═══ 2. Annonce d'un plan mis en ligne (validée par l'admin) ═══ */
    if (action === "notif") {
      const docId = String(b.doc_id ?? "");
      const plan = planDeDoc(docId);
      // annonce réservée aux plans sans date (PEM / TV partent seuls à 18 h)
      if (!["star", "cetelem", "premier"].includes(plan)) return json(400, { error: "Annonce réservée aux Produits Star, CETELEM et 1er Prix." });
      const { data: doc } = await db.from("shared_docs").select("id, updated_at").eq("id", docId).maybeSingle();
      if (!doc?.updated_at) return json(400, { error: "Ce plan n'est pas en ligne." });
      // magasins concernés : point 5, ou point 4 avec ce plan coché
      const { data: abos } = await db.from("campagne_abonnements").select("store_id, emails, actif, plans, notif_publication")
        .or("actif.eq.true,notif_publication.eq.true");
      const magasins = (abos ?? []).filter((a) => (a.emails ?? []).some((e: string) => EMAIL_RE.test(e))
        && (a.notif_publication || (a.actif && a.plans?.[plan]))).length;
      // la version est marquée « annoncée » : le robot n'envoie que les versions annoncées
      await db.from("campagne_publications").upsert({
        doc_id: docId, published_at: doc.updated_at, valide_par: user.id, valide_at: new Date().toISOString(), notifies: 0,
      }, { onConflict: "doc_id,published_at" });
      if (!magasins) return json(200, { ok: true, lance: false, magasins: 0 });
      const gh = Deno.env.get("GH_DISPATCH_TOKEN");
      if (!gh) return json(200, { ok: true, lance: false, magasins, error: "Robot non lancé (secret GH_DISPATCH_TOKEN absent) : les PDF partiront ce soir à 18 h." });
      const repo = Deno.env.get("GH_REPO") || "y3n0-51100/Boite-Outils-GEFEC";
      const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/envoi-mails-campagnes.yml/dispatches`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${gh}`, Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "boite-outils-gefec", "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: Deno.env.get("GH_REF") || "main", inputs: { doc: docId, force: "true" } }),
      });
      if (r.status !== 204) {
        return json(200, { ok: true, lance: false, magasins, error: `Robot non lancé (GitHub HTTP ${r.status}) : les PDF partiront ce soir à 18 h.` });
      }
      return json(200, { ok: true, lance: true, magasins });
    }

    /* ═══ 3. Envoi du robot : affiches ou rappel ═══ */
    if (action === "envoi") {
      const store = String(b.store_id ?? "");
      const type = String(b.type ?? "");
      const plan = String(b.plan ?? "");
      const ref = String(b.ref ?? "");
      if (!store || !["offres", "plan", "rappel", "maj", "fin_offres"].includes(type) || !ref) return json(400, { error: "Paramètres incomplets." });
      if (await dejaEnvoye(store, type, plan, ref)) return json(200, { ok: true, deja: true });
      const { data: abo } = await db.from("campagne_abonnements").select("*").eq("store_id", store).maybeSingle();
      const emails = (abo?.emails ?? []).filter((e: string) => EMAIL_RE.test(e));
      // « maj » (Star / CETELEM / 1er Prix) : point 5, ou point 4 avec ce plan coché
      const inscrit = type === "fin_offres" ? !!abo?.rappel_fin : type === "maj" ? !!abo && (abo.notif_publication || (abo.actif && !!abo.plans?.[plan])) : !!abo?.actif;
      if (!inscrit || !emails.length) return json(200, { ok: true, skipped: true });

      if (type === "fin_offres") {
        const today = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year:"numeric", month:"2-digit", day:"2-digit" }).format(new Date());
        if (ref !== today || plan) return json(400, { error: "Rappel réservé aux fins d’offre du jour." });
        const { data: active, error: pe } = await db.from("profiles").select("user_id").eq("store_id",store).limit(1);
        if (pe) throw pe;
        if (!active?.length) return json(200, { ok:true, skipped:true });
        const items = (Array.isArray(b.items) ? b.items : []).filter((i: any) => i.store_id === store && ["pem","tv"].includes(i.plan) && /^\d{8,14}$/.test(String(i.ean)) && i.date_to === ref);
        if (!items.length) return json(200,{ok:true,skipped:true});
        const list = items.map((i:any) => esc(String(i.plan).toUpperCase()) + " · <b>" + esc(i.libelle || i.ean) + "</b> · EAN " + esc(i.ean) + (i.prix != null ? " · " + esc(Number(i.prix).toFixed(2).replace(".", ",")) + " €" : ""));
        const titre = "À retirer en fin de validité — offres du " + dFr(ref + "T12:00:00Z");
        const corps = gabarit(titre, ["Bonjour,", "Les offres ci-dessous se terminent aujourd’hui pour votre magasin <b>" + esc(store) + "</b>. Pensez à retirer ou remplacer les affiches à la fin de leur période de validité.", "Liste fondée sur votre valorisation et les affiches préparées ou envoyées précédemment. Vérifiez celles réellement en rayon."], {txt:"Ouvrir mes campagnes",url:SITE()},list);
        await envoyerSmtp(emails,titre,corps);
        const { error: logError } = await noter(store,type,plan,ref,emails,{items:items.length});
        if(logError) throw logError;
        return json(200,{ok:true,sent:emails.length});
      }

      if (type === "maj" && (b.rappel || b.vide)) {
        const nomPlan = await nomDuPlan(plan);
        const corps = gabarit(`Mise à jour : ${nomPlan}`, b.rappel ? [
          `La mise à jour est disponible, mais la valorisation du magasin <b>${esc(store)}</b> a plus de 20 jours (ou est absente) : vos affiches n'ont pas pu être préparées.`,
          `Déposez une valorisation à jour sur l'accueil Campagnes, puis imprimez vos affiches depuis l'outil.`,
        ] : [
          `La mise à jour est disponible, mais aucun produit de ce plan ne figure dans la valorisation du magasin <b>${esc(store)}</b> : pas d'affiche à imprimer.`,
        ], { txt: b.rappel ? "Mettre à jour ma valorisation" : "Ouvrir mes campagnes", url: SITE() });
        await envoyerSmtp(emails, `Mise à jour : ${nomPlan}`, corps);
        await noter(store, type, plan, ref, emails, { rappel: !!b.rappel, vide: !!b.vide });
        return json(200, { ok: true, sent: emails.length });
      }

      if (type === "rappel") {
        const corps = gabarit("Votre valorisation est à mettre à jour", [
          `Bonjour,`,
          `Des offres démarrent demain${b.plans ? " (" + esc(b.plans) + ")" : ""}, mais la valorisation du magasin <b>${esc(store)}</b> a plus de 20 jours : vos affiches n'ont pas pu être préparées.`,
          `Déposez une valorisation à jour sur l'accueil Campagnes : vous pourrez imprimer vos affiches tout de suite, et les prochains envois automatiques reprendront.`,
        ], { txt: "Mettre à jour ma valorisation", url: SITE() });
        await envoyerSmtp(emails, "Valorisation à mettre à jour — affiches non envoyées", corps);
        await noter(store, type, plan, ref, emails);
        return json(200, { ok: true, sent: emails.length });
      }

      // fichiers déposés par le robot dans affiches/<magasin>/…
      const fichiers = (Array.isArray(b.fichiers) ? b.fichiers : []) as { path: string; titre: string; affiches?: number }[];
      if (!fichiers.length || fichiers.some((f) => !String(f.path).startsWith(store + "/"))) return json(400, { error: "Fichiers invalides." });
      const pj: PJ[] = []; let total = 0; const liens: string[] = [];
      for (const f of fichiers) {
        const { data } = await db.storage.from("affiches").download(f.path);
        if (!data) return json(400, { error: "Fichier introuvable : " + f.path });
        const octets = new Uint8Array(await data.arrayBuffer());
        total += octets.length;
        pj.push({ filename: f.path.split("/").pop()!, content: octets, contentType: "application/pdf" });
      }
      const enPJ = total <= MAX_PJ;
      if (!enPJ) {
        for (const f of fichiers) {
          const { data } = await db.storage.from("affiches").createSignedUrl(f.path, 7 * 86400);
          liens.push(`<a href="${esc(data?.signedUrl)}">${esc(f.titre)}</a> (lien valable 7 jours)`);
        }
      }
      const titre = type === "offres"
        ? `Vos affiches pour les offres du ${dFr(ref + "T12:00:00Z")}`
        : type === "maj" ? `Mise à jour : ${await nomDuPlan(plan)}`
        : `Vos affiches : ${PLANS[plan]?.nom ?? plan}`;
      const corps = gabarit(titre, [
        ...(type === "maj" ? [] : [`Bonjour,`]),
        type === "offres"
          ? `Des offres démarrent demain (${esc(dFr(ref + "T12:00:00Z"))}). Voici vos affiches, prêtes à imprimer : elles ne contiennent que les produits présents dans votre valorisation.`
          : type === "maj"
          ? `La mise à jour est disponible. Voici vos affiches, prêtes à imprimer : elles ne contiennent que les produits présents dans votre valorisation.`
          : `Un nouveau plan a été mis en ligne. Voici vos affiches, prêtes à imprimer : elles ne contiennent que les produits présents dans votre valorisation.`,
        enPJ ? `Les affiches sont jointes à ce mail :` : `Les fichiers sont trop lourds pour être joints : téléchargez-les ici :`,
      ], { txt: "Ouvrir mes campagnes", url: SITE() },
        enPJ ? fichiers.map((f) => `${esc(f.titre)}${f.affiches ? " — " + f.affiches + " affiche(s)" : ""}`) : liens);
      await envoyerSmtp(emails, titre, corps, enPJ ? pj : []);
      await noter(store, type, plan, ref, emails, { fichiers: fichiers.map((f) => f.path), pj: enPJ });
      // Historique uniquement après un envoi effectivement accepté par SMTP.
      if (type === "offres" && Array.isArray(b.historique)) {
        const rows = b.historique.filter((i:any) => i.store_id === store && ["pem","tv"].includes(i.plan) && /^\d{8,14}$/.test(String(i.ean)) && i.date_from === ref && /^\d{4}-\d{2}-\d{2}$/.test(i.date_to) && i.date_to >= ref)
          .map((i:any)=>({store_id:store,plan:i.plan,ean:String(i.ean),date_from:ref,date_to:i.date_to,libelle:String(i.libelle||"").slice(0,250),prix:i.prix,source:"mail"}));
        for(let i=0;i<rows.length;i+=200){
          const { error } = await db.from("campagne_offres_a_retirer").upsert(rows.slice(i,i+200),{onConflict:"store_id,plan,ean,date_from,date_to"});
          if(error) console.error("Historique des offres envoyées incomplet",error.message);
        }
      }
      return json(200, { ok: true, sent: emails.length, pj: enPJ });
    }

    return json(400, { error: "Action inconnue." });
  } catch (e) {
    const code = (e as { code?: string }).code;
    return json(code === "mail_not_configured" ? 200 : 400, { ok: false, code, error: e instanceof Error ? e.message : String(e) });
  }
});
