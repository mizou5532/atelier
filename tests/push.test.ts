import { describe, it, expect, beforeEach } from "vitest";
import { chiffrerCharge, jetonVapid, clePubliqueVapid, planifier, envoyerEnAttente } from "../worker/push";
import { api, envTest } from "./aide";

/** Paramètre ECDH de deriveBits : les types Cloudflare l'appellent « $public », le moteur attend « public » (norme Web Crypto). */
const ecdh = (cle: CryptoKey) => ({ name: "ECDH", public: cle }) as unknown as SubtleCryptoDeriveKeyAlgorithm;


const db = envTest.DB;
const enc = new TextEncoder();

const b64url = (o: Uint8Array) => btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

async function hkdf(sel: Uint8Array, ikm: Uint8Array, info: Uint8Array, octets: number) {
  const cle = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sel, info }, cle, octets * 8));
}
const joindre = (...p: Uint8Array[]) => { const r = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { r.set(x, i); i += x.length; } return r; };

/** Déchiffrement côté navigateur (RFC 8291), écrit ici seulement pour vérifier le chiffrement d'Atelier. */
async function dechiffrer(corps: Uint8Array, client: CryptoKeyPair, auth: Uint8Array): Promise<string> {
  const sel = corps.slice(0, 16);
  const taille = new DataView(corps.buffer, corps.byteOffset + 16, 4).getUint32(0);
  expect(taille).toBe(4096);
  const longueurCle = corps[20];
  const serveurPublic = corps.slice(21, 21 + longueurCle);
  const chiffre = corps.slice(21 + longueurCle);
  const clientPublic = new Uint8Array((await crypto.subtle.exportKey("raw", client.publicKey)) as ArrayBuffer);
  const clePubServeur = await crypto.subtle.importKey("raw", serveurPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits(ecdh(clePubServeur), client.privateKey, 256));
  const ikm = await hkdf(auth, secret, joindre(enc.encode("WebPush: info\0"), clientPublic, serveurPublic), 32);
  const cek = await hkdf(sel, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sel, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const cle = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const clair = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, cle, chiffre));
  let fin = clair.length - 1;
  while (fin > 0 && clair[fin] === 0) fin--;
  expect(clair[fin]).toBe(2);
  return new TextDecoder().decode(clair.slice(0, fin));
}

async function clientNavigateur() {
  const paire = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { paire, auth, cles: { p256dh: b64url(new Uint8Array((await crypto.subtle.exportKey("raw", paire.publicKey)) as ArrayBuffer)), auth: b64url(auth) } };
}

async function cleVapid() {
  const paire = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return { jwk: (await crypto.subtle.exportKey("jwk", paire.privateKey)) as JsonWebKey, publique: paire.publicKey };
}

describe("chiffrement des notifications (RFC 8291)", () => {
  it("un navigateur retrouve le message", async () => {
    const c = await clientNavigateur();
    const corps = await chiffrerCharge("bonjour", c.cles);
    expect(await dechiffrer(corps, c.paire, c.auth)).toBe("bonjour");
  });
});

describe("jeton VAPID", () => {
  it("signé ES256, avec audience et expiration", async () => {
    const v = await cleVapid();
    const M = new Date("2026-12-03T17:00:00Z");
    const jeton = await jetonVapid("https://web.push.apple.com", v.jwk, "mailto:proprio@exemple.ca", M);
    const [h, p, s] = jeton.split(".");
    expect(JSON.parse(new TextDecoder().decode(deB64url(h)))).toEqual({ typ: "JWT", alg: "ES256" });
    const charge = JSON.parse(new TextDecoder().decode(deB64url(p)));
    expect(charge).toEqual({ aud: "https://web.push.apple.com", exp: M.getTime() / 1000 + 12 * 3600, sub: "mailto:proprio@exemple.ca" });
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, v.publique, deB64url(s), enc.encode(`${h}.${p}`))).toBe(true);
    expect(deB64url(clePubliqueVapid(v.jwk))).toEqual(new Uint8Array((await crypto.subtle.exportKey("raw", v.publique)) as ArrayBuffer));
  });
});

