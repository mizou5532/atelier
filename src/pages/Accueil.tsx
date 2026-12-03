import { useCallback, useEffect, useState } from "react";
import type { AccueilVue, CarteVue, DepotVue } from "../../shared/types";
import { api } from "../api";
import { CarteProjet, IconeProjet } from "../composants/CarteProjet";
import { BulleQuota } from "../composants/BulleQuota";
import { BandeauResets } from "../composants/BandeauResets";
import { useResets } from "../resets";
import { LienInterne } from "../composants/Lien";
import { heureMontreal, relatif } from "../../shared/temps";
import { filtrerProjets, salutation } from "../../shared/activite";
import { naviguer } from "../App";
import { Calendrier } from "../composants/Calendrier";
import { BasculeTheme } from "../composants/ChoixTheme";
import { usePreferences } from "../preferences";
import { Vitrine } from "../composants/Vitrine";
import { Etagere } from "../composants/Etagere";
import { ChoixAffichage } from "../composants/ChoixAffichage";
import { organiser } from "../organiser";

const dateDuJour = () => {
  const t = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Montreal", weekday: "long", day: "numeric", month: "long" }).format(new Date());
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function phrase(n: number, avecSalutation = true): string {
  const bonjour = avecSalutation ? salutation(new Date()) : "Bon retour";
  if (n === 0) return `${bonjour}. Rien n'avance pour l'instant.`;
  return `${bonjour}. ${n} projet${n > 1 ? "s avancent" : " avance"}.`;
}

export function Accueil() {
  const prefs = usePreferences();
  const { resets, reclamer } = useResets();
  const [vue, setVue] = useState<AccueilVue | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [nouvelleIdee, setNouvelleIdee] = useState(false);
  const [affichage, setAffichage] = useState(false);

  const charger = useCallback(async () => {
    try { setVue(await api.accueil()); setErreur(null); } catch { setErreur("Impossible de charger Atelier. Réessaie dans un instant."); }
  }, []);
  useEffect(() => { charger(); }, [charger]);
  const [recherche, setRecherche] = useState<string | null>(null);
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setRecherche(""); }
      if (e.key === "Escape") setRecherche(null);
    };
    addEventListener("keydown", touche);
    return () => removeEventListener("keydown", touche);
  }, []);

  const [echec, setEchec] = useState<string | null>(null);
  const agir = async (action: () => Promise<unknown>, message = "Ça n'a pas marché. Réessaie dans un instant.") => {
    try { await action(); setEchec(null); } catch { setEchec(message); }
    setOuvert(null);
    await charger();
  };

  if (!vue) return <main className="page page-accueil"><p className="discret">{erreur ?? "Chargement…"}</p></main>;
  const tous = [...vue.enCours, ...vue.endormis, ...vue.idees, ...vue.archives];
  const groupes = organiser(vue.enCours, prefs);

  return (
    <main className="page page-accueil">
      <header className="entete">
        <div>
          <p className="discret">{dateDuJour()}{vue.maj.derniereReussite ? ` · à jour ${relatif(vue.maj.derniereReussite, new Date())}` : ""}</p>
          <h1>{phrase(vue.enCours.length, prefs.salutation)}</h1>
        </div>
        <nav className="entete-actions" aria-label="Actions">
          <button className="bouton-doux" onClick={() => setRecherche("")} aria-label="Chercher (Ctrl+K)">Chercher <kbd>Ctrl K</kbd></button>
          <LienInterne vers="/semaine" className="bouton-doux">Ma semaine</LienInterne>
          <LienInterne vers="/quotas" className="bouton-doux">Quotas</LienInterne>
          <button className="bouton-doux" aria-expanded={affichage} onClick={() => setAffichage(!affichage)}>Affichage</button>
          <LienInterne vers="/reglages" className="bouton-doux">Réglages</LienInterne>
          <BasculeTheme />
          <button className="bouton-doux" onClick={() => agir(api.rafraichir, "La mise à jour n'a pas marché. Les dernières données connues restent affichées.")}>Rafraîchir</button>
          <button className="bouton-fort" onClick={() => setNouvelleIdee(true)}>+ Nouvelle idée</button>
        </nav>
      </header>

      {vue.maj.erreur && (
        <p className="bandeau" role="alert">
          {vue.maj.erreur === "cle_refusee" ? "Clé GitHub refusée : à renouveler"
            : vue.maj.erreur === "interne" ? "La mise à jour automatique a planté (problème dans Atelier, pas chez GitHub)"
            : `GitHub injoignable depuis ${vue.maj.erreurDepuis ? heureMontreal(vue.maj.erreurDepuis) : "un moment"}`}
          {" "}— les dernières données connues restent affichées.
        </p>
      )}

      {echec && <p className="bandeau" role="alert">{echec}</p>}

      {recherche !== null && <Recherche projets={tous} valeur={recherche} changer={setRecherche} />}

      {nouvelleIdee && <FormIdee fermer={() => setNouvelleIdee(false)} garder={(nom, notes) => agir(async () => { await api.creerProjet({ nom, statut: "idee", notes }); setNouvelleIdee(false); })} />}

      {prefs.sections.quotas && resets && <BandeauResets annonces={resets.bandeau} reclamer={reclamer} />}

      {prefs.sections.quotas && vue.quotas.length > 0 && <section className="bulles" aria-label="Quotas IA">{vue.quotas.map((q) => <BulleQuota key={q.compteId} quota={q} />)}</section>}

      {affichage && (
        <section className="panneau-affichage" aria-label="Affichage">
          <div className="panneau-affichage-tete">
            <h2>Affichage</h2>
            <LienInterne vers="/reglages" className="discret">Tous les réglages ›</LienInterne>
            <button className="bouton-doux" onClick={() => setAffichage(false)}>Fermer</button>
          </div>
          <ChoixAffichage />
        </section>
      )}

      {prefs.disposition === "etagere" ? <Etagere cartes={groupes.flatMap((g) => g.cartes)} />
        : vue.enCours.length === 0 ? <p className="discret">Aucun projet en cours.</p>
        : groupes.map((g) => (
          <div key={g.cle} className="groupe-projets">
            {g.titre && <h2 className="groupe-titre">{g.titre} <span>{g.cartes.length}</span></h2>}
            {prefs.disposition === "vitrine" ? <Vitrine cartes={g.cartes} />
              : (
                <section aria-label="En cours" className="grille">
                  {g.cartes.map((c) => <CarteProjet key={c.id} carte={c} />)}
                </section>
              )}
          </div>
        ))}

      {prefs.sections.calendrier && <Calendrier />}

      <div className="bas">
        {prefs.sections.endormis && <section>
          <h2>Endormis · toujours en cours?</h2>
          <div className="etiquettes">
            {vue.endormis.map((c) => (
              <Etiquette key={c.id} texte={`${c.nom} · ${c.statut === "en_pause" ? "en pause" : c.derniere.relatif.replace("il y a ", "")}`} ouvert={ouvert === `p${c.id}`} basculer={() => setOuvert(ouvert === `p${c.id}` ? null : `p${c.id}`)}>
                <Decision carte={c} autres={tous.filter((t) => t.id !== c.id && t.statut !== "idee")} agir={agir} />
              </Etiquette>
            ))}
            {vue.endormis.length === 0 && <span className="discret">Aucun. Bravo.</span>}
          </div>
        </section>}
        <section>
          <h2>Idées en attente</h2>
          <div className="etiquettes">
            {prefs.sections.idees && vue.idees.map((c) => <LienInterne key={c.id} vers={`/projet/${c.id}`} className="etiquette idee">{c.nom}</LienInterne>)}
            {prefs.sections.aClasser && vue.aClasser.map((d) => (
              <Etiquette key={d.githubId} accent texte={`Dépôt à classer : ${d.nom}`} ouvert={ouvert === `d${d.githubId}`} basculer={() => setOuvert(ouvert === `d${d.githubId}` ? null : `d${d.githubId}`)}>
                <Classement depot={d} projets={tous} agir={agir} />
              </Etiquette>
            ))}
          </div>
          {prefs.sections.archives && vue.archives.length > 0 && (
            <details className="archives"><summary>Archives ({vue.archives.length})</summary>
              <div className="etiquettes">{vue.archives.map((c) => <LienInterne key={c.id} vers={`/projet/${c.id}`} className="etiquette">{c.nom}</LienInterne>)}</div>
            </details>
          )}
        </section>
      </div>
    </main>
  );
}

