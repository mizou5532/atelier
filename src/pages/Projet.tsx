import { useCallback, useEffect, useRef, useState } from "react";
import type { DetailVue, Statut } from "../../shared/types";
import { api } from "../api";
import { Barre, Pastille } from "../composants/CarteProjet";
import { couleur } from "../composants/couleurs";
import { LienInterne } from "../composants/Lien";
import { naviguer } from "../App";
import { Apercu } from "../composants/Apercu";

const ORIGINE_LOGO: Record<string, string> = {
  projet: "trouvé dans le projet", site: "trouvé sur le site", ia: "dessiné par l'IA", retire: "retiré : l'émoji est utilisé",
};

const NOMS_STATUTS: Record<Statut, string> = {
  idee: "Idée", en_cours: "En cours", en_pause: "En pause", termine: "Terminé", abandonne: "Abandonné", remplace: "Remplacé",
};

export function phraseReprise(d: Pick<DetailVue, "nom" | "depots">): string {
  const principal = d.depots.find((x) => x.principal) ?? d.depots[0];
  const depot = principal ? ` (dépôt ${new URL(principal.url).pathname.slice(1)})` : "";
  return `Reprends le projet ${d.nom}${depot}. Lis d'abord ETAT.md (section « En cours »), puis PASSATION.md s'il existe, et continue là où le travail s'est arrêté.`;
}

