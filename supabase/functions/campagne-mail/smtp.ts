// Client SMTP minimal pour les fonctions Edge (remplace denomailer).
//
// Pourquoi : denomailer écrit les pièces jointes ligne par ligne (75
// caractères), soit des dizaines de milliers d'écritures TLS pour un PDF de
// quelques Mo — la fonction dépassait sa limite de CPU / mémoire et le mail
// ne partait pas. Ici le message MIME est construit d'un bloc puis envoyé
// par tranches de 64 Ko.
//
// Port 465 : TLS direct ; autre port (587) : STARTTLS. Authentification AUTH LOGIN.

export type PieceJointe = { filename: string; content: Uint8Array; contentType: string };
export type OptionsSmtp = {
  host: string; port: number; user: string; pass: string;
  from: string; to: string[]; replyTo?: string;
  subject: string; text: string; html: string; pj?: PieceJointe[];
  caCerts?: string[]; // tests uniquement (certificat local)
};

const enc = new TextEncoder();
const dec = new TextDecoder();

// base64 rapide d'un tableau d'octets (par blocs pour ne pas saturer la pile)
export function b64(u8: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < u8.length; i += 0x8000) parts.push(String.fromCharCode(...u8.subarray(i, i + 0x8000)));
  return btoa(parts.join(""));
}
const b64txt = (s: string) => b64(enc.encode(s));
// lignes de 76 caractères (RFC 2045)
function plie(s: string): string {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += 76) out.push(s.slice(i, i + 76));
  return out.join("\r\n");
}
// en-tête encodé si non ASCII (=?UTF-8?B?…?=)
// deno-lint-ignore no-control-regex
const entete = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64txt(s)}?=`;
// « Nom <adresse> » -> { nom, adresse }
function adresse(s: string) {
  const m = s.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { nom: m[1].replace(/^"|"$/g, ""), adr: m[2] } : { nom: "", adr: s.trim() };
}
const nomEnc = (s: string) => { const a = adresse(s); return a.nom ? `${entete(a.nom)} <${a.adr}>` : a.adr; };
const nomFichier = (s: string) => s.replace(/["\r\n]/g, "_");

export function construireMessage(o: OptionsSmtp): string {
  const id = crypto.randomUUID();
  const bAlt = "alt-" + id, bMix = "mix-" + id;
  const domaine = adresse(o.from).adr.split("@")[1] || "localhost";
  const h = [
    `From: ${nomEnc(o.from)}`,
    `To: ${o.to.join(", ")}`,
    ...(o.replyTo ? [`Reply-To: ${o.replyTo}`] : []),
    `Subject: ${entete(o.subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${id}@${domaine}>`,
    "MIME-Version: 1.0",
  ];
  const alt = [
    `--${bAlt}`, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", plie(b64txt(o.text)),
    `--${bAlt}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", plie(b64txt(o.html)),
    `--${bAlt}--`,
  ].join("\r\n");
  const pj = o.pj ?? [];
  if (!pj.length) return [...h, `Content-Type: multipart/alternative; boundary="${bAlt}"`, "", alt, ""].join("\r\n");
  const parts = [...h, `Content-Type: multipart/mixed; boundary="${bMix}"`, "",
    `--${bMix}`, `Content-Type: multipart/alternative; boundary="${bAlt}"`, "", alt];
  for (const f of pj) {
    const n = nomFichier(f.filename);
    parts.push(`--${bMix}`, `Content-Type: ${f.contentType}; name="${n}"`, "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${n}"`, "", plie(b64(f.content)));
  }
  parts.push(`--${bMix}--`, "");
  return parts.join("\r\n");
}

export async function envoyerSmtp(o: OptionsSmtp): Promise<void> {
  let conn: Deno.Conn = o.port === 465
    ? await Deno.connectTls({ hostname: o.host, port: o.port, caCerts: o.caCerts })
    : await Deno.connect({ hostname: o.host, port: o.port });
  let tampon = "";
  const buf = new Uint8Array(16384);
  // lit une réponse complète (lignes « 250-… » puis « 250 … »)
  const lire = async (): Promise<{ code: number; txt: string }> => {
    const lignes: string[] = [];
    while (true) {
      let i: number;
      while ((i = tampon.indexOf("\r\n")) >= 0) {
        const l = tampon.slice(0, i); tampon = tampon.slice(i + 2);
        lignes.push(l);
        if (/^\d{3} /.test(l) || /^\d{3}$/.test(l)) return { code: +l.slice(0, 3), txt: lignes.join("\n") };
      }
      const n = await conn.read(buf);
      if (n === null) throw new Error("SMTP : connexion fermée par le serveur");
      tampon += dec.decode(buf.subarray(0, n));
    }
  };
  const ecrire = async (s: string) => {
    const d = enc.encode(s);
    for (let i = 0; i < d.length;) i += await conn.write(d.subarray(i, Math.min(i + 65536, d.length)));
  };
  const cmd = async (s: string | null, attendu: number[]) => {
    if (s !== null) await ecrire(s + "\r\n");
    const r = await lire();
    if (!attendu.includes(r.code)) throw new Error(`SMTP ${r.code} : ${r.txt.slice(0, 300)}`);
    return r;
  };
  try {
    await cmd(null, [220]);
    await cmd("EHLO boite-outils-gefec", [250]);
    if (o.port !== 465) {
      await cmd("STARTTLS", [220]);
      conn = await Deno.startTls(conn as Deno.TcpConn, { hostname: o.host, caCerts: o.caCerts });
      await cmd("EHLO boite-outils-gefec", [250]);
    }
    await cmd("AUTH LOGIN", [334]);
    await cmd(b64txt(o.user), [334]);
    await cmd(b64txt(o.pass), [235]);
    await cmd(`MAIL FROM:<${adresse(o.from).adr}>`, [250]);
    for (const t of o.to) await cmd(`RCPT TO:<${t}>`, [250, 251]);
    await cmd("DATA", [354]);
    // aucune ligne ne commence par « . » (tout est en base64), pas de dot-stuffing nécessaire
    await ecrire(construireMessage(o) + "\r\n.\r\n");
    await cmd(null, [250]);
    try { await cmd("QUIT", [221]); } catch (_e) { /* sans importance */ }
  } finally {
    try { conn.close(); } catch (_e) { /* déjà fermée */ }
  }
}
