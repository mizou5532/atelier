// Outils des tests de navigateur : sert l'interface construite (dist/client) et simule l'API.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
export const { chromium } = require("playwright");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };

export async function servir() {
  const racine = join(process.cwd(), "dist/client");
  const serveur = createServer(async (req, res) => {
    const chemin = decodeURIComponent(new URL(req.url, "http://x").pathname);
    try {
      const fichier = chemin === "/" ? "/index.html" : chemin;
      const contenu = await readFile(join(racine, fichier));
      res.writeHead(200, { "content-type": TYPES[extname(fichier)] ?? "application/octet-stream" }).end(contenu);
    } catch {
      res.writeHead(200, { "content-type": "text/html" }).end(await readFile(join(racine, "index.html")));
    }
  });
  await new Promise((r) => serveur.listen(0, r));
  return { url: `http://127.0.0.1:${serveur.address().port}`, fermer: () => serveur.close() };
}

export const LOGO_TEST = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1E1E1E"/><rect x="12" y="12" width="12" height="12" rx="3" fill="#15803D"/><rect x="26" y="12" width="12" height="12" rx="3" fill="#4ADE80"/><rect x="40" y="12" width="12" height="12" rx="3" fill="#F87171"/><rect x="12" y="26" width="12" height="12" rx="3" fill="#4ADE80"/><rect x="26" y="26" width="12" height="12" rx="3" fill="#FECACA"/><rect x="40" y="26" width="12" height="12" rx="3" fill="#B91C1C"/><rect x="12" y="40" width="12" height="12" rx="3" fill="#15803D"/><rect x="26" y="40" width="12" height="12" rx="3" fill="#BBF7D0"/><rect x="40" y="40" width="12" height="12" rx="3" fill="#F87171"/></svg>`;

/** Fausse photo de site (une page avec une barre, un titre et des tuiles). */
export const APERCU_TEST = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="#F6FAF9"/><rect width="1280" height="72" fill="#1F8A4C"/><text x="40" y="48" font-family="sans-serif" font-size="30" font-weight="700" fill="#fff">Mon appli</text>${[0, 1, 2, 3, 4].map((i) => `<rect x="${40 + i * 244}" y="120" width="220" height="180" rx="16" fill="hsl(${i * 60} 70% 70%)"/>`).join("")}<rect x="40" y="340" width="700" height="28" rx="8" fill="#CBD5E1"/><rect x="40" y="390" width="520" height="28" rx="8" fill="#E2E8F0"/></svg>`;

/** Logos de trois formes : plein (carré rempli), icône (forme ronde à coins transparents), libre (dessin sur fond transparent). */
export const LOGOS_FORMES = {
  plein: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#2563EB"/><circle cx="32" cy="32" r="14" fill="#fff"/></svg>`,
  icone: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#7C3AED"/><path d="M22 20l22 12-22 12z" fill="#fff"/></svg>`,
  libre: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M32 8l6 16h16l-13 10 5 18-14-11-14 11 5-18-13-10h16z" fill="#EA580C"/></svg>`,
};

const carte = (o) => ({ icone: null, logo: null, apercu: null, apercuEtat: null, apercuSource: null, siteMort: false, site: null, description: null, historique: [], deltaSemaine: null, heuresSemaine: 0, voyant: null, jalonsResume: null, jalonsAValider: false, estimeParIA: false, derniereEtape: undefined, prochaineEtape: undefined, enTravail: false, ficheAVerifier: false, liensRapides: [], nbDepots: 1, proposition: {}, avancement: null, statut: "en_cours", ...o });

export { carte as carteExemple };

