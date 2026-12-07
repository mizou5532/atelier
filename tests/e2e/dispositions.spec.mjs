import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium, servir, ouvrir, accueilExemple } from "./outils.mjs";

let navigateur, site;
before(async () => { navigateur = await chromium.launch(); site = await servir(); });
after(async () => { await navigateur.close(); site.fermer(); });

/** L'accueil d'exemple, avec des photos de sites, des descriptions et des logos de trois formes. */
function accueilVitrine() {
  const a = accueilExemple();
  const [iptv, pistes, sport] = a.enCours;
  Object.assign(iptv, { logo: "/api/projets/1/logo?forme=icone", apercu: "/api/projets/1/apercu?v=1", apercuSource: "site", site: "https://iptv.exemple.dev", description: "Tes chaînes télé, à la maison" });
  Object.assign(pistes, { logo: "/api/projets/3/logo?forme=plein", apercu: null, apercuEtat: "cadenas", site: "https://pistes.exemple.dev", description: "Tes pistes et ta banque de réponses", avancement: 98 });
  Object.assign(sport, { logo: "/api/projets/4/logo?forme=libre", apercu: null, site: null, avancement: 100, prochaineEtape: "Comparer les gardiens", liensRapides: [{ nom: "GitHub", url: "https://github.com/moi/sport" }] });
  return a;
}

const sansDebordement = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("Réglages : choisir la disposition Vitrine, puis Étagère, puis revenir aux Cartes", async () => {
  const { page, envois, fermer } = await ouvrir(navigateur, `${site.url}/reglages`, { reponses: { "GET /api/reglages": { seuilEndormiJours: 30 } } });
  const groupe = page.getByRole("group", { name: "Disposition de l'accueil" });
  await groupe.waitFor();
  const bouton = (nom) => groupe.getByRole("button", { name: new RegExp(`^${nom}`) });
  assert.equal(await bouton("Cartes").getAttribute("aria-pressed"), "true", "Cartes est choisi par défaut");
  await bouton("Vitrine").click();
  assert.equal(await bouton("Vitrine").getAttribute("aria-pressed"), "true");
  assert.equal(await bouton("Cartes").getAttribute("aria-pressed"), "false");
  await bouton("Étagère").click();
  await bouton("Cartes").click();
  await page.waitForTimeout(150);
  const choix = envois.filter((x) => x.methode === "PATCH" && x.chemin === "/api/preferences").map((x) => x.corps.disposition);
  assert.deepEqual(choix, ["vitrine", "etagere", "cartes"]);
  await fermer();
});

test("Vitrine : photo de chaque appli, logo posé dessus, état, et la carte mène à la fiche", async () => {
  const a = accueilVitrine();
  const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: a, prefs: { disposition: "vitrine" } });
  const cartes = page.locator(".v-carte");
  await cartes.first().waitFor();
  assert.equal(await cartes.count(), a.enCours.length, "une carte par projet en cours");

  const photo = cartes.nth(0).locator(".apercu img");
  await photo.waitFor();
  assert.equal(await photo.getAttribute("src"), "/api/projets/1/apercu?v=1");
  await page.waitForFunction(() => { const i = document.querySelector(".v-carte .apercu img"); return i && i.complete && i.naturalWidth > 0; });
  assert.match(await photo.getAttribute("alt"), /IPTV maison/);

  // Sans photo : une affiche aux couleurs du projet, honnête sur la raison.
  await cartes.nth(1).getByText("Site protégé par un cadenas").waitFor();
  await cartes.nth(2).getByText("Pas de site en ligne").waitFor();

  // États : en travail, en construction avec le pourcentage, terminé sans site.
  assert.equal(await cartes.nth(0).locator(".etat").textContent(), "En travail");
  assert.equal(await cartes.nth(1).locator(".etat").textContent(), "En construction · 98 %");
  assert.equal(await cartes.nth(2).locator(".etat").textContent(), "Terminé");

  // Description, sinon la prochaine étape.
  await cartes.nth(0).getByText("Tes chaînes télé, à la maison").waitFor();
  await cartes.nth(2).getByText("Prochaine : Comparer les gardiens").waitFor();

  // Bouton pour ouvrir le site (seulement quand il y en a un).
  assert.equal(await cartes.nth(0).getByRole("link", { name: "Ouvrir le site de IPTV maison" }).getAttribute("href"), "https://iptv.exemple.dev");
  assert.equal(await cartes.nth(2).locator(".v-ouvrir").count(), 0);

  // Toutes les images (photos et logos) sont bien chargées.
  await page.waitForFunction(() => [...document.querySelectorAll(".vitrine img")].every((i) => i.complete && i.naturalWidth > 0));

  await cartes.nth(1).locator(".v-lien").click();
  await page.waitForURL(/\/projet\/3$/);
  await fermer();
});

