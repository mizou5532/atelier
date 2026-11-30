import type { DepotBrut, Env } from "./bd";
import { lireFiche } from "../shared/fiche";
import type { Fiche } from "../shared/types";
import { activiteAnnuelle, arbre, commitsDepuis, derniereExecution, derniersCommits, listerCommits, ErreurGithub, lireEtatMd, lireFichier, lireTexte, listerDepots, type DepotGithub } from "./github";
import { decouvrir, nomLisible } from "./decouverte";
import { rafraichirApercus } from "./apercu";
import { rafraichirIllustrations } from "./illustration";
import { creerProjet } from "./routes/projets";
import { cocherJalons, proposerJalons, resumerDepot } from "./agent";
import { joursDepuisStats } from "../shared/activite";
import { detecterIA } from "../shared/historique";
import { construireAccueil } from "./vue";

export async function synchroniser(env: Env, maintenant: Date, f: typeof fetch = fetch): Promise<{ nouveaux: number; erreur?: "injoignable" | "cle_refusee" | "interne" }> {
  const db = env.DB;
  const quand = maintenant.toISOString();
  let liste: DepotGithub[];
  try {
    liste = await listerDepots(env.GITHUB_CLE, f);
  } catch (e) {
    const type = e instanceof ErreurGithub ? e.type : "injoignable";
    await noterErreur(db, type, quand);
    return { nouveaux: 0, erreur: type };
  }

  try {
    const r = await appliquer(db, env.GITHUB_CLE, liste, quand, f);
    if (r.erreur) return r;
    const etape = async (nom: string, action: () => Promise<void>) => {
      try { await action(); } catch (e) { console.error(`Synchronisation : étape « ${nom} » en échec`, e); }
    };
    await etape("découverte", async () => { await decouvrir(env, f); await completerLiens(db); });
    await etape("voyants", () => lireVoyants(db, env.GITHUB_CLE, f));
    await etape("aperçus", () => rafraichirApercus(env, maintenant));
    await etape("activité", () => lireActivite(db, env.GITHUB_CLE, maintenant, f));
    await etape("historique complet", () => importerHistorique(db, env.GITHUB_CLE, f));
    if (env.GEMINI_CLE) {
      await etape("résumés", () => resumerSansFiche(db, env, f));
      await etape("jalons", () => suivreJalons(db, env, f));
      await etape("illustrations", () => rafraichirIllustrations(env, maintenant, f));
    }
    await noterHistorique(db, maintenant);
    return r;
  } catch (e) {
    console.error("Synchronisation : erreur interne", e);
    await noterErreur(db, "interne", quand);
    return { nouveaux: 0, erreur: "interne" };
  }
}

