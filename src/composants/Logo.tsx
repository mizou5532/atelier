import { useEffect, useState, type CSSProperties } from "react";
import type { CarteVue } from "../../shared/types";
import { couleur } from "./couleurs";

/**
 * Forme d'un logo, devinée en regardant ses bords :
 * - « plein » : l'image remplit son carré (coins opaques) → on la rogne en carré arrondi;
 * - « icone » : l'image a déjà sa propre forme (coins transparents, bords pleins) → on la montre entière;
 * - « libre » : un dessin sur fond transparent → on le pose, avec une marge, sur une tuile douce.
 * Ainsi tous les logos ont la même taille, aucun n'est coupé et aucun ne flotte sur du noir.
 */
export type Forme = "plein" | "icone" | "libre";

const formes = new Map<string, Forme>();
const enCours = new Map<string, Promise<Forme>>();

export function formeDe(pixels: Uint8ClampedArray, cote: number): Forme {
  const alpha = (x: number, y: number) => pixels[(y * cote + x) * 4 + 3];
  const m = 1, f = cote - 2, mi = Math.floor(cote / 2);
  const coins = [alpha(m, m), alpha(f, m), alpha(m, f), alpha(f, f)].filter((a) => a > 200).length;
  const milieux = [alpha(mi, m), alpha(m, mi), alpha(f, mi), alpha(mi, f)].filter((a) => a > 200).length;
  if (coins >= 3) return "plein";
  if (milieux >= 3) return "icone";
  return "libre";
}

function analyser(src: string): Promise<Forme> {
  const connue = formes.get(src);
  if (connue) return Promise.resolve(connue);
  const attente = enCours.get(src);
  if (attente) return attente;
  const promesse = new Promise<Forme>((resoudre) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cote = 48;
        const toile = document.createElement("canvas");
        toile.width = cote; toile.height = cote;
        const ctx = toile.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resoudre("libre");
        ctx.drawImage(img, 0, 0, cote, cote);
        resoudre(formeDe(ctx.getImageData(0, 0, cote, cote).data, cote));
      } catch {
        resoudre("libre");
      }
    };
    img.onerror = () => resoudre("libre");
    img.src = src;
  }).then((forme) => { formes.set(src, forme); enCours.delete(src); return forme; });
  enCours.set(src, promesse);
  return promesse;
}

type Proprietes = {
  carte: Pick<CarteVue, "couleur" | "initiales"> & { icone?: string | null; logo?: string | null; nom?: string };
  taille?: number;
  className?: string;
  style?: CSSProperties;
};

/** Le logo d'un projet, toujours dans un carré arrondi de la même taille. Sans logo : l'émoji, sinon les initiales. */
export function LogoProjet({ carte, taille = 44, className = "", style }: Proprietes) {
  const c = couleur(carte.couleur);
  const [forme, setForme] = useState<Forme | null>(carte.logo ? formes.get(carte.logo) ?? null : null);
  const [rate, setRate] = useState(false);
  useEffect(() => {
    setRate(false);
    if (!carte.logo) return;
    let actif = true;
    analyser(carte.logo).then((f) => { if (actif) setForme(f); });
    return () => { actif = false; };
  }, [carte.logo]);

  const boite: CSSProperties = { width: taille, height: taille, ...style };
  if (carte.logo && !rate) {
    return (
      <span className={`logo pastille-logo logo-${forme ?? "attente"} ${className}`} aria-hidden="true"
        style={{ ...boite, ["--tuile" as string]: c.doux }}>
        <img src={carte.logo} alt="" width={taille} height={taille} loading="lazy" decoding="async" onError={() => setRate(true)} />
      </span>
    );
  }
  return (
    <span className={`logo logo-lettres ${className}`} aria-hidden="true"
      style={{ ...boite, background: c.doux, color: c.texte, fontSize: carte.icone ? taille * 0.5 : Math.max(11, taille * 0.36) }}>
      {carte.icone || carte.initiales}
    </span>
  );
}
