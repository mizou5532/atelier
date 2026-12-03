import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium, servir, ouvrir } from "./outils.mjs";

let navigateur, site;
before(async () => { navigateur = await chromium.launch(); site = await servir(); });
after(async () => { await navigateur.close(); site.fermer(); });

const RESETS = {
  bandeau: [
    { id: "claude|a_reclamer|1", produit: "claude", type: "a_reclamer", titre: "Claude : reset à réclamer avant jeu. 10 déc. à 17 h", texte: "One free full reset.",
      quand: null, limite: { texte: "jeu. 10 déc. à 17 h", relatif: "dans 6 jours" }, lien: "https://x.com/ClaudeDevs/status/2", sources: ["claude-resets"], uneSeuleSource: true,
      comptes: [{ compteId: 1, nom: "Claude 1", courriel: "un@exemple.ca", reclame: false, arrive: false, ouvrir: "https://claude.ai/code" }, { compteId: 2, nom: "Claude 2", reclame: false, arrive: false, ouvrir: "https://claude.ai/code" }] },
    { id: "antigravity|fait|2", produit: "antigravity", type: "fait", titre: "Antigravity : reset fait mer. 26 nov. à 14 h", texte: "Gemini reset for everyone",
      quand: { texte: "mer. 26 nov. à 14 h", relatif: "il y a 1 jour" }, limite: null, lien: null, sources: ["agy-resets", "nextreset"], uneSeuleSource: false,
      comptes: [{ compteId: 3, nom: "Google 1", reclame: false, arrive: true, ouvrir: "https://antigravity.google.com/remote" }, { compteId: 4, nom: "Google 2", reclame: false, arrive: false, ouvrir: "https://antigravity.google.com/remote" }] },
    { id: "claude|prevision|3", produit: "claude", type: "prevision", titre: "Prévision : prochain reset Claude probable dans 9 jours (estimation de claudereset, pas une annonce)", texte: "",
      quand: { texte: "sam. 13 déc. à 12 h", relatif: "dans 9 jours" }, limite: null, lien: null, sources: ["claudereset"], uneSeuleSource: true, comptes: [] },
  ],
  historique: [{ id: "antigravity|fait|2", produit: "antigravity", type: "fait", titre: "Antigravity : reset fait mer. 26 nov. à 14 h", texte: "", quand: null, limite: null, lien: null, sources: ["agy-resets"], uneSeuleSource: true, comptes: [] }],
  sources: [{ nom: "claude-resets", etat: "ok", depuis: null, majRelatif: "il y a 5 min" }, { nom: "agy-resets", etat: "injoignable", depuis: "14 h 05", majRelatif: null }],
};

test("accueil : bandeau des resets, ouvrir et réclamer", async () => {
  const { page, envois, fermer } = await ouvrir(navigateur, site.url, { reponses: { "GET /api/resets": RESETS } });
  await page.getByText("🎁 Claude : reset à réclamer avant jeu. 10 déc. à 17 h").waitFor();
  assert.ok(await page.getByText("✅ Antigravity : reset fait mer. 26 nov. à 14 h").isVisible());
  assert.ok(await page.getByText("arrivé sur Google 1 ✓ · Google 2 : pas encore vu").isVisible());
  assert.ok(await page.getByText("Prévision : prochain reset Claude probable dans 9 jours (estimation de claudereset, pas une annonce)").isVisible());
  assert.equal(await page.getByRole("link", { name: "Ouvrir Claude 1" }).getAttribute("href"), "https://claude.ai/code");
  assert.equal(await page.getByRole("link", { name: "Ouvrir Claude 1" }).getAttribute("data-courriel"), "un@exemple.ca");
  assert.ok(await page.getByText("une seule source").first().isVisible());
  await page.getByLabel("Réclamé · Claude 1").click(); // la case suit ce que le serveur a enregistré
  await page.waitForTimeout(150);
  assert.ok(envois.some((e) => e.methode === "POST" && e.chemin === "/api/resets/claude%7Ca_reclamer%7C1/reclame" && e.corps.compteId === 1 && e.corps.reclame === true));
  await fermer();
});

test("accueil sans réponse des resets : pas de bandeau, pas d'erreur", async () => {
  const { page, fermer } = await ouvrir(navigateur, site.url);
  await page.getByText("Pistes").first().waitFor();
  assert.equal(await page.getByText("🎁").count(), 0);
  await fermer();
});

test("page Quotas : historique et état des sources", async () => {
  const { page, fermer } = await ouvrir(navigateur, `${site.url}/quotas`, { reponses: { "GET /api/resets": RESETS, "GET /api/quotas": { quotas: [], aAssocier: [], courriels: [] } } });
  await page.getByRole("heading", { name: "Historique des resets" }).waitFor();
  assert.ok(await page.getByText("agy-resets : injoignable depuis 14 h 05").isVisible());
  assert.ok(await page.getByText("claude-resets : à jour il y a 5 min").isVisible());
  await fermer();
});

test("réglages : activer les notifications (refusées dans le navigateur de test)", async () => {
  const { page, fermer } = await ouvrir(navigateur, `${site.url}/reglages`, { reponses: { "GET /api/notifications/cle": { cle: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U" } } });
  await page.getByRole("button", { name: "Recevoir les notifications de resets" }).click();
  await page.getByText("Notifications refusées par le navigateur").waitFor();
  await fermer();
});

test("réglages : extension Chrome et service du serveur", async () => {
  const { page, fermer } = await ouvrir(navigateur, `${site.url}/reglages`);
  await page.getByRole("heading", { name: "Extension Chrome" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Télécharger l'extension" }).getAttribute("href"), "/atelier-extension.zip");
  assert.ok(await page.getByText("chrome://extensions").first().isVisible());
  assert.ok(await page.getByText("installer-extension.ps1", { exact: false }).first().isVisible());
  assert.ok(await page.getByText("installer-extension-mac.sh", { exact: false }).first().isVisible());
  assert.ok(await page.getByRole("heading", { name: "Service du serveur maison" }).isVisible());
  const serveur = page.locator("section", { has: page.getByRole("heading", { name: "Service du serveur maison" }) });
  assert.equal(await serveur.getByRole("link", { name: "tableau de bord Cloudflare Zero Trust" }).getAttribute("href"), "https://one.dash.cloudflare.com/");
  assert.ok(await serveur.getByText("Service Auth").first().isVisible());
  assert.equal(await page.getByRole("button", { name: "Afficher le jeton" }).count(), 0);
  await fermer();
});
