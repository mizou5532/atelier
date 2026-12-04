// Capture des quotas Claude, comme quelqu'un qui se sert vraiment de claude.ai.
// Un faux claude.ai en HTTPS local répond en vrai flux, morceau par morceau (SSE, trames Connect protobuf ou JSON),
// et la page est une petite appli : on y tape des messages, on navigue vers Paramètres → Utilisation sans recharger,
// on arrête une réponse, on change de compte… Pendant ce temps : Atelier qui tombe, l'extension mise à jour, deux onglets.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createServer as serveurTcp } from "node:net";
import { createServer as serveurHttps } from "node:https";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "./outils.mjs";

const CHROME_COMPLET = "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
const ORG_A = "5c0ffee0-aaaa-4aaa-8aaa-00000000000a";
const ORG_B = "5c0ffee0-bbbb-4bbb-8bbb-00000000000b";
const COMPTES = { A: { courriel: "a@exemple.ca", org: ORG_A }, B: { courriel: "b@exemple.ca", org: ORG_B } };
const SECRET = "Mon secret de conversation 7319";
const REPONSE = "Voici la réponse de Claude. On parle ici de message_limit et de \"windows\", de 5h et de 7d, sans que ce soit un quota.";

let contexte, travailleur, idExtension, dossier, ext, atelier, claude, portDebogage;
const recus = []; // ce qu'Atelier a reçu
const heuresRecues = []; // et quand
let modeAtelier = "ok"; // ok | coupe | cadenas | panne
// L'utilisation de chaque compte, en % (comme le serveur de claude.ai la connaît). Chaque message en consomme un peu.
const usage = { [ORG_A]: { cinq: 22, semaine: 41, sonnet: 10 }, [ORG_B]: { cinq: 5, semaine: 70, sonnet: 30 } };
const reglages = { flux: "sse", usage: "fetch", envoi: "fetch", lent: false, delaiCompte: 0 };
const erreursPage = [];

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const auHasard = (min, max) => min + Math.floor(Math.random() * (max - min));
const humain = () => pause(auHasard(60, 350));
const attendre = async (condition, ms = 10_000, quoi = "") => {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { const v = await condition(); if (v) return v; await pause(100); }
  throw new Error(`délai dépassé ${quoi}`);
};
const stockage = async (...cles) => travailleur.evaluate((c) => chrome.storage.local.get(c), cles);
/** Ce que la page Utilisation et le flux montrent : % restants, comme Atelier les garde. */
const reste = (org, f) => Math.round((100 - usage[org][f]) * 10) / 10;
const lectureDe = (courriel) => [...recus].reverse().find((r) => r.type === "claude" && r.courriel === courriel);
const valeur = (lecture, fenetre) => lecture && (lecture.fenetres.find((f) => f.fenetre === fenetre) || {}).reste;

/** Remet l'extension à zéro entre deux scénarios (la pause de 15 s entre deux envois d'un même compte comprise). */
async function remettre() {
  // D'abord laisser finir l'envoi en cours du scénario d'avant : l'extension note « envoyé » après la réponse d'Atelier,
  // donc après que le scénario a vu la lecture arriver. Effacé trop tôt, ce « envoyé » réapparaîtrait et ferait attendre
  // la première lecture du scénario suivant (pause de 15 s).
  await attendre(async () => Object.keys((await stockage("aEnvoyer")).aEnvoyer || {}).length === 0, 3_000).catch(() => undefined);
  await pause(400);
  modeAtelier = "ok";
  Object.assign(reglages, { flux: "sse", usage: "fetch", envoi: "fetch", lent: false, delaiCompte: 0 });
  await travailleur.evaluate(() => chrome.storage.local.set({ envois: {}, aEnvoyer: {}, captures: [], claudeOrgEnAttente: {}, etat: {} }));
  recus.length = 0;
  heuresRecues.length = 0;
}

/**
 * Oublie « déjà envoyé » (pour ne pas attendre la pause de 15 s entre deux envois d'un même compte), mais seulement
 * une fois l'envoi en cours noté jusqu'au bout : l'extension écrit « envoyé » après la réponse d'Atelier.
 */
async function oublierEnvois() {
  await attendre(async () => {
    const { envois, aEnvoyer } = await stockage("envois", "aEnvoyer");
    return Object.keys(aEnvoyer || {}).length === 0 && Object.keys(envois || {}).length > 0;
  }, 5_000, "envoi noté par l'extension");
  await travailleur.evaluate(() => chrome.storage.local.set({ envois: {} }));
}

async function seConnecter(qui) {
  const { org } = COMPTES[qui];
  await contexte.addCookies([
    { name: "sessionKey", value: qui, domain: ".claude.ai", path: "/", secure: true, httpOnly: true, sameSite: "Lax" },
    { name: "lastActiveOrg", value: org, domain: ".claude.ai", path: "/", secure: true, sameSite: "Lax" },
  ]);
}

async function nouvellePage() {
  const page = await contexte.newPage();
  page.on("pageerror", (e) => erreursPage.push(`${page.url()} : ${e.message}`));
  return page;
}

/** Comme une personne : clique dans la zone, tape (pas trop vite), puis Entrée ou le bouton Envoyer. */
async function ecrireEtEnvoyer(page, texte, { bouton = false } = {}) {
  const avant = Number((await page.locator("body").getAttribute("data-envois")) || 0);
  await page.click("#saisie");
  await page.keyboard.type(texte, { delay: auHasard(5, 25) });
  await humain();
  if (bouton) await page.click("#envoyer");
  else await page.keyboard.press("Enter");
  return avant + 1;
}
const reponseFinie = (page, n) => page.waitForFunction((x) => Number(document.body.dataset.envois || 0) >= x, n, { timeout: 15_000 });

// --- Le faux claude.ai --------------------------------------------------------------------------------------

