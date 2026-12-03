// Notifications web (Web Push) sans dépendance : jeton VAPID (RFC 8292) et chiffrement aes128gcm (RFC 8291), avec Web Crypto.
import type { Env } from "./bd";

/** Paramètre ECDH de deriveBits : les types Cloudflare l'appellent « $public », le moteur attend « public » (norme Web Crypto). */
const ecdh = (cle: CryptoKey) => ({ name: "ECDH", public: cle }) as unknown as SubtleCryptoDeriveKeyAlgorithm;


const enc = new TextEncoder();
const FUSEAU = "America/Toronto";
const TAILLE_ENREGISTREMENT = 4096;

const b64url = (o: Uint8Array) => {
  let s = "";
  for (const x of o) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const deB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const joindre = (...parties: Uint8Array[]) => {
  const r = new Uint8Array(parties.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parties) { r.set(p, i); i += p.length; }
  return r;
};

async function hkdf(sel: Uint8Array, ikm: Uint8Array, info: Uint8Array, octets: number): Promise<Uint8Array> {
  const cle = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sel, info }, cle, octets * 8));
}

/** Chiffre un message pour un abonnement (un seul enregistrement, délimiteur 0x02). */
export async function chiffrerCharge(texte: string, cleClient: { p256dh: string; auth: string }): Promise<Uint8Array> {
  const clientPublic = deB64url(cleClient.p256dh);
  const auth = deB64url(cleClient.auth);
  const serveur = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const serveurPublic = new Uint8Array((await crypto.subtle.exportKey("raw", serveur.publicKey)) as ArrayBuffer);
  const clePubClient = await crypto.subtle.importKey("raw", clientPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits(ecdh(clePubClient), serveur.privateKey, 256));
  const ikm = await hkdf(auth, secret, joindre(enc.encode("WebPush: info\0"), clientPublic, serveurPublic), 32);
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sel, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sel, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const cle = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, cle, joindre(enc.encode(texte), new Uint8Array([2]))));
  const entete = new Uint8Array(21);
  entete.set(sel, 0);
  new DataView(entete.buffer).setUint32(16, TAILLE_ENREGISTREMENT);
  entete[20] = serveurPublic.length;
  return joindre(entete, serveurPublic, chiffre);
}

/** La clé publique VAPID (point non compressé, base64url), tirée de la clé privée JWK. */
export function clePubliqueVapid(clePriveeJwk: JsonWebKey): string {
  return b64url(joindre(new Uint8Array([4]), deB64url(clePriveeJwk.x!), deB64url(clePriveeJwk.y!)));
}

export async function jetonVapid(audience: string, clePriveeJwk: JsonWebKey, sujet: string, maintenant: Date): Promise<string> {
  const entete = b64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const charge = b64url(enc.encode(JSON.stringify({ aud: audience, exp: Math.floor(maintenant.getTime() / 1000) + 12 * 3600, sub: sujet })));
  const cle = await crypto.subtle.importKey("jwk", { ...clePriveeJwk, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, cle, enc.encode(`${entete}.${charge}`)));
  return `${entete}.${charge}.${b64url(signature)}`;
}

