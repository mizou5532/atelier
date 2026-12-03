import { Hono } from "hono";
import type { Env } from "./bd";
import { synchroniser } from "./synchro";
import { routesProjets } from "./routes/projets";
import { routesDepots } from "./routes/depots";
import { routesReglages } from "./routes/reglages";
import { routesQuotas } from "./routes/quotas";
import { routesJalons } from "./routes/jalons";
import { routesNotifications } from "./routes/notifications";
import { routesResets } from "./routes/resets";
import { veillerResets } from "./resets";
import { envoyerEnAttente } from "./push";
import { certificatsAccess, verifierJetonAcces, type ChercherCertificats } from "./acces";

/** Comparaison en temps constant (une clé ne se devine pas caractère par caractère). */
function egal(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export type Dependances = { certificats: ChercherCertificats };
export type Contexte = { Bindings: Env; Variables: { identite: "proprietaire" | "service" } };

/** Les seules routes que le jeton de service « atelier-quotas » peut appeler : écrire des chiffres de quota. */
const ROUTES_SERVICE = new Set(["/api/quotas/claude", "/api/quotas/lecture"]);

export function creerApp(deps: Dependances = { certificats: certificatsAccess }) {
  const app = new Hono<Contexte>();

  app.use("/api/*", async (c, suite) => {
    // Le calendrier thermique lit le résumé des quotas par une liaison interne entre Workers (« service binding »).
    // Ces appels ne passent pas par le cadenas Access : ils sont reconnus par une clé partagée, pour cette seule route.
    const clePartagee = c.req.header("x-cle-atelier");
    if (clePartagee !== undefined) {
      const attendue = c.env.CLE_CALENDRIER;
      if (attendue && egal(clePartagee, attendue) && c.req.method === "GET" && c.req.path === "/api/quotas/resume") return suite();
      return c.json({ message: "Accès refusé." }, 403);
    }
    const { ACCES_EQUIPE, ACCES_AUD, ACCES_COURRIEL, ACCES_SERVICE_ID } = c.env;
    if (!ACCES_EQUIPE || !ACCES_AUD || !ACCES_COURRIEL) {
      return c.json({ message: "Accès privé non configuré : l'API refuse toute requête." }, 403);
    }
    const verdict = await verifierJetonAcces(
      c.req.header("cf-access-jwt-assertion"),
      { equipe: ACCES_EQUIPE, aud: ACCES_AUD },
      deps.certificats,
    ).catch(() => ({ ok: false as const, raison: "vérification impossible" }));
    if (!verdict.ok) return c.json({ message: "Accès refusé." }, 403);
    if (verdict.courriel && verdict.courriel.toLowerCase() === ACCES_COURRIEL.toLowerCase()) {
      c.set("identite", "proprietaire");
      return suite();
    }
    // Jeton de service : seulement pour écrire des chiffres de quota. Si un identifiant est configuré, lui seul;
    // sinon, tout jeton que le cadenas Cloudflare Access a déjà laissé passer (il faut une politique « Service Auth » du propriétaire).
    if (verdict.service && (!ACCES_SERVICE_ID || verdict.service === ACCES_SERVICE_ID)
        && c.req.method === "POST" && ROUTES_SERVICE.has(c.req.path)) {
      c.set("identite", "service");
      return suite();
    }
    return c.json({ message: "Accès refusé." }, 403);
  });

  app.get("/api/sante", (c) => c.json({ ok: true }));
  app.post("/api/rafraichir", async (c) => c.json(await synchroniser(c.env, new Date())));
  app.route("/api", routesProjets);
  app.route("/api", routesDepots);
  app.route("/api", routesReglages);
  app.route("/api", routesQuotas);
  app.route("/api", routesJalons);
  app.route("/api", routesNotifications);
  app.route("/api", routesResets);

  return app;
}

const app = creerApp();

type EtapesMinuterie = {
  synchroniser: (env: Env, maintenant: Date) => Promise<unknown>;
  veillerResets: (env: Env, maintenant: Date) => Promise<unknown>;
  envoyerEnAttente: (env: Env, maintenant: Date) => Promise<unknown>;
};

/** Toutes les 15 minutes : GitHub d'un côté; la veille des resets puis l'envoi des notifications de l'autre. Une étape en panne n'arrête pas les autres. */
export async function tacheMinuterie(env: Env, maintenant: Date, etapes: EtapesMinuterie = { synchroniser, veillerResets, envoyerEnAttente }): Promise<void> {
  const prudemment = (nom: string, action: () => Promise<unknown>) => action().catch((e) => console.error(`Minuterie : « ${nom} » en échec`, e));
  await Promise.all([
    prudemment("synchronisation GitHub", () => etapes.synchroniser(env, maintenant)),
    (async () => {
      await prudemment("veille des resets", () => etapes.veillerResets(env, maintenant));
      await prudemment("envoi des notifications", () => etapes.envoyerEnAttente(env, maintenant));
    })(),
  ]);
}

export default {
  fetch: app.fetch,
  async scheduled(_evenement, env, ctx) {
    ctx.waitUntil(tacheMinuterie(env, new Date()));
  },
} satisfies ExportedHandler<Env>;