const PAGE = (modes) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Claude</title></head><body>
<nav><a href="/new" id="nouveau">Nouvelle conversation</a> <a href="/settings/usage" id="utilisation">Paramètres · Utilisation</a>
<a href="/settings/members" id="membres">Membres</a></nav>
<main id="vue">Chargement…</main>
<script>
(() => {
  const MODES = ${JSON.stringify(modes)};
  const $ = (id) => document.getElementById(id);
  // Comme claude.ai : l'organisation vient d'un témoin, et le compte est demandé en même temps que le reste.
  const org = (document.cookie.match(/lastActiveOrg=([^;]+)/) || [])[1];
  fetch("/api/account").then((r) => r.json()).then((c) => { document.body.dataset.compte = c.email_address; });
  let envois = 0, controle = null, conversation = null;

  async function vueUsage() {
    $("vue").innerHTML = "<h1>Utilisation</h1><p id='barres'>…</p>";
    const url = "/api/organizations/" + org + "/usage";
    let d;
    if (MODES.usage === "xhr") d = await new Promise((ok) => { const x = new XMLHttpRequest(); x.open("GET", url); x.responseType = "json"; x.onload = () => ok(x.response); x.send(); });
    else if (MODES.usage === "request") d = await (await fetch(new Request(url, { credentials: "include" }))).json();
    else d = await (await fetch(url)).json();
    $("barres").textContent = "Session actuelle : " + d.five_hour.utilization + " % utilisés · Toute la semaine : " + d.seven_day.utilization + " % utilisés";
    document.body.dataset.usage = String(Number(document.body.dataset.usage || 0) + 1);
  }
  async function vueMembres() {
    $("vue").innerHTML = "<h1>Membres</h1><ul id='liste'></ul>";
    const d = await (await fetch("/api/organizations/" + org + "/members")).json();
    for (const m of d) { const li = document.createElement("li"); li.textContent = m.account.email_address; $("liste").append(li); }
    document.body.dataset.membres = "1";
  }
  function vueChat() {
    conversation = crypto.randomUUID();
    $("vue").innerHTML = "<div id='fil'></div><textarea id='saisie' placeholder='Écris à Claude'></textarea>"
      + "<button id='envoyer'>Envoyer</button><button id='arreter'>Arrêter</button><p id='quota'></p>";
    $("envoyer").onclick = envoyer;
    $("arreter").onclick = () => controle && controle.abort();
    $("saisie").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); envoyer(); } });
  }
  async function envoyer() {
    const texte = $("saisie").value.trim();
    if (!texte) return;
    $("saisie").value = "";
    const moi = document.createElement("p"); moi.className = "moi"; moi.textContent = texte; $("fil").append(moi);
    const bulle = document.createElement("p"); bulle.className = "claude"; $("fil").append(bulle);
    const url = "/api/organizations/" + org + "/chat_conversations/" + conversation + "/completion";
    controle = new AbortController();
    const init = { method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify({ prompt: texte }), signal: controle.signal };
    try {
      const r = MODES.envoi === "request" ? await fetch(new Request(url, init)) : await fetch(url, init);
      if (!r.ok) { bulle.textContent = "Erreur " + r.status; if (r.status === 429) $("quota").textContent = "Tu as atteint ta limite."; return; }
      const type = r.headers.get("content-type") || "";
      const lecteur = r.body.getReader();
      const dec = new TextDecoder();
      let tampon = "";
      for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        if (!type.includes("event-stream")) { bulle.textContent += "·"; continue; }
        tampon += dec.decode(value, { stream: true });
        const blocs = tampon.split(/\\r?\\n\\r?\\n/);
        tampon = blocs.pop();
        for (const b of blocs) {
          const ligne = b.split(/\\r?\\n/).find((l) => l.startsWith("data:"));
          if (!ligne) continue;
          const d = JSON.parse(ligne.slice(5));
          if (d.type === "content_block_delta") bulle.textContent += d.delta.text;
          if (d.type === "message_limit" && d.message_limit.windows) $("quota").textContent = "5 h : " + Math.round(d.message_limit.windows["5h"].utilization * 100) + " % utilisés";
        }
      }
    } catch (e) {
      bulle.textContent += e.name === "AbortError" ? " [arrêté]" : " [erreur]";
    } finally {
      envois++;
      document.body.dataset.envois = String(envois);
    }
  }
  function route() {
    const p = location.pathname;
    if (p.startsWith("/settings/usage")) return vueUsage();
    if (p.startsWith("/settings/members")) return vueMembres();
    vueChat();
  }
  document.querySelector("nav").addEventListener("click", (e) => {
    const a = e.target.closest("a"); if (!a) return;
    e.preventDefault(); history.pushState({}, "", a.getAttribute("href")); route();
  });
  addEventListener("popstate", route);
  route();
})();
</script></body></html>`;

// Protobuf, à la main (comme les trames de la nouvelle interface).
const varint = (n) => { const o = []; while (n > 127) { o.push((n % 128) | 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); };
const champ = (num, type, charge) => Buffer.concat([varint(num * 8 + type), charge]);
const pbN = (num, v) => champ(num, 0, varint(v));
const pbD = (num, v) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return champ(num, 1, b); };
const pbM = (num, ...parts) => { const c = Buffer.concat(parts); return champ(num, 2, Buffer.concat([varint(c.length), c])); };
const pbT = (num, s) => pbM(num, Buffer.from(s));
const trame = (charge, drapeau = 0) => { const t = Buffer.alloc(5); t[0] = drapeau; t.writeUInt32BE(charge.length, 1); return Buffer.concat([t, charge]); };

const dansS = (h) => Math.floor(Date.now() / 1000) + h * 3600;
function fenetresFlux(org) {
  const u = usage[org];
  return {
    "5h": { status: u.cinq >= 100 ? "exceeded_limit" : "within_limit", resets_at: dansS(3), utilization: u.cinq / 100 },
    "7d": { status: "within_limit", resets_at: dansS(72), utilization: u.semaine / 100 },
  };
}
const limiteSse = (org) => ({ type: "message_limit", message_limit: { type: "within_limit", resetsAt: null, remaining: null, perModelLimit: null,
  representativeClaim: "five_hour", overageDisabledReason: null, overageInUse: false, windows: fenetresFlux(org) } });

async function ecrireLentement(res, morceaux, delai) {
  for (const m of morceaux) {
    if (res.destroyed || res.writableEnded) return false;
    res.write(m);
    await pause(delai);
  }
  return !res.destroyed;
}

async function repondreFlux(req, res, org) {
  const mots = REPONSE.split(" ");
  const delai = reglages.lent ? 300 : 15;
  const u = usage[org];
  u.cinq = Math.min(100, u.cinq + 3); u.semaine = Math.min(100, u.semaine + 1); // ce message consomme du quota
  const mode = reglages.flux;

  if (mode === "429") {
    const limite = { type: "exceeded_limit", resetsAt: dansS(1), remaining: 0, perModelLimit: false, representativeClaim: "five_hour", windows: fenetresFlux(org) };
    limite.windows["5h"].status = "exceeded_limit";
    return res.writeHead(429, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: JSON.stringify(limite) } }));
  }

  if (mode.startsWith("sse") || mode.startsWith("ancien")) {
    const nl = mode === "sse-crlf" ? "\r\n" : "\n";
    const ev = (nom, d) => `event: ${nom}${nl}data: ${JSON.stringify(d)}${nl}${nl}`;
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
    res.write(ev("message_start", { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", content: [] } }));
    res.write(ev("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }));
    if (!await ecrireLentement(res, mots.map((m) => ev("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `${m} ` } })), delai)) return;
    res.write(ev("content_block_stop", { type: "content_block_stop", index: 0 }));
    res.write(ev("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" } }));
    let limite;
    if (mode === "ancien") limite = { type: "message_limit", message_limit: { type: "within_limit", resetsAt: null, remaining: null, perModelLimit: null } };
    else if (mode === "ancien-depasse") limite = { type: "message_limit", message_limit: { type: "exceeded_limit", resetsAt: dansS(2), remaining: 0, perModelLimit: null, representativeClaim: "five_hour" } };
    else limite = limiteSse(org);
    const texte = ev("message_limit", limite);
    const coupe = Math.floor(texte.length / 2); // l'événement arrive en deux morceaux, coupé au milieu du JSON
    res.write(texte.slice(0, coupe)); await pause(60); res.write(texte.slice(coupe));
    res.write(ev("message_stop", { type: "message_stop" }));
    return res.end();
  }

  // Nouvelle interface : trames Connect.
  const json = mode === "connect-json";
  const gzip = mode === "proto-gzip";
  res.writeHead(200, { "content-type": json ? "application/connect+json" : "application/connect+proto", ...(gzip ? { "connect-content-encoding": "gzip" } : {}) });
  const emballer = (charge) => (gzip ? trame(gzipSync(charge), 1) : trame(charge));
  const texteTrames = mots.map((m, i) => (json ? trame(Buffer.from(JSON.stringify({ delta: { text: `${m} ` } }))) : emballer(Buffer.concat([pbN(1, i), pbM(2, pbT(1, `${m} `))]))));
  if (!await ecrireLentement(res, texteTrames, delai)) return;
  let limite;
  if (json) {
    const w = fenetresFlux(org);
    limite = trame(Buffer.from(JSON.stringify({ event: { messageLimit: { type: "within_limit", windows: {
      "5h": { status: w["5h"].status, resetsAt: new Date(w["5h"].resets_at * 1000).toISOString(), utilization: w["5h"].utilization },
      "7d": { status: w["7d"].status, resetsAt: new Date(w["7d"].resets_at * 1000).toISOString(), utilization: w["7d"].utilization } } } } })));
  } else if (mode === "proto-inconnu") { // un quota passe, mais sous une forme que l'extension ne connaît pas
    limite = emballer(Buffer.concat([pbN(1, 99), pbM(13, pbT(1, "5h"), pbM(2, pbT(7, "rouge"))), pbM(13, pbT(1, "7d"), pbM(2, pbT(7, "vert")))]));
  } else {
    const w = fenetresFlux(org);
    const entree = (cle) => pbM(13, pbT(1, cle), pbM(2, pbD(1, w[cle].utilization), pbN(2, w[cle].resets_at), pbT(3, w[cle].status)));
    limite = emballer(Buffer.concat([pbN(1, mots.length), pbM(20, pbT(1, "within_limit"), entree("5h"), entree("7d"))]));
  }
  res.write(limite.subarray(0, 3)); await pause(50); res.write(limite.subarray(3)); // en-tête de trame coupé en deux
  res.write(trame(Buffer.from("{}"), 2)); // fin du flux
  res.end();
}

function claudeAi(req, res) {
  const url = new URL(req.url, "https://claude.ai");
  const temoins = Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map((t) => t.split("=")));
  const qui = COMPTES[temoins.sessionKey];
  const json = (statut, corps) => res.writeHead(statut, { "content-type": "application/json" }).end(JSON.stringify(corps));
  let corps = "";
  req.on("data", (m) => (corps += m)).on("end", async () => {
    if (url.pathname.startsWith("/api/")) {
      if (!qui) return json(401, { type: "error", error: { type: "authentication_error" } });
      if (url.pathname === "/api/account") {
        await pause(reglages.delaiCompte);
        return json(200, { uuid: "u-1", email_address: qui.courriel, full_name: "Moi", memberships: [{ organization: { uuid: qui.org, name: "Perso" }, role: "admin" }] });
      }
      const m = url.pathname.match(/^\/api\/organizations\/([^/]+)\/(.+)$/);
      if (!m) return json(404, {});
      if (m[1] !== qui.org) return json(403, { type: "error", error: { type: "permission_error" } }); // une autre session ne lit pas cette organisation
      const u = usage[m[1]];
      if (m[2] === "usage") {
        return json(200, { five_hour: { utilization: u.cinq, resets_at: new Date(dansS(3) * 1000).toISOString() },
          seven_day: { utilization: u.semaine, resets_at: new Date(dansS(72) * 1000).toISOString() },
          seven_day_sonnet: { utilization: u.sonnet, resets_at: new Date(dansS(72) * 1000).toISOString() }, seven_day_opus: null, extra_usage: null });
      }
      if (m[2] === "members") return json(200, [{ account: { email_address: "collegue@autre.ca", full_name: "Collègue" }, role: "user" }, { account: { email_address: qui.courriel }, role: "admin" }]);
      if (/^chat_conversations\/[^/]+\/completion$/.test(m[2]) && req.method === "POST") return repondreFlux(req, res, m[1]);
      return json(404, {});
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE({ usage: reglages.usage, envoi: reglages.envoi }));
  });
}

// --- Démarrage ----------------------------------------------------------------------------------------------

before(async () => {
  atelier = createServer((req, res) => {
    let corps = "";
    req.on("data", (m) => (corps += m)).on("end", () => {
      if (req.method === "POST" && req.url === "/api/quotas/lecture") {
        if (modeAtelier === "coupe") return req.socket.destroy(); // Atelier injoignable
        recus.push(JSON.parse(corps));
        heuresRecues.push(Date.now());
        if (modeAtelier === "cadenas") return res.writeHead(302, { location: "https://equipe.cloudflareaccess.com/login" }).end();
        if (modeAtelier === "panne") return res.writeHead(503).end();
        return res.writeHead(204).end();
      }
      res.writeHead(404).end();
    });
  });
  await new Promise((r) => atelier.listen(0, "127.0.0.1", r));

  dossier = mkdtempSync(join(tmpdir(), "atelier-captures-"));
  const cle = join(dossier, "cle.pem");
  const certificat = join(dossier, "certificat.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=claude.ai", "-addext", "subjectAltName=DNS:claude.ai",
    "-keyout", cle, "-out", certificat, "-days", "2"], { stdio: "ignore" });
  claude = serveurHttps({ key: readFileSync(cle), cert: readFileSync(certificat) }, claudeAi);
  await new Promise((r) => claude.listen(0, "127.0.0.1", r));

  ext = join(dossier, "extension");
  cpSync(new URL("../../extension", import.meta.url).pathname, ext, { recursive: true });
  const manifeste = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
  manifeste.host_permissions.push("http://127.0.0.1/*");
  writeFileSync(join(ext, "manifest.json"), JSON.stringify(manifeste));

  // Un port libre pour l'outil de débogage de Chrome : il sert à « mettre à jour » l'extension comme le ferait Chrome.
  portDebogage = await new Promise((r) => { const s = serveurTcp().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  contexte = await chromium.launchPersistentContext("", {
    headless: false,
    ignoreHTTPSErrors: true,
    ...(existsSync(CHROME_COMPLET) ? { executablePath: CHROME_COMPLET } : {}),
    args: ["--headless=new", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
      `--host-resolver-rules=MAP claude.ai 127.0.0.1:${claude.address().port}`, "--ignore-certificate-errors",
      "--no-proxy-server", // claude.ai = le faux serveur local, jamais le vrai
      "--enable-unsafe-extension-debugging", `--remote-debugging-port=${portDebogage}`],
  });
  travailleur = contexte.serviceWorkers()[0] ?? await contexte.waitForEvent("serviceworker");
  idExtension = new URL(travailleur.url()).host;
  await travailleur.evaluate((a) => chrome.storage.local.set({ options: { atelier: a } }), `http://127.0.0.1:${atelier.address().port}`);
  await seConnecter("A");
});

