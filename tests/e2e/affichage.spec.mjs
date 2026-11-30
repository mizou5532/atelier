import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium, servir, ouvrir, accueilExemple, carteExemple } from "./outils.mjs";

let navigateur, site;
before(async () => { navigateur = await chromium.launch(); site = await servir(); });
after(async () => { await navigateur.close(); site.fermer(); });

const NOMS = ["Zèbre", "Atelier", "Pistes", "Météo", "Budget", "Cuisine", "Hockey", "Lecture", "Musique", "Jardin", "Voyage", "Photos"];

/** Douze projets, du plus récent au plus ancien, avec des avancements variés. */
function accueilDouze() {
  const a = accueilExemple();
  a.enCours = NOMS.map((nom, i) => carteExemple({
    id: 100 + i, nom, couleur: ["violet", "vert", "bleu", "orange"][i % 4], initiales: nom.slice(0, 2).toUpperCase(),
    derniere: { quand: `2026-11-${String(29 - i).padStart(2, "0")}T10:00:00Z`, relatif: `il y a ${i + 1} jours`, aLaMain: false },
    avancement: [40, 100, 98, 10, 100, 60, null, 100, 75, 100, 20, 100][i],
    apercu: i % 3 === 0 ? `/api/projets/${100 + i}/apercu?v=1` : null, apercuSource: i % 3 === 0 ? (i === 3 ? "ia" : "site") : null,
    site: i % 2 === 0 ? `https://${nom.toLowerCase()}.exemple` : null,
  }));
  return a;
}

/** Nombre de cartes sur la première rangée. */
const parRangee = (page, selecteur) => page.locator(selecteur).evaluateAll((els) => {
  const haut = Math.min(...els.map((e) => e.getBoundingClientRect().top));
  return els.filter((e) => Math.abs(e.getBoundingClientRect().top - haut) < 2).length;
});
const noms = (page) => page.locator(".v-nom").allTextContents();
const sansDebordement = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("Panneau « Affichage » : par rangée, taille et largeur changent la grille tout de suite et sont enregistrés", async () => {
  const { page, envois, fermer } = await ouvrir(navigateur, site.url, { accueil: accueilDouze(), prefs: { disposition: "vitrine" }, largeur: 1600 });
  await page.locator(".v-carte").first().waitFor();
  await page.getByRole("button", { name: "Affichage" }).click();
  const panneau = page.getByRole("region", { name: "Affichage" });
  await panneau.waitFor();

  await panneau.getByRole("group", { name: "Projets par rangée" }).getByRole("button", { name: "6" }).click();
  assert.equal(await parRangee(page, ".v-carte"), 6, "6 projets par rangée");
  await panneau.getByRole("group", { name: "Projets par rangée" }).getByRole("button", { name: "2" }).click();
  assert.equal(await parRangee(page, ".v-carte"), 2);

  await panneau.getByRole("group", { name: "Projets par rangée" }).getByRole("button", { name: "Auto" }).click();
  await panneau.getByRole("group", { name: "Taille des cartes" }).getByRole("button", { name: "Mini" }).click();
  const mini = await parRangee(page, ".v-carte");
  await panneau.getByRole("group", { name: "Taille des cartes" }).getByRole("button", { name: "Géante" }).click();
  const geante = await parRangee(page, ".v-carte");
  assert.ok(mini >= 6 && geante <= 3 && mini > geante, `mini ${mini} > géante ${geante}`);

  // Largeur : « Tout l'écran » occupe presque toute la fenêtre; « Normale » laisse des marges.
  const largeurGrille = () => page.locator(".vitrine").first().evaluate((e) => e.getBoundingClientRect().width);
  await panneau.getByRole("group", { name: "Largeur de la page" }).getByRole("button", { name: "Tout l'écran" }).click();
  assert.ok((await largeurGrille()) > 1500, "pleine largeur");
  await panneau.getByRole("group", { name: "Largeur de la page" }).getByRole("button", { name: "Normale" }).click();
  assert.ok((await largeurGrille()) <= 1300, "largeur normale");

  await page.waitForTimeout(150);
  const patchs = envois.filter((x) => x.methode === "PATCH" && x.chemin === "/api/preferences").map((x) => x.corps);
  assert.deepEqual(patchs.slice(0, 2), [{ colonnes: 6 }, { colonnes: 2 }]);
  assert.ok(patchs.some((x) => x.taille === "geante") && patchs.some((x) => x.largeur === "pleine"));
  await fermer();
});

test("Format et cadrage des images, étiquette « Illustration » sur une image dessinée par l'IA", async () => {
  const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: accueilDouze(), prefs: { disposition: "vitrine", formatPhoto: "carre", cadrage: "entiere" } });
  const photo = page.locator(".v-carte .apercu").first();
  await photo.waitFor();
  const { w, h } = await photo.evaluate((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  assert.ok(Math.abs(w - h) < 2, `image carrée (${w} × ${h})`);
  assert.equal(await page.locator(".v-carte .apercu img").first().evaluate((i) => getComputedStyle(i).objectFit), "contain");
  assert.equal(await page.locator(".apercu-marque").count(), 1, "une seule illustration IA");
  assert.equal(await page.locator(".v-carte").nth(3).locator(".apercu-marque").textContent(), "Illustration");
  await fermer();
});

