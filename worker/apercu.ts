// Aperçu : Atelier prend lui-même une photo de la page d'accueil du site de chaque projet,
// avec le navigateur de Cloudflare (lié au Worker sous le nom NAVIGATEUR). Lecture seule :
// on ouvre la page, on la photographie, on ne clique sur rien et on n'envoie rien.
import type { DepotBrut, Env, ProjetBrut } from "./bd";
import { depotPrincipal, siteDuProjet } from "./vue";
import { versDataUrl } from "./decouverte";

export type Photo = ({ etat: "ok"; image: string } | { etat: "cadenas" | "echec" }) & { http?: number | null };
export type Photographe = (site: string) => Promise<Photo>;
export type CleAcces = { id: string; secret: string };

/** Même machine (protocole, nom et port) : seuls ces appels reçoivent le jeton du cadenas, jamais un autre site. */
export function memeSite(a: string, b: string): boolean {
  try { return new URL(a).origin === new URL(b).origin; } catch { return false; }
}

/** Le jeton de service, s'il est configuré. */
export function cleAcces(env: Pick<Env, "PHOTO_ACCES_ID" | "PHOTO_ACCES_SECRET">): CleAcces | null {
  return env.PHOTO_ACCES_ID && env.PHOTO_ACCES_SECRET ? { id: env.PHOTO_ACCES_ID, secret: env.PHOTO_ACCES_SECRET } : null;
}

const PHOTOS_PAR_PASSAGE = 2;
const HEURE = 3_600_000;
const PAUSE_APRES_ESSAI = 6 * HEURE; // pas plus d'un essai toutes les 6 h par projet
const VIEILLE_PHOTO = 3 * 24 * HEURE; // une photo de plus de 3 jours est reprise
const TAILLE_MAX = 1_200_000; // octets; la base accepte au plus 2 Mo par valeur

/** Page fermée par un cadenas ou une page de connexion : on ne la photographie pas. */
export function estUnCadenas(adresseFinale: string, statut: number | null): boolean {
  if (statut === 401 || statut === 403) return true;
  return /cloudflareaccess\.com|\/cdn-cgi\/access\/|accounts\.google\.com|github\.com\/login|\/(login|signin|connexion)(\b|\/|\?|$)/i.test(adresseFinale);
}

/** Faut-il (re)prendre la photo de ce projet maintenant ? */
export function photoAPrendre(p: ProjetBrut, site: string | null, principal: DepotBrut | undefined, maintenant: Date, adresseAtelier?: string): boolean {
  if (!site || p.image_main) return false; // ton image passe avant : pas besoin de photo
  if (adresseAtelier && memeSite(site, adresseAtelier)) return false;
  const t = maintenant.getTime();
  const autreSite = p.apercu_site !== site;
  if (!autreSite && p.apercu_essai && t - Date.parse(p.apercu_essai) < PAUSE_APRES_ESSAI) return false;
  if (autreSite || !p.apercu_essai) return true;
  if (p.apercu_etat !== "ok") return true; // dernier essai raté ou cadenas : on réessaie après la pause
  if (principal && p.apercu_maj && principal.pousse_le > p.apercu_maj) return true; // le code a changé depuis la photo
  return !p.apercu_maj || t - Date.parse(p.apercu_maj) > VIEILLE_PHOTO;
}

/** Enregistre le résultat d'un essai. Une photo ratée garde l'ancienne; un cadenas l'efface. */
export async function noterPhoto(db: D1Database, id: number, site: string, photo: Photo, maintenant: Date): Promise<void> {
  const quand = maintenant.toISOString();
  const http = photo.http ?? null;
  if (photo.etat === "ok") {
    await db.prepare("UPDATE projets SET apercu = ?, apercu_maj = ?, apercu_site = ?, apercu_essai = ?, apercu_etat = 'ok', apercu_http = ? WHERE id = ?")
      .bind(photo.image, quand, site, quand, http, id).run();
  } else if (photo.etat === "cadenas") {
    await db.prepare("UPDATE projets SET apercu = NULL, apercu_maj = ?, apercu_site = ?, apercu_essai = ?, apercu_etat = 'cadenas', apercu_http = ? WHERE id = ?")
      .bind(quand, site, quand, http, id).run();
  } else {
    // Site introuvable (404, 410) : l'ancienne photo ne représente plus rien, on l'efface. Sinon on la garde.
    const mort = http === 404 || http === 410;
    await db.prepare(`UPDATE projets SET ${mort ? "apercu = NULL, apercu_maj = ?, apercu_site = ?," : "apercu_site = COALESCE(apercu_site, ?),"} apercu_essai = ?, apercu_etat = 'echec', apercu_http = ? WHERE id = ?`)
      .bind(...(mort ? [quand, site] : [site]), quand, http, id).run();
  }
}