describe("file d'attente et heures calmes", () => {
  beforeEach(async () => { await db.batch([db.prepare("DELETE FROM notifications"), db.prepare("DELETE FROM abonnements_push")]); });

  it("la nuit, la notification attend 7 h (heure de Montréal)", async () => {
    await planifier(db, { titre: "T", corps: "C" }, new Date("2026-12-04T04:30:00Z")); // 23 h 30 à Montréal
    await planifier(db, { titre: "U", corps: "C", urgent: true }, new Date("2026-12-04T04:30:00Z"));
    await planifier(db, { titre: "J", corps: "C" }, new Date("2026-12-04T17:00:00Z")); // 12 h
    const l = (await db.prepare("SELECT titre, a_envoyer_le FROM notifications ORDER BY id").all()).results;
    expect(l).toEqual([
      { titre: "T", a_envoyer_le: "2026-12-04T12:00:00.000Z" },
      { titre: "U", a_envoyer_le: "2026-12-04T04:30:00.000Z" },
      { titre: "J", a_envoyer_le: "2026-12-04T17:00:00.000Z" },
    ]);
  });

  it("avant 7 h, même jour", async () => {
    await planifier(db, { titre: "T", corps: "C" }, new Date("2026-12-04T08:00:00Z")); // 3 h à Montréal
    expect((await db.prepare("SELECT a_envoyer_le FROM notifications").first<any>()).a_envoyer_le).toBe("2026-12-04T12:00:00.000Z");
  });

  it("envoi : un abonnement expiré est supprimé, l'autre reçoit", async () => {
    const v = await cleVapid();
    const a = await clientNavigateur();
    const b = await clientNavigateur();
    await db.batch([
      db.prepare("INSERT INTO abonnements_push VALUES ('https://push.exemple/a', ?, ?, '2026-12-01')").bind(a.cles.p256dh, a.cles.auth),
      db.prepare("INSERT INTO abonnements_push VALUES ('https://push.exemple/b', ?, ?, '2026-12-01')").bind(b.cles.p256dh, b.cles.auth),
    ]);
    const M = new Date("2026-12-04T17:00:00Z");
    await planifier(db, { titre: "Reset Claude fait", corps: "Pour tout le monde" }, M);
    const recus: { url: string; entetes: Headers; corps: Uint8Array }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      recus.push({ url, entetes: new Headers(init.headers), corps: new Uint8Array(init.body as ArrayBuffer) });
      return new Response(null, { status: url.endsWith("/b") ? 410 : 201 });
    }) as unknown as typeof fetch;
    const r = await envoyerEnAttente({ ...envTest, VAPID_CLE: JSON.stringify(v.jwk) }, M, f);
    expect(r).toEqual({ envoyees: 1, supprimes: 1 });
    expect(recus).toHaveLength(2);
    expect(recus[0].entetes.get("content-encoding")).toBe("aes128gcm");
    expect(recus[0].entetes.get("ttl")).toBe("86400");
    expect(recus[0].entetes.get("authorization")).toMatch(/^vapid t=.+, k=.+$/);
    expect(JSON.parse(await dechiffrer(recus[0].corps, a.paire, a.auth))).toEqual({ titre: "Reset Claude fait", corps: "Pour tout le monde" });
    expect((await db.prepare("SELECT endpoint FROM abonnements_push").all()).results).toEqual([{ endpoint: "https://push.exemple/a" }]);
    expect((await db.prepare("SELECT envoyee_le FROM notifications").first<any>()).envoyee_le).toBe(M.toISOString());
    expect(await envoyerEnAttente({ ...envTest, VAPID_CLE: JSON.stringify(v.jwk) }, M, f)).toEqual({ envoyees: 0, supprimes: 0 });
  });

  it("sans clé VAPID : rien n'est envoyé, rien ne plante", async () => {
    await planifier(db, { titre: "T", corps: "C" }, new Date("2026-12-04T17:00:00Z"));
    expect(await envoyerEnAttente({ ...envTest, VAPID_CLE: undefined }, new Date("2026-12-04T17:00:00Z"), (async () => { throw new Error("pas d'appel"); }) as unknown as typeof fetch)).toEqual({ envoyees: 0, supprimes: 0 });
  });
});

describe("routes des notifications", () => {
  beforeEach(async () => { await db.prepare("DELETE FROM abonnements_push").run(); });

  it("abonnement du propriétaire, puis désabonnement", async () => {
    const c = await clientNavigateur();
    const corps = { endpoint: "https://web.push.apple.com/abc", keys: c.cles };
    expect((await api("/api/notifications/abonnement", { method: "POST", corps })).status).toBe(204);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM abonnements_push").first<any>()).n).toBe(1);
    expect((await api("/api/notifications/abonnement", { method: "DELETE", corps: { endpoint: corps.endpoint } })).status).toBe(204);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM abonnements_push").first<any>()).n).toBe(0);
  });

  it("adresse non https refusée", async () => {
    const c = await clientNavigateur();
    expect((await api("/api/notifications/abonnement", { method: "POST", corps: { endpoint: "http://x/y", keys: c.cles } })).status).toBe(400);
  });

  it("le jeton de service ne peut pas s'abonner", async () => {
    const c = await clientNavigateur();
    const r = await api("/api/notifications/abonnement", { method: "POST", charge: { common_name: "service-test.access" }, corps: { endpoint: "https://web.push.apple.com/abc", keys: c.cles } });
    expect(r.status).toBe(403);
  });

  it("clé publique : null sans secret, sinon la clé", async () => {
    expect(await (await api("/api/notifications/cle")).json()).toEqual({ cle: null });
    const v = await cleVapid();
    const r = await api("/api/notifications/cle", { env: { ...envTest, VAPID_CLE: JSON.stringify(v.jwk) } });
    expect(((await r.json()) as any).cle).toBe(clePubliqueVapid(v.jwk));
  });
});