test("Logos : même taille partout, rien de rogné, selon la forme du logo", async () => {
  const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: accueilVitrine(), prefs: { disposition: "vitrine" } });
  const logos = page.locator(".v-logo");
  await page.waitForFunction(() => document.querySelectorAll(".v-logo.logo-attente").length === 0 && document.querySelectorAll(".v-logo").length >= 3);
  assert.match(await logos.nth(0).getAttribute("class"), /logo-icone/, "un logo qui a sa propre forme est montré entier");
  assert.match(await logos.nth(1).getAttribute("class"), /logo-plein/, "un logo plein est arrondi aux coins");
  assert.match(await logos.nth(2).getAttribute("class"), /logo-libre/, "un dessin sur fond transparent est posé sur une tuile");
  const tailles = await logos.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
  assert.deepEqual(new Set(tailles), new Set(["56x56"]), "tous les logos ont la même taille");
  const plein = await logos.nth(1).locator("img").evaluate((i) => getComputedStyle(i).objectFit);
  const libre = await logos.nth(2).locator("img").evaluate((i) => getComputedStyle(i).objectFit);
  assert.equal(plein, "cover");
  assert.equal(libre, "contain");
  await fermer();
});

test("Étagère : un grand écran, l'étagère pour changer (clic et flèches), boutons du projet", async () => {
  const a = accueilVitrine();
  const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: a, prefs: { disposition: "etagere" } });
  const titre = page.locator(".e-nom");
  await titre.waitFor();
  assert.equal(await titre.textContent(), "IPTV maison");
  await page.waitForFunction(() => { const i = document.querySelector(".e-ecran .apercu img"); return i && i.complete && i.naturalWidth > 0; });
  assert.equal(await page.getByRole("link", { name: "Ouvrir l'appli" }).getAttribute("href"), "https://iptv.exemple.dev");
  await page.getByText("Prochaine étape").waitFor();
  await page.getByText("Tester le filtre Sport sur la télé").waitFor();

  const onglets = page.getByRole("tablist", { name: "Choisir un projet" }).getByRole("tab");
  assert.equal(await onglets.count(), a.enCours.length);
  await onglets.nth(1).click();
  assert.equal(await titre.textContent(), "Pistes");
  assert.equal(await onglets.nth(1).getAttribute("aria-selected"), "true");
  await page.locator(".e-scene").getByText("Site protégé par un cadenas").waitFor();
  assert.equal(await page.locator(".e-scene .etat").textContent(), "En construction · 98 %");
  assert.equal(await page.getByRole("progressbar", { name: "Avancement" }).getAttribute("aria-valuenow"), "98");

  await page.keyboard.press("ArrowRight");
  assert.equal(await titre.textContent(), "Appli sportive");
  assert.equal(await page.getByRole("link", { name: "Ouvrir l'appli" }).count(), 0, "pas de bouton d'appli sans site");
  assert.equal(await page.getByRole("link", { name: "GitHub" }).getAttribute("href"), "https://github.com/moi/sport");
  await page.keyboard.press("ArrowRight");
  assert.equal(await titre.textContent(), "IPTV maison", "on revient au début après le dernier");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await titre.textContent(), "Appli sportive");

  // Le choix est gardé quand on revient à l'accueil.
  await page.getByRole("link", { name: "Fiche du projet" }).click();
  await page.waitForURL(/\/projet\/4$/);
  await page.goBack();
  await titre.waitFor();
  assert.equal(await titre.textContent(), "Appli sportive");
  await fermer();
});

test("Téléphone : Vitrine et Étagère tiennent dans l'écran, sans défilement de côté", async () => {
  for (const disposition of ["vitrine", "etagere"]) {
    const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: accueilVitrine(), prefs: { disposition }, largeur: 390, hauteur: 844 });
    await page.locator(disposition === "vitrine" ? ".v-carte" : ".e-nom").first().waitFor();
    await page.waitForTimeout(200);
    assert.ok(await sansDebordement(page), `${disposition} : pas de défilement de côté`);
    if (process.env.CAPTURE) await page.screenshot({ path: `${process.env.CAPTURE}-${disposition}-tel.png`, fullPage: true });
    await fermer();
  }
});

test("Sans projet en cours, les deux dispositions le disent simplement", async () => {
  for (const disposition of ["vitrine", "etagere"]) {
    const a = accueilExemple();
    a.enCours = [];
    const { page, fermer } = await ouvrir(navigateur, site.url, { accueil: a, prefs: { disposition } });
    await page.getByText("Aucun projet en cours.").waitFor();
    await fermer();
  }
});

test("Fiche projet : image du projet, reprendre la photo, message si le site a un cadenas", async () => {
  const detail = {
    ...accueilVitrine().enCours[0], notes: "", enCours: "", statutChoisi: null, remplacePar: null, logoSource: "projet",
    liens: [], depots: [], commits: [], jalonsEtat: "aucun", jalons: [], apercuEtat: "ok", apercuQuand: "il y a 2 heures", imageDepotChemin: null,
  };
  let etat = "ok";
  const { page, envois, fermer } = await ouvrir(navigateur, `${site.url}/projet/1`, {
    reponses: { "GET /api/projets/1": () => ({ ...detail, apercuEtat: etat }), "POST /api/projets/1/apercu": () => { etat = "cadenas"; return { etat: "cadenas" }; } },
  });
  await page.getByRole("heading", { name: "Image du projet" }).waitFor();
  await page.getByText("Photo du site, prise par Atelier").waitFor();
  await page.getByText("(il y a 2 heures)").waitFor();
  await page.waitForFunction(() => { const i = document.querySelector(".photo-site .apercu img"); return i && i.complete && i.naturalWidth > 0; });
  await page.getByRole("button", { name: "Reprendre la photo du site" }).click();
  await page.getByRole("status").getByText(/fermé par un cadenas/).first().waitFor();
  assert.ok(envois.some((x) => x.methode === "POST" && x.chemin === "/api/projets/1/apercu"));
  await fermer();
});