/** Étape de la synchronisation : au plus 2 photos par passage, les projets sans photo d'abord. */
export async function rafraichirApercus(env: Env, maintenant: Date, photographe?: Photographe): Promise<void> {
  const photographier = photographe ?? (env.NAVIGATEUR && !env.SANS_NAVIGATEUR ? photographeNavigateur(env.NAVIGATEUR, cleAcces(env)) : null);
  if (!photographier) return;
  const db = env.DB;
  const [projets, depots, liens] = await Promise.all([
    db.prepare("SELECT * FROM projets WHERE masque = 0").all<ProjetBrut>(),
    db.prepare("SELECT * FROM depots WHERE projet_id IS NOT NULL AND masque = 0 AND disparu = 0").all<DepotBrut>(),
    db.prepare("SELECT projet_id, nom, url FROM liens ORDER BY id").all<{ projet_id: number; nom: string; url: string }>(),
  ]);
  const aFaire = projets.results
    .filter((p) => !["termine", "abandonne", "remplace", "idee"].includes(p.statut ?? ""))
    .map((p) => {
      const principal = depotPrincipal(p, depots.results.filter((d) => d.projet_id === p.id));
      return { p, principal, site: siteDuProjet(principal, liens.results.filter((l) => l.projet_id === p.id)) };
    })
    .filter(({ p, principal, site }) => photoAPrendre(p, site, principal, maintenant, env.ADRESSE_ATELIER))
    .sort((a, b) => Number(Boolean(a.p.apercu)) - Number(Boolean(b.p.apercu)) || (a.p.apercu_essai ?? "").localeCompare(b.p.apercu_essai ?? ""))
    .slice(0, PHOTOS_PAR_PASSAGE);
  for (const { p, site } of aFaire) {
    let photo: Photo;
    try { photo = await photographier(site!); } catch (e) { console.error("Photo du site impossible pour", p.nom, e); photo = { etat: "echec" }; }
    await noterPhoto(db, p.id, site!, photo, maintenant);
  }
}

/** Le vrai photographe : ouvre la page dans le navigateur de Cloudflare, attend qu'elle soit chargée et la photographie. */
export function photographeNavigateur(navigateur: Fetcher, cle: CleAcces | null = null): Photographe {
  return async (site) => {
    const puppeteer = (await import("@cloudflare/puppeteer")).default;
    const nav = await puppeteer.launch(navigateur as Parameters<typeof puppeteer.launch>[0]);
    try {
      const page = await nav.newPage();
      await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
      if (cle) {
        // Le jeton du cadenas ne part que vers le site photographié, jamais vers un autre (polices, statistiques…).
        await page.setRequestInterception(true);
        page.on("request", (requete) => {
          if (requete.isInterceptResolutionHandled()) return;
          const entetes = memeSite(requete.url(), site)
            ? { ...requete.headers(), "cf-access-client-id": cle.id, "cf-access-client-secret": cle.secret }
            : requete.headers();
          requete.continue({ headers: entetes }).catch(() => undefined);
        });
      }
      const reponse = await page.goto(site, { waitUntil: "domcontentloaded", timeout: 25_000 });
      await page.waitForNetworkIdle({ idleTime: 600, timeout: 10_000 }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 800)); // laisse finir les animations d'arrivée
      const http = reponse?.status() ?? null;
      if (estUnCadenas(page.url(), http)) return { etat: "cadenas", http };
      if (!reponse || reponse.status() >= 400) return { etat: "echec", http };
      let octets = await page.screenshot({ type: "jpeg", quality: 72 }) as Uint8Array;
      if (octets.byteLength > TAILLE_MAX) octets = await page.screenshot({ type: "jpeg", quality: 45 }) as Uint8Array;
      if (octets.byteLength > TAILLE_MAX) return { etat: "echec", http };
      return { etat: "ok", http, image: versDataUrl(octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength) as ArrayBuffer, "image/jpeg") };
    } finally {
      await nav.close().catch(() => undefined);
    }
  };
}