after(async () => {
  await contexte?.close();
  atelier?.close();
  claude?.close();
  if (dossier) rmSync(dossier, { recursive: true, force: true });
});

// --- Les scénarios ------------------------------------------------------------------------------------------

test("page Utilisation ouverte directement : les 3 limites partent au bon compte", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/settings/usage");
  await page.waitForSelector("body[data-usage='1']");
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "lecture de la page Utilisation");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  assert.equal(valeur(lecture, "semaine"), reste(ORG_A, "semaine"));
  assert.equal(valeur(lecture, "semaine · Sonnet"), reste(ORG_A, "sonnet"));
  assert.equal(lecture.origine, "ecran");
  for (const f of lecture.fenetres) { // chaque fenêtre dit depuis quand elle a été lue (ici : à l'instant), rien d'autre
    assert.deepEqual(Object.keys(f).sort(), ["fenetre", "lu_il_y_a", "reinit_le", "reste"]);
    assert.ok(f.lu_il_y_a >= 0 && f.lu_il_y_a <= 2, `lu il y a ${f.lu_il_y_a} s`);
  }
  const { captures, orgsClaude } = await stockage("captures", "orgsClaude");
  assert.equal(captures[0].origine, "page");
  assert.equal(orgsClaude[ORG_A], "a@exemple.ca");
  await page.close();
});