const parties = new Intl.DateTimeFormat("en-CA", { timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function local(d: Date) {
  const p = Object.fromEntries(parties.formatToParts(d).map((x) => [x.type, x.value]));
  return { annee: +p.year, mois: +p.month, jour: +p.day, heure: +p.hour, minute: +p.minute };
}

/** L'instant UTC correspondant à une heure donnée de Montréal (tient compte de l'heure d'été). */
function heureMontrealVersUtc(annee: number, mois: number, jour: number, heure: number): Date {
  const devine = Date.UTC(annee, mois - 1, jour, heure);
  const l = local(new Date(devine));
  const decalage = Date.UTC(l.annee, l.mois - 1, l.jour, l.heure, l.minute) - devine;
  return new Date(devine - decalage);
}

/** Met une notification en file. Entre 23 h et 7 h (Montréal), elle attend 7 h, sauf si elle est urgente. */
export async function planifier(db: D1Database, n: { titre: string; corps: string; urgent?: boolean }, maintenant: Date): Promise<void> {
  let quand = maintenant;
  const l = local(maintenant);
  if (!n.urgent && (l.heure >= 23 || l.heure < 7)) {
    const base = l.heure >= 23 ? new Date(Date.UTC(l.annee, l.mois - 1, l.jour) + 86_400_000) : new Date(Date.UTC(l.annee, l.mois - 1, l.jour));
    quand = heureMontrealVersUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 7);
  }
  await db.prepare("INSERT INTO notifications (titre, corps, a_envoyer_le) VALUES (?, ?, ?)")
    .bind(n.titre.slice(0, 120), n.corps.slice(0, 300), quand.toISOString()).run();
}

const UN_JOUR = 86_400_000;

/** Envoie les notifications dues à chaque appareil abonné. Un abonnement expiré (404, 410) est supprimé. */
export async function envoyerEnAttente(env: Env, maintenant: Date, f: typeof fetch = fetch): Promise<{ envoyees: number; supprimes: number }> {
  const db = env.DB;
  const bilan = { envoyees: 0, supprimes: 0 };
  if (!env.VAPID_CLE) return bilan;
  let jwk: JsonWebKey;
  try { jwk = JSON.parse(env.VAPID_CLE); } catch { console.error("VAPID_CLE illisible"); return bilan; }
  const maintenantIso = maintenant.toISOString();
  // Une notification restée plus d'un jour sans appareil abonné est abandonnée (le bandeau d'Atelier reste à jour).
  await db.prepare("UPDATE notifications SET envoyee_le = ? WHERE envoyee_le IS NULL AND a_envoyer_le < ?")
    .bind(maintenantIso, new Date(maintenant.getTime() - UN_JOUR).toISOString()).run();
  const dues = (await db.prepare("SELECT id, titre, corps FROM notifications WHERE envoyee_le IS NULL AND a_envoyer_le <= ? ORDER BY id")
    .bind(maintenantIso).all<{ id: number; titre: string; corps: string }>()).results;
  if (dues.length === 0) return bilan;
  const abonnements = (await db.prepare("SELECT endpoint, p256dh, auth FROM abonnements_push").all<{ endpoint: string; p256dh: string; auth: string }>()).results;
  if (abonnements.length === 0) return bilan;
  const sujet = `mailto:${env.ACCES_COURRIEL}`;
  const expires = new Set<string>();
  for (const n of dues) {
    for (const a of abonnements) {
      if (expires.has(a.endpoint)) continue;
      try {
        const corps = await chiffrerCharge(JSON.stringify({ titre: n.titre, corps: n.corps }), { p256dh: a.p256dh, auth: a.auth });
        const jeton = await jetonVapid(new URL(a.endpoint).origin, jwk, sujet, maintenant);
        const r = await f(a.endpoint, {
          method: "POST",
          headers: {
            TTL: "86400", Urgency: "normal", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
            Authorization: `vapid t=${jeton}, k=${clePubliqueVapid(jwk)}`,
          },
          body: corps,
          signal: AbortSignal.timeout(10_000),
        });
        if (r.status === 404 || r.status === 410) expires.add(a.endpoint);
        else if (r.ok) bilan.envoyees++;
        else console.error(`Notification refusée (${r.status}) par ${new URL(a.endpoint).host}`);
      } catch (e) {
        console.error("Notification : envoi impossible", e);
      }
    }
    await db.prepare("UPDATE notifications SET envoyee_le = ? WHERE id = ?").bind(maintenantIso, n.id).run();
  }
  for (const endpoint of expires) await db.prepare("DELETE FROM abonnements_push WHERE endpoint = ?").bind(endpoint).run();
  bilan.supprimes = expires.size;
  return bilan;
}
