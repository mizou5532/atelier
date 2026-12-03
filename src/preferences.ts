import { useEffect, useState } from "react";
import { fusionnerPreferences, preferencesParDefaut, type Preferences } from "../shared/historique";

let actuelles: Preferences = preferencesParDefaut;
let chargees = false;
const abonnes = new Set<(p: Preferences) => void>();

const LARGEUR_CARTE = { mini: 170, petite: 230, moyenne: 300, grande: 390, geante: 500 } as const;
const ECART = { serre: 12, normal: 24, large: 40 } as const;
const RATIO = { paysage: "16 / 10", classique: "4 / 3", carre: "1 / 1", panoramique: "21 / 9", portrait: "3 / 4" } as const;
const VIGNETTE = { petites: 104, moyennes: 140, grandes: 200 } as const;

function appliquer(p: Preferences) {
  const r = document.documentElement;
  r.dataset.accent = p.accent;
  r.dataset.densite = p.densite;
  r.dataset.animations = p.animations ? "oui" : "non";
  r.dataset.largeur = p.largeur;
  r.dataset.taille = p.taille;
  r.dataset.cadrage = p.cadrage;
  // Grille : au plus « colonnes » par rangée (0 = autant que la largeur le permet), jamais plus petit que le plancher.
  r.style.setProperty("--colonnes-max", String(p.colonnes || 99));
  r.style.setProperty("--carte-plancher", `${p.colonnes ? Math.min(LARGEUR_CARTE[p.taille], 150) : LARGEUR_CARTE[p.taille]}px`);
  r.style.setProperty("--ecart", `${ECART[p.ecart]}px`);
  r.style.setProperty("--ratio", RATIO[p.formatPhoto]);
  r.style.setProperty("--vignette", `${VIGNETTE[p.vignettes]}px`);
}

function publier(p: Preferences) {
  actuelles = p;
  appliquer(p);
  abonnes.forEach((f) => f(p));
}

export async function chargerPreferences() {
  if (chargees) return;
  chargees = true;
  try {
    const r = await fetch("/api/preferences");
    if (r.ok) publier(fusionnerPreferences(await r.json()));
  } catch { /* on garde les valeurs par défaut */ }
}

export async function changerPreferences(partiel: Record<string, unknown>) {
  const sections = { ...actuelles.sections, ...((partiel.sections as object) ?? {}) };
  const carte = { ...actuelles.carte, ...((partiel.carte as object) ?? {}) };
  const vitrine = { ...actuelles.vitrine, ...((partiel.vitrine as object) ?? {}) };
  publier({ ...actuelles, ...partiel, sections, carte, vitrine } as Preferences);
  try {
    await fetch("/api/preferences", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(partiel) });
  } catch { /* réessaiera au prochain changement */ }
}

export function usePreferences(): Preferences {
  const [p, setP] = useState(actuelles);
  useEffect(() => {
    abonnes.add(setP);
    chargerPreferences();
    return () => { abonnes.delete(setP); };
  }, []);
  return p;
}