function Etiquette({ texte, ouvert, basculer, children, accent }: { texte: string; ouvert: boolean; basculer: () => void; children: React.ReactNode; accent?: boolean }) {
  return (
    <div className="etiquette-bloc">
      <button className={accent ? "etiquette accent" : "etiquette"} aria-expanded={ouvert} onClick={basculer}>{texte}</button>
      {ouvert && <div className="panneau">{children}</div>}
    </div>
  );
}

function Decision({ carte, autres, agir }: { carte: CarteVue; autres: CarteVue[]; agir: (a: () => Promise<unknown>) => Promise<void> }) {
  const [remplace, setRemplace] = useState(false);
  const statut = (s: string, extra: object = {}) => () => agir(() => api.modifierProjet(carte.id, { statut: s, ...extra }));
  return (
    <div className="choix">
      {(carte.derniereEtape || carte.prochaineEtape) && (
        <div className="explication">
          {carte.derniereEtape && <p>Arrêté à : {carte.derniereEtape}</p>}
          {carte.prochaineEtape && <p>Il restait : {carte.prochaineEtape}</p>}
        </div>
      )}
      <button onClick={statut("en_pause")}>En pause</button>
      <button onClick={statut("abandonne")}>Abandonné</button>
      <button onClick={statut("termine")}>Terminé</button>
      <button onClick={() => setRemplace(true)}>Remplacé par…</button>
      <button onClick={statut("en_cours")}>Toujours en cours</button>
      {remplace && (
        <label>Remplacé par
          <select defaultValue="" onChange={(e) => e.target.value && statut("remplace", { remplacePar: Number(e.target.value) })()}>
            <option value="">Choisir…</option>
            {autres.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

function Classement({ depot, projets, agir }: { depot: DepotVue; projets: CarteVue[]; agir: (a: () => Promise<unknown>) => Promise<void> }) {
  const [rattacher, setRattacher] = useState(false);
  return (
    <div className="choix">
      <button onClick={() => agir(() => api.classer(depot.githubId, { action: "nouveau" }))}>Nouveau projet</button>
      <button onClick={() => setRattacher(true)}>Rattacher à…</button>
      <button onClick={() => agir(() => api.classer(depot.githubId, { action: "masquer" }))}>Masquer</button>
      {rattacher && (
        <label>Rattacher à
          <select defaultValue="" onChange={(e) => e.target.value && agir(() => api.classer(depot.githubId, { action: "rattacher", projetId: Number(e.target.value) }))}>
            <option value="">Choisir…</option>
            {projets.map((p) => <option key={p.id} value={p.id}>{p.nom}{p.statut === "idee" ? " (idée)" : ""}</option>)}
          </select>
        </label>
      )}
      <a href={depot.url} target="_blank" rel="noreferrer">Voir sur GitHub</a>
    </div>
  );
}

function FormIdee({ fermer, garder }: { fermer: () => void; garder: (nom: string, notes: string) => void }) {
  const [nom, setNom] = useState("");
  const [notes, setNotes] = useState("");
  return (
    <form className="formulaire" onSubmit={(e) => { e.preventDefault(); if (nom.trim()) garder(nom.trim(), notes); }}>
      <h2>Nouvelle idée</h2>
      <label>Titre<input autoFocus value={nom} onChange={(e) => setNom(e.target.value)} required maxLength={120} /></label>
      <label>Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} /></label>
      <div className="choix">
        <button type="submit" className="bouton-fort">Garder l'idée</button>
        <button type="button" onClick={fermer}>Annuler</button>
      </div>
    </form>
  );
}

function Recherche({ projets, valeur, changer }: { projets: CarteVue[]; valeur: string; changer: (v: string | null) => void }) {
  const trouves = filtrerProjets(projets, valeur).slice(0, 8);
  return (
    <div className="recherche-fond" onClick={() => changer(null)}>
      <div className="recherche" role="dialog" aria-label="Recherche rapide" onClick={(e) => e.stopPropagation()}>
        <input autoFocus aria-label="Chercher un projet" placeholder="Chercher un projet…" value={valeur} onChange={(e) => changer(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && trouves[0]) { changer(null); naviguer(`/projet/${trouves[0].id}`); } }} />
        <ul>
          {trouves.map((p) => (
            <li key={p.id}><button onClick={() => { changer(null); naviguer(`/projet/${p.id}`); }}><IconeProjet logo={p.logo} icone={p.icone} /> {p.nom}</button></li>
          ))}
          {trouves.length === 0 && <li className="discret">Aucun projet trouvé.</li>}
        </ul>
      </div>
    </div>
  );
}