test("conversation : je tape un message, le quota sous la discussion est capté (flux coupé en morceaux)", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  const n = await ecrireEtEnvoyer(page, SECRET);
  await reponseFinie(page, n);
  assert.match(await page.locator(".claude").last().innerText(), /Voici la réponse de Claude/); // la page marche comme avant
  assert.equal(await page.locator("#quota").innerText(), `5 h : ${usage[ORG_A].cinq} % utilisés`);
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "lecture de la conversation");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  assert.equal(valeur(lecture, "semaine"), reste(ORG_A, "semaine"));
  const fen = lecture.fenetres.find((f) => f.fenetre === "session");
  assert.ok(Math.abs(fen.reinit_le - dansS(3)) < 120, "heure de retour de la limite de 5 h");
  const { captures } = await stockage("captures");
  assert.equal(captures[0].origine, "conversation");
  assert.equal(captures.filter((c) => c.quoi === "illisible").length, 0, "le texte de la réponse n'est pas pris pour un quota");
  await page.close();
});

for (const [flux, nom] of [["sse-crlf", "fins de ligne Windows (CRLF)"], ["proto", "nouvelle interface : trames Connect en protobuf"],
  ["proto-gzip", "trames protobuf compressées (gzip)"], ["connect-json", "trames Connect en JSON"]]) {
  test(`conversation, ${nom} : le quota est capté`, async () => {
    await remettre();
    reglages.flux = flux;
    const page = await nouvellePage();
    await page.goto("https://claude.ai/new");
    const n = await ecrireEtEnvoyer(page, "Explique-moi les fractions.", { bouton: true });
    await reponseFinie(page, n);
    const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, flux);
    assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
    assert.equal(valeur(lecture, "semaine"), reste(ORG_A, "semaine"));
    assert.equal((await stockage("captures")).captures.filter((c) => c.quoi === "illisible").length, 0);
    await page.close();
  });
}

