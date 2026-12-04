import { Hono } from "hono";
import { z } from "zod";
import type { Contexte } from "../index";
import type { QuotaVue } from "../../shared/types";
import { detecterRemontee, fenetreValide, plusLibreParFamille, vueQuota, type VueQuota } from "../../shared/quotas";
import { relatif } from "../../shared/temps";
import { planifier } from "../push";
import { corps, invalide } from "./outils";

type Compte = { id: number; nom: string; type: "claude" | "google" | "autre"; ordre: number; ouvrir: string | null };
type Ligne = { compte_id: number; fenetre: string; utilise_pct: number | null; bloque: number; reinit_le: string | null; maj_le: string; source: "auto" | "main"; origine: QuotaVue["fenetres"][number]["origine"] | null };

export async function construireQuotas(db: D1Database, maintenant: Date): Promise<QuotaVue[]> {
  const comptes = (await db.prepare("SELECT * FROM comptes_ia ORDER BY ordre").all<Compte>()).results;
  const lignes = (await db.prepare("SELECT * FROM quotas").all<Ligne>()).results;
  const vues = comptes.map((c) => {
    // Antigravity offre aussi Claude et GPT : le propriétaire ne veut voir que Gemini (3 décembre 2026).
    const siennes = lignes.filter((l) => l.compte_id === c.id && !(c.type === "google" && l.fenetre.startsWith("Claude et GPT")))
      .sort((a, b) => (a.fenetre === "session" ? -1 : b.fenetre === "session" ? 1 : a.fenetre.localeCompare(b.fenetre)));
    return { compte: c, fenetres: siennes.map((l) => ({ ligne: l, vue: vueQuota(l, maintenant) })) };
  });
  const etoiles = plusLibreParFamille(vues.map((v) => ({
    id: v.compte.id, type: v.compte.type,
    fenetres: Object.fromEntries(v.fenetres.map((f) => [f.ligne.fenetre, f.vue])),
  })));
  const recus = (await db.prepare(
    `SELECT a.compte_id, MAX(a.le) AS le FROM arrivees_reset a JOIN annonces_reset r ON r.id = a.annonce_id
     WHERE r.type = 'fait' AND a.le >= ? GROUP BY a.compte_id`,
  ).bind(new Date(maintenant.getTime() - 7 * 86_400_000).toISOString()).all<{ compte_id: number; le: string }>()).results;
  const resets = (await db.prepare("SELECT compte_id, nombre, prochaine_fin FROM resets_compte").all<{ compte_id: number; nombre: number; prochaine_fin: string | null }>()).results;
  const courriels = (await db.prepare("SELECT courriel, compte_id FROM courriels_ia WHERE compte_id IS NOT NULL ORDER BY courriel").all<{ courriel: string; compte_id: number }>()).results;
  return vues.map((v) => {
    const etoile = etoiles.claude === v.compte.id ? "claude" as const : etoiles.gemini === v.compte.id ? "gemini" as const : null;
    return {
      compteId: v.compte.id, nom: v.compte.nom, type: v.compte.type, plusLibre: etoile !== null, etoile,
      courriel: courriels.find((x) => x.compte_id === v.compte.id)?.courriel ?? null, ouvrir: v.compte.ouvrir,
      resetRecu: (() => { const r = recus.find((x) => x.compte_id === v.compte.id); return r ? { le: r.le } : null; })(),
      resetsDisponibles: (() => { const r = resets.find((x) => x.compte_id === v.compte.id); return r ? { nombre: r.nombre, prochaineFin: r.prochaine_fin } : null; })(),
      fenetres: v.fenetres.map(({ ligne, vue }: { ligne: Ligne; vue: VueQuota }) => ({
        fenetre: ligne.fenetre, reste: vue.reste, etat: vue.etat, reinit: vue.reinit, source: ligne.source,
        origine: ligne.origine ?? (ligne.source === "main" ? "main" : "barre"), majRelatif: relatif(ligne.maj_le, maintenant), majLe: ligne.maj_le,
      })),
    };
  });
}

/** Écrit une fenêtre lue automatiquement, et note une remontée si le quota revient avant son heure prévue. */
/**
 * Écrit une fenêtre lue à « maintenant » (le moment de la lecture). Si Atelier a déjà une lecture plus récente
 * (venue d'un autre appareil, par exemple), rien n'est écrit : des chiffres plus vieux n'écrasent jamais des plus récents.
 */
