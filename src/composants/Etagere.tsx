import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { CarteVue } from "../../shared/types";
import { LienInterne } from "./Lien";
import { LogoProjet } from "./Logo";
import { Apercu } from "./Apercu";
import { Etat } from "./Etat";
import { couleur } from "./couleurs";

const CLE = "atelier-etagere";

function lireChoix(): number | null {
  try { const v = Number(sessionStorage.getItem(CLE)); return Number.isFinite(v) && v > 0 ? v : null; } catch { return null; }
}

/** Disposition « Étagère » : un grand écran montre un projet à la fois; l'étagère du bas sert à changer. */
export function Etagere({ cartes }: { cartes: CarteVue[] }) {
  const [choisi, setChoisi] = useState<number | null>(lireChoix);
  const etagere = useRef<HTMLDivElement>(null);
  const carte = cartes.find((c) => c.id === choisi) ?? cartes[0];

  useEffect(() => { try { if (carte) sessionStorage.setItem(CLE, String(carte.id)); } catch { /* pas grave */ } }, [carte]);

  if (!carte) return <p className="discret">Aucun projet en cours.</p>;

  const choisir = (id: number, focus = false) => {
    setChoisi(id);
    if (focus) etagere.current?.querySelector<HTMLButtonElement>(`[data-id="${id}"]`)?.focus();
  };
  const clavier = (e: KeyboardEvent) => {
    const i = cartes.findIndex((c) => c.id === carte.id);
    const vers = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? cartes.length - 1 : null;
    if (vers === null) return;
    e.preventDefault();
    choisir(cartes[(vers + cartes.length) % cartes.length].id, true);
  };
  const github = carte.liensRapides.find((l) => l.nom.toLowerCase() === "github");
  const etape = carte.prochaineEtape ? { titre: "Prochaine étape", texte: carte.prochaineEtape }
    : carte.derniereEtape ? { titre: "Dernière étape", texte: carte.derniereEtape } : null;

  return (
    <section aria-label="En cours" className="etagere">
      <div className="e-scene" style={{ ["--lueur" as string]: couleur(carte.couleur).fort }} role="tabpanel" id="etagere-scene" aria-label={carte.nom}>
        <div className="e-ordi">
          <div className="e-ecran" key={carte.id}><Apercu carte={carte} differe={false} /></div>
          <div className="e-socle" />
        </div>
        <div className="e-infos" key={`i${carte.id}`}>
          <LogoProjet carte={carte} taille={64} />
          <h2 className="e-nom">{carte.nom}</h2>
          {carte.description && <p className="e-description">{carte.description}</p>}
          <div className="e-ligne">
            <Etat carte={carte} />
            <span>{carte.derniere.relatif}{carte.derniere.aLaMain ? " (à la main)" : ""}</span>
            {carte.voyant && (
              <a className="e-voyant" href={carte.voyant.url} target="_blank" rel="noreferrer">
                <i className={`e-point ${carte.voyant.etat}`} aria-hidden="true" />
                {carte.voyant.etat === "succes" ? "En ligne" : carte.voyant.etat === "echec" ? "Mise en ligne échouée" : "Mise en ligne en cours"} · {carte.voyant.relatif}
              </a>
            )}
          </div>
          {(carte.jalonsResume || (carte.avancement !== null && carte.avancement < 100)) && (
            <div className="e-avancement">
              {carte.avancement !== null && carte.avancement < 100 && (
                <span className="e-barre" role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={100} aria-valuenow={carte.avancement}>
                  <i style={{ width: `${carte.avancement}%`, background: couleur(carte.couleur).fort }} />
                </span>
              )}
              {carte.jalonsResume && <span>{carte.jalonsResume}</span>}
            </div>
          )}
          {etape && <div className="e-etape"><small>{etape.titre}</small><p>{etape.texte}</p></div>}
          <div className="e-boutons">
            {carte.site && !carte.siteMort && <a className="e-bouton fort" href={carte.site} target="_blank" rel="noreferrer">Ouvrir l'appli</a>}
            <LienInterne vers={`/projet/${carte.id}`} className="e-bouton">Fiche du projet</LienInterne>
            {github && <a className="e-bouton" href={github.url} target="_blank" rel="noreferrer">GitHub</a>}
          </div>
        </div>
      </div>
      <div className="e-etagere" role="tablist" aria-label="Choisir un projet" ref={etagere} onKeyDown={clavier}>
        {cartes.map((c) => (
          <button key={c.id} data-id={c.id} role="tab" aria-selected={c.id === carte.id} aria-controls="etagere-scene" tabIndex={c.id === carte.id ? 0 : -1}
            className={c.id === carte.id ? "e-vignette choisie" : "e-vignette"} onClick={() => choisir(c.id)}>
            <span className="e-mini"><Apercu carte={c} legende={false} differe={false} /></span>
            <span className="e-titre"><LogoProjet carte={c} taille={20} /> <span>{c.nom}</span></span>
          </button>
        ))}
      </div>
    </section>
  );
}
