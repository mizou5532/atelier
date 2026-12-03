import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// La logique de l'extension est un script classique (chargé tel quel par Chrome) : on l'évalue dans un bac à sable.
const bac = { globalThis: {} };
bac.globalThis = bac;
vm.runInNewContext(readFileSync(new URL("../../extension/logique.js", import.meta.url), "utf8"), bac);
const brut = bac.AtelierLogique;
// Les objets créés dans le bac à sable viennent d'un autre « royaume » : on les recopie avant de les comparer.
const copie = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const L = Object.fromEntries(Object.entries(brut).map(([nom, f]) => [nom, (...a) => copie(f(...a))]));
const M = Date.parse("2026-12-03T17:00:00Z");

test("usage claude.ai : fenêtres, reste et réinitialisation", () => {
  const r = L.lireUsageClaude({
    five_hour: { utilization: 22, resets_at: "2026-12-03T19:00:00Z" },
    seven_day: { utilization: 52.5, resets_at: "2026-12-04T15:00:00.000000+00:00" },
    seven_day_sonnet: { utilization: 10, resets_at: null },
    seven_day_opus: null,
  }, M);
  assert.deepEqual(JSON.parse(JSON.stringify(r.fenetres)), [
    { fenetre: "session", reste: 78, reinit_le: Date.parse("2026-12-03T19:00:00Z") / 1000 },
    { fenetre: "semaine", reste: 47.5, reinit_le: Date.parse("2026-12-04T15:00:00Z") / 1000 },
    { fenetre: "semaine · Sonnet", reste: 90, reinit_le: null },
  ]);
  assert.equal(r.avecResets, false);
});

test("usage claude.ai sans five_hour : rien n'est inventé", () => {
  const r = L.lireUsageClaude({ seven_day: { utilization: 5, resets_at: "2026-12-04T15:00:00Z" } }, M);
  assert.deepEqual(r.fenetres.map((f) => f.fenetre), ["semaine"]);
  assert.deepEqual(L.lireUsageClaude(null, M).fenetres.length, 0);
  assert.deepEqual(L.lireUsageClaude({ five_hour: { utilization: "x" } }, M).fenetres.length, 0);
});

test("resets gratuits (cedar_ember) : seulement ceux qui sont utilisables maintenant", () => {
  const r = L.lireUsageClaude({ cedar_ember: { eligible: true, grants: [
    { resets_left: 1, resets_total: 1, starts_at: "2026-11-10T19:00:00Z", ends_at: "2026-12-10T22:00:00Z", paused: false },
    { resets_left: 0, resets_total: 1, ends_at: "2026-12-10T22:00:00Z" },
    { resets_left: 1, ends_at: "2026-12-01T00:00:00Z" },
    { resets_left: 1, starts_at: "2026-12-20T00:00:00Z" },
    { resets_left: 2, paused: true },
  ] } }, M);
  assert.equal(r.avecResets, true);
  assert.deepEqual(JSON.parse(JSON.stringify(r.resetsDisponibles)), [{ expire_le: Date.parse("2026-12-10T22:00:00Z") / 1000 }]);
});

test("courriel du compte dans une réponse de claude.ai", () => {
  assert.equal(L.trouverCourriel({ email_address: "Un@Exemple.ca", uuid: "x" }), "un@exemple.ca");
  assert.equal(L.trouverCourriel({ account: { memberships: [], email_address: "deux@exemple.ca" } }), "deux@exemple.ca");
  assert.equal(L.trouverCourriel({ a: { b: { c: { d: { e: { email_address: "loin@exemple.ca" } } } } } }), null);
  assert.equal(L.trouverCourriel({ email_address: "pas un courriel" }), null);
});

// Le panneau « View Usage » d'Antigravity, tel que sur la capture du propriétaire (3 décembre 2026).
const PANNEAU = `Usage
Gemini Models
Weekly limit
Resets in 5d 12h
79% left
5h limit
100% left
Claude and GPT models
Weekly limit
Resets in 1d 20h
99% left
5h limit
100% left`;