test("dans l'appli : conversation → Paramètres → Utilisation → retour, sans recharger; la dernière valeur arrive malgré la pause de 15 s", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  let n = await ecrireEtEnvoyer(page, "Premier message");
  await reponseFinie(page, n);
  await attendre(() => lectureDe("a@exemple.ca"), 10_000, "premier envoi");
  await humain();
  await page.click("#utilisation"); // navigation dans l'appli (pas de rechargement)
  await page.waitForSelector("body[data-usage='1']");
  await humain();
  await page.goBack(); // bouton Précédent du navigateur
  await page.waitForSelector("#saisie");
  n = await ecrireEtEnvoyer(page, "Deuxième message, tout de suite");
  await reponseFinie(page, n);
  // Les 3 lectures sont captées tout de suite…
  const captures = await attendre(async () => { const c = (await stockage("captures")).captures; return c.length >= 3 && c; }, 5_000, "3 captures");
  assert.deepEqual(captures.slice(0, 3).map((c) => c.origine), ["conversation", "page", "conversation"]);
  assert.equal(recus.length, 1, "pas plus d'un envoi par 15 s pour un même compte");
  // …et la dernière valeur part toute seule après la pause.
  const finale = await attendre(() => recus.length === 2 && recus[1], 25_000, "envoi après la pause");
  assert.equal(valeur(finale, "session"), reste(ORG_A, "cinq"));
  assert.equal(valeur(finale, "semaine · Sonnet"), reste(ORG_A, "sonnet"), "la page Utilisation et la conversation se complètent");
  assert.deepEqual((await stockage("aEnvoyer")).aEnvoyer, {});
  await page.close();
});

test("mêmes chiffres revus dans la minute (page rechargée) : capté, mais pas renvoyé pour rien", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/settings/usage");
  await attendre(() => recus.length === 1, 10_000, "premier envoi");
  await humain();
  await page.reload();
  await page.waitForSelector("body[data-usage='1']");
  await pause(1_500);
  assert.equal(recus.length, 1);
  assert.deepEqual((await stockage("aEnvoyer")).aEnvoyer, {});
  await page.close();
});

test("fetch avec un objet Request, et XMLHttpRequest pour la page Utilisation", async () => {
  await remettre();
  reglages.usage = "xhr";
  reglages.envoi = "request";
  const page = await nouvellePage();
  await page.goto("https://claude.ai/settings/usage");
  await page.waitForSelector("body[data-usage='1']");
  await attendre(() => recus.length === 1, 10_000, "lecture par XMLHttpRequest");
  await oublierEnvois(); // la pause de 15 s est vérifiée plus haut
  await page.click("#nouveau");
  const n = await ecrireEtEnvoyer(page, "Avec un objet Request");
  await reponseFinie(page, n);
  const lecture = await attendre(() => recus.length === 2 && recus[1], 10_000, "lecture avec Request");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  reglages.usage = "request";
  await oublierEnvois();
  await page.goto("https://claude.ai/settings/usage");
  await attendre(() => recus.length === 3, 10_000, "page Utilisation avec Request");
  await page.close();
});

test("bouton Arrêter pendant la réponse : rien ne casse, et le message suivant est capté", async () => {
  await remettre();
  reglages.lent = true;
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  let n = await ecrireEtEnvoyer(page, "Écris-moi un long texte");
  await page.waitForFunction(() => (document.querySelector(".claude:last-child") || {}).textContent?.length > 10);
  await page.click("#arreter");
  await reponseFinie(page, n);
  assert.match(await page.locator(".claude").last().innerText(), /\[arrêté\]/);
  await pause(800);
  assert.equal((await stockage("captures")).captures.length, 0, "réponse coupée avant le quota : rien à lire");
  reglages.lent = false;
  n = await ecrireEtEnvoyer(page, "Plus court, s'il te plaît");
  await reponseFinie(page, n);
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "après Arrêter");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  await page.close();
});

test("limite atteinte (erreur 429) : la limite de 5 h passe à 100 % utilisés", async () => {
  await remettre();
  reglages.flux = "429";
  usage[ORG_A].cinq = 97; // + 3 avec ce message = 100
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  const n = await ecrireEtEnvoyer(page, "Encore une question");
  await reponseFinie(page, n);
  assert.equal(await page.locator("#quota").innerText(), "Tu as atteint ta limite.");
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "lecture du 429");
  assert.equal(valeur(lecture, "session"), 0);
  assert.equal(valeur(lecture, "semaine"), reste(ORG_A, "semaine"));
  usage[ORG_A].cinq = 30;
  await page.close();
});

test("ancien format sans fenêtres : rien d'inventé; « limite atteinte » seule : 5 h à 100 % utilisés", async () => {
  await remettre();
  reglages.flux = "ancien";
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  let n = await ecrireEtEnvoyer(page, "Bonjour");
  await reponseFinie(page, n);
  await pause(800);
  assert.equal(recus.length, 0, "« within_limit » sans chiffres : rien n'est envoyé");
  reglages.flux = "ancien-depasse";
  n = await ecrireEtEnvoyer(page, "Et maintenant ?");
  await reponseFinie(page, n);
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "limite atteinte");
  assert.deepEqual(lecture.fenetres.map((f) => [f.fenetre, f.reste]), [["session", 0]]);
  await page.close();
});

