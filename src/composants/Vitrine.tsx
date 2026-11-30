import type { CarteVue } from "../../shared/types";
import { LienInterne } from "./Lien";
import { LogoProjet } from "./Logo";
import { Apercu } from "./Apercu";
import { Etat } from "./Etat";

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
  const texte = carte.description ?? (carte.prochaineEtape ? `Prochaine : ${carte.prochaineEtape}` : null);
  return (
    <article className="v-carte" data-carte>
      <LienInterne vers={`/projet/${carte.id}`} className="v-lien">
        <div className="v-photo"><Apercu carte={carte} /></div>
        <div className="v-tete">
          <LogoProjet carte={carte} taille={56} className="v-logo" />
          <h3 className="v-nom">{carte.nom}</h3>
        </div>
        {texte && <p className="v-texte">{texte}</p>}
      </LienInterne>
      <div className="v-pied">
        <Etat carte={carte} />
        <span className="discret">{carte.derniere.relatif}{carte.derniere.aLaMain ? " (à la main)" : ""}</span>
      </div>
      {carte.site && (
        <a className="v-ouvrir" href={carte.site} target="_blank" rel="noreferrer" aria-label={`Ouvrir le site de ${carte.nom}`} title="Ouvrir le site">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
        </a>
      )}
    </article>
  );
}
