import type { ReactNode } from "react";
import { changerPreferences, usePreferences } from "../preferences";
import { DISPOSITIONS, ECARTS, FORMATS, LARGEURS, TAILLES, TRIS, type Preferences } from "../../shared/historique";
import type { CarteVue } from "../../shared/types";
import { deplacer, trier } from "../organiser";
import { LogoProjet } from "./Logo";

const NOMS = {
  disposition: { cartes: "Cartes", vitrine: "Vitrine", etagere: "Étagère" },
  largeur: { normale: "Normale", large: "Large", pleine: "Tout l'écran" },
  taille: { mini: "Mini", petite: "Petite", moyenne: "Moyenne", grande: "Grande", geante: "Géante" },
  ecart: { serre: "Serré", normal: "Normal", large: "Aéré" },
  formatPhoto: { paysage: "Paysage 16:10", classique: "Classique 4:3", carre: "Carré", panoramique: "Panoramique 21:9", portrait: "Portrait 3:4" },
  cadrage: { remplir: "Remplir le cadre", entiere: "Image entière" },
  tailleLogo: { petit: "Petit", moyen: "Moyen", grand: "Grand" },
  vignettes: { petites: "Petites", moyennes: "Moyennes", grandes: "Grandes" },
  tri: { recent: "Plus récents", nom: "Nom (A à Z)", avancement: "Avancement", manuel: "Mon ordre" },
} as const;

/** Une rangée de boutons : un seul choisi à la fois. */
function Boutons<T extends string | number>({ titre, valeurs, noms, valeur, changer, aide }: {
  titre: string; valeurs: readonly T[]; noms: (v: T) => string; valeur: T; changer: (v: T) => void; aide?: ReactNode;
}) {
  return (
    <div className="reglage-groupe" role="group" aria-label={titre}>
      <p className="reglage-titre">{titre}</p>
      <div className="segments">
        {valeurs.map((v) => (
          <button key={String(v)} type="button" aria-pressed={valeur === v} className={valeur === v ? "choisi" : ""} onClick={() => changer(v)}>{noms(v)}</button>
        ))}
      </div>
      {aide && <p className="discret reglage-aide">{aide}</p>}
    </div>
  );
}

const changer = <K extends keyof Preferences>(cle: K) => (v: Preferences[K]) => changerPreferences({ [cle]: v });