export async function ecrireFenetre(db: D1Database, compteId: number, fenetre: string, utilisePct: number, reinitLe: string | null, origine: string, maintenant: Date): Promise<boolean> {
  const avant = await db.prepare("SELECT utilise_pct, bloque, reinit_le, maj_le FROM quotas WHERE compte_id = ? AND fenetre = ?").bind(compteId, fenetre)
    .first<{ utilise_pct: number | null; bloque: number; reinit_le: string | null; maj_le: string | null }>();
  if (avant?.maj_le && Date.parse(avant.maj_le) > maintenant.getTime()) return false;
  const resteAvant = avant ? (avant.bloque ? 0 : avant.utilise_pct === null ? null : Math.round(100 - avant.utilise_pct)) : null;
  const resteApres = Math.round(100 - utilisePct);
  const maj = maintenant.toISOString();
  const ecritures = [db.prepare(
    `INSERT INTO quotas (compte_id, fenetre, utilise_pct, bloque, reinit_le, maj_le, source, origine) VALUES (?, ?, ?, 0, ?, ?, 'auto', ?)
     ON CONFLICT(compte_id, fenetre) DO UPDATE SET utilise_pct = excluded.utilise_pct, bloque = 0, reinit_le = excluded.reinit_le, maj_le = excluded.maj_le, source = 'auto', origine = excluded.origine`,
  ).bind(compteId, fenetre, utilisePct, reinitLe, maj, origine)];
  if (resteAvant !== null && detecterRemontee({ reste: resteAvant, reinit_le: avant!.reinit_le }, resteApres, maintenant)) {
    ecritures.push(db.prepare("INSERT INTO remontees (compte_id, fenetre, avant_reste, apres_reste, le) VALUES (?, ?, ?, ?, ?)").bind(compteId, fenetre, resteAvant, resteApres, maj));
  }
  await db.batch(ecritures);
  return true;
}

/** Resets gratuits encore disponibles sur un compte Claude; annonce ceux qui viennent d'apparaître. */
async function noterResetsDisponibles(db: D1Database, compteId: number, resets: { expire_le: number | null }[], maintenant: Date): Promise<void> {
  const fins = resets.map((r) => r.expire_le).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const prochaineFin = fins.length ? new Date(fins[0] * 1000).toISOString() : null;
  const avant = await db.prepare("SELECT nombre, maj_le FROM resets_compte WHERE compte_id = ?").bind(compteId).first<{ nombre: number; maj_le: string | null }>();
  if (avant?.maj_le && Date.parse(avant.maj_le) > maintenant.getTime()) return; // déjà une lecture plus récente
  await db.prepare(`INSERT INTO resets_compte (compte_id, nombre, prochaine_fin, maj_le) VALUES (?, ?, ?, ?)
    ON CONFLICT(compte_id) DO UPDATE SET nombre = excluded.nombre, prochaine_fin = excluded.prochaine_fin, maj_le = excluded.maj_le`)
    .bind(compteId, resets.length, prochaineFin, maintenant.toISOString()).run();
  if ((avant?.nombre ?? 0) === 0 && resets.length > 0) {
    const compte = await db.prepare("SELECT nom FROM comptes_ia WHERE id = ?").bind(compteId).first<{ nom: string }>();
    await planifier(db, { titre: `Reset gratuit disponible sur ${compte?.nom ?? "un compte Claude"}`, corps: "À utiliser dans claude.ai : Réglages, Usage." }, maintenant);
  }
}

/** Cherche le compte d'un courriel; un courriel nouveau est noté « à associer ». */
async function compteDuCourriel(db: D1Database, courriel: string, type: "claude" | "google"): Promise<number | null> {
  const lien = await db.prepare("SELECT compte_id FROM courriels_ia WHERE courriel = ? AND type = ?").bind(courriel, type).first<{ compte_id: number | null }>();
  if (!lien) await db.prepare("INSERT INTO courriels_ia (courriel, type, compte_id) VALUES (?, ?, NULL)").bind(courriel, type).run();
  return lien?.compte_id ?? null;
}

export const routesQuotas = new Hono<Contexte>();

const fenetreClaude = z.object({ utilise_pct: z.number().min(0).max(100), reinit_le: z.number().int().positive() }).strict();

routesQuotas.post("/quotas/claude", async (c) => {
  const b = await corps(c, z.object({ courriel: z.string().email().max(200), session: fenetreClaude.optional(), semaine: fenetreClaude.optional() }).strict());
  if (!b) return invalide(c);
  const compteId = await compteDuCourriel(c.env.DB, b.courriel.toLowerCase(), "claude");
  if (!compteId) return c.body(null, 202);
  const maintenant = new Date();
  for (const [fenetre, f] of [["session", b.session], ["semaine", b.semaine]] as const) {
    if (f) await ecrireFenetre(c.env.DB, compteId, fenetre, f.utilise_pct, new Date(f.reinit_le * 1000).toISOString(), "barre", maintenant);
  }
  return c.body(null, 204);
});

// lu_il_y_a (facultatif) : il y a combien de secondes les chiffres ont été lus à l'écran. Une lecture qui attendait
// (Atelier injoignable, ordinateur fermé) arrive plus tard : elle garde sa vraie heure et ne remplace pas une lecture
// plus récente venue d'un autre appareil. Une durée (et non une heure) : l'horloge de chaque appareil peut être décalée.
const ilYA = z.number().int().min(0).optional();
const fenetreLue = z.object({ fenetre: z.string().min(1).max(60), reste: z.number().min(0).max(100), reinit_le: z.number().int().positive().nullable(),
  lu_il_y_a: ilYA }).strict();

