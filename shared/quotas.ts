import { dans, heureMontreal, jourMontreal } from "./temps";

export type LigneQuota = { utilise_pct: number | null; bloque: number; reinit_le: string | null; maj_le: string };
export type VueQuota = {
  reste: number | null;
  etat: "normal" | "plein" | "bloque" | "a_confirmer" | "inconnu";
  reinit?: { relatif: string; heure: string; jour: string; le: string }; // le : l'heure exacte du retour (ISO)
};

const JOUR = 86_400_000;

export function vueQuota(q: LigneQuota, maintenant: Date): VueQuota {
  if (q.reinit_le && new Date(q.reinit_le).getTime() <= maintenant.getTime()) return { reste: 100, etat: "plein" };
  const reinit = q.reinit_le ? { relatif: dans(q.reinit_le, maintenant), heure: heureMontreal(q.reinit_le), jour: jourMontreal(q.reinit_le), le: q.reinit_le } : undefined;
  if (q.bloque) return { reste: 0, etat: "bloque", reinit };
  if (q.utilise_pct === null) return { reste: null, etat: "inconnu", reinit };
  const reste = Math.max(0, Math.min(100, Math.round(100 - q.utilise_pct)));
  const vieux = maintenant.getTime() - new Date(q.maj_le).getTime() > JOUR;
  return { reste, etat: vieux ? "a_confirmer" : "normal", reinit };
}

/** Compte Claude avec le plus de marge dans sa session de 5 h, puis dans sa semaine. */
export function plusLibre(comptes: { id: number; type: string; session?: VueQuota; semaine?: VueQuota }[]): number | null {
  const candidats = comptes.filter((c) => c.type === "claude" && c.session && c.semaine && c.semaine.etat !== "bloque");
  if (candidats.length === 0) return null;
  const score = (v?: VueQuota) => (v?.reste ?? -1);
  candidats.sort((a, b) => Math.min(score(b.session), score(b.semaine)) - Math.min(score(a.session), score(a.semaine)) || score(b.semaine) - score(a.semaine));
  return candidats[0].id;
}

/** Lit la saisie rapide (« 60 % », « bloqué » ; « 3 h », « 1,5 », « 2 jours »). Renvoie null si ça n'a pas de sens. */
export function lireSaisieQuota(reste: string, duree: string): { reste: number | "bloque"; revientDansHeures: number } | null {
  const r = reste.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let valeur: number | "bloque";
  if (r === "bloque") valeur = "bloque";
  else {
    const m = r.match(/^(\d+(?:[.,]\d+)?)\s*%?$/);
    if (!m) return null;
    valeur = Number(m[1].replace(",", "."));
    if (valeur > 100) return null;
  }
  const d = duree.trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(h|heures?|j|jours?)?$/);
  if (!d) return null;
  const nombre = Number(d[1].replace(",", "."));
  const heures = d[2]?.startsWith("j") ? nombre * 24 : nombre;
  return { reste: valeur, revientDansHeures: heures };
}

/** Les fenêtres d'Antigravity, telles que lues dans le panneau « View Usage ». */
export const FENETRES_GOOGLE = ["Gemini · 5 h", "Gemini · semaine", "Claude et GPT · 5 h", "Claude et GPT · semaine"] as const;

export function fenetreValide(type: "claude" | "google", fenetre: string): boolean {
  if (type === "google") return (FENETRES_GOOGLE as readonly string[]).includes(fenetre);
  if (fenetre === "session" || fenetre === "semaine") return true;
  const m = fenetre.match(/^semaine · (.+)$/);
  return !!m && m[1].trim().length >= 1 && m[1].length <= 40;
}

type CompteFenetres = { id: number; type: string; fenetres: Record<string, VueQuota | undefined> };

/** Le compte le plus libre de chaque famille : même règle que plusLibre (marge sur 5 h, puis sur la semaine). */
export function plusLibreParFamille(comptes: CompteFenetres[]): { claude: number | null; gemini: number | null } {
  const choisir = (type: string, cinqHeures: string, semaine: string) => plusLibre(
    comptes.filter((c) => c.type === type).map((c) => ({ id: c.id, type: "claude", session: c.fenetres[cinqHeures], semaine: c.fenetres[semaine] })),
  );
  return { claude: choisir("claude", "session", "semaine"), gemini: choisir("google", "Gemini · 5 h", "Gemini · semaine") };
}

const DIX_MINUTES = 600_000;

/** Un quota qui remonte nettement, avant son heure de retour prévue : signe d'un reset. */
export function detecterRemontee(avant: { reste: number; reinit_le: string | null } | null, apresReste: number, maintenant: Date): boolean {
  if (!avant || !avant.reinit_le) return false;
  const prevu = new Date(avant.reinit_le).getTime();
  return apresReste - avant.reste >= 20 && apresReste >= 90 && maintenant.getTime() < prevu - DIX_MINUTES;
}
