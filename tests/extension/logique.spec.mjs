import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// La logique de l'extension est un script classique (chargé tel quel par Chrome) : on l'évalue dans un bac à sable.
const bac = { globalThis: {}, URL }; // URL existe dans Chrome, pas dans un bac à sable vide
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

// --- Fenêtre de l'extension : anneaux et fraîcheur ---

test("% utilisés : réinitialisée 0, bloquée 100, inconnue null (jamais 0)", () => {
  assert.equal(L.utilisePct({ reste: 78.4, etat: "normal" }), 22);
  assert.equal(L.utilisePct({ reste: 100, etat: "plein" }), 0);
  assert.equal(L.utilisePct({ reste: 0, etat: "bloque" }), 100);
  assert.equal(L.utilisePct({ reste: null, etat: "inconnu" }), null);
  assert.equal(L.utilisePct(null), null);
});

test("retour : court et long", () => {
  const proche = { reste: 50, etat: "normal", reinit: { relatif: "dans 4 h", heure: "17 h", jour: "jeu." } };
  const loin = { reste: 50, etat: "normal", reinit: { relatif: "dans 2 jours", heure: "21 h 30", jour: "ven." } };
  assert.equal(L.retourCourt(proche), "4 h");
  assert.equal(L.retourCourt(loin), "ven.");
  assert.equal(L.retourCourt({ reste: 100, etat: "plein", reinit: proche.reinit }), null);
  assert.equal(L.retourCourt({ reste: 50, etat: "normal" }), null);
  assert.equal(L.retourLong(proche), "revient dans 4 h (à 17 h)");
  assert.equal(L.retourLong(loin), "revient dans 2 jours (ven. à 21 h 30)");
  assert.equal(L.retourLong({ reste: 100, etat: "plein" }), "déjà réinitialisée");
});

test("fenêtres des anneaux : session et semaine (Claude), Gemini 5 h et semaine (Google)", () => {
  const c = L.fenetresPrincipales({ type: "claude", fenetres: [{ fenetre: "semaine · Sonnet" }, { fenetre: "semaine" }, { fenetre: "session" }] });
  assert.equal(c.cinq.fenetre, "session");
  assert.equal(c.semaine.fenetre, "semaine");
  assert.deepEqual(c.autres.map((f) => f.fenetre), ["semaine · Sonnet"]);
  const g = L.fenetresPrincipales({ type: "google", fenetres: [{ fenetre: "Gemini · semaine" }] });
  assert.equal(g.cinq, null);
  assert.equal(g.semaine.fenetre, "Gemini · semaine");
  assert.deepEqual(L.fenetresPrincipales(null), { cinq: null, semaine: null, autres: [] });
});

test("fraîcheur : la lecture la plus récente du compte", () => {
  const il = (min) => new Date(M - min * 60_000).toISOString();
  assert.deepEqual(L.fraicheur([{ majLe: il(200) }, { majLe: il(12) }], M), { niveau: "frais", depuisMin: 12, le: M - 12 * 60_000 });
  assert.equal(L.fraicheur([{ majLe: il(181) }], M).niveau, "vieux");
  assert.equal(L.fraicheur([{ majLe: il(24 * 60 + 1) }], M).niveau, "perime");
  assert.deepEqual(L.fraicheur([], M), { niveau: "jamais", depuisMin: null, le: null });
  assert.equal(L.fraicheur([{ majLe: "n'importe quoi" }], M).niveau, "jamais");
});

test("depuis quand, en clair", () => {
  assert.equal(L.depuisTexte(0), "à l'instant");
  assert.equal(L.depuisTexte(12), "il y a 12 min");
  assert.equal(L.depuisTexte(200), "il y a 3 h 20");
  assert.equal(L.depuisTexte(62), "il y a 1 h");
  assert.equal(L.depuisTexte(15 * 60 + 40), "il y a 15 h");
  assert.equal(L.depuisTexte(3 * 24 * 60), "il y a 3 jours");
  assert.equal(L.depuisTexte(null), "jamais");
});

