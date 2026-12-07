// Illustration : pour un projet sans aucune image (ni la tienne, ni photo du site, ni capture du dépôt),
// l'IA dessine une maquette de son écran principal à partir du README. Elle est marquée « Illustration » à l'écran.
import type { DepotBrut, Env, ProjetBrut } from "./bd";
import { depotPrincipal, siteDuProjet } from "./vue";
import { dessinerIllustration } from "./agent";
import { versDataUrl } from "./decouverte";
import { lireTexte } from "./github";

const SEMAINE = 7 * 86_400_000;

/** Faut-il dessiner (ou redessiner) l'illustration de ce projet ? */
export function illustrationAFaire(p: ProjetBrut, site: string | null, cleEtat: string, maintenant: Date): boolean {
  if (["termine", "abandonne", "remplace"].includes(p.statut ?? "")) return false;
  if (p.image_main || p.apercu || p.image_depot) return false; // une vraie image existe déjà
  if (site && p.apercu_etat !== "cadenas" && p.apercu_etat !== "echec") return false; // la photo du site s'en vient
  if (!p.illustration) return p.illustration_pour !== cleEtat || !p.illustration_maj || maintenant.getTime() - Date.parse(p.illustration_maj) > SEMAINE;
  // Redessinée seulement si le projet a changé, et pas plus d'une fois par semaine.
  return p.illustration_pour !== cleEtat && Boolean(p.illustration_maj) && maintenant.getTime() - Date.parse(p.illustration_maj!) > SEMAINE;
}

/** Étape de la synchronisation : au plus une illustration par passage. */
export async function rafraichirIllustrations(env: Env, maintenant: Date, f: typeof fetch = fetch): Promise<void> {
  if (!env.GEMINI_CLE) return;
  const db = env.DB;
  const [projets, depots, liens] = await Promise.all([
    db.prepare("SELECT * FROM projets WHERE masque = 0").all<ProjetBrut>(),
    db.prepare("SELECT * FROM depots WHERE projet_id IS NOT NULL AND masque = 0 AND disparu = 0").all<DepotBrut>(),
    db.prepare("SELECT projet_id, nom, url FROM liens ORDER BY id").all<{ projet_id: number; nom: string; url: string }>(),
  ]);
  const choix = projets.results
    .map((p) => {
      const principal = depotPrincipal(p, depots.results.filter((d) => d.projet_id === p.id));
      return { p, principal, site: siteDuProjet(principal, liens.results.filter((l) => l.projet_id === p.id)), cle: principal?.pousse_le ?? p.modifie_le };
    })
    .filter(({ p, site, cle }) => illustrationAFaire(p, site, cle, maintenant))
    .sort((a, b) => Number(Boolean(a.p.illustration)) - Number(Boolean(b.p.illustration)) || (b.cle ?? "").localeCompare(a.cle ?? ""))[0];
  if (!choix) return;
  const { p, principal, cle } = choix;
  const readme = principal ? (await lireTexte(env.GITHUB_CLE, principal.nom_complet, principal.branche, "README.md", f)) ?? "" : "";
  const svg = await dessinerIllustration(env.GEMINI_CLE, env.GEMINI_MODELE || "gemini-3.5-flash-lite",
    { nom: p.nom, description: principal?.description ?? p.notes.split("\n")[0] ?? "", readme: readme || p.notes }, f);
  const quand = maintenant.toISOString();
  if (svg) {
    await db.prepare("UPDATE projets SET illustration = ?, illustration_maj = ?, illustration_pour = ? WHERE id = ?")
      .bind(versDataUrl(new TextEncoder().encode(svg).buffer as ArrayBuffer, "image/svg+xml"), quand, cle, p.id).run();
  } else {
    // Échec : on note l'essai pour ne pas redemander à chaque passage (nouvel essai au prochain changement).
    await db.prepare("UPDATE projets SET illustration_pour = ?, illustration_maj = COALESCE(illustration_maj, ?) WHERE id = ?").bind(cle, quand, p.id).run();
  }
}
