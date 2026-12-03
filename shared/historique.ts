import { z } from "zod";
import { heuresTravaillees } from "./activite";
import { heureMontreal } from "./temps";

export const IAS = ["claude", "codex", "antigravity", "gemini", "copilot", "autre"] as const;
export type IA = (typeof IAS)[number];
export const NOMS_IA: Record<IA, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity", gemini: "Gemini", copilot: "Copilot", autre: "Autre / inconnue" };

/** Devine l'IA qui a fait un commit à partir de sa signature (Co-Authored-By, mention de l'outil) ou de l'auteur. */
export function detecterIA(message: string, courriel: string): IA {
  const m = `${message}\n${courriel}`.toLowerCase();
  if (/anthropic\.com|claude code|co-authored-by: claude|\bclaude\b/.test(m)) return "claude";
  if (/codex|openai\.com|chatgpt/.test(m)) return "codex";
  if (/antigravity/.test(m)) return "antigravity";
  if (/gemini|google\.com>/.test(m)) return "gemini";
  if (/copilot/.test(m)) return "copilot";
  return "autre";
}

const formatJour = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montreal", year: "numeric", month: "2-digit", day: "2-digit" });
export const jourMontrealDe = (iso: string) => formatJour.format(new Date(iso));

export type CommitJour = { projetId: number; projet: string; quand: string; message: string; ia: IA };

export function decouperJour(jour: string, commits: CommitJour[]) {
  const duJour = commits.filter((c) => jourMontrealDe(c.quand) === jour).sort((a, b) => a.quand.localeCompare(b.quand));
  const parProjet = new Map<number, CommitJour[]>();
  for (const c of duJour) parProjet.set(c.projetId, [...(parProjet.get(c.projetId) ?? []), c]);
  const compterIA = (liste: CommitJour[]) => liste.reduce<Partial<Record<IA, number>>>((t, c) => ({ ...t, [c.ia]: (t[c.ia] ?? 0) + 1 }), {});
  const projets = [...parProjet.entries()].map(([projetId, liste]) => ({
    projetId,
    projet: liste[0].projet,
    n: liste.length,
    minutes: Math.round(heuresTravaillees(liste.map((c) => c.quand), new Date(0)) * 60),
    premier: heureMontreal(liste[0].quand),
    dernier: heureMontreal(liste[liste.length - 1].quand),
    ia: compterIA(liste),
    commits: liste.map((c) => ({ heure: heureMontreal(c.quand), message: c.message.split("\n")[0], ia: c.ia })),
    part: 0,
  }));
  const totalMinutes = projets.reduce((s, p) => s + p.minutes, 0);
  for (const p of projets) p.part = totalMinutes ? (p.minutes / totalMinutes) * 100 : (p.n / duJour.length) * 100;
  projets.sort((a, b) => b.minutes - a.minutes || b.n - a.n);
  return {
    jour, total: duJour.length, minutes: totalMinutes, projets, ia: compterIA(duJour),
    premier: duJour[0] ? heureMontreal(duJour[0].quand) : null,
    dernier: duJour.length ? heureMontreal(duJour[duJour.length - 1].quand) : null,
  };
}

export const ACCENTS = ["indigo", "vert", "orange", "rose", "bleu", "ardoise"] as const;

/** Façons de présenter les projets en cours sur l'accueil. */
export const DISPOSITIONS = ["cartes", "vitrine", "etagere"] as const;
export type Disposition = (typeof DISPOSITIONS)[number];

export const LARGEURS = ["normale", "large", "pleine"] as const;
export const TAILLES = ["mini", "petite", "moyenne", "grande", "geante"] as const;
export const ECARTS = ["serre", "normal", "large"] as const;
export const FORMATS = ["paysage", "classique", "carre", "panoramique", "portrait"] as const;
export const TRIS = ["recent", "nom", "avancement", "manuel"] as const;

const ids = z.array(z.number().int().positive()).max(300);

