import { Hono } from "hono";
import { z } from "zod";
import type { Contexte } from "../index";
import type { AnnonceVue, ResetsVue } from "../../shared/types";
import { concerne, visibleBandeau, type Annonce } from "../../shared/resets";
import { dans, dateCourteMontreal, heureMontreal, relatif } from "../../shared/temps";
import { SOURCES_RESET } from "../resets";
import { corps, invalide } from "./outils";

type Ligne = { id: string; produit: Annonce["produit"]; type: Annonce["type"]; annonce_le: string; reset_le: string | null; limite_le: string | null; portee: string; lien: string | null; texte: string; sources: string };
type Compte = { id: number; nom: string; type: string; forfait: string; ouvrir: string | null };

const PRODUIT = { claude: "Claude", antigravity: "Antigravity" } as const;
const ORDRE = { a_reclamer: 0, prevu: 1, fait: 2, prevision: 3 } as const;

const moment = (iso: string | null, maintenant: Date) => iso
  ? { texte: dateCourteMontreal(iso), relatif: Date.parse(iso) > maintenant.getTime() ? dans(iso, maintenant) : relatif(iso, maintenant) }
  : null;

function titre(l: Ligne, sources: string[], maintenant: Date): string {
  const p = PRODUIT[l.produit];
  switch (l.type) {
    case "fait": return `${p} : reset fait ${dateCourteMontreal(l.reset_le ?? l.annonce_le)}`;
    case "prevu": return l.reset_le ? `${p} : reset prévu ${dateCourteMontreal(l.reset_le)}` : `${p} : reset prévu (date à venir)`;
    case "a_reclamer": return l.limite_le ? `${p} : reset à réclamer avant ${dateCourteMontreal(l.limite_le)}` : `${p} : reset à réclamer (date limite inconnue)`;
    case "prevision": return `Prévision : prochain reset ${p} probable ${l.reset_le ? dans(l.reset_le, maintenant) : "bientôt"} (estimation de ${sources.join(", ")}, pas une annonce)`;
  }
}

export const routesResets = new Hono<Contexte>();

routesResets.get("/resets", async (c) => {
  const db = c.env.DB;
  const maintenant = new Date();
  const comptes = (await db.prepare("SELECT id, nom, type, forfait, ouvrir FROM comptes_ia ORDER BY ordre").all<Compte>()).results;
  const lignes = (await db.prepare("SELECT * FROM annonces_reset ORDER BY COALESCE(reset_le, limite_le, annonce_le) DESC LIMIT 200").all<Ligne>()).results;
  const reclames = (await db.prepare("SELECT annonce_id, compte_id FROM reclames").all<{ annonce_id: string; compte_id: number }>()).results;
  const arrivees = (await db.prepare("SELECT annonce_id, compte_id FROM arrivees_reset").all<{ annonce_id: string; compte_id: number }>()).results;
  const courriels = (await db.prepare("SELECT courriel, compte_id FROM courriels_ia WHERE compte_id IS NOT NULL ORDER BY courriel").all<{ courriel: string; compte_id: number }>()).results;

  const vue = (l: Ligne): AnnonceVue & { annonce: Annonce } => {
    const sources: string[] = JSON.parse(l.sources);
    const annonce: Annonce = { produit: l.produit, type: l.type, annonceLe: l.annonce_le, resetLe: l.reset_le, limiteLe: l.limite_le, portee: JSON.parse(l.portee), lien: l.lien, texte: l.texte, source: sources[0] ?? "" };
    return {
      annonce, id: l.id, produit: l.produit, type: l.type, titre: titre(l, sources, maintenant), texte: l.texte,
      quand: l.type === "a_reclamer" ? null : moment(l.reset_le ?? l.annonce_le, maintenant), limite: moment(l.limite_le, maintenant),
      lien: l.lien, sources, uneSeuleSource: sources.length < 2,
      comptes: comptes
        .filter((x) => x.type === (l.produit === "claude" ? "claude" : "google") && concerne(annonce.portee, x.forfait))
        .map((x) => ({
          compteId: x.id, nom: x.nom, ouvrir: x.ouvrir, courriel: courriels.find((k) => k.compte_id === x.id)?.courriel ?? null,
          reclame: reclames.some((r) => r.annonce_id === l.id && r.compte_id === x.id),
          arrive: arrivees.some((r) => r.annonce_id === l.id && r.compte_id === x.id),
        })),
    };
  };
  const toutes = lignes.map(vue);
  const sansInterne = ({ annonce: _a, ...reste }: AnnonceVue & { annonce: Annonce }): AnnonceVue => reste;
  const bandeau = toutes.filter((v) => v.comptes.length > 0 && visibleBandeau(v.annonce, maintenant))
    .sort((a, b) => ORDRE[a.type] - ORDRE[b.type]).map(sansInterne);
  const historique = toutes.filter((v) => v.type !== "prevision").slice(0, 30).map(sansInterne);

  const etats = (await db.prepare("SELECT nom, derniere_reussite, erreur, erreur_depuis FROM sources_reset").all<{ nom: string; derniere_reussite: string | null; erreur: string | null; erreur_depuis: string | null }>()).results;
  const sources: ResetsVue["sources"] = SOURCES_RESET.map((s) => {
    const e = etats.find((x) => x.nom === s.nom);
    if (!e) return { nom: s.nom, etat: "jamais", depuis: null, majRelatif: null };
    if (e.erreur) return { nom: s.nom, etat: "injoignable", depuis: e.erreur_depuis ? heureMontreal(e.erreur_depuis) : null, majRelatif: null };
    return { nom: s.nom, etat: "ok", depuis: null, majRelatif: e.derniere_reussite ? relatif(e.derniere_reussite, maintenant) : null };
  });
  return c.json({ bandeau, historique, sources } satisfies ResetsVue);
});

routesResets.post("/resets/:id/reclame", async (c) => {
  const b = await corps(c, z.object({ compteId: z.number().int(), reclame: z.boolean() }).strict());
  if (!b) return invalide(c);
  const id = c.req.param("id");
  const existe = await c.env.DB.prepare("SELECT 1 AS ok FROM annonces_reset WHERE id = ?").bind(id).first();
  if (!existe) return c.json({ message: "Annonce introuvable." }, 404);
  await c.env.DB.prepare(b.reclame ? "INSERT OR IGNORE INTO reclames (annonce_id, compte_id) VALUES (?, ?)" : "DELETE FROM reclames WHERE annonce_id = ? AND compte_id = ?")
    .bind(id, b.compteId).run();
  return c.body(null, 204);
});