async function appliquer(db: D1Database, cle: string, liste: DepotGithub[], quand: string, f: typeof fetch): Promise<{ nouveaux: number; erreur?: "cle_refusee" }> {
  const env = { GITHUB_CLE: cle };
  const projetsExistants = new Set((await db.prepare("SELECT id FROM projets").all<{ id: number }>()).results.map((p) => p.id));
  const existants = new Map((await db.prepare("SELECT * FROM depots").all<DepotBrut>()).results.map((d) => [d.github_id, d]));
  const depart = new Map((await db.prepare("SELECT * FROM rattachements_depart").all<{ nom_depot: string; projet_id: number }>()).results.map((r) => [r.nom_depot, r.projet_id]));
  // Le tout premier import va dans « À classer »; ensuite, chaque nouveau dépôt devient un projet tout seul.
  const premierImport = (await db.prepare("SELECT derniere_reussite FROM etat_synchro WHERE id = 1").first<{ derniere_reussite: string | null }>())?.derniere_reussite == null;
  const ecritures: D1PreparedStatement[] = [];
  let nouveaux = 0;

  for (const brut of liste) {
    const g = { ...brut, pushed_at: brut.pushed_at ?? brut.created_at ?? quand };
    const avant = existants.get(g.id);
    if (!avant) {
      const voulu = depart.get(g.name);
      let projet = voulu !== undefined && projetsExistants.has(voulu) ? voulu : null;
      if (projet === null && !premierImport && !g.archived && !g.fork) projet = await creerProjet(db, nomLisible(g.name), "en_cours", "", { nomAuto: true });
      else if (projet === null) nouveaux++;
      if (voulu !== undefined) ecritures.push(db.prepare("DELETE FROM rattachements_depart WHERE nom_depot = ?").bind(g.name));
      ecritures.push(db.prepare(
        "INSERT INTO depots (github_id, nom_complet, url, site, prive, archive, branche, pousse_le, projet_id, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(g.id, g.full_name, g.html_url, g.homepage || null, g.private ? 1 : 0, g.archived ? 1 : 0, g.default_branch, g.pushed_at, projet, description(g)));
    } else {
      ecritures.push(db.prepare(
        "UPDATE depots SET nom_complet = ?, url = ?, site = ?, prive = ?, archive = ?, branche = ?, pousse_le = ?, disparu = 0, description = ? WHERE github_id = ?",
      ).bind(g.full_name, g.html_url, g.homepage || null, g.private ? 1 : 0, g.archived ? 1 : 0, g.default_branch, g.pushed_at, description(g), g.id));
    }

    if (avant?.fiche_lue_pour === g.pushed_at && avant.fiche_etat !== "a_verifier") continue;
    try {
      const [texte, commits] = await Promise.all([
        lireEtatMd(env.GITHUB_CLE, g.full_name, g.default_branch, f),
        derniersCommits(env.GITHUB_CLE, g.full_name, g.default_branch, f),
      ]);
      if (texte === null) {
        ecritures.push(db.prepare("UPDATE depots SET fiche_json = NULL, fiche_etat = 'absente', fiche_lue_pour = ?, commits_json = ? WHERE github_id = ?")
          .bind(g.pushed_at, JSON.stringify(commits), g.id));
      } else {
        const lu = lireFiche(texte);
        if (lu.etat === "ok") {
          ecritures.push(db.prepare("UPDATE depots SET fiche_json = ?, fiche_etat = 'ok', fiche_lue_pour = ?, commits_json = ? WHERE github_id = ?")
            .bind(JSON.stringify(lu.fiche), g.pushed_at, JSON.stringify(commits), g.id));
        } else {
          ecritures.push(db.prepare("UPDATE depots SET fiche_etat = 'a_verifier', fiche_lue_pour = ?, commits_json = ? WHERE github_id = ?")
            .bind(g.pushed_at, JSON.stringify(commits), g.id));
        }
      }
    } catch (e) {
      if (e instanceof ErreurGithub && e.type === "cle_refusee") {
        await noterErreur(db, "cle_refusee", quand);
        return { nouveaux: 0, erreur: "cle_refusee" };
      }
      // Lecture ratée pour ce dépôt : on réessaiera au prochain passage.
    }
  }

  const presents = new Set(liste.map((g) => g.id));
  for (const id of existants.keys()) {
    if (!presents.has(id)) ecritures.push(db.prepare("UPDATE depots SET disparu = 1 WHERE github_id = ?").bind(id));
  }
  ecritures.push(db.prepare("UPDATE etat_synchro SET derniere_reussite = ?, erreur = NULL, erreur_depuis = NULL WHERE id = 1").bind(quand));
  await db.batch(ecritures);
  await completerLiens(db);
  return { nouveaux };
}

/** Ajoute les liens connus par GitHub et par les fiches, sans doublon d'adresse. */
export async function completerLiens(db: D1Database): Promise<void> {
  const depots = (await db.prepare("SELECT * FROM depots WHERE projet_id IS NOT NULL AND disparu = 0").all<DepotBrut>()).results;
  const liens = (await db.prepare("SELECT projet_id, url FROM liens").all<{ projet_id: number; url: string }>()).results;
  const ignores = (await db.prepare("SELECT projet_id, url FROM liens_ignores").all<{ projet_id: number; url: string }>()).results;
  const connus = new Set([...liens, ...ignores].map((l) => `${l.projet_id} ${l.url}`));
  const ajouts: D1PreparedStatement[] = [];
  const ajouter = (projet: number, nom: string, url: string, source: "github" | "fiche") => {
    if (!/^https?:\/\//.test(url) || connus.has(`${projet} ${url}`)) return;
    connus.add(`${projet} ${url}`);
    ajouts.push(db.prepare("INSERT INTO liens (projet_id, nom, url, source) VALUES (?, ?, ?, ?)").bind(projet, nom, url, source));
  };
  for (const d of depots) {
    if (d.site) ajouter(d.projet_id!, "Site", d.site, "github");
    if (d.site_trouve) ajouter(d.projet_id!, "Site", d.site_trouve, "github");
    if (d.fiche_json) for (const l of (JSON.parse(d.fiche_json) as Fiche).liens) ajouter(d.projet_id!, l.nom, l.url, "fiche");
  }
  if (ajouts.length) await db.batch(ajouts);
}

/** La description courte du dépôt sur GitHub (une ligne, au plus 200 caractères), ou null. */
function description(g: DepotGithub): string | null {
  const d = (g.description ?? "").replace(/\s+/g, " ").trim();
  return d ? d.slice(0, 200) : null;
}

async function noterErreur(db: D1Database, type: "injoignable" | "cle_refusee" | "interne", quand: string): Promise<void> {
  await db.prepare("UPDATE etat_synchro SET erreur = ?, erreur_depuis = COALESCE(CASE WHEN erreur = ? THEN erreur_depuis END, ?) WHERE id = 1")
    .bind(type, type, quand).run();
}

const RESUMES_PAR_PASSAGE = 3;

/** L'agent résume les dépôts sans fiche qui ont changé depuis leur dernier résumé (au plus 3 par passage). */
async function resumerSansFiche(db: D1Database, env: Env, f: typeof fetch): Promise<void> {
  const aFaire = (await db.prepare(
    `SELECT * FROM depots WHERE fiche_etat = 'absente' AND disparu = 0 AND masque = 0
     AND (resume_ia_pour IS NULL OR resume_ia_pour != pousse_le) ORDER BY pousse_le DESC LIMIT ?`,
  ).bind(RESUMES_PAR_PASSAGE).all<DepotBrut>()).results;
  for (const d of aFaire) {
    try {
      const documents = await documentsDuDepot(env.GITHUB_CLE, d.nom_complet, d.branche, f);
      const resume = await resumerDepot(env.GEMINI_CLE!, env.GEMINI_MODELE || "gemini-3.5-flash-lite", {
        nom: d.nom_complet.split("/")[1], passation: documents, readme: null, commits: await historiquePourAgent(db, d.github_id, d.commits_json),
      }, f);
      await db.prepare("UPDATE depots SET resume_ia_json = COALESCE(?, resume_ia_json), resume_ia_pour = ? WHERE github_id = ?")
        .bind(resume ? JSON.stringify(resume) : null, d.pousse_le, d.github_id).run();
    } catch (e) {
      console.error("Agent : résumé impossible pour", d.nom_complet, e);
    }
  }
}

const JALONS_PAR_PASSAGE = 3;

/** L'agent propose des jalons (une fois) puis coche ceux qui sont faits, pour les projets sans pourcentage dans leur fiche. */
async function suivreJalons(db: D1Database, env: Env, f: typeof fetch): Promise<void> {
  const projets = (await db.prepare(
    `SELECT p.id, p.jalons_etat, p.jalons_vus_pour, d.github_id, d.nom_complet, d.branche, d.pousse_le, d.fiche_json, d.commits_json
     FROM projets p JOIN depots d ON d.github_id = (
       SELECT github_id FROM depots WHERE projet_id = p.id AND masque = 0 AND disparu = 0 ORDER BY pousse_le DESC LIMIT 1)
     WHERE p.masque = 0 AND COALESCE(p.statut, 'en_cours') IN ('en_cours', 'en_pause') AND p.jalons_etat != 'propose'
       AND (p.jalons_vus_pour IS NULL OR p.jalons_vus_pour != d.pousse_le)
     ORDER BY d.pousse_le DESC`,
  ).all<{ id: number; jalons_etat: string; jalons_vus_pour: string | null; github_id: number; nom_complet: string; branche: string; pousse_le: string; fiche_json: string | null; commits_json: string }>()).results
    .filter((p) => p.fiche_json === null || (JSON.parse(p.fiche_json) as Fiche).avancement === undefined)
    .slice(0, JALONS_PAR_PASSAGE);
  for (const p of projets) {
    try {
      const document = await documentsDuDepot(env.GITHUB_CLE, p.nom_complet, p.branche, f);
      const entree = { nom: p.nom_complet.split("/")[1], document, commits: await historiquePourAgent(db, p.github_id, p.commits_json) };
      const modele = env.GEMINI_MODELE || "gemini-3.5-flash-lite";
      const ecritures: D1PreparedStatement[] = [];
      if (p.jalons_etat === "aucun") {
        const jalons = await proposerJalons(env.GEMINI_CLE!, modele, entree, f);
        if (!jalons) continue; // échec : on réessaiera au prochain passage
        {
          jalons.forEach((j, i) => ecritures.push(db.prepare("INSERT INTO jalons (projet_id, ordre, titre, fait, coche_par) VALUES (?, ?, ?, ?, ?)")
            .bind(p.id, i + 1, j.titre, j.fait ? 1 : 0, j.fait ? "ia" : null)));
          ecritures.push(db.prepare("UPDATE projets SET jalons_etat = 'propose' WHERE id = ?").bind(p.id));
        }
      } else {
        const existants = (await db.prepare("SELECT id, titre, fait FROM jalons WHERE projet_id = ? ORDER BY ordre, id").bind(p.id).all<{ id: number; titre: string; fait: number }>()).results;
        if (existants.some((j) => !j.fait)) {
          const numerotes = existants.map((j, i) => ({ numero: i + 1, titre: j.titre, fait: !!j.fait, id: j.id }));
          const faits = await cocherJalons(env.GEMINI_CLE!, modele, { ...entree, jalons: numerotes }, f);
          for (const n of faits ?? []) ecritures.push(db.prepare("UPDATE jalons SET fait = 1, coche_par = 'ia' WHERE id = ? AND fait = 0").bind(numerotes[n - 1].id));
        }
      }
      ecritures.push(db.prepare("UPDATE projets SET jalons_vus_pour = ? WHERE id = ?").bind(p.pousse_le, p.id));
      await db.batch(ecritures);
    } catch (e) {
      console.error("Agent : jalons impossibles pour", p.nom_complet, e);
    }
  }
}

/** Voyant vert/rouge : dernière exécution GitHub Actions des dépôts rattachés à un projet. */
async function lireVoyants(db: D1Database, cle: string, f: typeof fetch): Promise<void> {
  const depots = (await db.prepare("SELECT github_id, nom_complet, branche FROM depots WHERE projet_id IS NOT NULL AND masque = 0 AND disparu = 0")
    .all<{ github_id: number; nom_complet: string; branche: string }>()).results;
  const resultats = await Promise.all(depots.map((d) => derniereExecution(cle, d.nom_complet, d.branche, f)));
  const ecritures = depots.map((d, i) => {
    const x = resultats[i];
    return db.prepare("UPDATE depots SET ci_etat = ?, ci_nom = ?, ci_quand = ?, ci_url = ? WHERE github_id = ?")
      .bind(x?.etat ?? null, x?.nom ?? null, x?.quand ?? null, x?.url ?? null, d.github_id);
  });
  if (ecritures.length) await db.batch(ecritures);
}

/** Activité annuelle et heures des commits récents, pour les dépôts qui ont changé (au plus 10 par passage). */
async function lireActivite(db: D1Database, cle: string, maintenant: Date, f: typeof fetch): Promise<void> {
  const depots = (await db.prepare(
    `SELECT github_id, nom_complet, branche, pousse_le FROM depots WHERE projet_id IS NOT NULL AND masque = 0 AND disparu = 0
     AND (activite_pour IS NULL OR activite_pour != pousse_le) ORDER BY pousse_le DESC LIMIT 10`,
  ).all<{ github_id: number; nom_complet: string; branche: string; pousse_le: string }>()).results;
  const depuis = new Date(maintenant.getTime() - 30 * 86_400_000).toISOString();
  for (const d of depots) {
    try {
      const [stats, recents] = await Promise.all([activiteAnnuelle(cle, d.nom_complet, f), commitsDepuis(cle, d.nom_complet, d.branche, depuis, f)]);
      if (stats === "calcul") continue; // GitHub prépare encore : prochain passage
      await db.prepare("UPDATE depots SET activite_json = ?, commits_recents_json = ?, activite_pour = ? WHERE github_id = ?")
        .bind(stats ? JSON.stringify(joursDepuisStats(stats)) : null, JSON.stringify(recents), d.pousse_le, d.github_id).run();
    } catch (e) {
      console.error("Activité illisible pour", d.nom_complet, e); // un dépôt ne bloque jamais les autres
    }
  }
}

/** Avancement du jour (heure de Montréal) de chaque projet, pour la courbe. */
async function noterHistorique(db: D1Database, maintenant: Date): Promise<void> {
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montreal", year: "numeric", month: "2-digit", day: "2-digit" }).format(maintenant);
  const vue = await construireAccueil(db, maintenant);
  const cartes = [...vue.enCours, ...vue.endormis, ...vue.archives].filter((c) => c.avancement !== null);
  if (cartes.length) await db.batch(cartes.map((c) => db.prepare("INSERT OR REPLACE INTO historique (projet_id, jour, avancement) VALUES (?, ?, ?)").bind(c.id, jour, c.avancement)));
}

const PAGES_PAR_PASSAGE = 30;

/** Importe tout l'historique des commits, par morceaux : d'abord les nouveaux, puis on remonte jusqu'au premier. */
async function importerHistorique(db: D1Database, cle: string, f: typeof fetch): Promise<void> {
  const depots = (await db.prepare(
    `SELECT d.github_id, d.nom_complet, d.branche, d.import_complet,
       (SELECT MAX(quand) FROM commits c WHERE c.depot_id = d.github_id) AS plus_recent,
       (SELECT MIN(quand) FROM commits c WHERE c.depot_id = d.github_id) AS plus_ancien
     FROM depots d WHERE d.projet_id IS NOT NULL AND d.masque = 0 AND d.disparu = 0 ORDER BY d.pousse_le DESC`,
  ).all<{ github_id: number; nom_complet: string; branche: string; import_complet: number; plus_recent: string | null; plus_ancien: string | null }>()).results;
  let budget = PAGES_PAR_PASSAGE;
  const ranger = async (depot: number, lot: { sha: string; quand: string; message: string; courriel: string }[]) => {
    if (lot.length) await db.batch(lot.map((c) => db.prepare("INSERT OR IGNORE INTO commits (sha, depot_id, quand, message, ia) VALUES (?, ?, ?, ?, ?)")
      .bind(c.sha, depot, c.quand, c.message.slice(0, 2000), detecterIA(c.message, c.courriel))));
  };
  for (const d of depots) {
    if (budget <= 0) break;
    // 1. Les nouveaux (ou la toute première page)
    for (let page = 1; budget > 0; page++) {
      budget--;
      const lot = await listerCommits(cle, d.nom_complet, d.branche, { depuis: d.plus_recent ?? undefined, page }, f);
      if (lot === null) break;
      await ranger(d.github_id, lot);
      if (!d.plus_ancien && lot.length) d.plus_ancien = lot[lot.length - 1].quand;
      if (!d.plus_recent && lot.length === 0) { await db.prepare("UPDATE depots SET import_complet = 1 WHERE github_id = ?").bind(d.github_id).run(); d.import_complet = 1; }
      if (lot.length < 100 || !d.plus_recent) break; // première page : on remonte ensuite avec « jusqu'à »
    }
    // 2. On remonte dans le passé jusqu'au premier commit
    while (!d.import_complet && d.plus_ancien && budget > 0) {
      budget--;
      const lot = await listerCommits(cle, d.nom_complet, d.branche, { jusqua: new Date(new Date(d.plus_ancien).getTime() - 1000).toISOString() }, f);
      if (lot === null) break;
      await ranger(d.github_id, lot);
      if (lot.length < 100) { await db.prepare("UPDATE depots SET import_complet = 1 WHERE github_id = ?").bind(d.github_id).run(); d.import_complet = 1; break; }
      d.plus_ancien = lot[lot.length - 1].quand;
    }
  }
}

/** Les 150 derniers changements connus du dépôt (historique complet), sinon les 5 derniers lus. */
async function historiquePourAgent(db: D1Database, depotId: number, secours: string): Promise<{ date: string; message: string }[]> {
  const lignes = (await db.prepare("SELECT quand, message FROM commits WHERE depot_id = ? ORDER BY quand DESC LIMIT 150").bind(depotId).all<{ quand: string; message: string }>()).results;
  return lignes.length ? lignes.map((l) => ({ date: l.quand, message: l.message.split("\n")[0] })) : JSON.parse(secours);
}

const LIMITE_DOCUMENTS = 30_000;

/** Tout ce que l'agent peut lire pour comprendre un projet : passation, README, consignes, dernière conception et dernier plan (dossier docs). */
export async function documentsDuDepot(cle: string, nomComplet: string, branche: string, f: typeof fetch): Promise<string | null> {
  const liste = await arbre(cle, nomComplet, branche, f);
  let morceaux: { chemin: string; texte: string | null }[];
  if (liste === null) {
    // Liste des fichiers illisible : on se contente de la passation, sinon du README (comme avant).
    const passation = await lireFichier(cle, nomComplet, branche, "PASSATION.md", f);
    morceaux = [{ chemin: "PASSATION.md", texte: passation }, ...(passation ? [] : [{ chemin: "README.md", texte: await lireFichier(cle, nomComplet, branche, "README.md", f) }])];
  } else {
    const chemins = ["PASSATION.md", "README.md", "AGENTS.md", "CLAUDE.md"].filter((c) => liste.some((x) => x.chemin === c));
    const docs = liste.map((x) => x.chemin).filter((c) => /^docs\/.+\.md$/i.test(c)).sort().reverse();
    const conception = docs.find((c) => /spec|concept|design/i.test(c));
    const plan = docs.find((c) => /plan/i.test(c) && c !== conception);
    chemins.push(...[conception, plan].filter((c): c is string => Boolean(c)));
    morceaux = await Promise.all(chemins.map(async (chemin) => ({ chemin, texte: await lireTexte(cle, nomComplet, branche, chemin, f) })));
  }
  // Un CLAUDE.md qui renvoie seulement vers AGENTS.md (« @AGENTS.md ») n'apporte rien.
  const utiles = morceaux.filter((m) => m.texte?.trim() && !(/^(CLAUDE|AGENTS)\.md$/.test(m.chemin) && m.texte.trim().length < 40));
  if (!utiles.length) return null;
  const part = Math.floor(LIMITE_DOCUMENTS / utiles.length);
  return utiles.map((m) => `### Fichier ${m.chemin}\n${m.texte!.trim().slice(0, part)}`).join("\n\n");
}
