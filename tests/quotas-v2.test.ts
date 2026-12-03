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
