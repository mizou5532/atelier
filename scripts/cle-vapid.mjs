#!/usr/bin/env node
// Crée la clé privée des notifications web d'Atelier (VAPID) et l'affiche en JWK.
// Usage (une seule fois) : node scripts/cle-vapid.mjs | npx wrangler secret put VAPID_CLE
// La clé ne doit jamais aller dans Git ni dans une conversation.
const paire = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = await crypto.subtle.exportKey("jwk", paire.privateKey);
process.stdout.write(JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }));
