import type { AnnonceVue } from "../../shared/types";

const SYMBOLE: Record<AnnonceVue["type"], string> = { a_reclamer: "🎁", fait: "✅", prevu: "🕒", prevision: "" };

/** Les resets annoncés : à réclamer, faits, prévus, et les prévisions (toujours marquées comme estimations). */
export function BandeauResets({ annonces, reclamer }: { annonces: AnnonceVue[]; reclamer: (id: string, compteId: number, reclame: boolean) => void }) {
  if (annonces.length === 0) return null;
  return (
    <section className="resets" aria-label="Resets annoncés">
      {annonces.map((a) => (
        <article key={a.id} className={`reset reset-${a.type}`}>
          <p className="reset-titre">{a.type === "prevision" ? a.titre : `${SYMBOLE[a.type]} ${a.titre}`}</p>
          {a.type === "a_reclamer" && a.comptes.length > 0 && (
            <div className="reset-comptes">
              {a.comptes.map((c) => (
                <span key={c.compteId} className="reset-compte">
                  {c.ouvrir && <a className="reset-ouvrir" href={c.ouvrir} data-compte={c.compteId} data-type={a.produit === "claude" ? "claude" : "google"} data-courriel={c.courriel ?? ""} target="_blank" rel="noopener">Ouvrir {c.nom}</a>}
                  <label className="reset-case"><input type="checkbox" checked={c.reclame} onChange={(e) => reclamer(a.id, c.compteId, e.target.checked)} /> Réclamé · {c.nom}</label>
                </span>
              ))}
            </div>
          )}
          {a.type === "fait" && a.comptes.length > 0 && (
            <p className="reset-detail">{a.comptes.map((c) => (c.arrive ? `arrivé sur ${c.nom} ✓` : `${c.nom} : pas encore vu`)).join(" · ")}</p>
          )}
          <p className="reset-detail">
            source : {a.sources.join(", ")}{a.uneSeuleSource && a.type !== "prevision" ? " · une seule source" : ""}
            {a.lien && <> · <a href={a.lien} target="_blank" rel="noopener noreferrer">voir l'annonce</a></>}
          </p>
          {a.texte && a.type !== "prevision" && (
            <details className="reset-details"><summary>Détails</summary><p>« {a.texte} »</p>{a.produit === "claude" && a.type === "a_reclamer" && <p>Dans claude.ai : Paramètres → Utilisation.</p>}</details>
          )}
        </article>
      ))}
    </section>
  );
}