test("quota passé sous une forme inconnue : la fenêtre de l'extension le signale (sans rien inventer)", async () => {
  await remettre();
  reglages.flux = "proto-inconnu";
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  const n = await ecrireEtEnvoyer(page, "Test");
  await reponseFinie(page, n);
  const captures = await attendre(async () => { const c = (await stockage("captures")).captures; return c.length && c; }, 5_000, "diagnostic");
  assert.equal(captures[0].quoi, "illisible");
  assert.match(captures[0].detail, /13:\{1:"5h"/);
  assert.ok(!captures[0].detail.includes("rouge"), "la forme seulement, pas le contenu");
  assert.equal(recus.length, 0);
  const fenetre = await nouvellePage();
  await fenetre.goto(`chrome-extension://${idExtension}/fenetre.html`);
  await fenetre.click("#extension summary");
  assert.match(await fenetre.locator("#captures").innerText(), /quota vu mais pas compris/);
  await fenetre.close();
  await page.close();
});

test("liste des membres (avec d'autres courriels) : le compte actif ne change pas", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  await page.click("#membres");
  await page.waitForSelector("body[data-membres='1']");
  assert.match(await page.locator("#liste").innerText(), /collegue@autre\.ca/);
  await pause(500);
  assert.equal((await stockage("claudeActif")).claudeActif, "a@exemple.ca");
  await page.click("#nouveau");
  const n = await ecrireEtEnvoyer(page, "Toujours moi");
  await reponseFinie(page, n);
  await attendre(() => lectureDe("a@exemple.ca"), 10_000, "lecture après la liste des membres");
  assert.equal(recus.filter((r) => r.courriel === "collegue@autre.ca").length, 0);
  await page.close();
});

test("changement de compte : les chiffres de B ne partent jamais au compte A, même si le courriel de B arrive après", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/settings/usage");
  await attendre(() => lectureDe("a@exemple.ca"), 10_000, "lecture de A");
  // Je me déconnecte et je me connecte avec B, dans le même onglet. claude.ai répond lentement pour le compte.
  await seConnecter("B");
  reglages.delaiCompte = 900;
  await page.goto("https://claude.ai/settings/usage");
  await page.waitForSelector("body[data-usage='1']");
  const lectureB = await attendre(() => lectureDe("b@exemple.ca"), 10_000, "lecture de B");
  assert.equal(valeur(lectureB, "session"), reste(ORG_B, "cinq"));
  assert.equal(valeur(lectureB, "semaine"), reste(ORG_B, "semaine"));
  assert.equal(recus.filter((r) => r.courriel === "a@exemple.ca").length, 1, "rien de B n'est parti chez A");
  assert.equal((await stockage("claudeActif")).claudeActif, "b@exemple.ca");
  reglages.delaiCompte = 0;
  // Une conversation avec B : au compte B.
  await page.click("#nouveau");
  const n = await ecrireEtEnvoyer(page, "Je suis B");
  await reponseFinie(page, n);
  await attendre(async () => (await stockage("captures")).captures.length >= 3, 5_000, "capture de la conversation de B");
  const { captures, orgsClaude } = await stockage("captures", "orgsClaude");
  assert.equal(captures[0].courriel, "b@exemple.ca");
  assert.equal(orgsClaude[ORG_B], "b@exemple.ca");
  assert.equal(orgsClaude[ORG_A], "a@exemple.ca");
  await page.close();
  await seConnecter("A");
  const retour = await nouvellePage();
  await retour.goto("https://claude.ai/new");
  await attendre(async () => (await stockage("claudeActif")).claudeActif === "a@exemple.ca", 5_000, "retour à A");
  await retour.close();
});

test("deux onglets claude.ai ouverts : chacun est capté", async () => {
  await remettre();
  const un = await nouvellePage();
  const deux = await nouvellePage();
  await un.goto("https://claude.ai/new");
  await deux.goto("https://claude.ai/new");
  await un.bringToFront();
  let n = await ecrireEtEnvoyer(un, "Onglet un");
  await reponseFinie(un, n);
  await attendre(() => recus.length === 1, 10_000, "onglet un");
  await oublierEnvois(); // la pause de 15 s est vérifiée plus haut
  await deux.bringToFront();
  n = await ecrireEtEnvoyer(deux, "Onglet deux");
  await reponseFinie(deux, n);
  const lecture = await attendre(() => recus.length === 2 && recus[1], 10_000, "onglet deux");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  assert.ok(valeur(recus[1], "session") < valeur(recus[0], "session"));
  await un.close();
  await deux.close();
});

test("Atelier injoignable, puis revenu : la lecture attend et repart (rien de perdu)", async () => {
  await remettre();
  modeAtelier = "coupe";
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  const avantLecture = Date.now();
  const n = await ecrireEtEnvoyer(page, "Pendant la panne");
  await reponseFinie(page, n);
  const apresLecture = Date.now();
  await attendre(async () => (await stockage("etat")).etat?.atelier === "erreur", 10_000, "état erreur");
  await pause(4_000); // la panne dure un peu
  assert.ok((await stockage("aEnvoyer")).aEnvoyer["claude:a@exemple.ca"], "la lecture attend");
  const fenetre = await nouvellePage();
  await fenetre.goto(`chrome-extension://${idExtension}/fenetre.html`);
  await fenetre.click("#extension summary");
  await fenetre.waitForFunction(() => document.getElementById("lectures").innerText.includes("en attente d'envoi"));
  await fenetre.close();
  modeAtelier = "ok";
  const deNouveau = await nouvellePage();
  await deNouveau.goto(`chrome-extension://${idExtension}/fenetre.html`); // ouvrir la fenêtre relance les envois
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "renvoi après la panne");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  // Elle garde sa vraie heure : Atelier saura qu'elle date d'avant la panne (et ne la laissera pas écraser plus récent).
  const recueA = heuresRecues.at(-1);
  const age = lecture.fenetres.find((f) => f.fenetre === "session").lu_il_y_a;
  assert.ok(age >= Math.floor((recueA - apresLecture) / 1000) && age <= Math.ceil((recueA - avantLecture) / 1000) + 1,
    `lu il y a ${age} s (attendu entre ${Math.floor((recueA - apresLecture) / 1000)} et ${Math.ceil((recueA - avantLecture) / 1000) + 1})`);
  assert.ok(age >= 4, "la durée de la panne est comptée");
  await attendre(async () => (await stockage("etat")).etat?.atelier === "ok", 5_000, "état ok");
  await deNouveau.click("#extension summary");
  await deNouveau.waitForFunction(() => !document.getElementById("lectures").innerText.includes("en attente"));
  await deNouveau.close();
  await page.close();
});

