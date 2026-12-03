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
