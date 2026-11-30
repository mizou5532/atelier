import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:workers";
import { capturesDuDepot, capturesDuManifeste, imagesDuReadme } from "../worker/decouverte";
import { memeSite, noterPhoto, photoAPrendre, cleAcces } from "../worker/apercu";
import { illustrationAFaire, rafraichirIllustrations } from "../worker/illustration";
import { imageChoisie } from "../worker/vue";
import { svgSur } from "../worker/agent";
import { api } from "./aide";
import type { DepotBrut, Env, ProjetBrut } from "../worker/bd";

const e = env as unknown as Env;
const db = e.DB;
const MAINTENANT = new Date("2026-11-30T12:00:00Z");
// Plus petit PNG valide (1 × 1 pixel).
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const brut = (p: Partial<ProjetBrut>): ProjetBrut => ({ id: 1, nom: "x", couleur: "vert", statut: "en_cours", remplace_par: null, avancement: null, statut_ignore: null, avancement_ignore: null, notes: "", depot_principal: null, masque: 0, modifie_le: "2026-11-01T00:00:00Z", cree_le: "", ...p });
const f = (chemin: string, taille = 50_000) => ({ chemin, taille });

async function projet(id: number, nom: string, site: string | null) {
  await db.batch([
    db.prepare("INSERT INTO projets (id, nom, couleur, statut, modifie_le, cree_le) VALUES (?, ?, 'vert', 'en_cours', ?, ?)").bind(id, nom, "2026-11-29T10:00:00Z", "2026-11-01T10:00:00Z"),
    db.prepare("INSERT INTO depots (github_id, nom_complet, url, site, prive, archive, branche, pousse_le, projet_id, description) VALUES (?, ?, ?, ?, 0, 0, 'main', ?, ?, ?)")
      .bind(id * 10, `moi/${nom}`, `https://github.com/moi/${nom}`, site, "2026-11-29T10:00:00Z", id, `Description de ${nom}`),
  ]);
}

beforeEach(async () => {
  await db.prepare("DELETE FROM depots WHERE github_id >= 9000").run();
  await db.prepare("DELETE FROM projets WHERE id >= 900").run();
});

describe("captures trouvées dans le dépôt", () => {
  it("lit les images d'un README, sans badges ni logos", () => {
    const readme = `# App\n![badge](https://img.shields.io/badge/x-y-green) ![Logo](docs/logo.png)\n![Accueil](docs/accueil.png "titre")\n<img src="./captures/liste.jpg" width="400">`;
    expect(imagesDuReadme(readme)).toEqual(["docs/accueil.png", "./captures/liste.jpg"]);
  });

  it("met apercu.png en premier, puis le manifeste, les captures nommées, puis le README", () => {
    const liste = [
      f("README.md", 900), f("public/icon-512.png"), f("docs/accueil.png"), f("screenshots/biblio.png"),
      f("src/ecran-demo.webp"), f("public/shot-1.png"), f(".github/apercu.png"), f("node_modules/x/screenshot.png"), f("captures/petite.png", 800),
    ];
    const c = capturesDuDepot(liste, "moi/app", "![x](docs/accueil.png)", ["public/shot-1.png"]);
    expect(c[0]).toBe(".github/apercu.png");
    expect(c[1]).toBe("public/shot-1.png");
    expect(c).toContain("screenshots/biblio.png");
    expect(c).toContain("src/ecran-demo.webp");
    expect(c.at(-1)).toBe("docs/accueil.png");
    expect(c).not.toContain("public/icon-512.png");
    expect(c).not.toContain("node_modules/x/screenshot.png");
    expect(c).not.toContain("captures/petite.png"); // trop petite : sûrement une icône
  });

  it("une image du même dépôt donnée en adresse complète est lue par son chemin (dépôt privé compris)", () => {
    const liste = [f("img/a.png")];
    const readme = "![a](https://github.com/Moi/App/blob/main/img/a.png) ![b](https://raw.githubusercontent.com/autre/x/main/b.png) ![c](http://pas-sur.ca/c.png)";
    expect(capturesDuDepot(liste, "moi/app", readme)).toEqual(["img/a.png", "https://raw.githubusercontent.com/autre/x/main/b.png"]);
  });

  it("lit les captures annoncées par le manifeste de l'app", () => {
    const liste = [f("public/manifest.webmanifest", 500), f("public/screens/1.png")];
    expect(capturesDuManifeste({ screenshots: [{ src: "/screens/1.png" }, { src: "absente.png" }] }, "public/manifest.webmanifest", liste)).toEqual(["public/screens/1.png"]);
  });
});