export function Projet({ id }: { id?: number }) {
  const [d, setD] = useState<DetailVue | null>(null);
  const [copie, setCopie] = useState(false);
  const [ajoutLien, setAjoutLien] = useState(false);
  const charger = useCallback(async () => setD(await api.projet(id!)), [id]);
  useEffect(() => { charger(); }, [charger]);
  if (!d) return <main className="page"><p className="discret">Chargement…</p></main>;
  const c = couleur(d.couleur);
  const agir = async (a: () => Promise<unknown>) => { await a(); await charger(); };

  return (
    <main className="page page-fiche">
      <LienInterne vers="/" className="retour">‹ Accueil</LienInterne>
      <header className="fiche-tete">
        <Pastille carte={d} taille={56} />
        <div>
          <h1>{d.nom}</h1>
          <p className="discret">{NOMS_STATUTS[d.statut]} · dernière activité {d.derniere.relatif}{d.derniere.aLaMain ? " (à la main)" : ""}</p>
        </div>
      </header>

      <ImageDuProjet d={d} recharger={charger} />

      {d.ficheAVerifier && <p className="bandeau">Fiche à vérifier : le fichier ETAT.md de ce projet est illisible ou incomplet. Les dernières bonnes valeurs restent affichées.</p>}

      <div className="fiche-grille">
        <section className="carte">
          <h2>Avancement</h2>
          <Barre valeur={d.avancement} nom={d.couleur} />
          {d.proposition.avancement !== undefined && (
            <div className="proposition" style={{ background: c.doux, color: c.texte }}>
              <span>L'IA propose maintenant {d.proposition.avancement} %</span>
              <div className="choix">
                <button onClick={() => agir(() => api.proposition(d.id, "avancement", "accepter"))}>Accepter</button>
                <button onClick={() => agir(() => api.proposition(d.id, "avancement", "ignorer"))}>Ignorer</button>
              </div>
            </div>
          )}
          {d.proposition.statut && (
            <div className="proposition" style={{ background: c.doux, color: c.texte }}>
              <span>L'IA propose : {NOMS_STATUTS[d.proposition.statut]}</span>
              <div className="choix">
                <button onClick={() => agir(() => api.proposition(d.id, "statut", "accepter"))}>Accepter le statut</button>
                <button onClick={() => agir(() => api.proposition(d.id, "statut", "ignorer"))}>Ignorer le statut</button>
              </div>
            </div>
          )}
          <div className="reglage-ligne">
            <label>Avancement (%)
              <input type="number" min={0} max={100} defaultValue={d.avancement ?? ""} key={`a${d.avancement}`}
                onBlur={(e) => { const v = e.target.value === "" ? null : Math.max(0, Math.min(100, Math.round(Number(e.target.value)))); if (v !== d.avancement) agir(() => api.modifierProjet(d.id, { avancement: v })); }} />
            </label>
            <label>Icône
              <input defaultValue={d.icone ?? ""} key={`i${d.icone}`} maxLength={8} style={{ width: 80 }}
                onBlur={(e) => e.target.value !== (d.icone ?? "") && agir(() => api.modifierProjet(d.id, { icone: e.target.value }))} />
            </label>
            <div className="logo-reglage">
              <span className="etiquette-titre">Logo</span>
              <span className="discret">{d.logoSource ? ORIGINE_LOGO[d.logoSource] : "l'agent le cherche au prochain passage"}</span>
              <div className="choix">
                {d.logo && <button onClick={() => agir(() => api.retirerLogo(d.id))}>Retirer le logo</button>}
                <button onClick={() => agir(async () => { await api.chercherLogo(d.id); await api.rafraichir(); })}>Chercher un logo</button>
              </div>
            </div>
            <label>Statut
              <select value={d.statutChoisi ?? d.statut} onChange={(e) => agir(() => api.modifierProjet(d.id, { statut: e.target.value }))}>
                {Object.entries(NOMS_STATUTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
        </section>

        <section className="carte">
          <h2>Étapes</h2>
          <p className="etiquette-titre">Dernière étape</p><p>{d.derniereEtape ?? "À compléter"}</p>
          <p className="etiquette-titre">Prochaine étape</p><p className="fort">{d.prochaineEtape ?? "À compléter"}</p>
        </section>
      </div>

      <Jalons d={d} agir={agir} />

      <section className="carte encours" style={{ borderColor: c.doux }}>
        <h2 style={{ color: c.texte }}>En cours de travail</h2>
        {d.enCours ? <pre className="encours-texte">{d.enCours}</pre> : <p className="discret">Rien en cours : la dernière étape est terminée.</p>}
        <button className="bouton-fort" onClick={async () => { await navigator.clipboard.writeText(phraseReprise(d)); setCopie(true); setTimeout(() => setCopie(false), 4000); }}>
          Reprendre (copier la phrase pour ton IA)
        </button>
        {copie && <p className="discret" role="status">Phrase copiée : colle-la dans Claude ou Antigravity.</p>}
      </section>

      <div className="fiche-grille">
        <section className="carte">
          <h2>Liens</h2>
          <div className="choix">
            {d.liens.map((l) => (
              <span key={l.id} className="lien-bloc">
                <a href={l.url} target="_blank" rel="noreferrer">{l.nom}</a>
                {<button aria-label={`Retirer ${l.nom}`} className="mini" onClick={() => agir(() => api.retirerLien(d.id, l.id))}>×</button>}
              </span>
            ))}
            <button onClick={() => setAjoutLien(true)}>+ Lien</button>
          </div>
          {ajoutLien && (
            <form className="reglage-ligne" onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              agir(async () => { await api.ajouterLien(d.id, String(f.get("nom")), String(f.get("url"))); setAjoutLien(false); });
            }}>
              <label>Nom du lien<input name="nom" required maxLength={60} /></label>
              <label>Adresse<input name="url" type="url" required placeholder="https://" /></label>
              <div className="choix"><button type="submit">Ajouter</button></div>
            </form>
          )}
        </section>

        <section className="carte">
          <h2>Dépôts rattachés</h2>
          {d.depots.length === 0 && <p className="discret">Aucun dépôt : projet suivi à la main.</p>}
          {d.depots.map((x) => (
            <div key={x.githubId} className="depot-ligne">
              <a href={x.url} target="_blank" rel="noreferrer">{x.nom}</a>
              <span className="discret">{x.principal ? "★ principal" : ""}{x.disparu ? " · disparu de GitHub" : ""}{x.prive ? "" : " · public"}</span>
              <div className="choix">
                {!x.principal && <button onClick={() => agir(() => api.modifierProjet(d.id, { depotPrincipal: x.githubId }))}>Principal</button>}
                <button aria-label={`Détacher ${x.nom}`} onClick={() => agir(() => api.detacher(x.githubId))}>Détacher</button>
              </div>
            </div>
          ))}
        </section>
      </div>

      <section className="carte">
        <h2>Notes</h2>
        <textarea defaultValue={d.notes} key={d.notes} rows={4} aria-label="Notes" onBlur={(e) => e.target.value !== d.notes && agir(() => api.modifierProjet(d.id, { notes: e.target.value }))} />
        {d.commits.length > 0 && (<>
          <h2>Derniers changements</h2>
          <ul className="commits">{d.commits.map((m, i) => <li key={i}><span className="discret">{new Date(m.date).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "America/Montreal" })}</span> {m.message}</li>)}</ul>
        </>)}
      </section>

      <div className="choix">
        <button onClick={() => agir(async () => { await api.modifierProjet(d.id, { masque: true }); naviguer("/"); })}>Masquer ce projet</button>
        {d.depots.length === 0 && <button onClick={() => { if (confirm(`Supprimer « ${d.nom} » d'Atelier? (Rien n'est touché sur GitHub.)`)) agir(async () => { await api.supprimerProjet(d.id); naviguer("/"); }); }}>Supprimer</button>}
      </div>
    </main>
  );
}