test("cadenas d'Atelier à refaire (302), puis panne (503) : la lecture repart toute seule ensuite", async () => {
  await remettre();
  modeAtelier = "cadenas";
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  let n = await ecrireEtEnvoyer(page, "Cadenas");
  await reponseFinie(page, n);
  await attendre(async () => (await stockage("etat")).etat?.atelier === "reconnecter", 10_000, "état reconnecter");
  modeAtelier = "panne";
  await travailleur.evaluate(() => chrome.alarms.create("vider", { when: Date.now() + 100 })); // comme le minuteur de l'extension
  await attendre(async () => (await stockage("etat")).etat?.atelier === "erreur", 10_000, "état erreur (503)");
  assert.ok((await stockage("aEnvoyer")).aEnvoyer["claude:a@exemple.ca"]);
  recus.length = 0;
  modeAtelier = "ok";
  await travailleur.evaluate(() => chrome.alarms.create("vider", { when: Date.now() + 100 }));
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "renvoi");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  await attendre(async () => Object.keys((await stockage("aEnvoyer")).aEnvoyer).length === 0, 5_000, "file vide");
  await page.close();
});

test("extension mise à jour pendant qu'un onglet claude.ai est ouvert : captée sans recharger l'onglet", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  await page.waitForSelector("#saisie");
  // Une nouvelle version arrive dans le dossier et Chrome la recharge (comme la mise à jour automatique, ou « Recharger »
  // dans chrome://extensions). Ici, par l'outil de débogage de Chrome : chrome.runtime.reload() ne marche pas dans ce robot.
  const manifeste = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
  writeFileSync(join(ext, "manifest.json"), JSON.stringify({ ...manifeste, version: "99.0.0" }));
  const prochain = contexte.waitForEvent("serviceworker", { timeout: 15_000 });
  const navigateur = await chromium.connectOverCDP(`http://127.0.0.1:${portDebogage}`);
  const session = await navigateur.newBrowserCDPSession();
  assert.equal((await session.send("Extensions.loadUnpacked", { path: ext })).id, idExtension);
  await session.detach();
  travailleur = await prochain;
  assert.equal(await travailleur.evaluate(() => chrome.runtime.getManifest().version), "99.0.0");
  await attendre(async () => { try { return (await stockage("options")).options?.atelier; } catch { return false; } }, 10_000, "nouveau service");
  await pause(1_000); // le temps de remettre le capteur dans les onglets ouverts
  recus.length = 0;
  await travailleur.evaluate(() => chrome.storage.local.set({ envois: {}, captures: [] }));
  const n = await ecrireEtEnvoyer(page, "Après la mise à jour");
  await reponseFinie(page, n);
  const lecture = await attendre(() => lectureDe("a@exemple.ca"), 10_000, "lecture après la mise à jour, sans recharger");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  // Un seul capteur dans la page (pas d'empilement), qui garde le vrai fetch de la page.
  assert.equal(await page.evaluate(() => !!window.fetch.__atelierQuotas && !window.fetch.__atelierOriginal.__atelierQuotas), true);
  await pause(500);
  assert.equal((await stockage("captures")).captures.length, 1, "une seule capture (l'ancienne copie ne fait plus rien)");
  // Le même capteur injecté une deuxième fois : toujours un seul envoi, une seule capture.
  await travailleur.evaluate(async () => {
    const [onglet] = await chrome.tabs.query({ url: "https://claude.ai/*" });
    await chrome.scripting.executeScript({ target: { tabId: onglet.id }, files: ["claude-page.js"], world: "MAIN" });
    await chrome.scripting.executeScript({ target: { tabId: onglet.id }, files: ["logique.js", "claude-relais.js"] });
    await chrome.storage.local.set({ envois: {}, captures: [] });
  });
  recus.length = 0;
  const n2 = await ecrireEtEnvoyer(page, "Encore");
  await reponseFinie(page, n2);
  await attendre(() => recus.length === 1, 10_000, "lecture après double injection");
  await pause(800);
  assert.equal(recus.length, 1);
  assert.equal((await stockage("captures")).captures.length, 1);
  await page.close();
});

test("fenêtre de l'extension : « Dernières captures » dit d'où vient chaque lecture et pour quel compte", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/settings/usage");
  await attendre(() => recus.length === 1, 10_000, "page Utilisation");
  await page.click("#nouveau");
  const n = await ecrireEtEnvoyer(page, "Dernier test");
  await reponseFinie(page, n);
  await attendre(async () => (await stockage("captures")).captures.length >= 2, 5_000, "2 captures");
  const fenetre = await nouvellePage();
  await fenetre.goto(`chrome-extension://${idExtension}/fenetre.html`);
  await fenetre.click("#extension summary");
  const texte = await fenetre.locator("#captures").innerText();
  assert.match(texte, /sous une conversation · a@exemple\.ca — 5 h \d+ % · semaine \d+ %/);
  assert.match(texte, /page Usage · a@exemple\.ca — 5 h \d+ % · semaine \d+ % · semaine · Sonnet \d+ %/);
  const hauteur = await fenetre.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(hauteur > 0);
  await fenetre.close();
  await page.close();
});