routesQuotas.post("/quotas/lecture", async (c) => {
  const b = await corps(c, z.object({
    type: z.enum(["claude", "google"]), courriel: z.string().email().max(200), origine: z.enum(["ecran", "serveur"]),
    fenetres: z.array(fenetreLue).min(1).max(8),
    resetsDisponibles: z.array(z.object({ expire_le: z.number().int().positive().nullable() }).strict()).max(20).optional(),
    lu_il_y_a: ilYA,
  }).strict());
  if (!b || b.fenetres.some((f) => !fenetreValide(b.type, f.fenetre))) return invalide(c);
  const compteId = await compteDuCourriel(c.env.DB, b.courriel.toLowerCase(), b.type);
  if (!compteId) return c.body(null, 202);
  const maintenant = Date.now();
  const lu = (ilYa?: number) => new Date(maintenant - (ilYa ?? 0) * 1000); // sans durée (anciennes extensions) : maintenant
  for (const f of b.fenetres) {
    await ecrireFenetre(c.env.DB, compteId, f.fenetre, 100 - f.reste, f.reinit_le === null ? null : new Date(f.reinit_le * 1000).toISOString(), b.origine, lu(f.lu_il_y_a ?? b.lu_il_y_a));
  }
  if (b.type === "claude" && b.resetsDisponibles) await noterResetsDisponibles(c.env.DB, compteId, b.resetsDisponibles, lu(b.lu_il_y_a));
  return c.body(null, 204);
});

routesQuotas.post("/quotas/main", async (c) => {
  const b = await corps(c, z.object({
    compteId: z.number().int(), fenetre: z.string().trim().min(1).max(60),
    reste: z.union([z.number().min(0).max(100), z.literal("bloque")]), revientDansHeures: z.number().min(0).max(24 * 31),
  }).strict());
  if (!b) return invalide(c);
  const maintenant = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO quotas (compte_id, fenetre, utilise_pct, bloque, reinit_le, maj_le, source) VALUES (?, ?, ?, ?, ?, ?, 'main')
     ON CONFLICT(compte_id, fenetre) DO UPDATE SET utilise_pct = excluded.utilise_pct, bloque = excluded.bloque, reinit_le = excluded.reinit_le, maj_le = excluded.maj_le, source = 'main'`,
  ).bind(b.compteId, b.fenetre, b.reste === "bloque" ? null : 100 - b.reste, b.reste === "bloque" ? 1 : 0,
    new Date(maintenant + b.revientDansHeures * 3_600_000).toISOString(), new Date(maintenant).toISOString()).run();
  return c.body(null, 204);
});

routesQuotas.post("/quotas/courriels", async (c) => {
  const b = await corps(c, z.object({ courriel: z.string().email(), compteId: z.number().int(), type: z.enum(["claude", "google"]).default("claude") }).strict());
  if (!b) return invalide(c);
  await c.env.DB.prepare("INSERT INTO courriels_ia (courriel, type, compte_id) VALUES (?, ?, ?) ON CONFLICT(courriel, type) DO UPDATE SET compte_id = excluded.compte_id")
    .bind(b.courriel.toLowerCase(), b.type, b.compteId).run();
  return c.body(null, 204);
});

/** Résumé compact pour le calendrier thermique : par compte, la session de 5 h et la semaine (Gemini pour Google). */
routesQuotas.get("/quotas/resume", async (c) => {
  const quotas = await construireQuotas(c.env.DB, new Date());
  const mesure = (q: QuotaVue, nom: string) => {
    const f = q.fenetres.find((x) => x.fenetre === nom);
    return f ? { reste: f.reste, etat: f.etat, reinit: f.reinit ?? null } : null;
  };
  return c.json({
    comptes: quotas.filter((q) => q.type === "claude" || q.type === "google").map((q) => ({
      id: q.compteId, nom: q.nom, type: q.type, courriel: q.courriel, ouvrir: q.ouvrir, etoile: q.etoile,
      session: mesure(q, q.type === "google" ? "Gemini · 5 h" : "session"),
      semaine: mesure(q, q.type === "google" ? "Gemini · semaine" : "semaine"),
      resetsDisponibles: q.resetsDisponibles, resetRecu: q.resetRecu,
    })),
  });
});

routesQuotas.get("/quotas", async (c) => {
  const db = c.env.DB;
  const courriels = (await db.prepare("SELECT courriel, type, compte_id FROM courriels_ia ORDER BY courriel").all<{ courriel: string; type: "claude" | "google"; compte_id: number | null }>()).results;
  return c.json({
    quotas: await construireQuotas(db, new Date()),
    aAssocier: courriels.filter((x) => x.compte_id === null).map((x) => ({ courriel: x.courriel, type: x.type })),
    courriels: courriels.filter((x) => x.compte_id !== null).map((x) => ({ courriel: x.courriel, type: x.type, compteId: x.compte_id })),
  });
});
