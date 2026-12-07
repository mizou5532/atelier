import { useEffect, useState } from "react";
import type { CarteVue } from "../../shared/types";
import { couleur } from "./couleurs";
import { LogoProjet } from "./Logo";

const ALT = {
  main: (nom: string) => `Image de ${nom}`,
  site: (nom: string) => `Page d'accueil du site de ${nom}`,
  depot: (nom: string) => `Capture d'écran de ${nom}`,
  ia: (nom: string) => `Illustration de l'écran de ${nom}, dessinée par l'IA`,
};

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
      <div className={`apercu apercu-${carte.apercuSource ?? "site"}`}>
        <img src={carte.apercu} alt={ALT[carte.apercuSource ?? "site"](carte.nom)} loading={differe ? "lazy" : "eager"} decoding="async" onError={() => setRate(true)} />
        {carte.apercuSource === "ia" && legende && <span className="apercu-marque" title="Maquette dessinée par l'IA à partir du README, pas une vraie capture">Illustration</span>}
      </div>
    );
  }
  return (
    <div className="apercu apercu-affiche" style={{ ["--fort" as string]: c.fort, ["--doux" as string]: c.doux }}>
      <LogoProjet carte={carte} taille={88} className="apercu-logo" />
      {legende && <span className="apercu-legende">{!carte.site ? "Pas de site en ligne" : carte.siteMort ? "Site introuvable (404)" : carte.apercuEtat === "cadenas" ? "Site protégé par un cadenas" : "Photo du site à venir"}</span>}
    </div>
  );
}
