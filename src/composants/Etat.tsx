import type { CarteVue } from "../../shared/types";

export type Ton = "vert" | "ambre" | "rouge" | "violet" | "gris";
const TONS: Record<Ton, string> = { vert: "#16A34A", ambre: "#D97706", rouge: "#DC2626", violet: "#7C3AED", gris: "#6B7280" };

/** Où en est le projet, en quelques mots. Une valeur inconnue n'invente rien : « En cours » sans chiffre. */
export function etatProjet(c: Pick<CarteVue, "voyant" | "jalonsAValider" | "ficheAVerifier" | "enTravail" | "avancement" | "site">): { texte: string; ton: Ton } {
  if (c.voyant?.etat === "echec") return { texte: "Mise en ligne échouée", ton: "rouge" };
  if (c.jalonsAValider) return { texte: "Jalons à valider", ton: "ambre" };
  if (c.ficheAVerifier) return { texte: "Fiche à vérifier", ton: "ambre" };
  if (c.enTravail) return { texte: "En travail", ton: "violet" };
  if (c.avancement === null) return { texte: "En cours", ton: "gris" };
  if (c.avancement >= 100) return { texte: c.site ? "En service" : "Terminé", ton: "vert" };
  return { texte: `En construction · ${c.avancement} %`, ton: "ambre" };
}

export function Etat({ carte }: { carte: Parameters<typeof etatProjet>[0] }) {
  const e = etatProjet(carte);
  return <span className="etat" style={{ ["--k" as string]: TONS[e.ton] }}>{e.texte}</span>;
}
