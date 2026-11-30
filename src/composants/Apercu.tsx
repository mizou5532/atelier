import { useEffect, useState } from "react";
import type { CarteVue } from "../../shared/types";
import { couleur } from "./couleurs";
import { LogoProjet } from "./Logo";

/**
 * La photo du site du projet (prise par Atelier). Sans photo, une affiche aux couleurs du projet
 * avec son logo en grand, et une phrase honnête : « Photo du site à venir », « Site protégé par un cadenas »
 * ou « Pas de site en ligne ».
 */
export function Apercu({ carte, legende = true, differe = true }: { carte: CarteVue; legende?: boolean; differe?: boolean }) {
  const [rate, setRate] = useState(false);
  useEffect(() => setRate(false), [carte.apercu]);
  const c = couleur(carte.couleur);
  if (carte.apercu && !rate) {
    return (
      <div className="apercu">
        <img src={carte.apercu} alt={`Page d'accueil du site de ${carte.nom}`} loading={differe ? "lazy" : "eager"} decoding="async" onError={() => setRate(true)} />
      </div>
    );
  }
  return (
    <div className="apercu apercu-affiche" style={{ ["--fort" as string]: c.fort, ["--doux" as string]: c.doux }}>
      <LogoProjet carte={carte} taille={88} className="apercu-logo" />
      {legende && <span className="apercu-legende">{!carte.site ? "Pas de site en ligne" : carte.apercuEtat === "cadenas" ? "Site protégé par un cadenas" : "Photo du site à venir"}</span>}
    </div>
  );
}
