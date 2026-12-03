import { describe, it, expect, beforeEach } from "vitest";
import { veillerResets } from "../worker/resets";
import { envTest } from "./aide";

const db = envTest.DB;
const M = new Date("2026-12-03T17:00:00Z"); // 12 h à Montréal

const SOURCES = [
  { nom: "claude-resets", produit: "claude", url: "https://claude-resets.com/api/resets", format: "claude-resets" },
  { nom: "agy-resets", produit: "antigravity", url: "https://agy-resets.com/", format: "texte" },
] as const;

const fluxClaude = (evenements: unknown[]) => JSON.stringify({ providers: { claude: { events: evenements } } });
const EVENEMENTS = [
  { id: "juillet", date: "2026-07-16T18:00:00Z", kind: "reset", resetType: "regular", scope: "all", note: "Reset for all users.", url: "https://x.com/ClaudeDevs/status/1" },
  { id: "banked", date: "2026-12-01T19:00:00Z", kind: "reset", resetType: "banked", scope: ["Pro", "Max"], note: "One free full reset.", url: "https://x.com/ClaudeDevs/status/2", expiresAt: "2026-12-10T22:00:00Z" },
];

function faux(pages: Record<string, () => Response>) {
  const appels: string[] = [];
  const f = (async (entree: string | URL | Request) => {
    const url = String(entree instanceof Request ? entree.url : entree);
    appels.push(url);
    if (url.includes("generativelanguage")) return pages.gemini?.() ?? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "[]" }] } }] }));
    const cle = Object.keys(pages).find((k) => url.startsWith(k));
    return cle ? pages[cle]() : new Response("introuvable", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, appels };
}
const pagesNormales = (evenements: unknown[] = EVENEMENTS) => ({
  "https://claude-resets.com": () => new Response(fluxClaude(evenements), { headers: { "content-type": "application/json" } }),
  "https://agy-resets.com": () => new Response("<html><body><h1>Antigravity resets</h1><p>No new reset.</p></body></html>"),
});
const env = { ...envTest, GEMINI_CLE: "cle-test", GEMINI_MODELE: "modele-test" };
const notifications = async () => (await db.prepare("SELECT titre, corps, a_envoyer_le FROM notifications ORDER BY id").all<any>()).results;

beforeEach(async () => {
  await db.batch(["reclames", "arrivees_reset", "annonces_reset", "sources_reset", "notifications", "remontees"].map((t) => db.prepare(`DELETE FROM ${t}`)));
  await db.prepare("UPDATE comptes_ia SET forfait = ''").run();
});

