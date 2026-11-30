import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:workers";
import { estUnCadenas, photoAPrendre, rafraichirApercus, type Photographe } from "../worker/apercu";
import { liensSansDoublon, siteDuProjet } from "../worker/vue";
import { api } from "./aide";
import type { DepotBrut, Env, ProjetBrut } from "../worker/bd";

const e = env as unknown as Env;
const db = e.DB;
const MAINTENANT = new Date("2026-11-30T12:00:00Z");
const IMAGE = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

async function projet(id: number, nom: string, site: string | null, statut = "en_cours") {
  await db.batch([
    db.prepare("INSERT INTO projets (id, nom, couleur, statut, modifie_le, cree_le) VALUES (?, ?, 'vert', ?, ?, ?)").bind(id, nom, statut, "2026-11-29T10:00:00Z", "2026-11-01T10:00:00Z"),
    db.prepare("INSERT INTO depots (github_id, nom_complet, url, site, prive, archive, branche, pousse_le, projet_id, description) VALUES (?, ?, ?, ?, 0, 0, 'main', ?, ?, ?)")
      .bind(id * 10, `moi/${nom}`, `https://github.com/moi/${nom}`, site, "2026-11-29T10:00:00Z", id, `Description de ${nom}`),
  ]);
}

const brut = (p: Partial<ProjetBrut>): ProjetBrut => ({ id: 1, nom: "x", couleur: "vert", statut: "en_cours", remplace_par: null, avancement: null, statut_ignore: null, avancement_ignore: null, notes: "", depot_principal: null, masque: 0, modifie_le: "", cree_le: "", ...p });
const depot = { pousse_le: "2026-11-29T10:00:00Z" } as DepotBrut;

beforeEach(async () => {
  await db.prepare("DELETE FROM depots WHERE github_id >= 9000").run();
  await db.prepare("DELETE FROM projets WHERE id >= 900").run();
});

describe("cadenas", () => {
  it("reconnaît Cloudflare Access, les pages de connexion et les refus", () => {
    expect(estUnCadenas("https://moi.cloudflareaccess.com/cdn-cgi/access/login/x", 200)).toBe(true);
    expect(estUnCadenas("https://site.exemple/cdn-cgi/access/login", 200)).toBe(true);
    expect(estUnCadenas("https://site.exemple/login?suite=/", 200)).toBe(true);
    expect(estUnCadenas("https://site.exemple/", 403)).toBe(true);
    expect(estUnCadenas("https://site.exemple/", 200)).toBe(false);
    expect(estUnCadenas("https://site.exemple/blogin-ideas", 200)).toBe(false);
  });
});

describe("quand prendre la photo", () => {
  it("jamais sans site", () => {
    expect(photoAPrendre(brut({}), null, depot, MAINTENANT)).toBe(false);
  });
  it("tout de suite la première fois ou si le site change", () => {
    expect(photoAPrendre(brut({}), "https://a.exemple", depot, MAINTENANT)).toBe(true);
    expect(photoAPrendre(brut({ apercu_site: "https://b.exemple", apercu_essai: "2026-11-30T11:59:00Z", apercu_etat: "ok", apercu_maj: "2026-11-30T11:59:00Z" }), "https://a.exemple", depot, MAINTENANT)).toBe(true);
  });
  it("pas plus d'un essai toutes les 6 heures", () => {
    const p = brut({ apercu_site: "https://a.exemple", apercu_essai: "2026-11-30T08:00:00Z", apercu_etat: "echec" });
    expect(photoAPrendre(p, "https://a.exemple", depot, MAINTENANT)).toBe(false);
    expect(photoAPrendre({ ...p, apercu_essai: "2026-11-30T05:00:00Z" }, "https://a.exemple", depot, MAINTENANT)).toBe(true);
  });
  it("après un changement poussé, ou quand la photo a plus de 3 jours", () => {
    const p = brut({ apercu_site: "https://a.exemple", apercu_essai: "2026-11-29T00:00:00Z", apercu_etat: "ok", apercu_maj: "2026-11-29T00:00:00Z" });
    expect(photoAPrendre(p, "https://a.exemple", depot, MAINTENANT)).toBe(true); // poussé à 10 h, photo à minuit
    expect(photoAPrendre(p, "https://a.exemple", { pousse_le: "2026-11-28T00:00:00Z" } as DepotBrut, MAINTENANT)).toBe(false);
    const vieille = { ...p, apercu_essai: "2026-11-26T00:00:00Z", apercu_maj: "2026-11-26T00:00:00Z" };
    expect(photoAPrendre(vieille, "https://a.exemple", { pousse_le: "2026-11-20T00:00:00Z" } as DepotBrut, MAINTENANT)).toBe(true);
  });
});

