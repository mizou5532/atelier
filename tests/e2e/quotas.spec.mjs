import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium, servir, ouvrir } from "./outils.mjs";

let navigateur, site;
before(async () => { navigateur = await chromium.launch(); site = await servir(); });
after(async () => { await navigateur.close(); site.fermer(); });

const f = (fenetre, reste, etat, origine, majRelatif, reinit) => ({ fenetre, reste, etat, source: origine === "main" ? "main" : "auto", origine, majRelatif, ...(reinit ? { reinit } : {}) });
const QUOTAS = {
  quotas: [
    { compteId: 1, nom: "Claude 1", type: "claude", plusLibre: false, etoile: null, courriel: "un@exemple.ca", ouvrir: "https://claude.ai/code", resetsDisponibles: { nombre: 1, prochaineFin: "2026-12-10T22:00:00.000Z" }, fenetres: [
      f("session", 60, "normal", "barre", "il y a 12 min", { relatif: "dans 2 h", heure: "15 h 20", jour: "lun." }),
      f("semaine", 38, "normal", "barre", "il y a 12 min", { relatif: "dans 6 jours", heure: "9 h", jour: "lun." })] },
    { compteId: 2, nom: "Claude 2", type: "claude", plusLibre: true, etoile: "claude", courriel: null, ouvrir: "https://claude.ai/code", fenetres: [
      f("session", 100, "plein", "ecran", "il y a 4 h"),
      f("semaine", 82, "normal", "ecran", "il y a 4 h", { relatif: "dans 3 jours", heure: "21 h", jour: "jeu." })] },
    { compteId: 3, nom: "Google 1", type: "google", plusLibre: true, etoile: "gemini", courriel: "g1@exemple.ca", ouvrir: "https://antigravity.google.com/remote", fenetres: [
      f("Gemini · 5 h", 100, "plein", "ecran", "il y a 2 h"),
      f("Gemini · semaine", 79, "normal", "ecran", "il y a 2 h", { relatif: "dans 5 jours", heure: "21 h", jour: "mar." })] },
    { compteId: 4, nom: "Google 2", type: "google", plusLibre: false, etoile: null, courriel: null, ouvrir: "https://antigravity.google.com/remote", fenetres: [] },
  ],
  aAssocier: [{ courriel: "nouveau@exemple.ca", type: "claude" }, { courriel: "g2@exemple.ca", type: "google" }], courriels: [],
};

test("page Quotas : quatre comptes, groupes, deux étoiles, Ouvrir, saisie et association", async () => {
  const { page, envois, fermer } = await ouvrir(navigateur, `${site.url}/quotas`, { reponses: { "GET /api/quotas": QUOTAS } });
  await page.getByRole("heading", { name: "Quotas IA" }).waitFor();
  assert.ok(await page.getByText("★ Pour Claude : Claude 2 · ★ Pour Gemini : Google 1").isVisible());
  const g1 = page.locator("section", { has: page.getByRole("heading", { name: "Google 1" }) });
  assert.ok(await g1.locator(".quota-texte").getByText("Semaine", { exact: true }).isVisible());
  assert.ok(await g1.locator(".quota-texte").getByText("Session (5 h)", { exact: true }).isVisible());
  assert.ok(await g1.getByText("21 % utilisés", { exact: false }).isVisible());
  assert.ok(await g1.getByText("lu à l'écran · il y a 2 h").first().isVisible());
  assert.equal(await g1.getByRole("link", { name: "Ouvrir" }).getAttribute("href"), "https://antigravity.google.com/remote");
  assert.ok(await page.locator("section", { has: page.getByRole("heading", { name: "Claude 1" }) }).getByText("barre d'état · il y a 12 min").first().isVisible());
  assert.ok(await page.getByText("0 % utilisés · réinitialisée").first().isVisible());
  const c1 = page.locator("section", { has: page.getByRole("heading", { name: "Claude 1" }) });
  assert.ok(await c1.getByText("🎁 1 reset gratuit à utiliser avant jeu. 10 déc. à 17 h").isVisible());
  assert.equal(await c1.getByRole("link", { name: "Ouvrir" }).getAttribute("data-courriel"), "un@exemple.ca");
  // Saisie à la main pour Google : une liste des 4 fenêtres d'Antigravity.
  const g2 = page.locator("section", { has: page.getByRole("heading", { name: "Google 2" }) });
  assert.equal(await g2.getByLabel("Fenêtre").locator("option").count(), 2);
  await g2.getByLabel("Fenêtre").selectOption("Gemini · semaine");
  await g2.getByLabel("Utilisé (%)").fill("40");
  await g2.getByLabel("Revient dans (heures)").fill("3");
  await g2.getByRole("button", { name: "Enregistrer" }).click();
  // Association : un courriel Google ne propose que les comptes Google.
  const choixGoogle = page.getByLabel("Compte pour g2@exemple.ca");
  assert.deepEqual(await choixGoogle.locator("option").allTextContents(), ["Choisir…", "Google 1", "Google 2"]);
  await choixGoogle.selectOption("4");
  await page.getByLabel("Compte pour nouveau@exemple.ca").selectOption("1");
  await page.waitForTimeout(150);
  assert.ok(envois.some((e) => e.chemin === "/api/quotas/main" && e.corps.compteId === 4 && e.corps.fenetre === "Gemini · semaine" && e.corps.reste === 60 && e.corps.revientDansHeures === 3));
  assert.ok(envois.some((e) => e.chemin === "/api/quotas/courriels" && e.corps.courriel === "g2@exemple.ca" && e.corps.compteId === 4 && e.corps.type === "google"));
  assert.ok(envois.some((e) => e.chemin === "/api/quotas/courriels" && e.corps.courriel === "nouveau@exemple.ca" && e.corps.compteId === 1 && e.corps.type === "claude"));
  await fermer();
});

test("bulles de l'accueil", async () => {
  const { accueilExemple } = await import("./outils.mjs");
  const a = accueilExemple(); a.quotas = QUOTAS.quotas;
  const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: a });
  await page.getByText("Claude 2 · 18 % utilisés ★").waitFor();
  assert.ok(await page.getByText("Claude 1 · 62 % utilisés").isVisible());
  assert.ok(await page.getByText("Google 1 · 21 % utilisés ★").isVisible());
  assert.ok(await page.getByText("Google 2 · —").isVisible());
  await fermer();
});
