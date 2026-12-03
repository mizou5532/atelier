// Veille des resets annoncés (conception du 3 décembre 2026, section 9.5).
// Lit des sites de suivi gratuits, recoupe les annonces, prévoit les notifications et confirme avec les chiffres des comptes.
import type { Env } from "./bd";
import { extraireAnnonces } from "./agent";
import { planifier } from "./push";
import { texteDe } from "../shared/texte";
import { dateCourteMontreal } from "../shared/temps";
import { aRappeler, concerne, lireClaudeResets, recouper, visibleBandeau, type Annonce, type AnnonceEnregistree } from "../shared/resets";

export type SourceReset = { nom: string; produit: "claude" | "antigravity"; url: string; format: "claude-resets" | "texte" };

/** Sources de départ, à confirmer à l'étape 0 depuis Atelier en ligne. */
export const SOURCES_RESET: readonly SourceReset[] = [
  { nom: "claude-resets", produit: "claude", url: "https://claude-resets.com/api/resets", format: "claude-resets" },
  { nom: "claudereset", produit: "claude", url: "https://claudereset.org/", format: "texte" },
  { nom: "agy-resets", produit: "antigravity", url: "https://agy-resets.com/", format: "texte" },
  { nom: "nextreset", produit: "antigravity", url: "https://nextreset.org/", format: "texte" },
];

const NOM_PRODUIT = { claude: "Claude", antigravity: "Antigravity" } as const;
const TYPE_COMPTE = { claude: "claude", antigravity: "google" } as const;
const HEURE = 3_600_000;
/** Une page en texte n'est analysée par l'IA qu'une fois par heure au plus (la clé Gemini sert aussi aux résumés et aux logos). */
const PAUSE_IA = HEURE;

type Compte = { id: number; nom: string; type: string; forfait: string };
type LigneAnnonce = {
  id: string; produit: Annonce["produit"]; type: Annonce["type"]; annonce_le: string; reset_le: string | null; limite_le: string | null;
  portee: string; lien: string | null; texte: string; sources: string; notifiee: number; rappel_envoye: number;
};

const versAnnonce = (l: LigneAnnonce): AnnonceEnregistree => ({
  id: l.id, produit: l.produit, type: l.type, annonceLe: l.annonce_le, resetLe: l.reset_le, limiteLe: l.limite_le,
  portee: JSON.parse(l.portee), lien: l.lien, texte: l.texte, sources: JSON.parse(l.sources), source: JSON.parse(l.sources)[0] ?? "",
});

async function empreinte(texte: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)));
  return [...h].map((o) => o.toString(16).padStart(2, "0")).join("");
}

