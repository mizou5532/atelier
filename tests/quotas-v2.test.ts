import { describe, it, expect } from "vitest";
import { envTest } from "./aide";

const db = envTest.DB;

describe("migration 0012 : quatre comptes", () => {
  it("quatre comptes, ouverture et courriels repris", async () => {
    const c = (await db.prepare("SELECT id, nom, type, ouvrir FROM comptes_ia ORDER BY ordre").all()).results as any[];
    expect(c.map((x) => x.nom)).toEqual(["Claude 1", "Claude 2", "Google 1", "Google 2"]);
    expect(c[0].ouvrir).toBe("https://claude.ai/code");
    expect(c[3]).toMatchObject({ id: 4, type: "google", ouvrir: "https://antigravity.google.com/remote" });
  });

  it("tables de la veille présentes", async () => {
    const noms = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map((x: any) => x.name);
    for (const t of ["courriels_ia", "remontees", "annonces_reset", "sources_reset", "reclames", "arrivees_reset", "abonnements_push", "notifications"]) {
      expect(noms).toContain(t);
    }
  });
});

import { detecterRemontee, plusLibreParFamille, fenetreValide } from "../shared/quotas";

describe("detecterRemontee", () => {
  const M = new Date("2026-12-03T17:00:00Z");
  it("remontée avant l'heure prévue", () => expect(detecterRemontee({ reste: 30, reinit_le: "2026-12-03T20:00:00Z" }, 100, M)).toBe(true));
  it("fin normale de la fenêtre : pas une remontée", () => expect(detecterRemontee({ reste: 30, reinit_le: "2026-12-03T17:05:00Z" }, 100, M)).toBe(false));
  it("petite variation : non", () => expect(detecterRemontee({ reste: 70, reinit_le: "2026-12-04T20:00:00Z" }, 85, M)).toBe(false));
  it("pas de lecture avant : non", () => expect(detecterRemontee(null, 100, M)).toBe(false));
  it("heure de retour inconnue : non", () => expect(detecterRemontee({ reste: 30, reinit_le: null }, 100, M)).toBe(false));
});

describe("étoiles et fenêtres", () => {
  it("étoiles par famille", () => {
    const n = (reste: number) => ({ reste, etat: "normal" }) as any;
    expect(plusLibreParFamille([
      { id: 1, type: "claude", fenetres: { session: n(20), semaine: n(50) } },
      { id: 2, type: "claude", fenetres: { session: n(90), semaine: n(60) } },
      { id: 3, type: "google", fenetres: { "Gemini · 5 h": n(100), "Gemini · semaine": n(79) } },
      { id: 4, type: "google", fenetres: {} },
    ])).toEqual({ claude: 2, gemini: 3 });
    expect(plusLibreParFamille([])).toEqual({ claude: null, gemini: null });
  });
  it("noms de fenêtres", () => {
    expect(fenetreValide("google", "Gemini · semaine")).toBe(true);
    expect(fenetreValide("google", "Claude et GPT · 5 h")).toBe(true);
    expect(fenetreValide("google", "session")).toBe(false);
    expect(fenetreValide("claude", "session")).toBe(true);
    expect(fenetreValide("claude", "semaine · Sonnet")).toBe(true);
    expect(fenetreValide("claude", "Bidon")).toBe(false);
    expect(fenetreValide("claude", `semaine · ${"x".repeat(41)}`)).toBe(false);
  });
});

import { beforeEach } from "vitest";
import { api } from "./aide";

const SERVICE = { common_name: "service-test.access" };
const lire = (corps: unknown) => api("/api/quotas/lecture", { method: "POST", charge: SERVICE, corps });

