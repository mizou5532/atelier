import { Hono } from "hono";
import { z } from "zod";
import type { Contexte } from "../index";
import { clePubliqueVapid, planifier } from "../push";
import { corps, invalide } from "./outils";

export const routesNotifications = new Hono<Contexte>();

routesNotifications.get("/notifications/cle", (c) => {
  try {
    return c.json({ cle: c.env.VAPID_CLE ? clePubliqueVapid(JSON.parse(c.env.VAPID_CLE)) : null });
  } catch {
    return c.json({ cle: null });
  }
});

const b64url = z.string().regex(/^[A-Za-z0-9_-]+$/).max(200);
const adresse = z.string().url().max(1000).refine((u) => u.startsWith("https://"));

routesNotifications.post("/notifications/abonnement", async (c) => {
  const b = await corps(c, z.object({ endpoint: adresse, keys: z.object({ p256dh: b64url, auth: b64url }).passthrough() }).passthrough());
  if (!b) return invalide(c);
  await c.env.DB.prepare("INSERT INTO abonnements_push (endpoint, p256dh, auth, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth")
    .bind(b.endpoint, b.keys.p256dh, b.keys.auth, new Date().toISOString()).run();
  return c.body(null, 204);
});

routesNotifications.delete("/notifications/abonnement", async (c) => {
  const b = await corps(c, z.object({ endpoint: adresse }).strict());
  if (!b) return invalide(c);
  await c.env.DB.prepare("DELETE FROM abonnements_push WHERE endpoint = ?").bind(b.endpoint).run();
  return c.body(null, 204);
});

routesNotifications.post("/notifications/essai", async (c) => {
  await planifier(c.env.DB, { titre: "Test d'Atelier", corps: "Les notifications fonctionnent sur cet appareil.", urgent: true }, new Date());
  return c.body(null, 204);
});