describe("veille des resets", () => {
  it("premier passage : l'historique ne notifie pas, le reset à réclamer oui", async () => {
    const { f } = faux(pagesNormales());
    const r = await veillerResets(env, M, f, SOURCES);
    expect(r).toMatchObject({ nouvelles: 2, erreurs: [] });
    expect((await db.prepare("SELECT COUNT(*) AS n FROM annonces_reset").first<any>()).n).toBe(2);
    const n = await notifications();
    expect(n).toHaveLength(1);
    expect(n[0].titre).toBe("Reset Claude à réclamer avant jeu. 10 déc. à 17 h");
  });

  it("deuxième passage identique : rien de nouveau", async () => {
    const { f } = faux(pagesNormales());
    await veillerResets(env, M, f, SOURCES);
    const r = await veillerResets(env, new Date(M.getTime() + 900_000), f, SOURCES);
    expect(r.nouvelles).toBe(0);
    expect(await notifications()).toHaveLength(1);
  });

  it("une source cassée : notée injoignable, les annonces restent", async () => {
    await veillerResets(env, M, faux(pagesNormales()).f, SOURCES);
    const { f } = faux({ ...pagesNormales(), "https://agy-resets.com": () => new Response("panne", { status: 500 }), "https://claude-resets.com": () => new Response("<html>erreur</html>") });
    const r = await veillerResets(env, new Date(M.getTime() + 900_000), f, SOURCES);
    expect(r.erreurs.sort()).toEqual(["agy-resets", "claude-resets"]);
    const s = await db.prepare("SELECT erreur, erreur_depuis FROM sources_reset WHERE nom = 'agy-resets'").first<any>();
    expect(s).toEqual({ erreur: "injoignable", erreur_depuis: new Date(M.getTime() + 900_000).toISOString() });
    expect((await db.prepare("SELECT COUNT(*) AS n FROM annonces_reset").first<any>()).n).toBe(2);
  });

  it("une page texte inchangée n'est pas relue par l'IA", async () => {
    const { f, appels } = faux(pagesNormales());
    await veillerResets(env, M, f, SOURCES);
    await veillerResets(env, new Date(M.getTime() + 900_000), f, SOURCES);
    expect(appels.filter((u) => u.includes("generativelanguage"))).toHaveLength(1);
  });

  it("une page texte qui change à chaque passage n'est relue par l'IA qu'une fois par heure", async () => {
    let n = 0;
    const { f, appels } = faux({ ...pagesNormales(), "https://agy-resets.com": () => new Response(`<p>Dernier reset il y a ${++n} min</p>`) });
    for (let i = 0; i < 4; i++) await veillerResets(env, new Date(M.getTime() + i * 900_000), f, SOURCES); // 4 passages en 45 min
    expect(appels.filter((u) => u.includes("generativelanguage"))).toHaveLength(1);
    await veillerResets(env, new Date(M.getTime() + 3_600_000), f, SOURCES); // une heure plus tard
    expect(appels.filter((u) => u.includes("generativelanguage"))).toHaveLength(2);
  });

  it("une annonce lue par l'IA sur une page texte", async () => {
    const reponse = [{ type: "fait", annonce_le: "2026-12-03T15:00:00Z", reset_le: "2026-12-03T15:00:00Z", limite_le: null, portee: [], lien: "https://x.com/_mohansolo/status/7", texte: "Gemini quotas reset for everyone" }];
    const { f } = faux({ ...pagesNormales([]), gemini: () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reponse) }] } }] })) });
    await veillerResets(env, M, f, SOURCES);
    const n = await notifications();
    expect(n.map((x: any) => x.titre)).toEqual(["Reset Antigravity fait"]);
    expect(n[0].corps).toBe("Gemini quotas reset for everyone");
  });

  it("une annonce qui ne touche pas le forfait du propriétaire ne notifie pas", async () => {
    await db.prepare("UPDATE comptes_ia SET forfait = 'Max' WHERE type = 'claude'").run();
    const seul = [{ id: "ent", date: "2026-12-03T15:00:00Z", kind: "reset", resetType: "regular", scope: ["Enterprise"], note: "Enterprise only", url: "https://x.com/ClaudeDevs/status/9" }];
    await veillerResets(env, M, faux(pagesNormales(seul)).f, SOURCES);
    expect(await notifications()).toHaveLength(0);
  });

  it("rappel 24 h avant la fin, une seule fois, même la nuit", async () => {
    const proche = [{ ...EVENEMENTS[1], expiresAt: "2026-12-04T09:00:00Z" }]; // dans 16 h
    const nuit = new Date("2026-12-04T05:00:00Z"); // minuit à Montréal
    const { f } = faux(pagesNormales(proche));
    await veillerResets(env, M, f, SOURCES);
    await veillerResets(env, nuit, f, SOURCES);
    await veillerResets(env, new Date(nuit.getTime() + 900_000), f, SOURCES);
    const rappels = (await notifications()).filter((x: any) => x.titre.startsWith("Plus que 24 h"));
    expect(rappels).toHaveLength(1);
    expect(rappels[0].titre).toBe("Plus que 24 h pour réclamer ton reset Claude");
    expect(rappels[0].a_envoyer_le).toBe(M.toISOString());
  });

  it("pas de rappel quand tous les comptes ont réclamé", async () => {
    const proche = [{ ...EVENEMENTS[1], expiresAt: "2026-12-04T09:00:00Z" }];
    const { f } = faux(pagesNormales(proche));
    await veillerResets(env, new Date("2026-12-01T20:00:00Z"), f, SOURCES);
    const id = (await db.prepare("SELECT id FROM annonces_reset").first<any>()).id;
    await db.batch([db.prepare("INSERT INTO reclames VALUES (?, 1)").bind(id), db.prepare("INSERT INTO reclames VALUES (?, 2)").bind(id)]);
    await veillerResets(env, M, f, SOURCES);
    expect((await notifications()).filter((x: any) => x.titre.startsWith("Plus que 24 h"))).toHaveLength(0);
  });

  it("une remontée après un reset annoncé : « arrivé sur Claude 1 »", async () => {
    const recent = [{ id: "r", date: "2026-12-03T15:00:00Z", kind: "reset", resetType: "regular", scope: "all", note: "Reset for all users.", url: "https://x.com/ClaudeDevs/status/10" }];
    await db.prepare("INSERT INTO remontees (compte_id, fenetre, avant_reste, apres_reste, le) VALUES (1, 'semaine', 20, 100, '2026-12-03T16:00:00.000Z')").run();
    await veillerResets(env, M, faux(pagesNormales(recent)).f, SOURCES);
    expect((await db.prepare("SELECT compte_id FROM arrivees_reset").all()).results).toEqual([{ compte_id: 1 }]);
    expect((await notifications()).map((x: any) => x.titre)).toEqual(["Reset Claude fait", "Reset arrivé sur Claude 1"]);
    await veillerResets(env, new Date(M.getTime() + 900_000), faux(pagesNormales(recent)).f, SOURCES);
    expect(await notifications()).toHaveLength(2);
  });

  it("une remontée sans annonce : reset surprise", async () => {
    await db.prepare("INSERT INTO remontees (compte_id, fenetre, avant_reste, apres_reste, le) VALUES (3, 'Gemini · semaine', 10, 100, '2026-12-03T16:30:00.000Z')").run();
    await veillerResets(env, M, faux(pagesNormales([])).f, SOURCES);
    const a = await db.prepare("SELECT produit, type, sources FROM annonces_reset").first<any>();
    expect(a).toEqual({ produit: "antigravity", type: "fait", sources: '["atelier"]' });
    expect((await notifications()).map((x: any) => x.titre)).toEqual(["Reset surprise repéré sur Google 1"]);
  });
});