/** Lit une source. Renvoie les annonces trouvées (null si la page n'a pas changé), ou lance une erreur. */
async function lireSource(env: Env, s: SourceReset, empreinteAvant: string | null, analyseLe: string | null, maintenant: Date, f: typeof fetch): Promise<{ annonces: Annonce[]; empreinte: string | null; analyse: boolean }> {
  const r = await f(s.url, { headers: { accept: s.format === "claude-resets" ? "application/json" : "text/html" }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  if (s.format === "claude-resets") {
    const json = await r.json(); // une page d'erreur HTML lance ici
    return { annonces: lireClaudeResets(json), empreinte: null, analyse: false };
  }
  const texte = texteDe(await r.text());
  const e = await empreinte(texte);
  const tropTot = analyseLe !== null && maintenant.getTime() - Date.parse(analyseLe) < PAUSE_IA;
  if (e === empreinteAvant || !env.GEMINI_CLE || tropTot) return { annonces: [], empreinte: empreinteAvant, analyse: false };
  const annonces = await extraireAnnonces(env.GEMINI_CLE, env.GEMINI_MODELE ?? "gemini-3.5-flash-lite", { produit: s.produit, source: s.nom, texte, maintenant: maintenant.toISOString() }, f);
  if (annonces === null) throw new Error("lecture par l'IA impossible");
  return { annonces, empreinte: e, analyse: true };
}

function notificationPour(a: Annonce): { titre: string; corps: string } | null {
  const p = NOM_PRODUIT[a.produit];
  const corps = a.texte || "Annonce officielle";
  switch (a.type) {
    case "fait": return { titre: `Reset ${p} fait`, corps };
    case "prevu": return { titre: a.resetLe ? `Reset ${p} prévu ${dateCourteMontreal(a.resetLe)}` : `Reset ${p} prévu`, corps };
    case "a_reclamer": return { titre: a.limiteLe ? `Reset ${p} à réclamer avant ${dateCourteMontreal(a.limiteLe)}` : `Reset ${p} à réclamer`, corps };
    case "prevision": return null;
  }
}

const comptesConcernes = (a: Annonce, comptes: Compte[]) =>
  comptes.filter((c) => c.type === TYPE_COMPTE[a.produit] && concerne(a.portee, c.forfait));

export async function veillerResets(env: Env, maintenant: Date, f: typeof fetch = fetch, sources: readonly SourceReset[] = SOURCES_RESET): Promise<{ lues: number; nouvelles: number; erreurs: string[] }> {
  const db = env.DB;
  const quand = maintenant.toISOString();
  const bilan = { lues: 0, nouvelles: 0, erreurs: [] as string[] };
  const comptes = (await db.prepare("SELECT id, nom, type, forfait FROM comptes_ia ORDER BY ordre").all<Compte>()).results;

  // 1. Lire chaque source; une source cassée n'arrête pas les autres.
  const lues: Annonce[] = [];
  for (const s of sources) {
    const avant = await db.prepare("SELECT empreinte, analyse_le FROM sources_reset WHERE nom = ?").bind(s.nom).first<{ empreinte: string | null; analyse_le: string | null }>();
    try {
      const r = await lireSource(env, s, avant?.empreinte ?? null, avant?.analyse_le ?? null, maintenant, f);
      lues.push(...r.annonces);
      bilan.lues++;
      await db.prepare(`INSERT INTO sources_reset (nom, empreinte, analyse_le, derniere_reussite, erreur, erreur_depuis) VALUES (?, ?, ?, ?, NULL, NULL)
        ON CONFLICT(nom) DO UPDATE SET empreinte = excluded.empreinte, analyse_le = COALESCE(excluded.analyse_le, sources_reset.analyse_le),
          derniere_reussite = excluded.derniere_reussite, erreur = NULL, erreur_depuis = NULL`)
        .bind(s.nom, r.empreinte, r.analyse ? quand : null, quand).run();
    } catch (e) {
      console.error(`Veille des resets : source « ${s.nom} » injoignable`, e);
      bilan.erreurs.push(s.nom);
      await db.prepare(`INSERT INTO sources_reset (nom, erreur, erreur_depuis) VALUES (?, 'injoignable', ?)
        ON CONFLICT(nom) DO UPDATE SET erreur = 'injoignable', erreur_depuis = COALESCE(sources_reset.erreur_depuis, excluded.erreur_depuis)`)
        .bind(s.nom, quand).run();
    }
  }

  // 2. Recouper avec les annonces connues et enregistrer.
  const existantes = (await db.prepare("SELECT * FROM annonces_reset").all<LigneAnnonce>()).results.map(versAnnonce);
  for (const r of recouper(existantes, lues)) {
    const a = r.annonce;
    if (r.nouvelle) {
      bilan.nouvelles++;
      const notif = notificationPour(a);
      if (notif && comptesConcernes(a, comptes).length > 0 && visibleBandeau(a, maintenant)) await planifier(db, notif, maintenant);
      await db.prepare(`INSERT INTO annonces_reset (id, produit, type, annonce_le, reset_le, limite_le, portee, lien, texte, sources, vue_le, notifiee)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`)
        .bind(r.id, a.produit, a.type, a.annonceLe, a.resetLe, a.limiteLe, JSON.stringify(a.portee), a.lien, a.texte, JSON.stringify(r.sources), quand).run();
    } else {
      await db.prepare("UPDATE annonces_reset SET reset_le = ?, limite_le = ?, portee = ?, lien = ?, texte = ?, sources = ? WHERE id = ?")
        .bind(a.resetLe, a.limiteLe, JSON.stringify(a.portee), a.lien, a.texte, JSON.stringify(r.sources), r.id).run();
    }
  }

  // 3. Rappel 24 h avant la fin d'un reset à réclamer (une seule fois, même la nuit).
  const aReclamer = (await db.prepare("SELECT * FROM annonces_reset WHERE type = 'a_reclamer' AND rappel_envoye = 0").all<LigneAnnonce>()).results;
  for (const l of aReclamer) {
    const a = versAnnonce(l);
    if (!aRappeler(a, maintenant)) continue;
    const reclames = new Set((await db.prepare("SELECT compte_id FROM reclames WHERE annonce_id = ?").bind(l.id).all<{ compte_id: number }>()).results.map((x) => x.compte_id));
    const restants = comptesConcernes(a, comptes).filter((c) => !reclames.has(c.id));
    if (restants.length > 0) {
      await planifier(db, { titre: `Plus que 24 h pour réclamer ton reset ${NOM_PRODUIT[a.produit]}`, corps: `À faire sur : ${restants.map((c) => c.nom).join(", ")}.`, urgent: true }, maintenant);
    }
    await db.prepare("UPDATE annonces_reset SET rappel_envoye = 1 WHERE id = ?").bind(l.id).run();
  }

  // 4. Confirmer avec les chiffres : un quota qui remonte avant l'heure prévue.
  const remontees = (await db.prepare("SELECT rowid AS rid, compte_id, le FROM remontees WHERE traitee = 0 ORDER BY le").all<{ rid: number; compte_id: number; le: string }>()).results;
  for (const m of remontees) {
    const compte = comptes.find((c) => c.id === m.compte_id);
    const produit = compte?.type === "claude" ? "claude" : compte?.type === "google" ? "antigravity" : null;
    if (compte && produit) {
      const t = Date.parse(m.le);
      const faits = (await db.prepare("SELECT * FROM annonces_reset WHERE produit = ? AND type = 'fait'").bind(produit).all<LigneAnnonce>()).results
        .filter((l) => { const r = Date.parse(l.reset_le ?? l.annonce_le); return t >= r - 6 * HEURE && t <= r + 12 * HEURE; });
      let annonceId = faits[0]?.id;
      let titre = `Reset arrivé sur ${compte.nom}`;
      if (!annonceId) {
        const surprise: Annonce = { produit, type: "fait", annonceLe: m.le, resetLe: m.le, limiteLe: null, portee: [], lien: null, texte: `Reset surprise repéré sur ${compte.nom}`, source: "atelier" };
        const [r] = recouper([], [surprise]);
        annonceId = `${r.id}|atelier`;
        await db.prepare(`INSERT OR IGNORE INTO annonces_reset (id, produit, type, annonce_le, reset_le, limite_le, portee, lien, texte, sources, vue_le, notifiee)
          VALUES (?, ?, 'fait', ?, ?, NULL, '[]', NULL, ?, '["atelier"]', ?, 1)`).bind(annonceId, produit, m.le, m.le, surprise.texte, quand).run();
        titre = surprise.texte;
      }
      const ajout = await db.prepare("INSERT OR IGNORE INTO arrivees_reset (annonce_id, compte_id, le) VALUES (?, ?, ?)").bind(annonceId, compte.id, m.le).run();
      if (ajout.meta.changes > 0) await planifier(db, { titre, corps: "Ton quota est revenu avant l'heure prévue." }, maintenant);
    }
    await db.prepare("UPDATE remontees SET traitee = 1 WHERE rowid = ?").bind(m.rid).run();
  }

  return bilan;
}
