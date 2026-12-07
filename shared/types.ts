export const STATUTS = ["idee", "en_cours", "en_pause", "termine", "abandonne", "remplace"] as const;
export type Statut = (typeof STATUTS)[number];

export type Lien = { nom: string; url: string };

export type Fiche = {
  projet?: string;
  statut?: Statut;
  avancement?: number;
  derniereEtape?: string;
  prochaineEtape?: string;
  misAJour?: string;
  par?: string;
  liens: Lien[];
  enCours: string;
};

export type DerniereVue = { quand: string; relatif: string; aLaMain: boolean };

export type CarteVue = {
  id: number;
  nom: string;
  couleur: string;
  initiales: string;
  statut: Statut;
  derniere: DerniereVue;
  avancement: number | null;
  proposition: { statut?: Statut; avancement?: number };
  derniereEtape?: string;
  prochaineEtape?: string;
  enTravail: boolean;
  ficheAVerifier: boolean;
  estimeParIA: boolean;
  jalonsResume: string | null;
  jalonsAValider: boolean;
  icone: string | null;
  logo: string | null;
  /** Photo de la page d'accueil du site (prise par Atelier), ou null. */
  apercu: string | null;
  /** D'où vient l'image : la tienne, la photo du site, une capture du dépôt ou une illustration de l'IA. */
  apercuSource: "main" | "site" | "depot" | "ia" | null;
  /** Le site répond « page introuvable » (404) : l'adresse est sans doute périmée. */
  siteMort: boolean;
  /** Résultat du dernier essai de photo : « cadenas » = site protégé, impossible à photographier. */
  apercuEtat: "ok" | "cadenas" | "echec" | null;
  /** Adresse du site en ligne, ou null. */
  site: string | null;
  /** Une ligne qui dit ce que fait le projet (GitHub, sinon tes notes), ou null. */
  description: string | null;
  historique: { jour: string; avancement: number }[];
  deltaSemaine: number | null;
  heuresSemaine: number;
  voyant: { etat: "succes" | "echec" | "en_cours"; nom: string; relatif: string; url: string } | null;
  liensRapides: Lien[];
  nbDepots: number;
};

export type DepotVue = { githubId: number; nom: string; url: string; relatif: string };

export type DetailVue = CarteVue & {
  notes: string;
  enCours: string;
  statutChoisi: Statut | null;
  remplacePar: number | null;
  liens: (Lien & { id: number; source: "main" | "github" | "fiche" })[];
  depots: { githubId: number; nom: string; url: string; prive: boolean; principal: boolean; disparu: boolean; ficheEtat: string }[];
  commits: { date: string; message: string }[];
  jalonsEtat: "aucun" | "propose" | "valide";
  logoSource: "projet" | "site" | "ia" | "retire" | null;
  apercuQuand: string | null;
  imageDepotChemin: string | null;
  jalons: { id: number; titre: string; fait: boolean; cochePar: "ia" | "main" | null }[];
};

export type QuotaVue = {
  compteId: number;
  nom: string;
  type: "claude" | "google" | "autre";
  plusLibre: boolean;
  etoile: "claude" | "gemini" | null;
  courriel: string | null;
  ouvrir: string | null;
  resetsDisponibles: { nombre: number; prochaineFin: string | null } | null;
  resetRecu: { le: string } | null;
  fenetres: { fenetre: string; reste: number | null; etat: "normal" | "plein" | "bloque" | "a_confirmer" | "inconnu"; reinit?: { relatif: string; heure: string; jour: string; le: string }; source: "auto" | "main"; origine: "barre" | "ecran" | "serveur" | "main"; majRelatif: string; majLe: string }[];
};

export type AccueilVue = {
  maj: { derniereReussite: string | null; erreur: "injoignable" | "cle_refusee" | "interne" | null; erreurDepuis: string | null };
  aClasser: DepotVue[];
  enCours: CarteVue[];
  endormis: CarteVue[];
  idees: CarteVue[];
  archives: CarteVue[];
  quotas: QuotaVue[];
};

export type MomentVue = { texte: string; relatif: string };
export type AnnonceVue = {
  id: string;
  produit: "claude" | "antigravity";
  type: "fait" | "prevu" | "a_reclamer" | "prevision";
  titre: string;
  texte: string;
  quand: MomentVue | null;
  limite: MomentVue | null;
  lien: string | null;
  sources: string[];
  uneSeuleSource: boolean;
  comptes: { compteId: number; nom: string; courriel: string | null; reclame: boolean; arrive: boolean; ouvrir: string | null }[];
};
export type ResetsVue = {
  bandeau: AnnonceVue[];
  historique: AnnonceVue[];
  sources: { nom: string; etat: "ok" | "injoignable" | "jamais"; depuis: string | null; majRelatif: string | null }[];
};