test("Ordre : par nom, par avancement, épinglés en tête, regroupés par état", async () => {
  const a = accueilDouze();
  const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: a, prefs: { disposition: "vitrine", tri: "nom" } });
  await page.locator(".v-carte").first().waitFor();
  assert.deepEqual(await noms(page), [...NOMS].sort((x, y) => x.localeCompare(y, "fr")));
  await fermer();

  const b = await ouvrir(navigateur, site.url, { accueil: a, prefs: { disposition: "vitrine", tri: "avancement", epingles: [110] } });
  await b.page.locator(".v-carte").first().waitFor();
  const parAvancement = await noms(b.page);
  assert.equal(parAvancement[0], "Voyage", "le projet épinglé passe devant");
  assert.equal(parAvancement.at(-1), "Hockey", "sans avancement : à la fin");
  await b.fermer();

  const c = await ouvrir(navigateur, site.url, { accueil: a, prefs: { disposition: "vitrine", grouper: true, epingles: [104] } });
  await c.page.locator(".groupe-titre").first().waitFor();
  const titres = (await c.page.locator(".groupe-titre").allTextContents()).map((t) => t.replace(/\s*\d+$/, ""));
  assert.deepEqual(titres, ["Épinglés", "En construction", "Terminés et en service", "Sans avancement"]);
  await c.fermer();
});

test("Réglages : épingler, monter et descendre un projet (mon ordre)", async () => {
  const { page, envois, fermer } = await ouvrir(navigateur, `${site.url}/reglages`, { accueil: accueilDouze(), reponses: { "GET /api/reglages": { seuilEndormiJours: 30 } } });
  const liste = page.getByRole("list", { name: "Ordre des projets" });
  await liste.waitFor();
  assert.equal(await liste.getByRole("listitem").count(), 12);
  await liste.getByRole("button", { name: "Descendre Zèbre" }).click();
  await liste.getByRole("button", { name: "Épingler Pistes" }).click();
  await page.waitForTimeout(150);
  const patchs = envois.filter((x) => x.methode === "PATCH" && x.chemin === "/api/preferences").map((x) => x.corps);
  assert.equal(patchs[0].tri, "manuel");
  assert.deepEqual(patchs[0].ordre.slice(0, 3), [101, 100, 102]);
  assert.deepEqual(patchs[1].epingles, [102]);
  assert.equal(await liste.getByRole("listitem").first().locator(".ordre-nom").textContent(), "Pistes", "l'épinglé monte en tête");
  assert.equal(await liste.getByRole("button", { name: "Monter Pistes" }).isDisabled(), true);
  await fermer();
});

test("Téléphone : cartes géantes et 8 par rangée restent lisibles, sans défilement de côté", async () => {
  for (const prefs of [{ disposition: "vitrine", taille: "geante" }, { disposition: "vitrine", colonnes: 8, taille: "mini" }, { disposition: "cartes", taille: "grande", largeur: "pleine" }]) {
    const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: accueilDouze(), prefs, largeur: 390, hauteur: 844 });
    await page.locator(".v-carte, .carte").first().waitFor();
    await page.waitForTimeout(150);
    assert.ok(await sansDebordement(page), `pas de défilement de côté : ${JSON.stringify(prefs)}`);
    await fermer();
  }
});

test("Fiche projet : envoyer ma propre image (réduite en JPEG), puis la retirer", async () => {
  const detail = {
    ...accueilDouze().enCours[1], notes: "", enCours: "", statutChoisi: null, remplacePar: null, logoSource: "ia",
    liens: [], depots: [], commits: [], jalonsEtat: "aucun", jalons: [], apercuQuand: null, imageDepotChemin: null,
  };
  let source = null;
  const { page, envois, fermer } = await ouvrir(navigateur, `${site.url}/projet/101`, {
    reponses: {
      "GET /api/projets/101": () => ({ ...detail, apercuSource: source, apercu: source ? "/api/projets/101/apercu?v=main-1" : null }),
      "PUT /api/projets/101/image": () => { source = "main"; return {}; },
      "DELETE /api/projets/101/image": () => { source = null; return {}; },
    },
  });
  await page.getByRole("heading", { name: "Image du projet" }).waitFor();
  await page.getByText("Pas encore d'image").waitFor();
  // Une image PNG de 2400 × 1500 fabriquée dans le navigateur : elle doit être réduite à 1600 px.
  const png = await page.evaluate(async () => {
    const t = document.createElement("canvas"); t.width = 2400; t.height = 1500;
    const c = t.getContext("2d"); c.fillStyle = "#2563EB"; c.fillRect(0, 0, 2400, 1500); c.fillStyle = "#fff"; c.fillRect(200, 200, 800, 400);
    return t.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Choisir une image").setInputFiles({ name: "capture.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByText("Image enregistrée").waitFor();
  const envoi = envois.find((x) => x.methode === "PUT" && x.chemin === "/api/projets/101/image");
  assert.ok(envoi.corps.image.startsWith("data:image/jpeg;base64,"), "convertie en JPEG");
  const dimensions = await page.evaluate((url) => new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.width, i.height]); i.src = url; }), envoi.corps.image);
  assert.deepEqual(dimensions, [1600, 1000]);
  await page.getByText("Ton image", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Retirer mon image" }).click();
  await page.getByText("Ton image est retirée.").waitFor();
  assert.ok(envois.some((x) => x.methode === "DELETE" && x.chemin === "/api/projets/101/image"));
  await fermer();
});

test("Site introuvable (404) : l'affiche le dit et aucun bouton n'ouvre l'adresse morte", async () => {
  const a = accueilDouze();
  Object.assign(a.enCours[1], { site: "https://mort.exemple", siteMort: true, apercu: null, apercuSource: null });
  const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: a, prefs: { disposition: "vitrine" } });
  const carte = page.locator(".v-carte").nth(1);
  await carte.getByText("Site introuvable (404)").waitFor();
  assert.equal(await carte.locator(".v-ouvrir").count(), 0);
  await fermer();
});