export function accueilExemple() {
  return {
    maj: { derniereReussite: new Date(Date.now() - 3 * 60_000).toISOString(), erreur: null, erreurDepuis: null },
    aClasser: [{ githubId: 99, nom: "test", url: "https://github.com/mizou5532/test", relatif: "il y a 3 ans" }],
    enCours: [
      carte({ id: 1, nom: "IPTV maison", couleur: "violet", initiales: "IM", icone: "📺", historique: [{ jour: "2026-11-16", avancement: 58 }, { jour: "2026-11-20", avancement: 64 }, { jour: "2026-11-23", avancement: 70 }], deltaSemaine: 12, heuresSemaine: 6.2, derniere: { quand: "2026-11-22T23:49:16Z", relatif: "hier", aLaMain: false }, avancement: 70, prochaineEtape: "Tester le filtre Sport sur la télé", enTravail: true, liensRapides: [{ nom: "Site", url: "https://exemple.dev" }, { nom: "GitHub", url: "https://github.com/mizou5532/iptv-home" }] }),
      carte({ id: 3, nom: "Pistes", couleur: "vert", initiales: "PI", derniere: { quand: "2026-11-21T22:51:33Z", relatif: "il y a 2 jours", aLaMain: false }, avancement: 98, prochaineEtape: "Essais en ligne" }),
      carte({ id: 4, nom: "Appli sportive", couleur: "bleu", initiales: "AS", estimeParIA: true, derniere: { quand: "2026-11-21T05:01:02Z", relatif: "il y a 2 jours", aLaMain: false }, derniereEtape: "Termes sportifs du Québec" }),
    ],
    endormis: [
      carte({ id: 5, nom: "MonDroit.ca", couleur: "rose", initiales: "MO", derniereEtape: "Page d'accueil faite", prochaineEtape: "Formulaire de demande", derniere: { quand: "2026-03-18T07:30:25Z", relatif: "il y a 8 mois", aLaMain: false }, nbDepots: 2 }),
      carte({ id: 6, nom: "NBA", couleur: "ambre", initiales: "NB", derniere: { quand: "2026-02-24T00:00:00Z", relatif: "il y a 9 mois", aLaMain: false }, nbDepots: 4 }),
    ],
    idees: [carte({ id: 8, nom: "Dépôt entre mes appareils", couleur: "orange", initiales: "DÉ", statut: "idee", derniere: { quand: "2026-11-23T00:00:00Z", relatif: "hier", aLaMain: true }, nbDepots: 0 })],
    archives: [],
    quotas: [],
  };
}

/** Ouvre une page dont l'API est simulée; renvoie la page et la liste des requêtes envoyées. */
export async function ouvrir(navigateur, url, { largeur = 1440, hauteur = 900, accueil = accueilExemple(), reponses = {}, prefs = null } = {}) {
  const contexte = await navigateur.newContext({ viewport: { width: largeur, height: hauteur }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await contexte.newPage();
  const envois = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const chemin = new URL(req.url()).pathname;
    envois.push({ methode: req.method(), chemin, corps: req.postData() ? JSON.parse(req.postData()) : undefined });
    const cle = `${req.method()} ${chemin}`;
    const forme = new URL(req.url()).searchParams.get("forme");
    if (req.method() === "GET" && /^\/api\/projets\/\d+\/logo$/.test(chemin)) return route.fulfill({ status: 200, contentType: "image/svg+xml", body: LOGOS_FORMES[forme] ?? LOGO_TEST });
    if (req.method() === "GET" && /^\/api\/projets\/\d+\/apercu$/.test(chemin)) return route.fulfill({ status: 200, contentType: "image/svg+xml", body: APERCU_TEST });
    if (cle in reponses) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(typeof reponses[cle] === "function" ? reponses[cle]() : reponses[cle]) });
    if (cle === "GET /api/activite") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ depuis: "2025-11-23", jours: [{ jour: "2026-11-21", total: 3, minutes: 95, ia: { claude: 2, antigravity: 1 }, projets: [{ id: 3, nom: "Pistes", couleur: "vert", icone: "💼", n: 3, minutes: 95 }] }] }) });
    if (cle === "GET /api/preferences" && !(cle in reponses)) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(prefs ?? {}) });
    if (cle === "GET /api/accueil") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(accueil) });
    return route.fulfill({ status: req.method() === "POST" && chemin === "/api/projets" ? 201 : 204, contentType: "application/json", body: req.method() === "POST" && chemin === "/api/projets" ? '{"id":42}' : "" });
  });
  await page.goto(url);
  return { page, envois, fermer: () => contexte.close() };
}