describe("le jeton du cadenas ne part que vers le site photographié", () => {
  it("compare protocole, nom et port", () => {
    expect(memeSite("https://pistes.moi.workers.dev/app.js", "https://pistes.moi.workers.dev/")).toBe(true);
    expect(memeSite("https://fonts.googleapis.com/x", "https://pistes.moi.workers.dev/")).toBe(false);
    expect(memeSite("http://pistes.moi.workers.dev/", "https://pistes.moi.workers.dev/")).toBe(false);
    expect(memeSite("pas une adresse", "https://a.ca")).toBe(false);
  });
  it("le jeton n'est utilisé que si l'identifiant et le secret sont là", () => {
    expect(cleAcces({})).toBeNull();
    expect(cleAcces({ PHOTO_ACCES_ID: "id" })).toBeNull();
    expect(cleAcces({ PHOTO_ACCES_ID: "id", PHOTO_ACCES_SECRET: "s" })).toEqual({ id: "id", secret: "s" });
  });
  it("Atelier ne se photographie pas lui-même, et ton image remplace la photo", () => {
    const depot = { pousse_le: "2026-11-29T10:00:00Z" } as DepotBrut;
    expect(photoAPrendre(brut({}), "https://atelier.moi.workers.dev/", depot, MAINTENANT, "https://atelier.moi.workers.dev")).toBe(false);
    expect(photoAPrendre(brut({ image_main: "data:image/png;base64,x" }), "https://a.ca", depot, MAINTENANT)).toBe(false);
  });
});

describe("quelle image montrer", () => {
  it("la tienne, puis la photo du site, la capture du dépôt, l'illustration", () => {
    const tout = brut({ image_main: "m", apercu: "s", image_depot: "d", illustration: "i" });
    expect(imageChoisie(tout)?.source).toBe("main");
    expect(imageChoisie({ ...tout, image_main: null })?.source).toBe("site");
    expect(imageChoisie({ ...tout, image_main: null, apercu: null })?.source).toBe("depot");
    expect(imageChoisie({ ...tout, image_main: null, apercu: null, image_depot: null })?.source).toBe("ia");
    expect(imageChoisie(brut({}))).toBeNull();
  });
});

describe("ton image", () => {
  it("s'envoie, passe avant la photo du site, et se retire", async () => {
    await projet(901, "photo", "https://photo.exemple");
    await db.prepare("UPDATE projets SET apercu = 'data:image/jpeg;base64,/9j/', apercu_maj = '2026-11-29T00:00:00Z' WHERE id = 901").run();
    expect((await api("/api/projets/901/image", { method: "PUT", corps: { image: `data:image/png;base64,${PNG}` } })).status).toBe(204);

    const carte = ((await (await api("/api/accueil")).json()) as any).enCours.find((c: any) => c.id === 901);
    expect(carte.apercuSource).toBe("main");
    const r = await api(carte.apercu);
    expect(r.headers.get("content-type")).toBe("image/png");

    expect((await api("/api/projets/901/image", { method: "DELETE" })).status).toBe(204);
    const apres = ((await (await api("/api/accueil")).json()) as any).enCours.find((c: any) => c.id === 901);
    expect(apres.apercuSource).toBe("site");
  });

  it("refuse ce qui n'est pas une vraie image JPEG, PNG ou WebP", async () => {
    await projet(902, "faux", null);
    const faux = btoa("<svg onload=alert(1)>");
    expect((await api("/api/projets/902/image", { method: "PUT", corps: { image: `data:image/png;base64,${faux}` } })).status).toBe(400);
    expect((await api("/api/projets/902/image", { method: "PUT", corps: { image: `data:image/svg+xml;base64,${faux}` } })).status).toBe(400);
    expect((await api("/api/projets/99999/image", { method: "PUT", corps: { image: `data:image/png;base64,${PNG}` } })).status).toBe(404);
  });
});