test("panneau Antigravity : deux groupes, semaine et 5 h", () => {
  const r = L.lirePanneauAntigravity(PANNEAU, M);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), [
    { fenetre: "Gemini · semaine", reste: 79, reinit_le: (M + (5 * 24 + 12) * 3_600_000) / 1000 },
    { fenetre: "Gemini · 5 h", reste: 100, reinit_le: null },
    { fenetre: "Claude et GPT · semaine", reste: 99, reinit_le: (M + 44 * 3_600_000) / 1000 },
    { fenetre: "Claude et GPT · 5 h", reste: 100, reinit_le: null },
  ]);
});

test("panneau Antigravity : ordre différent, minutes, texte sur une ligne, français", () => {
  const r = L.lirePanneauAntigravity("Gemini Models\nWeekly limit 12.5% left Resets in 3h 20m\n5h limit\n0% left\nResets in 45m", M);
  assert.deepEqual(r.map((x) => [x.fenetre, x.reste, x.reinit_le]), [
    ["Gemini · semaine", 12.5, (M + 200 * 60_000) / 1000],
    ["Gemini · 5 h", 0, (M + 45 * 60_000) / 1000],
  ]);
  const fr = L.lirePanneauAntigravity("Modèles Gemini\nLimite hebdomadaire\n60 % restant\nRéinitialisation dans 2 j 3 h", M);
  assert.deepEqual(fr.map((x) => [x.fenetre, x.reste, x.reinit_le]), [["Gemini · semaine", 60, (M + 51 * 3_600_000) / 1000]]);
  assert.deepEqual(L.lirePanneauAntigravity("Usage\nrien d'utile", M), []);
});

test("courriel dans un texte", () => {
  assert.equal(L.courrielDansTexte("Compte Google : Tom (tom.b@gmail.com)"), "tom.b@gmail.com");
  assert.equal(L.courrielDansTexte("aucun"), null);
});

test("envoi : au plus une fois par minute, signe de vie toutes les 15 min", () => {
  assert.equal(L.doitEnvoyer(undefined, "a", M), true);
  assert.equal(L.doitEnvoyer({ empreinte: "a", quand: M - 30_000 }, "b", M), false);
  assert.equal(L.doitEnvoyer({ empreinte: "a", quand: M - 90_000 }, "b", M), true);
  assert.equal(L.doitEnvoyer({ empreinte: "a", quand: M - 90_000 }, "a", M), false);
  assert.equal(L.doitEnvoyer({ empreinte: "a", quand: M - 16 * 60_000 }, "a", M), true);
});

test("empreinte : les secondes de la réinitialisation ne comptent pas", () => {
  const a = L.empreinteLecture({ fenetres: [{ fenetre: "Gemini · semaine", reste: 79, reinit_le: 100 }] });
  const b = L.empreinteLecture({ fenetres: [{ fenetre: "Gemini · semaine", reste: 79, reinit_le: 160 }] });
  assert.equal(a, b);
  assert.notEqual(a, L.empreinteLecture({ fenetres: [{ fenetre: "Gemini · semaine", reste: 78, reinit_le: 100 }] }));
});

test("témoins de session : sans ceux de Cloudflare", () => {
  const t = [{ name: "sessionKey" }, { name: "lastActiveOrg" }, { name: "__cf_bm" }, { name: "cf_clearance" }, { name: "_cfuvid" }];
  assert.deepEqual(L.temoinsDeSession(t).map((x) => x.name), ["sessionKey", "lastActiveOrg"]);
});

test("adresse de compte Google", () => {
  assert.equal(L.adresseCompteGoogle("g1@gmail.com", "https://antigravity.google.com/remote"),
    "https://accounts.google.com/AccountChooser?Email=g1%40gmail.com&continue=https%3A%2F%2Fantigravity.google.com%2Fremote");
});

test("versions : la plus récente", () => {
  assert.equal(L.versionPlusRecente("1.1.0", "1.0.1"), true);
  assert.equal(L.versionPlusRecente("1.0.10", "1.0.9"), true);
  assert.equal(L.versionPlusRecente("1.0.1", "1.0.1"), false);
  assert.equal(L.versionPlusRecente("1.0.0", "1.2"), false);
  assert.equal(L.versionPlusRecente("pas une version", "1.0.0"), false);
});