describe("entrée des lectures à l'écran", () => {
  beforeEach(async () => {
    await db.batch([db.prepare("DELETE FROM quotas"), db.prepare("DELETE FROM courriels_ia"), db.prepare("DELETE FROM remontees")]);
  });

  it("lecture Google par le jeton de service", async () => {
    await db.prepare("INSERT INTO courriels_ia VALUES ('g1@exemple.ca', 'google', 3)").run();
    const r = await lire({ type: "google", courriel: "G1@exemple.ca", origine: "ecran",
      fenetres: [{ fenetre: "Gemini · semaine", reste: 79, reinit_le: 1765300000 }, { fenetre: "Gemini · 5 h", reste: 100, reinit_le: null }] });
    expect(r.status).toBe(204);
    const l = (await db.prepare("SELECT fenetre, utilise_pct, reinit_le, origine, source FROM quotas WHERE compte_id = 3 ORDER BY fenetre").all()).results;
    expect(l).toEqual([
      { fenetre: "Gemini · 5 h", utilise_pct: 0, reinit_le: null, origine: "ecran", source: "auto" },
      { fenetre: "Gemini · semaine", utilise_pct: 21, reinit_le: new Date(1765300000 * 1000).toISOString(), origine: "ecran", source: "auto" },
    ]);
  });

  it("courriel inconnu → 202 et à associer, une seule fois", async () => {
    const corps = { type: "google", courriel: "inconnu@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "Gemini · 5 h", reste: 50, reinit_le: null }] };
    expect((await lire(corps)).status).toBe(202);
    expect((await lire(corps)).status).toBe(202);
    const q = (await (await api("/api/quotas")).json()) as any;
    expect(q.aAssocier).toEqual([{ courriel: "inconnu@exemple.ca", type: "google" }]);
    await api("/api/quotas/courriels", { method: "POST", corps: { courriel: "inconnu@exemple.ca", compteId: 4, type: "google" } });
    expect((await lire(corps)).status).toBe(204);
  });

  it("fenêtre inventée → 400, rien d'écrit", async () => {
    await db.prepare("INSERT INTO courriels_ia VALUES ('g1@exemple.ca', 'google', 3)").run();
    const r = await lire({ type: "google", courriel: "g1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "Bidon", reste: 10, reinit_le: null }] });
    expect(r.status).toBe(400);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM quotas").first<any>()).n).toBe(0);
  });

  it("jeton de service refusé ailleurs que sur les entrées de quotas", async () => {
    const r = await api("/api/quotas/main", { method: "POST", charge: SERVICE, corps: { compteId: 3, fenetre: "Gemini · 5 h", reste: 60, revientDansHeures: 3 } });
    expect(r.status).toBe(403);
    expect((await api("/api/quotas", { charge: SERVICE })).status).toBe(403);
  });

  it("remontée notée quand un quota revient avant l'heure prévue", async () => {
    await db.prepare("INSERT INTO courriels_ia VALUES ('c1@exemple.ca', 'claude', 1)").run();
    const dansDeuxHeures = Math.floor(Date.now() / 1000) + 7200;
    await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "semaine", reste: 30, reinit_le: dansDeuxHeures }] });
    await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "semaine", reste: 100, reinit_le: dansDeuxHeures + 7 * 86400 }] });
    const r = (await db.prepare("SELECT compte_id, fenetre, avant_reste, apres_reste FROM remontees").all()).results;
    expect(r).toEqual([{ compte_id: 1, fenetre: "semaine", avant_reste: 30, apres_reste: 100 }]);
  });

  it("plusieurs appareils : une lecture plus vieille, arrivée en retard, n'écrase pas une plus récente", async () => {
    await db.prepare("INSERT INTO courriels_ia VALUES ('c1@exemple.ca', 'claude', 1)").run();
    // Le Mac lit il y a 1 min (40 % restants); le PC envoie ensuite une lecture qui attendait depuis 10 min (90 %).
    const avant = Date.now();
    expect((await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", lu_il_y_a: 60, fenetres: [{ fenetre: "session", reste: 40, reinit_le: null, lu_il_y_a: 60 }] })).status).toBe(204);
    expect((await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", lu_il_y_a: 600, fenetres: [{ fenetre: "session", reste: 90, reinit_le: null, lu_il_y_a: 600 }, { fenetre: "semaine", reste: 70, reinit_le: null, lu_il_y_a: 600 }] })).status).toBe(204);
    const l = (await db.prepare("SELECT fenetre, utilise_pct, maj_le FROM quotas WHERE compte_id = 1 ORDER BY fenetre").all<{ fenetre: string; utilise_pct: number; maj_le: string }>()).results;
    expect(l.map((x) => [x.fenetre, x.utilise_pct])).toEqual([["semaine", 30], ["session", 60]]); // la plus récente reste; « semaine » n'avait rien de plus récent
    const age = (x: { maj_le: string }) => (avant - Date.parse(x.maj_le)) / 1000;
    expect(age(l[0])).toBeGreaterThan(595); expect(age(l[0])).toBeLessThan(605); // avec sa vraie heure de lecture
    expect(age(l[1])).toBeGreaterThan(55); expect(age(l[1])).toBeLessThan(65);
    // Une lecture plus récente remplace, bien sûr.
    await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "session", reste: 35, reinit_le: null, lu_il_y_a: 5 }] });
    expect((await db.prepare("SELECT utilise_pct FROM quotas WHERE compte_id = 1 AND fenetre = 'session'").first<any>()).utilise_pct).toBe(65);
  });

  it("sans durée (extensions d'avant) : la lecture compte pour maintenant; durée négative refusée", async () => {
    await db.prepare("INSERT INTO courriels_ia VALUES ('c1@exemple.ca', 'claude', 1)").run();
    await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "session", reste: 50, reinit_le: null }] });
    const x = await db.prepare("SELECT maj_le FROM quotas WHERE compte_id = 1").first<{ maj_le: string }>();
    expect(Math.abs(Date.now() - Date.parse(x!.maj_le))).toBeLessThan(10_000);
    await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "session", reste: 20, reinit_le: null }] });
    expect((await db.prepare("SELECT utilise_pct FROM quotas WHERE compte_id = 1 AND fenetre = 'session'").first<any>()).utilise_pct).toBe(80);
    expect((await lire({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", lu_il_y_a: -5, fenetres: [{ fenetre: "session", reste: 20, reinit_le: null }] })).status).toBe(400);
  });

  it("vue des quotas : étoiles, adresse d'ouverture, origine", async () => {
    await db.batch([
      db.prepare("INSERT INTO courriels_ia VALUES ('c2@exemple.ca', 'claude', 2)"),
      db.prepare("INSERT INTO courriels_ia VALUES ('g1@exemple.ca', 'google', 3)"),
    ]);
    const futur = Math.floor(Date.now() / 1000) + 3600;
    await lire({ type: "claude", courriel: "c2@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "session", reste: 90, reinit_le: futur }, { fenetre: "semaine", reste: 60, reinit_le: futur + 86400 }] });
    await lire({ type: "google", courriel: "g1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "Gemini · 5 h", reste: 100, reinit_le: null }, { fenetre: "Gemini · semaine", reste: 79, reinit_le: futur }] });
    const q = ((await (await api("/api/quotas")).json()) as any).quotas;
    const parNom = (n: string) => q.find((x: any) => x.nom === n);
    expect(parNom("Claude 2")).toMatchObject({ etoile: "claude", plusLibre: true, courriel: "c2@exemple.ca", ouvrir: "https://claude.ai/code" });
    expect(parNom("Google 1")).toMatchObject({ etoile: "gemini", ouvrir: "https://antigravity.google.com/remote" });
    expect(parNom("Google 1").fenetres.find((f: any) => f.fenetre === "Gemini · semaine")).toMatchObject({ reste: 79, origine: "ecran" });
    // L'heure exacte de la dernière lecture (pour voir dans l'extension si un compte n'est plus à jour).
    const majLe = parNom("Google 1").fenetres[0].majLe;
    expect(Date.now() - Date.parse(majLe)).toBeLessThan(60_000);
    expect(parNom("Claude 1")).toMatchObject({ etoile: null, plusLibre: false, courriel: null });
  });
});

describe("resets gratuits par compte et jeton du serveur", () => {
  beforeEach(async () => {
    await db.batch(["quotas", "courriels_ia", "remontees", "resets_compte", "notifications"].map((t) => db.prepare(`DELETE FROM ${t}`)));
    await db.prepare("INSERT INTO courriels_ia VALUES ('c1@exemple.ca', 'claude', 1)").run();
  });
  const corpsClaude = (resets: unknown[]) => ({ type: "claude", courriel: "c1@exemple.ca", origine: "ecran", fenetres: [{ fenetre: "semaine", reste: 50, reinit_le: null }], resetsDisponibles: resets });

  it("resets gratuits : une lecture plus vieille, arrivée en retard, ne change pas le nombre", async () => {
    const s = Math.floor(Date.now() / 1000);
    await lire({ ...corpsClaude([]), lu_il_y_a: 30 });
    await lire({ ...corpsClaude([{ expire_le: s + 86400 }]), lu_il_y_a: 900 });
    expect((await db.prepare("SELECT nombre FROM resets_compte WHERE compte_id = 1").first<any>()).nombre).toBe(0);
  });

  it("un reset gratuit disponible est gardé, montré et annoncé une seule fois", async () => {
    const fin = Math.floor(Date.parse("2026-12-10T22:00:00Z") / 1000);
    expect((await lire(corpsClaude([{ expire_le: fin }]))).status).toBe(204);
    expect((await lire(corpsClaude([{ expire_le: fin }]))).status).toBe(204);
    const q = ((await (await api("/api/quotas")).json()) as any).quotas;
    expect(q.find((x: any) => x.nom === "Claude 1").resetsDisponibles).toEqual({ nombre: 1, prochaineFin: "2026-12-10T22:00:00.000Z" });
    expect(q.find((x: any) => x.nom === "Claude 2").resetsDisponibles).toBeNull();
    const n = (await db.prepare("SELECT titre FROM notifications").all()).results;
    expect(n).toEqual([{ titre: "Reset gratuit disponible sur Claude 1" }]);
  });

  it("quand le reset est utilisé, le compte passe à 0", async () => {
    await lire(corpsClaude([{ expire_le: null }]));
    await lire(corpsClaude([]));
    const q = ((await (await api("/api/quotas")).json()) as any).quotas;
    expect(q.find((x: any) => x.nom === "Claude 1").resetsDisponibles).toEqual({ nombre: 0, prochaineFin: null });
  });

  it("sans identifiant configuré, un jeton laissé passer par le cadenas écrit des quotas, rien d'autre", async () => {
    const env = { ...envTest, ACCES_SERVICE_ID: "" };
    const r = await api("/api/quotas/lecture", { method: "POST", charge: { common_name: "serveur.access" }, env,
      corps: { type: "claude", courriel: "c1@exemple.ca", origine: "serveur", fenetres: [{ fenetre: "session", reste: 80, reinit_le: null }] } });
    expect(r.status).toBe(204);
    expect((await api("/api/quotas", { charge: { common_name: "serveur.access" }, env })).status).toBe(403);
    expect((await api("/api/reglages", { charge: { common_name: "serveur.access" }, env })).status).toBe(403);
  });

  it("avec un identifiant configuré, les autres jetons sont refusés", async () => {
    const r = await api("/api/quotas/lecture", { method: "POST", charge: { common_name: "autre.access" },
      corps: { type: "claude", courriel: "c1@exemple.ca", origine: "serveur", fenetres: [{ fenetre: "session", reste: 80, reinit_le: null }] } });
    expect(r.status).toBe(403);
  });
});

describe("Google : seulement Gemini, et le reset gratuit reçu", () => {
  beforeEach(async () => {
    await db.batch(["reclames", "arrivees_reset"].map((t) => db.prepare(`DELETE FROM ${t}`)));
    await db.batch(["annonces_reset", "quotas", "courriels_ia"].map((t) => db.prepare(`DELETE FROM ${t}`)));
    await db.prepare("INSERT INTO courriels_ia VALUES ('g1@exemple.ca', 'google', 3)").run();
  });

  it("les fenêtres Claude et GPT d'Antigravity ne sont pas montrées", async () => {
    await lire({ type: "google", courriel: "g1@exemple.ca", origine: "ecran", fenetres: [
      { fenetre: "Gemini · 5 h", reste: 100, reinit_le: null }, { fenetre: "Gemini · semaine", reste: 79, reinit_le: null },
      { fenetre: "Claude et GPT · 5 h", reste: 100, reinit_le: null }, { fenetre: "Claude et GPT · semaine", reste: 99, reinit_le: null }] });
    const q = ((await (await api("/api/quotas")).json()) as any).quotas.find((x: any) => x.nom === "Google 1");
    expect(q.fenetres.map((f: any) => f.fenetre)).toEqual(["Gemini · 5 h", "Gemini · semaine"]);
  });

  it("un reset arrivé sur le compte dans les 7 derniers jours est montré", async () => {
    const il_y_a_2_jours = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await db.batch([
      db.prepare("INSERT INTO annonces_reset (id, produit, type, annonce_le, reset_le, vue_le) VALUES ('r1', 'antigravity', 'fait', ?, ?, ?)").bind(il_y_a_2_jours, il_y_a_2_jours, il_y_a_2_jours),
      db.prepare("INSERT INTO arrivees_reset VALUES ('r1', 3, ?)").bind(il_y_a_2_jours),
    ]);
    const q = ((await (await api("/api/quotas")).json()) as any).quotas;
    expect(q.find((x: any) => x.nom === "Google 1").resetRecu).toEqual({ le: il_y_a_2_jours });
    expect(q.find((x: any) => x.nom === "Google 2").resetRecu).toBeNull();
  });
});

import { creerApp } from "../worker/index";

describe("résumé des quotas pour le calendrier (liaison interne entre Workers)", () => {
  const app = creerApp({ certificats: async () => [] });
  const appeler = (chemin: string, cle: string | null, env: object = { ...envTest, CLE_CALENDRIER: "cle-cal" }) =>
    app.request(`https://atelier${chemin}`, { headers: cle ? { "x-cle-atelier": cle } : {} }, env);

  beforeEach(async () => {
    await db.batch(["quotas", "courriels_ia"].map((t) => db.prepare(`DELETE FROM ${t}`)));
    await db.prepare("INSERT INTO courriels_ia VALUES ('g1@exemple.ca', 'google', 3)").run();
    await lire({ type: "google", courriel: "g1@exemple.ca", origine: "ecran", fenetres: [
      { fenetre: "Gemini · 5 h", reste: 100, reinit_le: null }, { fenetre: "Gemini · semaine", reste: 79, reinit_le: Math.floor(Date.now() / 1000) + 86400 }] });
  });

  it("avec la bonne clé : un résumé compact par compte", async () => {
    const r = await appeler("/api/quotas/resume", "cle-cal");
    expect(r.status).toBe(200);
    const v = (await r.json()) as any;
    expect(v.comptes.map((c: any) => c.nom)).toEqual(["Claude 1", "Claude 2", "Google 1", "Google 2"]);
    const g1 = v.comptes[2];
    expect(g1).toMatchObject({ type: "google", courriel: "g1@exemple.ca", ouvrir: "https://antigravity.google.com/remote", etoile: "gemini" });
    expect(g1.session).toMatchObject({ reste: 100, etat: "normal" });
    expect(g1.semaine.reste).toBe(79);
    expect(g1.semaine.reinit.relatif).toMatch(/^dans/);
    // L'heure exacte du retour, pour que le calendrier puisse afficher « dans 3 jours », « dans 60 h » ou « ven. ».
    expect(Math.abs(Date.parse(g1.semaine.reinit.le) - (Date.now() + 86_400_000))).toBeLessThan(5_000);
    expect(v.comptes[0]).toMatchObject({ session: null, semaine: null });
  });

  it("mauvaise clé, pas de clé, ou clé non configurée : refusé", async () => {
    expect((await appeler("/api/quotas/resume", "autre")).status).toBe(403);
    expect((await appeler("/api/quotas/resume", null)).status).toBe(403);
    expect((await appeler("/api/quotas/resume", "", { ...envTest })).status).toBe(403);
  });

  it("la clé ne donne accès à rien d'autre", async () => {
    expect((await appeler("/api/quotas", "cle-cal")).status).toBe(403);
    expect((await appeler("/api/accueil", "cle-cal")).status).toBe(403);
  });
});