test("Chrome endort le service de l'extension pendant qu'une lecture attend : elle part quand même", async () => {
  await remettre();
  const page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  let n = await ecrireEtEnvoyer(page, "Un");
  await reponseFinie(page, n);
  await attendre(() => recus.length === 1, 10_000, "premier envoi");
  n = await ecrireEtEnvoyer(page, "Deux, tout de suite"); // attend la fin de la pause de 15 s
  await reponseFinie(page, n);
  await attendre(async () => (await stockage("aEnvoyer")).aEnvoyer["claude:a@exemple.ca"], 5_000, "lecture en attente");
  // Chrome arrête le service (comme après 30 s sans rien faire) : son minuteur disparaît, l'alarme reste.
  const navigateur = await chromium.connectOverCDP(`http://127.0.0.1:${portDebogage}`);
  const session = await navigateur.newBrowserCDPSession();
  const { targetInfos } = await session.send("Target.getTargets");
  const service = targetInfos.find((t) => t.type === "service_worker" && t.url.includes(idExtension));
  await session.send("Target.closeTarget", { targetId: service.targetId });
  await pause(500);
  assert.equal((await session.send("Target.getTargets")).targetInfos.filter((t) => t.type === "service_worker").length, 0, "service arrêté");
  // Son minuteur de 15 s est perdu; l'alarme de secours le réveille (au plus tard 30 s après) et la lecture part.
  const lecture = await attendre(() => recus.length === 2 && recus[1], 45_000, "envoi après le réveil");
  assert.equal(valeur(lecture, "session"), reste(ORG_A, "cinq"));
  await session.detach();
  travailleur = contexte.serviceWorkers().at(-1);
  await travailleur.evaluate(() => chrome.storage.local.get("etat")); // le service réveillé répond
  await page.close();
});

test("30 gestes au hasard (messages, Arrêter, navigation, rechargements, onglets) : à la fin, Atelier a le bon chiffre", async () => {
  await remettre();
  const graine = Number(process.env.GRAINE) || Date.now() % 100_000;
  let etat = graine;
  const hasard = () => { etat = (etat * 1_103_515_245 + 12_345) % 2_147_483_648; return etat / 2_147_483_648; };
  const choisir = (liste) => liste[Math.floor(hasard() * liste.length)];
  const journal = [];
  let page = await nouvellePage();
  await page.goto("https://claude.ai/new");
  let empiles = 0; // pages poussées dans l'historique par l'appli (pour « Précédent »)
  const versChat = async () => { if (!(await page.locator("#saisie").count())) { await page.click("#nouveau"); empiles++; await page.waitForSelector("#saisie"); } };
  try {
    for (let i = 0; i < 30; i++) {
      const geste = choisir(["message", "message", "message", "arreter", "utilisation", "retour", "recharger", "onglet", "pause"]);
      journal.push(geste);
      if (geste === "message") {
        reglages.flux = choisir(["sse", "sse-crlf", "proto", "proto-gzip", "connect-json"]);
        journal.push(reglages.flux);
        await versChat();
        const n = await ecrireEtEnvoyer(page, choisir(["Salut", "Peux-tu m'aider ?", "Merci beaucoup", "Encore une chose"]), { bouton: hasard() < 0.5 });
        await reponseFinie(page, n);
      } else if (geste === "arreter") {
        reglages.flux = "sse";
        reglages.lent = true;
        await versChat();
        const n = await ecrireEtEnvoyer(page, "Une longue réponse, stp");
        await page.waitForFunction(() => (document.querySelector(".claude:last-child") || {}).textContent?.length > 5);
        await page.click("#arreter");
        await reponseFinie(page, n);
        reglages.lent = false;
      } else if (geste === "utilisation") {
        const avant = Number((await page.locator("body").getAttribute("data-usage")) || 0);
        await page.click("#utilisation");
        empiles++;
        await page.waitForFunction((x) => Number(document.body.dataset.usage || 0) > x, avant);
      } else if (geste === "retour" && empiles > 0) {
        await page.goBack();
        empiles--;
        await page.waitForSelector("#saisie, #barres, #liste");
      } else if (geste === "recharger") {
        await page.reload();
        empiles = 0;
        await page.waitForSelector("#saisie, #barres, #liste");
      } else if (geste === "onglet") {
        const vieille = page;
        page = await nouvellePage();
        await page.goto(choisir(["https://claude.ai/new", "https://claude.ai/settings/usage"]));
        empiles = 0;
        if (hasard() < 0.5) await vieille.close();
        await page.waitForSelector("#saisie, #barres");
      } else {
        await pause(auHasard(200, 2_500));
      }
      await humain();
    }
    // Pour finir, un dernier coup d'œil à la page Utilisation : Atelier doit avoir exactement ces chiffres.
    await page.goto("https://claude.ai/settings/usage");
    await page.waitForSelector("body[data-usage='1']");
    await attendre(async () => {
      const l = lectureDe("a@exemple.ca");
      return l && valeur(l, "session") === reste(ORG_A, "cinq") && valeur(l, "semaine") === reste(ORG_A, "semaine")
        && Object.keys((await stockage("aEnvoyer")).aEnvoyer).length === 0;
    }, 25_000, "chiffre final dans Atelier");
    // Jamais plus d'un envoi par 15 s pour un même compte (à 1 s près).
    for (let i = 1; i < heuresRecues.length; i++) assert.ok(heuresRecues[i] - heuresRecues[i - 1] >= 14_000, `envois ${i - 1} et ${i} trop rapprochés`);
  } catch (e) {
    e.message += ` (graine ${graine}, gestes : ${journal.join(", ")})`;
    throw e;
  } finally {
    for (const p of contexte.pages()) if (p.url().startsWith("https://claude.ai")) await p.close();
  }
});

test("vie privée : rien du texte des conversations ne sort de la page, et aucune erreur dans les pages", async () => {
  const tout = JSON.stringify(await travailleur.evaluate(() => chrome.storage.local.get(null))) + JSON.stringify(recus);
  assert.ok(!tout.includes(SECRET), "le message tapé");
  assert.ok(!tout.includes("Voici la réponse"), "la réponse de Claude");
  assert.ok(!tout.includes("Onglet deux") && !tout.includes("Premier message"));
  assert.deepEqual(erreursPage, []);
});
