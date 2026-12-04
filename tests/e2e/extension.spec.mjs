// L'extension Chrome chargée dans un vrai Chromium, avec de fausses pages claude.ai et Antigravity et un faux Atelier local.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "./outils.mjs";

const CHROME_COMPLET = "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
let contexte, travailleur, atelier, dossier;
const recus = [];
let reponseAtelier = 204;
let quotasAtelier = null; // GET /api/quotas : null = page HTML (session Atelier expirée)

const PAGE_USAGE = `<!doctype html><title>Usage</title><body>Usage<script>
  setTimeout(async () => { await fetch("/api/account"); await fetch("/api/organizations/org-1/usage?cedar_ember=1"); document.title = "chargé"; }, 50);
</script></body>`;
const USAGE = {
  five_hour: { utilization: 22, resets_at: "2026-12-03T19:00:00Z" },
  seven_day: { utilization: 52, resets_at: "2026-12-07T15:00:00Z" },
  cedar_ember: { eligible: true, grants: [{ resets_left: 1, resets_total: 1, starts_at: "2026-11-10T19:00:00Z", ends_at: "2099-12-10T22:00:00Z", paused: false }] },
};
const PAGE_ANTIGRAVITY = `<!doctype html><title>Antigravity</title><body>
  <img alt="Compte Google : g1@gmail.com" src="data:,">
  <div id="menu"><div>Model</div><div>Gemini 4 Neon Medium</div><button id="voir">View Usage</button></div>
  <script>
    document.getElementById("voir").onclick = () => {
      const p = document.createElement("div");
      p.innerHTML = ["Usage", "Gemini Models", "Weekly limit", "Resets in 5d 12h", "79% left", "5h limit", "100% left",
        "Claude and GPT models", "Weekly limit", "Resets in 1d 20h", "99% left", "5h limit", "100% left"].map((t) => "<div>" + t + "</div>").join("");
      document.body.appendChild(p);
    };
  </script></body>`;

const attendre = async (condition, ms = 8000) => {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { const v = await condition(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error("délai dépassé");
};

/** Oublie « déjà envoyé », après avoir laissé l'envoi du scénario d'avant se noter jusqu'au bout (après la réponse d'Atelier). */
async function oublierEnvois() {
  const fin = Date.now() + 3_000;
  while (Date.now() < fin && Object.keys((await travailleur.evaluate(() => chrome.storage.local.get("aEnvoyer"))).aEnvoyer || {}).length) {
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 400));
  await travailleur.evaluate(() => chrome.storage.local.set({ envois: {} }));
}

before(async () => {
  atelier = createServer((req, res) => {
    let corps = "";
    req.on("data", (m) => (corps += m)).on("end", () => {
      if (req.method === "POST" && req.url === "/api/quotas/lecture") {
        recus.push(JSON.parse(corps));
        if (reponseAtelier === 302) return res.writeHead(302, { location: "https://equipe.cloudflareaccess.com/login" }).end();
        return res.writeHead(reponseAtelier).end();
      }
      if (req.method === "GET" && req.url === "/api/quotas" && quotasAtelier) {
        assert.equal(req.headers["cf-access-client-id"], undefined); // jamais le jeton de service pour lire
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ quotas: quotasAtelier, aAssocier: [], courriels: [] }));
      }
      res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><body>
        <a id="g1" href="https://antigravity.google.com/remote" data-compte="3" data-type="google" data-courriel="g1@gmail.com">Ouvrir Google 1</a>
        <a id="c1" href="https://claude.ai/code" data-compte="1" data-type="claude" data-courriel="a@exemple.ca">Ouvrir Claude 1</a>
        <a id="sans" href="https://claude.ai/code" data-compte="2" data-type="claude" data-courriel="">Ouvrir Claude 2</a></body>`);
    });
  });
  await new Promise((r) => atelier.listen(0, "127.0.0.1", r));
  const adresse = `http://127.0.0.1:${atelier.address().port}`;

  // Copie de l'extension, permise aussi sur le faux Atelier local.
  dossier = mkdtempSync(join(tmpdir(), "atelier-ext-"));
  cpSync(new URL("../../extension", import.meta.url).pathname, dossier, { recursive: true });
  const manifeste = JSON.parse(readFileSync(join(dossier, "manifest.json"), "utf8"));
  manifeste.host_permissions.push("http://127.0.0.1/*");
  manifeste.content_scripts.find((c) => c.js.includes("atelier.js")).matches.push("http://127.0.0.1/*");
  writeFileSync(join(dossier, "manifest.json"), JSON.stringify(manifeste));

  contexte = await chromium.launchPersistentContext("", {
    headless: false,
    ...(existsSync(CHROME_COMPLET) ? { executablePath: CHROME_COMPLET } : {}),
    args: ["--headless=new", `--disable-extensions-except=${dossier}`, `--load-extension=${dossier}`],
  });
  travailleur = contexte.serviceWorkers()[0] ?? await contexte.waitForEvent("serviceworker");
  await travailleur.evaluate((a) => chrome.storage.local.set({ options: { atelier: a } }), adresse);

  await contexte.route("https://claude.ai/**", async (route) => {
    const url = new URL(route.request().url());
    const temoin = (await route.request().allHeaders()).cookie ?? "";
    const qui = /sessionKey=B/.test(temoin) ? "b@exemple.ca" : "a@exemple.ca";
    if (url.pathname === "/api/account") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ email_address: qui, memberships: [] }) });
    if (url.pathname === "/api/organizations/org-1/usage") return route.fulfill({ contentType: "application/json", body: JSON.stringify(USAGE) });
    return route.fulfill({ contentType: "text/html", body: url.pathname === "/settings/usage" ? PAGE_USAGE : "<!doctype html><title>claude</title>ok" });
  });
  await contexte.route("https://antigravity.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: PAGE_ANTIGRAVITY }));
  await contexte.route("https://accounts.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>choix du compte" }));
  contexte.atelier = adresse;
});