test("moment de la lecture : aujourd'hui, hier, ou la date", () => {
  // M = 3 déc. 2026, 12 h à Montréal.
  const f = "America/Montreal";
  assert.equal(L.momentTexte(Date.parse("2026-12-03T14:05:00Z"), M, f), "aujourd'hui à 9 h 05");
  assert.equal(L.momentTexte(Date.parse("2026-12-03T03:00:00Z"), M, f), "hier à 22 h");
  assert.match(L.momentTexte(Date.parse("2026-12-01T14:30:00Z"), M, f), /^mar\.? 1 déc\.? à 9 h 30$/);
});

test("adresse à ouvrir : https seulement", () => {
  assert.equal(L.adresseSure("https://claude.ai/new"), "https://claude.ai/new");
  assert.equal(L.adresseSure("javascript:alert(1)"), null);
  assert.equal(L.adresseSure("chrome://settings"), null);
  assert.equal(L.adresseSure(null), null);
});

test("retour de la semaine : jours (par défaut), jours et heures, heures, jour, jour et heure", () => {
  const dans = (min) => ({ reste: 40, etat: "normal", reinit: { relatif: "dans 3 jours", heure: "21 h", jour: "ven.", le: new Date(M + min * 60_000).toISOString() } });
  const f60 = dans(60 * 60);
  assert.equal(L.retourSemaine(f60, "jours", M), "3 jours"); // 2,5 jours, arrondi
  assert.equal(L.retourSemaine(f60, undefined, M), "3 jours");
  assert.equal(L.retourSemaine(f60, "bidon", M), "3 jours");
  assert.equal(L.retourSemaine(f60, "joursHeures", M), "2 j 12 h");
  assert.equal(L.retourSemaine(f60, "heures", M), "60 h");
  assert.equal(L.retourSemaine(f60, "jour", M), "ven.");
  assert.equal(L.retourSemaine(f60, "jourHeure", M), "ven. 21 h");
  assert.equal(L.retourSemaine(dans(30 * 60), "jours", M), "1 jour");
  assert.equal(L.retourSemaine(dans(72 * 60), "joursHeures", M), "3 j");
  // À moins de 24 h : la durée, sauf « jour et heure ».
  assert.equal(L.retourSemaine(dans(5 * 60), "jours", M), "5 h");
  assert.equal(L.retourSemaine(dans(5 * 60), "jour", M), "5 h");
  assert.equal(L.retourSemaine(dans(29), "heures", M), "29 min");
  assert.equal(L.retourSemaine(dans(5 * 60), "jourHeure", M), "ven. 21 h");
  // Réinitialisée ou sans heure de retour : rien.
  assert.equal(L.retourSemaine({ reste: 100, etat: "plein", reinit: f60.reinit }, "jours", M), null);
  assert.equal(L.retourSemaine({ reste: 40, etat: "normal" }, "jours", M), null);
  // Atelier plus ancien (sans heure exacte) : le texte qu'il donne.
  const ancien = { reste: 40, etat: "normal", reinit: { relatif: "dans 3 jours", heure: "21 h", jour: "ven." } };
  assert.equal(L.retourSemaine(ancien, "jours", M), "3 jours");
  assert.equal(L.retourSemaine(ancien, "jour", M), "ven.");
  assert.deepEqual([...brut.FORMATS_SEMAINE], ["jours", "joursHeures", "heures", "jour", "jourHeure"]);
});

test("retour en clair, plus précis avec l'heure exacte", () => {
  const f = { reste: 40, etat: "normal", reinit: { relatif: "dans 3 jours", heure: "21 h", jour: "ven.", le: new Date(M + 60 * 3_600_000).toISOString() } };
  assert.equal(L.retourLong(f, M), "revient dans 2 j 12 h (ven. à 21 h)");
  const proche = { reste: 40, etat: "normal", reinit: { relatif: "dans 3 h", heure: "15 h", jour: "jeu.", le: new Date(M + 3 * 3_600_000).toISOString() } };
  assert.equal(L.retourLong(proche, M), "revient dans 3 h (à 15 h)");
});
