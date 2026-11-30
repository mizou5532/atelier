import type { CarteVue } from "../../shared/types";
import { LienInterne } from "./Lien";
import { LogoProjet } from "./Logo";
import { Apercu } from "./Apercu";
import { Etat } from "./Etat";
import { usePreferences } from "../preferences";

const LOGO = { petit: 40, moyen: 56, grand: 72 } as const;

/** Disposition « Vitrine » : chaque projet montre la photo de son appli, son logo posé dessus et où il en est. */
export function Vitrine({ cartes }: { cartes: CarteVue[] }) {
  if (cartes.length === 0) return <p className="discret">Aucun projet en cours.</p>;
  return (
    <section aria-label="En cours" className="vitrine">
      {cartes.map((c) => <CarteVitrine key={c.id} carte={c} />)}
    </section>
  );
}

function CarteVitrine({ carte }: { carte: CarteVue }) {
  const p = usePreferences();
  const voir = p.vitrine;
  const logo = p.taille === "mini" ? Math.min(LOGO[p.tailleLogo], 40) : LOGO[p.tailleLogo];
  const texte = !voir.description || p.taille === "mini" ? null : carte.description ?? (carte.prochaineEtape ? `Prochaine : ${carte.prochaineEtape}` : null);
  const site = carte.site && !carte.siteMort ? carte.site : null;
  return (
    <article className="v-carte" data-carte>
      <LienInterne vers={`/projet/${carte.id}`} className="v-lien">
        <div className="v-photo"><Apercu carte={carte} /></div>
        <div className="v-tete">
          <LogoProjet carte={carte} taille={logo} className="v-logo" style={{ marginTop: -Math.round(logo / 2) }} />
          <h3 className="v-nom">{carte.nom}</h3>
        </div>
        {texte && <p className="v-texte">{texte}</p>}
      </LienInterne>
      {(voir.etat || voir.quand) && (
        <div className="v-pied">
          {voir.etat && <Etat carte={carte} />}
          {voir.quand && <span className="discret">{carte.derniere.relatif}{carte.derniere.aLaMain ? " (à la main)" : ""}</span>}
        </div>
      )}
      {site && voir.boutonSite && (
        <a className="v-ouvrir" href={site} target="_blank" rel="noreferrer" aria-label={`Ouvrir le site de ${carte.nom}`} title="Ouvrir le site">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
        </a>
      )}
    </article>
  );
}