/** Les réglages qui changent l'allure de l'accueil (disposition, grille, photos, tri). Tout s'applique tout de suite. */
export function ChoixAffichage({ complet = false, sansDisposition = false }: { complet?: boolean; sansDisposition?: boolean }) {
  const p = usePreferences();
  return (
    <div className="choix-affichage">
      {!sansDisposition && <Boutons titre="Disposition" valeurs={DISPOSITIONS} noms={(v) => NOMS.disposition[v]} valeur={p.disposition} changer={changer("disposition")} />}
      <Boutons titre="Largeur de la page" valeurs={LARGEURS} noms={(v) => NOMS.largeur[v]} valeur={p.largeur} changer={changer("largeur")} />
      {p.disposition !== "etagere" && <>
        <Boutons titre="Taille des cartes" valeurs={TAILLES} noms={(v) => NOMS.taille[v]} valeur={p.taille} changer={changer("taille")} />
        <Boutons titre="Projets par rangée" valeurs={[0, 1, 2, 3, 4, 5, 6, 7, 8]} noms={(v) => (v === 0 ? "Auto" : String(v))} valeur={p.colonnes} changer={changer("colonnes")}
          aide={p.colonnes === 0 ? "Auto : autant de projets que la largeur de l'écran le permet, selon la taille des cartes." : "Au plus ce nombre; moins sur un petit écran pour rester lisible."} />
        <Boutons titre="Espace entre les cartes" valeurs={ECARTS} noms={(v) => NOMS.ecart[v]} valeur={p.ecart} changer={changer("ecart")} />
      </>}
      {p.disposition !== "cartes" && <>
        <Boutons titre="Format des images" valeurs={FORMATS} noms={(v) => NOMS.formatPhoto[v]} valeur={p.formatPhoto} changer={changer("formatPhoto")} />
        <Boutons titre="Cadrage des images" valeurs={["remplir", "entiere"] as const} noms={(v) => NOMS.cadrage[v]} valeur={p.cadrage} changer={changer("cadrage")}
          aide={p.cadrage === "remplir" ? "L'image remplit le cadre (le bas peut être coupé)." : "Toute l'image est visible (des bandes peuvent apparaître)."} />
      </>}
      <Boutons titre="Ordre des projets" valeurs={TRIS} noms={(v) => NOMS.tri[v]} valeur={p.tri} changer={changer("tri")} />
      <label className="interrupteur"><input type="checkbox" checked={p.grouper} onChange={(e) => changerPreferences({ grouper: e.target.checked })} /> Regrouper par état (à regarder, en construction, en service…)</label>
      {complet && <>
        {p.disposition === "vitrine" && <>
          <Boutons titre="Taille des logos" valeurs={["petit", "moyen", "grand"] as const} noms={(v) => NOMS.tailleLogo[v]} valeur={p.tailleLogo} changer={changer("tailleLogo")} />
          <div className="reglage-groupe">
            <p className="reglage-titre">Sur chaque carte de la Vitrine</p>
            <div className="grille-cases">
              {([["description", "Description"], ["etat", "État (En service, En construction…)"], ["quand", "Dernière activité"], ["boutonSite", "Bouton pour ouvrir le site"]] as const).map(([cle, nom]) => (
                <label key={cle} className="interrupteur"><input type="checkbox" checked={p.vitrine[cle]} onChange={(e) => changerPreferences({ vitrine: { [cle]: e.target.checked } })} /> {nom}</label>
              ))}
            </div>
          </div>
        </>}
        {p.disposition === "etagere" && (
          <Boutons titre="Taille des vignettes de l'étagère" valeurs={["petites", "moyennes", "grandes"] as const} noms={(v) => NOMS.vignettes[v]} valeur={p.vignettes} changer={changer("vignettes")} />
        )}
      </>}
    </div>
  );
}

/** Ton ordre à toi : épingler un projet en tête, le monter ou le descendre. */
export function OrdreProjets({ cartes }: { cartes: CarteVue[] }) {
  const p = usePreferences();
  const affiches = trier(cartes, p);
  const epingles = new Set(p.epingles);
  const liste = [...affiches.filter((c) => epingles.has(c.id)), ...affiches.filter((c) => !epingles.has(c.id))];
  const ids = liste.map((c) => c.id); // l'ordre tel qu'il s'affiche, épinglés en tête
  const bouger = (id: number, sens: -1 | 1) => changerPreferences({ tri: "manuel", ordre: deplacer(ids, id, sens) });
  const epingler = (id: number) => changerPreferences({ epingles: epingles.has(id) ? p.epingles.filter((x) => x !== id) : [...p.epingles, id] });
  if (cartes.length === 0) return <p className="discret">Aucun projet en cours.</p>;
  return (
    <ol className="ordre-projets" aria-label="Ordre des projets">
      {liste.map((c) => {
        const i = ids.indexOf(c.id);
        return (
          <li key={c.id} className={epingles.has(c.id) ? "epingle" : ""}>
            <LogoProjet carte={c} taille={28} />
            <span className="ordre-nom">{c.nom}</span>
            <button type="button" className={epingles.has(c.id) ? "mini choisi" : "mini"} aria-pressed={epingles.has(c.id)} aria-label={`${epingles.has(c.id) ? "Désépingler" : "Épingler"} ${c.nom}`} title={epingles.has(c.id) ? "Désépingler" : "Épingler en tête"} onClick={() => epingler(c.id)}>★</button>
            <button type="button" className="mini" aria-label={`Monter ${c.nom}`} disabled={i <= 0} onClick={() => bouger(c.id, -1)}>↑</button>
            <button type="button" className="mini" aria-label={`Descendre ${c.nom}`} disabled={i >= ids.length - 1} onClick={() => bouger(c.id, 1)}>↓</button>
          </li>
        );
      })}
    </ol>
  );
}