after(async () => {
  await contexte?.close();
  atelier?.close();
  if (dossier) rmSync(dossier, { recursive: true, force: true });
});

test("claude.ai : la page Usage envoie les chiffres et le reset gratuit, avec le bon courriel", async () => {
  recus.length = 0;
  await contexte.addCookies([{ name: "sessionKey", value: "A", domain: ".claude.ai", path: "/", secure: true, httpOnly: true, sameSite: "Lax" },
    { name: "cf_clearance", value: "garder", domain: ".claude.ai", path: "/", secure: true }]);
  const page = await contexte.newPage();
  await page.goto("https://claude.ai/settings/usage");
  const lecture = await attendre(() => recus.find((r) => r.type === "claude"));
  assert.equal(lecture.courriel, "a@exemple.ca");
  assert.equal(lecture.origine, "ecran");
  assert.deepEqual(lecture.fenetres.map((f) => [f.fenetre, f.reste]), [["session", 78], ["semaine", 48]]);
  assert.equal(lecture.resetsDisponibles.length, 1);
  await page.close();
});

test("claude.ai sans courriel visible : l'extension le demande, puis envoie", async () => {
  recus.length = 0;
  await travailleur.evaluate(() => chrome.storage.local.set({ claudeActif: null, envois: {} }));
  const page = await contexte.newPage();
  await page.route("https://claude.ai/api/account", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto("https://claude.ai/settings/usage");
  await attendre(async () => (await travailleur.evaluate(() => chrome.storage.local.get("etat"))).etat?.claudeInconnu === true);
  const id = new URL(travailleur.url()).host;
  const fenetre = await contexte.newPage();
  await fenetre.goto(`chrome-extension://${id}/fenetre.html`);
  await fenetre.fill("#courrielClaude", "c@exemple.ca");
  await fenetre.click("#choisirClaude");
  const lecture = await attendre(() => recus.find((r) => r.type === "claude"));
  assert.equal(lecture.courriel, "c@exemple.ca");
  await travailleur.evaluate(async () => { // remettre l'état des autres tests
    const s = (await chrome.storage.local.get("sessionsClaude")).sessionsClaude || {};
    delete s["c@exemple.ca"];
    await chrome.storage.local.set({ sessionsClaude: s, claudeActif: "a@exemple.ca" });
  });
  await fenetre.close();
  await page.close();
});

test("Antigravity : le panneau View Usage envoie les 4 fenêtres du bon compte", async () => {
  recus.length = 0;
  const page = await contexte.newPage();
  await page.goto("https://antigravity.google.com/remote/abc");
  await page.click("#voir");
  const lecture = await attendre(() => recus.find((r) => r.type === "google"));
  assert.equal(lecture.courriel, "g1@gmail.com");
  assert.deepEqual(lecture.fenetres.map((f) => [f.fenetre, f.reste]), [
    ["Gemini · semaine", 79], ["Gemini · 5 h", 100], ["Claude et GPT · semaine", 99], ["Claude et GPT · 5 h", 100]]);
  await page.close();
});

test("courriel pas encore associé dans Atelier (202) : la lecture est renvoyée ensuite", async () => {
  reponseAtelier = 202;
  recus.length = 0;
  await oublierEnvois();
  const page = await contexte.newPage();
  await page.goto("https://antigravity.google.com/remote/abc");
  await page.click("#voir");
  await attendre(() => recus.length === 1);
  reponseAtelier = 204;
  const id = new URL(travailleur.url()).host;
  const fenetre = await contexte.newPage();
  await fenetre.goto(`chrome-extension://${id}/fenetre.html`); // ouvrir la fenêtre relance les envois en attente
  await attendre(() => recus.length === 2);
  assert.equal(recus[1].courriel, "g1@gmail.com");
  await attendre(async () => Object.keys((await travailleur.evaluate(() => chrome.storage.local.get("aEnvoyer"))).aEnvoyer || {}).length === 0);
  await fenetre.close();
  await page.close();
});

test("Atelier : « Ouvrir Google 1 » passe par le sélecteur de comptes de Google", async () => {
  const page = await contexte.newPage();
  await page.goto(contexte.atelier);
  const [nouvelle] = await Promise.all([contexte.waitForEvent("page"), page.click("#g1")]);
  await nouvelle.waitForLoadState();
  // L'onglet ouvert par l'extension peut aller jusqu'au vrai Google, qui redirige vers son écran de compte avec le courriel prérempli.
  const adresse = decodeURIComponent(nouvelle.url());
  assert.ok(adresse.startsWith("https://accounts.google.com/"), adresse);
  assert.ok(adresse.includes("Email=g1@gmail.com") && adresse.includes("continue=https://antigravity.google.com/remote"), adresse);
  await nouvelle.close();
  await page.close();
});

test("Atelier : « Ouvrir Claude 1 » remet la session gardée de ce compte (sans toucher aux témoins de Cloudflare)", async () => {
  // La session de b@ devient active (a@ a déjà été gardée au premier test).
  await contexte.addCookies([{ name: "sessionKey", value: "B", domain: ".claude.ai", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const b = await contexte.newPage();
  await b.goto("https://claude.ai/settings/usage");
  await attendre(async () => (await travailleur.evaluate(() => chrome.storage.local.get("claudeActif"))).claudeActif === "b@exemple.ca");
  await b.close();
  const page = await contexte.newPage();
  await page.goto(contexte.atelier);
  const [nouvelle] = await Promise.all([contexte.waitForEvent("page"), page.click("#c1")]);
  await nouvelle.waitForLoadState();
  const temoins = await contexte.cookies("https://claude.ai");
  assert.equal(temoins.find((t) => t.name === "sessionKey").value, "A");
  assert.equal(temoins.find((t) => t.name === "cf_clearance").value, "garder");
  assert.equal((await travailleur.evaluate(() => chrome.storage.local.get("claudeActif"))).claudeActif, "a@exemple.ca");
  const sessions = await travailleur.evaluate(() => chrome.storage.local.get("sessionsClaude"));
  assert.deepEqual(Object.keys(sessions.sessionsClaude).sort(), ["a@exemple.ca", "b@exemple.ca"]);
  assert.ok(sessions.sessionsClaude["b@exemple.ca"].temoins.every((t) => !t.name.startsWith("cf_")));
  await nouvelle.close();
  await page.close();
});

test("calendrier : une tuile sans courriel ouvre le bon compte appris sur Atelier", async () => {
  await contexte.route("https://calendrier.hamzahlal86.workers.dev/**", (r) => r.fulfill({ contentType: "text/html",
    body: '<!doctype html><a id="tuile" href="https://antigravity.google.com/remote" data-compte="3" data-type="google">Google 1</a>' }));
  const atelierPage = await contexte.newPage();
  await atelierPage.goto(contexte.atelier); // la page d'Atelier montre g1@gmail.com pour le compte 3
  await attendre(async () => (await travailleur.evaluate(() => chrome.storage.local.get("comptesConnus"))).comptesConnus?.["3"]);
  const cal = await contexte.newPage();
  await cal.goto("https://calendrier.hamzahlal86.workers.dev/");
  const [nouvelle] = await Promise.all([contexte.waitForEvent("page"), cal.click("#tuile")]);
  await nouvelle.waitForLoadState();
  const adresse = decodeURIComponent(nouvelle.url());
  assert.ok(adresse.includes("Email=g1@gmail.com"), adresse);
  await nouvelle.close(); await cal.close(); await atelierPage.close();
});

test("Atelier : un lien sans courriel reste un lien ordinaire", async () => {
  const page = await contexte.newPage();
  await page.goto(contexte.atelier);
  const [nouvelle] = await Promise.all([contexte.waitForEvent("page"), page.click("#sans", { modifiers: ["Shift"] })]);
  await nouvelle.waitForLoadState();
  assert.equal(nouvelle.url(), "https://claude.ai/code");
  await nouvelle.close();
  await page.close();
});

test("session Atelier expirée : l'extension demande de se reconnecter, sans planter", async () => {
  reponseAtelier = 302;
  recus.length = 0;
  await oublierEnvois();
  const page = await contexte.newPage();
  await page.goto("https://antigravity.google.com/remote/abc");
  await page.click("#voir");
  await attendre(() => recus.length > 0);
  const etat = await attendre(async () => { const e = (await travailleur.evaluate(() => chrome.storage.local.get("etat"))).etat; return e?.atelier === "reconnecter" && e; });
  assert.match(etat.message, /reconnecter/);
  reponseAtelier = 204;
  await page.close();
});

// --- Fenêtre de l'extension : les anneaux de tous les comptes, et la fraîcheur de chaque lecture ---

const ilYa = (min) => new Date(Date.now() - min * 60_000).toISOString();
const fen = (fenetre, reste, min, reinit, origine = "ecran") => ({ fenetre, reste, etat: "normal", source: "auto", origine, majRelatif: "", majLe: ilYa(min), ...(reinit ? { reinit } : {}) });
const QUOTAS = [
  { compteId: 1, nom: "Claude 1", type: "claude", courriel: "a@exemple.ca", ouvrir: "https://claude.ai/code", plusLibre: false, etoile: null, resetsDisponibles: null, resetRecu: null,
    fenetres: [fen("session", 84, 12, { relatif: "dans 3 h", heure: "17 h", jour: "jeu." }), fen("semaine", 7, 15, { relatif: "dans 3 jours", heure: "21 h", jour: "ven.", le: new Date(Date.now() + 60 * 3_600_000).toISOString() }), fen("semaine · Sonnet", 90, 15)] },
  { compteId: 2, nom: "Claude 2", type: "claude", courriel: "b@exemple.ca", ouvrir: "https://claude.ai/code", plusLibre: false, etoile: null,
    resetsDisponibles: { nombre: 1, prochaineFin: "2099-12-10T22:00:00Z" }, resetRecu: null, fenetres: [fen("session", 99, 30 * 60), fen("semaine", 70, 30 * 60)] },
  { compteId: 3, nom: "Google 1", type: "google", courriel: "g1@gmail.com", ouvrir: "https://antigravity.google.com/remote", plusLibre: false, etoile: null, resetsDisponibles: null, resetRecu: null,
    fenetres: [fen("Gemini · semaine", 79, 300, { relatif: "dans 5 jours", heure: "9 h", jour: "mar." })] },
  { compteId: 4, nom: "Google 2", type: "google", courriel: null, ouvrir: null, plusLibre: false, etoile: null, resetsDisponibles: null, resetRecu: null, fenetres: [] },
];

test("fenêtre : les anneaux des 4 comptes, et ⓘ dit quand chaque compte a été lu", async () => {
  quotasAtelier = QUOTAS;
  const id = new URL(travailleur.url()).host;
  const fenetre = await contexte.newPage();
  await fenetre.goto(`chrome-extension://${id}/fenetre.html`);
  await fenetre.waitForSelector(".compte svg.dessin-anneaux");
  assert.equal(await fenetre.locator(".compte").count(), 4);
  const c1 = fenetre.locator('.compte[data-compte="1"]');
  const texte1 = await c1.innerText();
  // Retour de la semaine : « dans combien de jours » par défaut.
  for (const morceau of ["Claude 1", "16 %", "↻ 3 h", "93 %", "↻ 3 jours", "lu il y a 12 min"]) assert.ok(texte1.includes(morceau), `${morceau} dans ${texte1}`);
  assert.equal(await fenetre.locator('.compte[data-compte="2"] .lu.perime').count(), 1);
  assert.equal(await fenetre.locator('.compte[data-compte="3"] .lu.vieux').count(), 1);
  assert.match(await fenetre.locator('.compte[data-compte="4"]').innerText(), /jamais lu/);
  assert.match(await fenetre.locator('.compte[data-compte="4"]').innerText(), /—/); // inconnu : jamais 0
  // Le cadeau (reset gratuit) dans les anneaux de Claude 2.
  assert.equal(await fenetre.locator('.compte[data-compte="2"] .cadeau').count(), 1);

  // ⓘ de Claude 1 : détails, dernière lecture, toutes les limites.
  const info = c1.locator("button.info");
  await info.click();
  assert.equal(await info.getAttribute("aria-expanded"), "true");
  const detail = await fenetre.locator("#detail-1").innerText();
  for (const morceau of ["À jour", "a@exemple.ca", "il y a 12 min", "aujourd'hui à", "lu à l'écran", "revient dans 3 h (à 17 h)", "revient dans 2 j 12 h (ven. à 21 h)", "Semaine · Sonnet", "10 % utilisés"]) {
    assert.ok(detail.includes(morceau), `${morceau} dans ${detail}`);
  }
  await fenetre.keyboard.press("Escape");
  assert.equal(await fenetre.locator("#detail-1").count(), 0);
  await fenetre.locator('.compte[data-compte="2"] button.info').click();
  const detail2 = await fenetre.locator("#detail-2").innerText();
  assert.match(detail2, /Plus à jour/);
  assert.match(detail2, /Reset gratuit disponible : 1/);
  assert.match(detail2, /Pour relire/);

  // Le choix des Options s'applique tout de suite : « ↻ 60 h », puis « ↻ ven. ».
  const options = (await travailleur.evaluate(() => chrome.storage.local.get("options"))).options;
  await travailleur.evaluate((o) => chrome.storage.local.set({ options: { ...o, retourSemaine: "heures" } }), options);
  await fenetre.waitForFunction(() => document.querySelector('.compte[data-compte="1"]').innerText.includes("↻ 60 h"));
  await travailleur.evaluate((o) => chrome.storage.local.set({ options: { ...o, retourSemaine: "jour" } }), options);
  await fenetre.waitForFunction(() => document.querySelector('.compte[data-compte="1"]').innerText.includes("↻ ven."));
  await travailleur.evaluate((o) => chrome.storage.local.set({ options: o }), options);

  // Les chiffres sont gardés pour la prochaine ouverture.
  const garde = await travailleur.evaluate(() => chrome.storage.local.get("quotasAtelier"));
  assert.equal(garde.quotasAtelier.quotas.length, 4);

  // Un clic sur les anneaux de Google 1 ouvre ce compte (sélecteur de comptes de Google).
  const [nouvelle] = await Promise.all([contexte.waitForEvent("page"), fenetre.locator('.compte[data-compte="3"] button.anneaux').click()]);
  await nouvelle.waitForLoadState();
  const adresse = decodeURIComponent(nouvelle.url());
  assert.ok(adresse.includes("Email=g1@gmail.com") && adresse.includes("continue=https://antigravity.google.com/remote"), adresse);
  await nouvelle.close();
  if (!fenetre.isClosed()) await fenetre.close();
});

test("fenêtre : session Atelier expirée, les derniers chiffres restent avec un avis pour se reconnecter", async () => {
  quotasAtelier = null;
  const id = new URL(travailleur.url()).host;
  const fenetre = await contexte.newPage();
  await fenetre.goto(`chrome-extension://${id}/fenetre.html`);
  await fenetre.waitForSelector("#alerteAtelier:not([hidden])");
  assert.match(await fenetre.locator("#alerteAtelier").innerText(), /reconnecter/);
  assert.equal(await fenetre.locator(".compte").count(), 4); // les chiffres gardés
  assert.match(await fenetre.locator("#sousTitre").innerText(), /Chiffres gardés/);
  await fenetre.close();
});

test("options : le choix du retour de la semaine est gardé", async () => {
  const id = new URL(travailleur.url()).host;
  const page = await contexte.newPage();
  await page.goto(`chrome-extension://${id}/options.html`);
  assert.equal(await page.locator("#retourSemaine").inputValue(), "jours"); // par défaut
  await page.selectOption("#retourSemaine", "joursHeures");
  await attendre(async () => (await travailleur.evaluate(() => chrome.storage.local.get("options"))).options.retourSemaine === "joursHeures");
  const o = (await travailleur.evaluate(() => chrome.storage.local.get("options"))).options;
  assert.equal(o.atelier, contexte.atelier); // l'adresse d'Atelier n'est pas touchée
  await page.close();
});
