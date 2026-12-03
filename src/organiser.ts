import type { CarteVue } from "../shared/types";
import type { Preferences } from "../shared/historique";
import { etatProjet } from "./composants/Etat";

export type Groupe = { cle: string; titre: string | null; cartes: CarteVue[] };

/** Trie les projets selon ton choix (récents, nom, avancement ou ton ordre à toi). */
export function trier(cartes: CarteVue[], p: Pick<Preferences, "tri" | "ordre">): CarteVue[] {
  const liste = [...cartes]; // l'API les donne déjà du plus récent au plus ancien
  if (p.tri === "nom") liste.sort((a, b) => a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));
  if (p.tri === "avancement") liste.sort((a, b) => (b.avancement ?? -1) - (a.avancement ?? -1));
  if (p.tri === "manuel") {
    const rang = new Map(p.ordre.map((id, i) => [id, i]));
    const pos = (c: CarteVue) => rang.get(c.id) ?? Number.MAX_SAFE_INTEGER;
    liste.sort((a, b) => pos(a) - pos(b)); // tri stable : les nouveaux restent par récence, à la fin
  }
  return liste;
}

const FAMILLES: { cle: string; titre: string }[] = [
  { cle: "regarder", titre: "À regarder" },
  { cle: "travail", titre: "En travail" },
  { cle: "construction", titre: "En construction" },
  { cle: "service", titre: "Terminés et en service" },
  { cle: "autres", titre: "Sans avancement" },
];

function famille(c: CarteVue): string {
  const e = etatProjet(c);
  if (e.ton === "rouge" || (e.ton === "ambre" && !e.texte.startsWith("En construction"))) return "regarder";
  if (e.ton === "violet") return "travail";
  if (e.texte.startsWith("En construction")) return "construction";
  if (e.ton === "vert") return "service";
  return "autres";
}

/** Les projets épinglés d'abord, puis le reste; regroupés par état si tu le demandes. */
export function organiser(cartes: CarteVue[], p: Pick<Preferences, "tri" | "ordre" | "epingles" | "grouper">): Groupe[] {
  const tries = trier(cartes, p);
  const epingles = new Set(p.epingles);
  const devant = tries.filter((c) => epingles.has(c.id));
  const reste = tries.filter((c) => !epingles.has(c.id));
  if (!p.grouper) return [{ cle: "tous", titre: null, cartes: [...devant, ...reste] }];
  const groupes: Groupe[] = [];
  if (devant.length) groupes.push({ cle: "epingles", titre: "Épinglés", cartes: devant });
  for (const f of FAMILLES) {
    const siens = reste.filter((c) => famille(c) === f.cle);
    if (siens.length) groupes.push({ cle: f.cle, titre: f.titre, cartes: siens });
  }
  return groupes;
}

/** Déplace un projet d'un cran dans ton ordre à toi (la liste affichée sert de point de départ). */
export function deplacer(affiches: number[], id: number, sens: -1 | 1): number[] {
  const i = affiches.indexOf(id);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= affiches.length) return affiches;
  const copie = [...affiches];
  [copie[i], copie[j]] = [copie[j], copie[i]];
  return copie;
}