import { api } from "./aide";

describe("routes des resets", () => {
  const inserer = (id: string, type: string, quand: string, limite: string | null) => db.prepare(
    `INSERT INTO annonces_reset (id, produit, type, annonce_le, reset_le, limite_le, portee, lien, texte, sources, vue_le, notifiee)
     VALUES (?, 'claude', ?, ?, ?, ?, '[]', 'https://x.com/ClaudeDevs/status/2', 'One free full reset.', '["claude-resets"]', ?, 1)`,
  ).bind(id, type, quand, type === "a_reclamer" ? null : quand, limite, quand);

  it("bandeau : le reset à réclamer, pas le vieux reset fait; réclamé par compte", async () => {
    const maintenant = Date.now();
    await db.batch([
      inserer("a", "a_reclamer", new Date(maintenant - 3_600_000).toISOString(), new Date(maintenant + 6 * 86_400_000).toISOString()),
      inserer("b", "fait", new Date(maintenant - 3 * 86_400_000).toISOString(), null),
    ]);
    const v = (await (await api("/api/resets")).json()) as any;
    expect(v.bandeau.map((x: any) => x.id)).toEqual(["a"]);
    expect(v.bandeau[0]).toMatchObject({ produit: "claude", type: "a_reclamer", uneSeuleSource: true, sources: ["claude-resets"], lien: "https://x.com/ClaudeDevs/status/2" });
    expect(v.bandeau[0].titre).toMatch(/^Claude : reset à réclamer avant /);
    expect(v.bandeau[0].comptes.map((c: any) => [c.nom, c.reclame])).toEqual([["Claude 1", false], ["Claude 2", false]]);
    expect(v.historique.map((x: any) => x.id)).toEqual(["a", "b"]);
    expect((await api("/api/resets/a/reclame", { method: "POST", corps: { compteId: 1, reclame: true } })).status).toBe(204);
    const apres = (await (await api("/api/resets")).json()) as any;
    expect(apres.bandeau[0].comptes.map((c: any) => c.reclame)).toEqual([true, false]);
    expect((await api("/api/resets/a/reclame", { method: "POST", corps: { compteId: 1, reclame: false } })).status).toBe(204);
    expect((await api("/api/resets/inconnue/reclame", { method: "POST", corps: { compteId: 1, reclame: true } })).status).toBe(404);
  });

  it("état des sources", async () => {
    await db.prepare("INSERT INTO sources_reset (nom, erreur, erreur_depuis) VALUES ('agy-resets', 'injoignable', ?)").bind(new Date(Date.now() - 7_200_000).toISOString()).run();
    const v = (await (await api("/api/resets")).json()) as any;
    expect(v.sources.find((s: any) => s.nom === "agy-resets")).toMatchObject({ etat: "injoignable" });
    expect(v.sources.find((s: any) => s.nom === "claude-resets")).toMatchObject({ etat: "jamais", depuis: null });
  });
});

import { tacheMinuterie } from "../worker/index";

describe("minuterie de 15 minutes", () => {
  const bilan = { lues: 0, nouvelles: 0, erreurs: [] as string[] };
  it("la veille et l'envoi tournent même si la synchronisation GitHub échoue", async () => {
    const appels: string[] = [];
    await tacheMinuterie(envTest, M, {
      synchroniser: async () => { appels.push("synchro"); throw new Error("clé GitHub refusée"); },
      veillerResets: async () => { appels.push("veille"); return bilan; },
      envoyerEnAttente: async () => { appels.push("envoi"); return { envoyees: 0, supprimes: 0 }; },
    });
    expect([...appels].sort()).toEqual(["envoi", "synchro", "veille"]);
  });
  it("l'envoi passe après la veille, et tourne même si elle échoue", async () => {
    const appels: string[] = [];
    await tacheMinuterie(envTest, M, {
      synchroniser: async () => ({ nouveaux: 0 }),
      veillerResets: async () => { appels.push("veille"); throw new Error("panne"); },
      envoyerEnAttente: async () => { appels.push("envoi"); return { envoyees: 0, supprimes: 0 }; },
    });
    expect(appels).toEqual(["veille", "envoi"]);
  });
});