export const schemaPreferences = z.object({
  sections: z.object({
    quotas: z.boolean(), calendrier: z.boolean(), aClasser: z.boolean(), endormis: z.boolean(), idees: z.boolean(), archives: z.boolean(),
  }).partial(),
  carte: z.object({ courbe: z.boolean(), heures: z.boolean(), voyant: z.boolean(), etapes: z.boolean(), liens: z.boolean(), jalons: z.boolean() }).partial(),
  /** Ce que montre chaque carte de la Vitrine. */
  vitrine: z.object({ description: z.boolean(), etat: z.boolean(), quand: z.boolean(), boutonSite: z.boolean() }).partial(),
  accent: z.enum(ACCENTS),
  densite: z.enum(["aeree", "compacte"]),
  /** Projets par rangée : 0 = automatique (selon la taille des cartes et la largeur de l'écran), sinon 1 à 8 au plus. */
  colonnes: z.number().int().min(0).max(8),
  moisCalendrier: z.union([z.literal(3), z.literal(6), z.literal(12), z.literal(24)]),
  salutation: z.boolean(),
  animations: z.boolean(),
  disposition: z.enum(DISPOSITIONS),
  largeur: z.enum(LARGEURS),
  taille: z.enum(TAILLES),
  ecart: z.enum(ECARTS),
  formatPhoto: z.enum(FORMATS),
  cadrage: z.enum(["remplir", "entiere"]),
  tailleLogo: z.enum(["petit", "moyen", "grand"]),
  vignettes: z.enum(["petites", "moyennes", "grandes"]),
  tri: z.enum(TRIS),
  grouper: z.boolean(),
  epingles: ids,
  ordre: ids,
}).partial().strict();

export type Preferences = {
  sections: { quotas: boolean; calendrier: boolean; aClasser: boolean; endormis: boolean; idees: boolean; archives: boolean };
  carte: { courbe: boolean; heures: boolean; voyant: boolean; etapes: boolean; liens: boolean; jalons: boolean };
  vitrine: { description: boolean; etat: boolean; quand: boolean; boutonSite: boolean };
  accent: (typeof ACCENTS)[number];
  densite: "aeree" | "compacte";
  colonnes: number;
  moisCalendrier: 3 | 6 | 12 | 24;
  salutation: boolean;
  animations: boolean;
  disposition: Disposition;
  largeur: (typeof LARGEURS)[number];
  taille: (typeof TAILLES)[number];
  ecart: (typeof ECARTS)[number];
  formatPhoto: (typeof FORMATS)[number];
  cadrage: "remplir" | "entiere";
  tailleLogo: "petit" | "moyen" | "grand";
  vignettes: "petites" | "moyennes" | "grandes";
  tri: (typeof TRIS)[number];
  grouper: boolean;
  epingles: number[];
  ordre: number[];
};

export const preferencesParDefaut: Preferences = {
  sections: { quotas: true, calendrier: true, aClasser: true, endormis: true, idees: true, archives: true },
  carte: { courbe: true, heures: true, voyant: true, etapes: true, liens: true, jalons: true },
  vitrine: { description: true, etat: true, quand: true, boutonSite: true },
  accent: "indigo", densite: "aeree", colonnes: 0, moisCalendrier: 12, salutation: true, animations: true, disposition: "cartes",
  largeur: "large", taille: "moyenne", ecart: "normal", formatPhoto: "paysage", cadrage: "remplir", tailleLogo: "moyen", vignettes: "moyennes",
  tri: "recent", grouper: false, epingles: [], ordre: [],
};

const SOUS_OBJETS = ["sections", "carte", "vitrine"] as const;

/** Préférences enregistrées + valeurs par défaut. Une valeur abîmée ne fait perdre qu'elle-même, pas tout le reste. */
export function fusionnerPreferences(enregistre: unknown): Preferences {
  const brut = enregistre && typeof enregistre === "object" ? enregistre as Record<string, unknown> : {};
  const forme = schemaPreferences.shape as Record<string, z.ZodType>;
  const garde: Record<string, unknown> = {};
  for (const [cle, valeur] of Object.entries(brut)) {
    const v = forme[cle]?.safeParse(valeur);
    if (v?.success) garde[cle] = v.data;
  }
  const p = { ...preferencesParDefaut, ...garde } as Preferences;
  for (const s of SOUS_OBJETS) (p as Record<string, unknown>)[s] = { ...preferencesParDefaut[s], ...((garde[s] as object) ?? {}) };
  return p;
}
