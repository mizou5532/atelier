// Veille des resets annoncés (conception du 3 décembre 2026, section 9.5).
// Fonctions pures : lecture des sources, recoupement, portée, règles du bandeau.

export type TypeAnnonce = "fait" | "prevu" | "a_reclamer" | "prevision";
export type Annonce = {
  produit: "claude" | "antigravity";
  type: TypeAnnonce;
  annonceLe: string;
  resetLe: string | null;
  limiteLe: string | null;
  portee: string[];
  lien: string | null;
  texte: string;
  source: string;
};
export type AnnonceEnregistree = Annonce & { id: string; sources: string[] };

const HEURE = 3_600_000;
const SIX_HEURES = 6 * HEURE;

/** Domaines d'où peut venir un lien d'origine (et leurs sous-domaines). */
const DOMAINES_SURS = [
  "x.com", "twitter.com", "claude.ai", "clau.de", "anthropic.com", "google.com", "antigravity.google", "blog.google",
  "claude-resets.com", "limitreset.net", "claudereset.org", "agy-resets.com", "nextreset.org", "agyhub.dev", "antigravityreset.com",
];

export function lienSur(url: unknown): string | null {
  if (typeof url !== "string" || url.length > 500) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const hote = u.hostname.toLowerCase();
  return DOMAINES_SURS.some((d) => hote === d || hote.endsWith(`.${d}`)) ? u.toString() : null;
}

const iso = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

/** Flux JSON de claude-resets.com (forme lue par l'outil libre AI Usage Clock). */
export function lireClaudeResets(json: unknown): Annonce[] {
  const evenements = (json as { providers?: { claude?: { events?: unknown } } } | null)?.providers?.claude?.events;
  if (!Array.isArray(evenements)) return [];
  const annonces: Annonce[] = [];
  for (const brut of evenements) {
    if (!brut || typeof brut !== "object") continue;
    const e = brut as Record<string, unknown>;
    const date = iso(e.date);
    if (e.kind !== "reset" || !date) continue;
    const aReclamer = e.resetType === "banked";
    const portee = typeof e.scope === "string" ? [e.scope] : Array.isArray(e.scope) ? e.scope.filter((x): x is string => typeof x === "string") : [];
    annonces.push({
      produit: "claude",
      type: aReclamer ? "a_reclamer" : "fait",
      annonceLe: date,
      resetLe: aReclamer ? null : date,
      limiteLe: aReclamer ? (iso(e.expiresAt) ?? iso(e.expires_at) ?? iso(e.deadline) ?? iso(e.until)) : null,
      portee: portee.slice(0, 10).map((p) => p.slice(0, 40)),
      lien: lienSur(e.url),
      texte: typeof e.note === "string" ? e.note.slice(0, 300) : "",
      source: "claude-resets",
    });
  }
  return annonces;
}

const dateDe = (a: Annonce) => Date.parse(a.resetLe ?? a.limiteLe ?? a.annonceLe);

/** Identifiant stable : produit, type, et date arrondie à 6 h. */
export function cleAnnonce(a: Annonce): string {
  return `${a.produit}|${a.type}|${Math.floor(dateDe(a) / SIX_HEURES) * 6}`;
}

const memeReset = (x: Annonce, y: Annonce) =>
  (x.lien !== null && x.lien === y.lien) ||
  (x.produit === y.produit && x.type === y.type && Math.abs(dateDe(x) - dateDe(y)) <= SIX_HEURES);

/** Fusionne les nouvelles annonces avec celles déjà connues : un même reset vu par plusieurs sources ne compte qu'une fois. */
export function recouper(existantes: AnnonceEnregistree[], nouvelles: Annonce[]): { id: string; annonce: Annonce; sources: string[]; nouvelle: boolean }[] {
  const connues = existantes.map((e) => ({ id: e.id, annonce: e as Annonce, sources: [...e.sources], nouvelle: false }));
  const touchees: typeof connues = [];
  for (const n of nouvelles) {
    const trouvee = connues.find((c) => memeReset(c.annonce, n));
    if (trouvee) {
      if (!trouvee.sources.includes(n.source)) trouvee.sources.push(n.source);
      trouvee.annonce = {
        ...trouvee.annonce,
        resetLe: trouvee.annonce.resetLe ?? n.resetLe, limiteLe: trouvee.annonce.limiteLe ?? n.limiteLe,
        lien: trouvee.annonce.lien ?? n.lien, texte: trouvee.annonce.texte || n.texte,
        portee: trouvee.annonce.portee.length ? trouvee.annonce.portee : n.portee,
      };
      if (!touchees.includes(trouvee)) touchees.push(trouvee);
      continue;
    }
    let id = cleAnnonce(n);
    for (let i = 2; connues.some((c) => c.id === id); i++) id = `${cleAnnonce(n)}#${i}`;
    const entree = { id, annonce: n, sources: [n.source], nouvelle: true };
    connues.push(entree);
    touchees.push(entree);
  }
  return touchees;
}

const POUR_TOUS = ["all", "everyone", "tous", "tout le monde", "all users", "all plans"];

/** L'annonce touche-t-elle un compte de ce forfait? Forfait ou portée inconnus : oui. */
export function concerne(portee: string[], forfait: string): boolean {
  if (!forfait.trim() || portee.length === 0) return true;
  const p = portee.map((x) => x.trim().toLowerCase());
  return p.some((x) => POUR_TOUS.includes(x)) || p.includes(forfait.trim().toLowerCase());
}

/** Combien de temps une annonce reste dans le bandeau (conception, section 8.4). */
export function visibleBandeau(a: Annonce, maintenant: Date): boolean {
  const m = maintenant.getTime();
  const t = (v: string | null) => (v ? Date.parse(v) : NaN);
  switch (a.type) {
    case "fait": return m < t(a.resetLe ?? a.annonceLe) + 48 * HEURE;
    case "prevu": return m < t(a.resetLe ?? a.annonceLe) + 48 * HEURE;
    case "a_reclamer": return a.limiteLe ? m < t(a.limiteLe) : m < t(a.annonceLe) + 7 * 24 * HEURE;
    case "prevision": return a.resetLe ? m < t(a.resetLe) : false;
  }
}

/** Un reset à réclamer dont la date limite tombe dans les prochaines 24 h. */
export function aRappeler(a: Annonce, maintenant: Date): boolean {
  if (a.type !== "a_reclamer" || !a.limiteLe) return false;
  const reste = Date.parse(a.limiteLe) - maintenant.getTime();
  return reste > 0 && reste <= 24 * HEURE;
}
