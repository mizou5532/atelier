import { useCallback, useEffect, useState } from "react";
import type { QuotaVue } from "../../shared/types";
import { api } from "../api";
import { LienInterne } from "../composants/Lien";
import { FENETRES_GOOGLE, lireSaisieQuota } from "../../shared/quotas";
import { BandeauResets } from "../composants/BandeauResets";
import { dateCourteMontreal, relatif } from "../../shared/temps";
import { useResets } from "../resets";

type Donnees = { quotas: QuotaVue[]; aAssocier: { courriel: string; type: "claude" | "google" }[]; courriels: { courriel: string; type: string; compteId: number }[] };

const ORIGINES: Record<string, string> = { barre: "barre d'état", ecran: "lu à l'écran", serveur: "serveur", main: "à la main" };

const NOMS: Record<string, string> = { session: "Session (5 h)", semaine: "Semaine", "Gemini · 5 h": "Session (5 h)", "Gemini · semaine": "Semaine" };
const FENETRES_GEMINI = FENETRES_GOOGLE.filter((f) => f.startsWith("Gemini"));

function texteFenetre(f: QuotaVue["fenetres"][number]): string {
  if (f.etat === "plein") return "0 % utilisés · réinitialisée";
  if (f.etat === "bloque") return `bloqué${f.reinit ? ` · revient ${f.reinit.jour} ${f.reinit.heure}` : ""}`;
  const utilise = f.reste === null ? "—" : `${100 - f.reste} % utilisés`;
  return `${utilise}${f.reinit ? ` · ${f.reinit.jour} ${f.reinit.heure} (${f.reinit.relatif})` : ""}${f.etat === "a_confirmer" ? " · à confirmer" : ""}`;
}