describe("site introuvable", () => {
  it("un 404 efface la photo et signale l'adresse périmée", async () => {
    await projet(903, "mort", "https://mort.exemple");
    await db.prepare("UPDATE projets SET apercu = 'data:image/jpeg;base64,/9j/', apercu_site = 'https://mort.exemple' WHERE id = 903").run();
    await noterPhoto(db, 903, "https://mort.exemple", { etat: "echec", http: 404 }, MAINTENANT);
    const carte = ((await (await api("/api/accueil")).json()) as any).enCours.find((c: any) => c.id === 903);
    expect(carte.siteMort).toBe(true);
    expect(carte.apercu).toBeNull();
  });
});

describe("illustration dessinée par l'IA", () => {
  it("seulement sans aucune vraie image, et pas pendant que la photo du site s'en vient", () => {
    expect(illustrationAFaire(brut({}), null, "k", MAINTENANT)).toBe(true);
    expect(illustrationAFaire(brut({ image_depot: "d" }), null, "k", MAINTENANT)).toBe(false);
    expect(illustrationAFaire(brut({}), "https://a.ca", "k", MAINTENANT)).toBe(false);
    expect(illustrationAFaire(brut({ apercu_etat: "cadenas" }), "https://a.ca", "k", MAINTENANT)).toBe(true);
    expect(illustrationAFaire(brut({ statut: "abandonne" }), null, "k", MAINTENANT)).toBe(false);
    expect(illustrationAFaire(brut({ illustration: "i", illustration_pour: "k", illustration_maj: "2026-11-01T00:00:00Z" }), null, "k", MAINTENANT)).toBe(false);
    expect(illustrationAFaire(brut({ illustration: "i", illustration_pour: "ancien", illustration_maj: "2026-11-01T00:00:00Z" }), null, "k", MAINTENANT)).toBe(true);
    expect(illustrationAFaire(brut({ illustration: "i", illustration_pour: "ancien", illustration_maj: "2026-11-29T00:00:00Z" }), null, "k", MAINTENANT)).toBe(false);
  });

  it("garde un SVG sûr et refuse le reste", () => {
    expect(svgSur('<svg viewBox="0 0 1280 800"><rect width="1280" height="800"/></svg>', 60_000)).toContain("xmlns");
    expect(svgSur('<svg><image href="https://x.ca/a.png"/></svg>', 60_000)).toBeNull();
    expect(svgSur(`<svg>${"<g/>".repeat(5000)}</svg>`)).toBeNull(); // trop long pour un logo
  });

  it("dessine une illustration pour le projet sans image et la sert en SVG", async () => {
    await projet(904, "sans-image", null);
    await db.prepare("UPDATE projets SET statut = 'termine' WHERE id < 900").run();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="#123"/><text x="40" y="60">Sans image</text></svg>';
    const faux = (async (entree: RequestInfo | URL) => {
      const u = String(entree);
      if (u.includes("generativelanguage")) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ svg }) }] } }] });
      if (u.includes("README.md")) return new Response("# Sans image\nUne appli d'essai.");
      return new Response("", { status: 404 });
    }) as typeof fetch;
    await rafraichirIllustrations({ ...e, GEMINI_CLE: "cle" }, MAINTENANT, faux);
    const carte = ((await (await api("/api/accueil")).json()) as any).enCours.find((c: any) => c.id === 904);
    expect(carte.apercuSource).toBe("ia");
    const r = await api(carte.apercu);
    expect(r.headers.get("content-type")).toBe("image/svg+xml");
    expect(await r.text()).toContain("Sans image");
  });
});