describe("site et liens", () => {
  it("le site vient de GitHub, sinon de la découverte, sinon d'un lien « Site »", () => {
    expect(siteDuProjet({ site: "https://a.exemple", site_trouve: "https://b.exemple" } as DepotBrut, [])).toBe("https://a.exemple");
    expect(siteDuProjet({ site: null, site_trouve: "https://b.exemple" } as DepotBrut, [])).toBe("https://b.exemple");
    expect(siteDuProjet(undefined, [{ nom: "GitHub", url: "https://github.com/x" }, { nom: "site", url: "https://c.exemple" }])).toBe("https://c.exemple");
    expect(siteDuProjet(undefined, [{ nom: "Maquettes", url: "https://d.exemple" }])).toBeNull();
  });
  it("« site » et « Site » ne s'affichent qu'une fois", () => {
    const l = liensSansDoublon([
      { nom: "site", url: "https://a.exemple/" }, { nom: "Site", url: "https://a.exemple" },
      { nom: "Site", url: "https://autre.exemple" }, { nom: "GitHub", url: "https://github.com/x" },
    ]);
    expect(l).toEqual([{ nom: "Site", url: "https://a.exemple/" }, { nom: "GitHub", url: "https://github.com/x" }]);
  });
});

describe("photos pendant la synchronisation", () => {
  it("photographie au plus 2 projets, garde la photo et la sert à l'interface", async () => {
    await projet(901, "un", "https://un.exemple");
    await projet(902, "deux", "https://deux.exemple");
    await projet(903, "trois", "https://trois.exemple");
    await projet(904, "sans-site", null);
    const vus: string[] = [];
    const photographe: Photographe = async (site) => { vus.push(site); return { etat: "ok", image: IMAGE }; };
    await rafraichirApercus(e, MAINTENANT, photographe);
    expect(vus.filter((s) => s.endsWith(".exemple")).length).toBeLessThanOrEqual(2);
    expect(vus).not.toContain(null);

    const accueil = (await (await api("/api/accueil")).json()) as any;
    const tous = [...accueil.enCours, ...accueil.endormis];
    const avecPhoto = tous.filter((c: any) => c.id >= 900 && c.apercu);
    expect(avecPhoto.length).toBe(vus.filter((s) => s.endsWith(".exemple")).length);
    const un = tous.find((c: any) => c.id === 904);
    expect(un.apercu).toBeNull();
    expect(un.site).toBeNull();
    expect(un.description).toBe("Description de sans-site");

    const r = await api(avecPhoto[0].apercu);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toContain("immutable");
  });

  it("un cadenas efface la photo; un échec garde l'ancienne", async () => {
    await projet(905, "cadenas", "https://ferme.exemple");
    await projet(906, "fragile", "https://fragile.exemple");
    await db.prepare("UPDATE projets SET apercu = ?, apercu_maj = ?, apercu_site = ?, apercu_essai = ?, apercu_etat = 'ok' WHERE id IN (905, 906)")
      .bind(IMAGE, "2026-11-20T00:00:00Z", null, "2026-11-20T00:00:00Z").run();
    await db.prepare("UPDATE projets SET apercu_site = 'https://ferme.exemple' WHERE id = 905").run();
    await db.prepare("UPDATE projets SET apercu_site = 'https://fragile.exemple' WHERE id = 906").run();
    await db.prepare("UPDATE projets SET statut = 'termine' WHERE id < 900").run(); // les projets de départ n'entrent pas en jeu
    await rafraichirApercus(e, MAINTENANT, async (site) => (site.includes("ferme") ? { etat: "cadenas" } : { etat: "echec" }));
    const lignes = (await db.prepare("SELECT id, apercu, apercu_etat FROM projets WHERE id IN (905, 906) ORDER BY id").all<any>()).results;
    expect(lignes[0]).toMatchObject({ apercu: null, apercu_etat: "cadenas" });
    expect(lignes[1]).toMatchObject({ apercu: IMAGE, apercu_etat: "echec" });
  });

  it("sans navigateur branché, rien ne se passe", async () => {
    await projet(907, "seul", "https://seul.exemple");
    await rafraichirApercus({ ...e, NAVIGATEUR: undefined }, MAINTENANT);
    expect((await db.prepare("SELECT apercu_essai FROM projets WHERE id = 907").first<any>()).apercu_essai).toBeNull();
  });

  it("la route de photo refuse un projet sans site et répond 404 sans photo", async () => {
    await projet(908, "nu", null);
    expect((await api("/api/projets/908/apercu", { method: "POST" })).status).toBe(409);
    expect((await api("/api/projets/908/apercu")).status).toBe(404);
    expect((await api("/api/projets/99999/apercu", { method: "POST" })).status).toBe(404);
  });
});