export function Quotas(_props: { id?: number }) {
  const [d, setD] = useState<Donnees | null>(null);
  const { resets, reclamer } = useResets();
  const charger = useCallback(async () => setD(await (await fetch("/api/quotas")).json()), []);
  useEffect(() => { charger(); }, [charger]);
  if (!d) return <main className="page"><p className="discret">Chargement…</p></main>;
  const agir = async (a: () => Promise<unknown>) => { await a(); await charger(); };
  const pourClaude = d.quotas.find((q) => q.etoile === "claude");
  const pourGemini = d.quotas.find((q) => q.etoile === "gemini");
  const etoiles = [pourClaude && `★ Pour Claude : ${pourClaude.nom}`, pourGemini && `★ Pour Gemini : ${pourGemini.nom}`].filter(Boolean).join(" · ");

  return (
    <main className="page page-fiche">
      <LienInterne vers="/" className="retour">‹ Accueil</LienInterne>
      <h1>Quotas IA</h1>
      {etoiles && <p className="bandeau libre">{etoiles}</p>}
      {resets && <BandeauResets annonces={resets.bandeau} reclamer={reclamer} />}

      {d.quotas.map((q) => (
        <section key={q.compteId} className={q.plusLibre ? "carte quota libre" : "carte quota"}>
          <div className="quota-entete">
            <h2 className="quota-nom">{q.nom}</h2>
            {q.courriel && <span className="discret">{q.courriel}</span>}
            {q.ouvrir && <a className="bouton-doux" href={q.ouvrir} data-compte={q.compteId} data-type={q.type} data-courriel={q.courriel ?? ""} target="_blank" rel="noopener">Ouvrir</a>}
          </div>
          {q.resetRecu && <p className="bandeau-cadeau">🎁 Reset gratuit reçu {relatif(q.resetRecu.le, new Date())} ({dateCourteMontreal(q.resetRecu.le)})</p>}
          {q.resetsDisponibles && q.resetsDisponibles.nombre > 0 && (
            <p className="bandeau-cadeau">🎁 {q.resetsDisponibles.nombre} reset{q.resetsDisponibles.nombre > 1 ? "s" : ""} gratuit{q.resetsDisponibles.nombre > 1 ? "s" : ""} à utiliser{q.resetsDisponibles.prochaineFin ? ` avant ${dateCourteMontreal(q.resetsDisponibles.prochaineFin)}` : ""}</p>
          )}
          {q.fenetres.length === 0 && <p className="discret">Pas encore de chiffres.</p>}
          {q.fenetres.map((f) => (
            <div key={f.fenetre} className="quota-ligne">
              <div className="quota-texte"><span>{NOMS[f.fenetre] ?? f.fenetre}</span><span>{texteFenetre(f)}</span></div>
              <div className="barre" role="progressbar" aria-label={`${q.nom}, ${f.fenetre}, % utilisés`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={f.reste === null ? undefined : 100 - f.reste}>
                {f.reste !== null && <div className="barre-remplie" style={{ width: `${100 - f.reste}%`, background: f.reste < 40 ? "#FB923C" : f.etat === "plein" || f.reste >= 70 ? "#10B981" : "#3B82F6" }} />}
              </div>
              <span className="discret">{ORIGINES[f.origine] ?? "automatique"} · {f.majRelatif}</span>
            </div>
          ))}
          {q.type !== "claude" && <SaisieMain compteId={q.compteId} enregistrer={(c) => agir(() => api.saisirQuota(c))} />}
        </section>
      ))}

      {d.aAssocier.length > 0 && (
        <section className="carte">
          <h2>Nouveau compte détecté</h2>
          <p className="discret">Dis-moi à quel compte correspond ce courriel (une seule fois).</p>
          {d.aAssocier.map(({ courriel, type }) => (
            <label key={`${type}:${courriel}`} className="reglage-ligne">Compte pour {courriel}
              <select aria-label={`Compte pour ${courriel}`} defaultValue="" onChange={(e) => e.target.value && agir(() => api.associerCourriel(courriel, Number(e.target.value), type))}>
                <option value="">Choisir…</option>
                {d.quotas.filter((q) => q.type === type).map((q) => <option key={q.compteId} value={q.compteId}>{q.nom}</option>)}
              </select>
            </label>
          ))}
        </section>
      )}
      {resets && (
        <section className="carte">
          <h2>Historique des resets</h2>
          {resets.historique.length === 0 ? <p className="discret">Aucun reset annoncé pour l'instant.</p> : (
            <ul className="historique-resets">
              {resets.historique.map((a) => (
                <li key={a.id}>{a.titre}{a.lien && <> · <a href={a.lien} target="_blank" rel="noopener noreferrer">voir l'annonce</a></>} <span className="discret">({a.sources.join(", ")})</span></li>
              ))}
            </ul>
          )}
          <p className="discret">Sources suivies :</p>
          <ul className="sources-resets">
            {resets.sources.map((s) => (
              <li key={s.nom}>{s.etat === "ok" ? `${s.nom} : à jour ${s.majRelatif ?? ""}`.trim() : s.etat === "injoignable" ? `${s.nom} : injoignable depuis ${s.depuis ?? "—"}` : `${s.nom} : pas encore lue`}</li>
            ))}
          </ul>
        </section>
      )}
      <p className="discret">Les chiffres arrivent tout seuls quand tu ouvres ta page Usage sur claude.ai ou « View Usage » dans Antigravity (avec l'extension), ou par la barre d'état de Claude Code. Une fois l'heure de retour passée, le quota s'affiche plein sans rien faire.</p>
    </main>
  );
}

function SaisieMain({ compteId, enregistrer }: { compteId: number; enregistrer: (c: { compteId: number; fenetre: string; reste: number | "bloque"; revientDansHeures: number }) => void }) {
  const [fenetre, setFenetre] = useState<string>(FENETRES_GEMINI[0]);
  const [utilise, setUtilise] = useState("");
  const [heures, setHeures] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <form className="reglage-ligne" onSubmit={(e) => {
      e.preventDefault();
      const lu = lireSaisieQuota(utilise, heures);
      if (!lu) { setErreur("Je n'ai pas compris. Exemples : « 40 » ou « bloqué », et « 3 h » ou « 2 jours »."); return; }
      setErreur(null);
      // On tape le % utilisé (comme dans Claude et Gemini); Atelier enregistre ce qui reste.
      enregistrer({ compteId, fenetre, revientDansHeures: lu.revientDansHeures, reste: lu.reste === "bloque" ? "bloque" : 100 - lu.reste });
    }}>
      <label>Fenêtre<select value={fenetre} onChange={(e) => setFenetre(e.target.value)}>{FENETRES_GEMINI.map((n) => <option key={n} value={n}>{NOMS[n]}</option>)}</select></label>
      <label>Utilisé (%)<input value={utilise} onChange={(e) => setUtilise(e.target.value)} required placeholder="40 ou bloqué" inputMode="numeric" /></label>
      <label>Revient dans (heures)<input value={heures} onChange={(e) => setHeures(e.target.value)} required placeholder="3 h ou 2 jours" /></label>
      <div className="choix"><button type="submit">Enregistrer</button></div>
      {erreur && <p className="carte-note" role="alert">{erreur}</p>}
    </form>
  );
}