function Jalons({ d: brut, agir }: { d: DetailVue; agir: (a: () => Promise<unknown>) => Promise<void> }) {
  const d = { ...brut, jalons: brut.jalons ?? [], jalonsEtat: brut.jalonsEtat ?? "aucun" };
  const [nouveau, setNouveau] = useState("");
  const [fete, setFete] = useState(false);
  const cocher = (id: number, fait: boolean) => agir(async () => {
    await api.modifierJalon(id, { fait });
    if (fait) { setFete(true); setTimeout(() => setFete(false), 3000); }
  });
  const ajout = (
    <form className="reglage-ligne" onSubmit={(e) => { e.preventDefault(); if (nouveau.trim()) agir(async () => { await api.ajouterJalon(d.id, nouveau.trim()); setNouveau(""); }); }}>
      <label>Nouveau jalon<input value={nouveau} onChange={(e) => setNouveau(e.target.value)} maxLength={120} /></label>
      <div className="choix"><button type="submit">Ajouter le jalon</button></div>
    </form>
  );
  return (
    <section className="carte">
      <h2>Jalons {d.jalonsResume ? `· ${d.jalonsResume}` : ""}</h2>
      {d.jalonsEtat === "aucun" && d.jalons.length === 0 && <p className="discret">L'agent proposera des jalons à la prochaine activité du projet. Tu peux aussi en ajouter toi-même.</p>}
      {d.jalonsEtat === "propose" && <p className="discret">L'agent propose ces étapes jusqu'à une version complète. Corrige-les au besoin, puis valide.</p>}
      <ul className="jalons">
        {d.jalons.map((j) => (
          <li key={j.id}>
            <label className="jalon">
              <input type="checkbox" checked={j.fait} aria-label={j.titre} onChange={(e) => cocher(j.id, e.target.checked)} />
              <span className={j.fait ? "jalon-fait" : ""}>{j.titre}</span>
            </label>
            {j.cochePar === "ia" && <span className="discret">coché par l'IA</span>}
            <button className="mini" aria-label={`Retirer ${j.titre}`} onClick={() => agir(() => api.retirerJalon(j.id))}>×</button>
          </li>
        ))}
      </ul>
      {fete && <p className="fete" role="status">🎉 Jalon terminé!</p>}
      {d.jalonsEtat === "propose" && <div className="choix"><button className="bouton-fort" onClick={() => agir(() => api.validerJalons(d.id))}>Valider ces jalons</button></div>}
      {ajout}
      {d.jalons.length > 0 && <div className="choix"><button onClick={() => { if (confirm("Effacer ces jalons et en demander de nouveaux à l'agent?")) agir(() => api.regenererJalons(d.id)); }}>Refaire la proposition</button></div>}
    </section>
  );
}

const ETATS_PHOTO: Record<"ok" | "cadenas" | "echec", string> = {
  ok: "Photo reprise.",
  cadenas: "Le site est fermé par un cadenas (connexion demandée) : Atelier ne peut pas le photographier sans le jeton du photographe.",
  echec: "Le site n'a pas répondu à temps. Réessaie dans un moment.",
};

const SOURCES: Record<"main" | "site" | "depot" | "ia", string> = {
  main: "Ton image",
  site: "Photo du site, prise par Atelier",
  depot: "Capture trouvée dans le dépôt",
  ia: "Illustration dessinée par l'IA (pas une vraie capture)",
};

const COTE_MAX = 1600;
const POIDS_MAX = 1_300_000;

/** Réduit une image (fichier ou capture collée) à 1600 px au plus et la convertit en JPEG léger. */
export async function preparerImage(fichier: Blob): Promise<string> {
  const bitmap = await createImageBitmap(fichier);
  const echelle = Math.min(1, COTE_MAX / Math.max(bitmap.width, bitmap.height));
  const toile = document.createElement("canvas");
  toile.width = Math.max(1, Math.round(bitmap.width * echelle));
  toile.height = Math.max(1, Math.round(bitmap.height * echelle));
  const ctx = toile.getContext("2d")!;
  ctx.fillStyle = "#FFFFFF"; // un PNG transparent garde un fond blanc
  ctx.fillRect(0, 0, toile.width, toile.height);
  ctx.drawImage(bitmap, 0, 0, toile.width, toile.height);
  for (const qualite of [0.86, 0.72, 0.58, 0.45]) {
    const url = toile.toDataURL("image/jpeg", qualite);
    if (url.length * 0.75 <= POIDS_MAX) return url;
  }
  throw new Error("trop lourde");
}

/** L'image du projet : la tienne, la photo du site, une capture du dépôt ou une illustration. Tu peux envoyer la tienne. */
function ImageDuProjet({ d, recharger }: { d: DetailVue; recharger: () => Promise<void> }) {
  const [attente, setAttente] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  const envoyer = useCallback(async (fichier: Blob) => {
    if (!fichier.type.startsWith("image/")) { setMessage("Ce fichier n'est pas une image."); return; }
    setAttente("Envoi de l'image…"); setMessage(null);
    try {
      await api.envoyerImage(d.id, await preparerImage(fichier));
      setMessage("Image enregistrée. Elle remplace les autres partout dans Atelier.");
      await recharger();
    } catch { setMessage("L'image n'a pas pu être enregistrée. Essaie une autre image (JPEG, PNG ou WebP)."); }
    setAttente(null);
  }, [d.id, recharger]);

  // Coller une capture (Ctrl+V / Cmd+V) n'importe où sur la fiche.
  useEffect(() => {
    const coller = (e: ClipboardEvent) => {
      const image = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"))?.getAsFile();
      if (image) { e.preventDefault(); envoyer(image); }
    };
    addEventListener("paste", coller);
    return () => removeEventListener("paste", coller);
  }, [envoyer]);

  const reprendre = async () => {
    setAttente("Photo en cours…"); setMessage(null);
    try { const r = await api.reprendrePhoto(d.id); setMessage(ETATS_PHOTO[r.etat]); await recharger(); }
    catch { setMessage("La photo n'a pas pu être prise. Réessaie dans un moment."); }
    setAttente(null);
  };
  const retirer = async () => {
    setAttente("Retrait…"); setMessage(null);
    try { await api.retirerImage(d.id); setMessage("Ton image est retirée."); await recharger(); } catch { setMessage("Ça n'a pas marché. Réessaie."); }
    setAttente(null);
  };

  const origine = d.apercuSource ? SOURCES[d.apercuSource] : "Pas encore d'image";
  const detail = d.apercuSource === "site" && d.apercuQuand ? ` (${d.apercuQuand})`
    : d.apercuSource === "depot" && d.imageDepotChemin ? ` : ${d.imageDepotChemin}` : "";
  const etatSite = !d.site ? null
    : d.siteMort ? "Le site répond « page introuvable » (404) : l'adresse inscrite sur GitHub est sans doute périmée."
    : d.apercuEtat === "cadenas" ? ETATS_PHOTO.cadenas
    : d.apercuEtat === "echec" ? "Le dernier essai de photo du site a échoué."
    : null;

  return (
    <section className="carte photo-site" aria-label="Image du projet">
      <div className="photo-site-image"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) envoyer(f); }}>
        {d.site && !d.siteMort ? <a href={d.site} target="_blank" rel="noreferrer" aria-label={`Ouvrir le site de ${d.nom}`}><Apercu carte={d} /></a> : <Apercu carte={d} />}
      </div>
      <div className="photo-site-texte">
        <h2>Image du projet</h2>
        <p><strong>{origine}</strong>{detail}</p>
        {d.site && <a className="photo-site-adresse" href={d.site} target="_blank" rel="noreferrer">{d.site.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a>}
        {etatSite && <p className="discret">{etatSite}</p>}
        <p className="discret">Envoie ta propre capture : choisis un fichier, glisse-le sur l'image, ou colle-le ici (Ctrl+V). Elle passe avant toutes les autres.</p>
        {message && <p role="status" className="fort">{message}</p>}
        <div className="choix">
          <input ref={champ} type="file" accept="image/*" hidden aria-label="Choisir une image" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) envoyer(f); }} />
          <button onClick={() => champ.current?.click()} disabled={Boolean(attente)}>{d.apercuSource === "main" ? "Changer mon image" : "Choisir une image"}</button>
          {d.apercuSource === "main" && <button onClick={retirer} disabled={Boolean(attente)}>Retirer mon image</button>}
          {d.site && !d.siteMort && d.apercuSource !== "main" && <button onClick={reprendre} disabled={Boolean(attente)}>Reprendre la photo du site</button>}
        </div>
        {attente && <p className="discret" role="status">{attente}</p>}
      </div>
    </section>
  );
}
