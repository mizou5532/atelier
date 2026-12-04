// Atelier – quotas : service d'arrière-plan.
// Envoie à Atelier les chiffres lus à l'écran (avec ta session Atelier dans Chrome), garde tes sessions Claude sur ce Mac
// et ouvre le bon compte quand tu cliques « Ouvrir » dans Atelier. Ne parle jamais à Google ni à Anthropic.
importScripts("logique.js");
const L = self.AtelierLogique;
const ATELIER_PAR_DEFAUT = "https://atelier.hamzahlal86.workers.dev";

const lire = async (cle, defaut) => (await chrome.storage.local.get(cle))[cle] ?? defaut;
const ecrire = (cle, valeur) => chrome.storage.local.set({ [cle]: valeur });

async function options() {
  const o = await lire("options", {});
  return { atelier: (o.atelier || ATELIER_PAR_DEFAUT).replace(/\/+$/, ""), jetonId: o.jetonId || "", jetonSecret: o.jetonSecret || "" };
}

async function noterEtat(changement) {
  const etat = { ...(await lire("etat", {})), ...changement };
  await ecrire("etat", etat);
  const alerte = etat.atelier === "reconnecter" || etat.atelier === "erreur" || !!etat.googleInconnu || !!etat.claudeInconnu;
  await chrome.action.setBadgeText({ text: alerte ? "!" : "" });
  if (alerte) await chrome.action.setBadgeBackgroundColor({ color: "#DC2626" });
}

// --- Envoi des lectures à Atelier : jamais de lecture perdue --------------------------------------------
// La dernière lecture de chaque compte attend dans « aEnvoyer » jusqu'à ce qu'Atelier l'ait bien reçue.
// Entre deux envois d'un même compte : 15 s de pause (la lecture la plus récente part ensuite toute seule).
// Atelier injoignable, cadenas à refaire, erreur du serveur : on réessaie toutes les 2 minutes.
let file = Promise.resolve();
/** Une seule opération d'envoi à la fois (deux lectures en même temps ne partent pas en double). */
const enFile = (f) => { const p = file.then(f, f); file = p.catch(() => undefined); return p; };
let minuterie = null;

function programmerVidage(dans) {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => enFile(viderTout), dans + 250);
  chrome.alarms.create("vider", { when: Date.now() + Math.max(dans + 1_000, 30_000) }); // au cas où le service s'endort avant
}

/** Met la lecture dans la file (elle complète celle qui attend déjà pour ce compte), puis essaie de l'envoyer. */
function envoyer(lecture) {
  const quand = typeof lecture.quand === "number" ? lecture.quand : Date.now();
  lecture = { ...lecture, quand, fenetres: L.horodaterFenetres(lecture.fenetres, quand) };
  return enFile(async () => {
    const cle = `${lecture.type}:${lecture.courriel}`;
    const aEnvoyer = await lire("aEnvoyer", {});
    aEnvoyer[cle] = L.fusionnerLectures(aEnvoyer[cle], lecture);
    await ecrire("aEnvoyer", aEnvoyer);
    await vider(cle);
  }).catch(() => undefined);
}

async function viderTout() {
  for (const cle of Object.keys(await lire("aEnvoyer", {}))) await vider(cle);
}

async function vider(cle) {
  const aEnvoyer = await lire("aEnvoyer", {});
  const lecture = aEnvoyer[cle];
  if (!lecture) return;
  const envois = await lire("envois", {});
  const empreinte = L.empreinteLecture(lecture);
  const maintenant = Date.now();
  const decision = L.decisionEnvoi(envois[cle], empreinte, maintenant);
  if (decision.action === "attendre") { programmerVidage(decision.dans); return; }
  if (decision.action === "inutile") { delete aEnvoyer[cle]; await ecrire("aEnvoyer", aEnvoyer); return; }
  const resultat = await poster(lecture, maintenant);
  if (resultat === "reessayer" || resultat === "associer") return; // reste dans la file (alarme « renvoi »)
  delete aEnvoyer[cle];
  await ecrire("aEnvoyer", aEnvoyer);
  if (resultat === "ok") { envois[cle] = { empreinte, quand: maintenant }; await ecrire("envois", envois); }
}

/** Envoie une lecture à Atelier. Résultat : ok, associer (courriel pas encore associé), reessayer, ou abandon. */
async function poster(lecture, maintenant) {
  const cle = `${lecture.type}:${lecture.courriel}`;
  const o = await options();
  const entetes = { "content-type": "application/json" };
  if (o.jetonId && o.jetonSecret) { entetes["CF-Access-Client-Id"] = o.jetonId; entetes["CF-Access-Client-Secret"] = o.jetonSecret; }
  const corps = { type: lecture.type, courriel: lecture.courriel, origine: "ecran", fenetres: L.fenetresPourAtelier(lecture, Date.now()) };
  if (lecture.type === "claude" && lecture.resetsDisponibles) {
    corps.resetsDisponibles = lecture.resetsDisponibles;
    const lu = typeof lecture.resetsLu === "number" ? lecture.resetsLu : lecture.quand;
    if (typeof lu === "number") corps.lu_il_y_a = L.ilYA(lu, Date.now());
  }
  let r;
  try {
    r = await fetch(`${o.atelier}/api/quotas/lecture`, { method: "POST", headers: entetes, body: JSON.stringify(corps), credentials: "include", redirect: "manual" });
  } catch {
    await noterEtat({ atelier: "erreur", atelierDepuis: maintenant, message: "Atelier injoignable (réseau) : la lecture repartira toute seule." });
    return "reessayer";
  }
  if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403 || (r.headers.get("content-type") || "").includes("text/html")) {
    await noterEtat({ atelier: "reconnecter", atelierDepuis: maintenant, message: "Ouvre Atelier une fois pour te reconnecter (cadenas). Les lectures attendent et partiront ensuite." });
    return "reessayer";
  }
  if (r.status >= 500 || r.status === 429 || r.status === 408) {
    await noterEtat({ atelier: "erreur", atelierDepuis: maintenant, message: `Atelier n'a pas pu prendre la lecture (${r.status}) : elle repartira toute seule.` });
    return "reessayer";
  }
  if (r.status !== 204 && r.status !== 202) {
    await noterEtat({ atelier: "erreur", atelierDepuis: maintenant, message: `Atelier a refusé la lecture (${r.status}).` });
    return "abandon";
  }
  const lectures = await lire("lectures", {});
  lectures[cle] = { quand: maintenant, fenetres: lecture.fenetres, associer: r.status === 202, origine: lecture.origine || null };
  await ecrire("lectures", lectures);
  await noterEtat({ atelier: "ok", atelierDepuis: maintenant, message: r.status === 202 ? `Nouveau compte (${lecture.courriel}) : associe-le une fois dans Atelier, page Quotas.` : "" });
  return r.status === 202 ? "associer" : "ok";
}

// --- Ce que l'extension a capté sur claude.ai (pour voir d'un coup d'œil si tout passe) -------------------
async function noterCapture(capture) {
  const captures = await lire("captures", []);
  const derniere = captures[0];
  const pareille = (a, b) => ["quoi", "resume", "courriel", "origine", "chemin", "detail"].every((k) => a[k] === b[k]);
  if (derniere && pareille(derniere, capture) && capture.quand - derniere.quand < 3_000) return; // la même, en double (deux onglets…)
  captures.unshift(capture);
  await ecrire("captures", captures.slice(0, 20));
}

// --- Sessions Claude (sur ce Mac seulement) ---------------------------------------------------------------

async function temoinsActuels() {
  return L.temoinsDeSession(await chrome.cookies.getAll({ domain: "claude.ai" }));
}

const adresseTemoin = (t) => `https://${t.domain.replace(/^\./, "")}${t.path || "/"}`;

async function retirerTemoins() {
  for (const t of await temoinsActuels()) await chrome.cookies.remove({ url: adresseTemoin(t), name: t.name, storeId: t.storeId });
}

async function poserTemoins(temoins) {
  for (const t of temoins) {
    const d = { url: adresseTemoin(t), name: t.name, value: t.value, path: t.path, secure: t.secure, httpOnly: t.httpOnly, sameSite: t.sameSite };
    if (!t.hostOnly) d.domain = t.domain;
    if (!t.session && t.expirationDate) d.expirationDate = t.expirationDate;
    await chrome.cookies.set(d);
  }
}

async function garderSessionActive() {
  const actif = await lire("claudeActif", null);
  if (!actif) return;
  const temoins = await temoinsActuels();
  if (!temoins.length) return;
  const sessions = await lire("sessionsClaude", {});
  sessions[actif] = { temoins, gardeLe: Date.now() };
  await ecrire("sessionsClaude", sessions);
}

async function ouvrirClaude(courriel, adresse) {
  const actif = await lire("claudeActif", null);
  if (actif === courriel) { await chrome.tabs.create({ url: adresse }); return; }
  await garderSessionActive();
  const sessions = await lire("sessionsClaude", {});
  await retirerTemoins();
  if (sessions[courriel]) {
    await poserTemoins(sessions[courriel].temoins);
    await ecrire("claudeActif", courriel);
    for (const onglet of await chrome.tabs.query({ url: "https://claude.ai/*" })) await chrome.tabs.reload(onglet.id);
    await chrome.tabs.create({ url: adresse });
  } else {
    await ecrire("claudeActif", null);
    await noterEtat({ message: `Connecte-toi à ${courriel} une fois sur claude.ai : l'extension gardera la session pour les prochains changements.` });
    await chrome.tabs.create({ url: "https://claude.ai/login" });
  }
}

// --- Quotas pour la fenêtre de l'extension --------------------------------------------------------------
// Lit les quotas d'Atelier avec ta session Atelier dans Chrome (le cadenas). Jamais avec le jeton de service :
// Atelier ne le permet que pour écrire des chiffres. Ne parle ni à Google ni à Anthropic.

async function lireQuotas() {
  const o = await options();
  let r;
  try {
    r = await fetch(`${o.atelier}/api/quotas`, { credentials: "include", redirect: "manual", cache: "no-store" });
  } catch {
    return { ok: false, raison: "reseau" };
  }
  if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403 || !(r.headers.get("content-type") || "").includes("json")) {
    return { ok: false, raison: "reconnecter" };
  }
  if (!r.ok) return { ok: false, raison: "erreur", statut: r.status };
  let corps;
  try { corps = await r.json(); } catch { return { ok: false, raison: "erreur" }; }
  const quotas = (Array.isArray(corps && corps.quotas) ? corps.quotas : [])
    .filter((q) => q && (q.type === "claude" || q.type === "google") && Array.isArray(q.fenetres)).slice(0, 20);
  const quand = Date.now();
  await ecrire("quotasAtelier", { quand, quotas });
  // Atelier répond : la session est bonne, une vieille alerte « reconnecte-toi » n'a plus lieu d'être.
  if ((await lire("etat", {})).atelier === "reconnecter") await noterEtat({ atelier: "ok", message: "" });
  return { ok: true, quotas, quand };
}

// --- Messages des pages ---------------------------------------------------------------------------------

/**
 * Le compte d'une lecture de claude.ai : celui de l'organisation de la page (même si un autre compte s'est connecté
 * entre-temps dans un autre onglet), sinon le compte actif. Si l'organisation n'est pas une de celles du compte actif,
 * c'est un autre compte, pas encore vu : on attend son courriel plutôt que de deviner.
 */
async function compteDeLecture(org) {
  const parOrg = await lire("orgsClaude", {});
  if (org && parOrg[org]) return { courriel: parOrg[org] };
  const actif = await lire("claudeActif", null);
  if (org && actif && Object.values(parOrg).includes(actif)) return { attendre: true };
  return { courriel: actif };
}

const vientDe = (expediteur, debut) => typeof expediteur.url === "string" && expediteur.url.startsWith(debut);

async function traiter(m, expediteur) {
  if (m.type === "compte-claude" && vientDe(expediteur, "https://claude.ai/")) {
    if (typeof m.courriel !== "string" || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(m.courriel)) return { ok: false };
    m.courriel = m.courriel.toLowerCase();
    if (Array.isArray(m.orgs) && m.orgs.length) { // chaque organisation de claude.ai → son compte
      const parOrg = await lire("orgsClaude", {});
      for (const org of m.orgs.slice(0, 20)) if (typeof org === "string" && /^[0-9a-f-]{8,64}$/.test(org)) parOrg[org] = m.courriel;
      await ecrire("orgsClaude", parOrg);
    }
    await ecrire("claudeActif", m.courriel);
    await garderSessionActive();
    await noterEtat({ claudeInconnu: false });
    const enAttente = await lire("claudeEnAttente", null);
    if (enAttente && Date.now() - enAttente.quand < 30 * 60_000) {
      await ecrire("claudeEnAttente", null);
      envoyer({ ...enAttente, type: "claude", courriel: m.courriel });
    }
    // Les chiffres d'une organisation arrivés juste avant le courriel de son compte.
    const parOrgEnAttente = await lire("claudeOrgEnAttente", {});
    let change = false;
    for (const org of Array.isArray(m.orgs) ? m.orgs : []) {
      const l = parOrgEnAttente[org];
      if (!l) continue;
      delete parOrgEnAttente[org];
      change = true;
      if (Date.now() - l.quand < 30 * 60_000) envoyer({ ...l, type: "claude", courriel: m.courriel });
    }
    if (change) await ecrire("claudeOrgEnAttente", parOrgEnAttente);
    return { ok: true };
  }
  if (m.type === "diagnostic-claude" && vientDe(expediteur, "https://claude.ai/")) {
    await noterCapture({ quand: Date.now(), quoi: "illisible", chemin: String(m.chemin || "").slice(0, 120), detail: String(m.detail || m.quoi || "").slice(0, 1500) });
    return { ok: true };
  }
  if (m.type === "lecture" && m.source === "claude" && vientDe(expediteur, "https://claude.ai/")) {
    if (!Array.isArray(m.fenetres) || m.fenetres.length > 12) return { ok: false };
    const origine = m.origine === "conversation" ? "conversation" : "page";
    const org = typeof m.org === "string" && /^[0-9a-f-]{8,64}$/.test(m.org) ? m.org : null;
    const qui = await compteDeLecture(org);
    await noterCapture({ quand: Date.now(), quoi: "lecture", origine, courriel: qui.courriel || null, resume: L.resumeFenetres(m.fenetres), chemin: String(m.chemin || "").slice(0, 120) });
    const quand = Date.now();
    const lecture = { quand, fenetres: m.fenetres.map((f) => ({ ...f, lu: quand })), resetsDisponibles: m.resetsDisponibles, origine };
    if (m.resetsDisponibles !== undefined) lecture.resetsLu = quand;
    if (qui.attendre) { // un autre compte que l'actif, pas encore vu : on attend son courriel (il arrive d'habitude dans la seconde)
      const parOrgEnAttente = await lire("claudeOrgEnAttente", {});
      parOrgEnAttente[org] = L.fusionnerLectures(parOrgEnAttente[org], lecture);
      await ecrire("claudeOrgEnAttente", parOrgEnAttente);
      return { ok: true };
    }
    if (!qui.courriel) {
      await ecrire("claudeEnAttente", lecture);
      await noterEtat({ claudeInconnu: true, message: "Chiffres Claude reçus : il manque le courriel du compte (écris-le ci-dessous)." });
      return { ok: true };
    }
    envoyer({ type: "claude", courriel: qui.courriel, ...lecture });
    return { ok: true };
  }
  if (m.type === "lecture" && m.source === "antigravity" && vientDe(expediteur, "https://antigravity.google.com/")) {
    const courriel = m.courriel || (await lire("googleActif", null));
    const quand = Date.now();
    if (!courriel) { await ecrire("googleEnAttente", { quand, fenetres: m.fenetres }); await noterEtat({ googleInconnu: true }); return { ok: true }; }
    if (m.courriel) await ecrire("googleActif", m.courriel);
    await noterEtat({ googleInconnu: false });
    envoyer({ type: "google", courriel, quand, fenetres: m.fenetres });
    return { ok: true };
  }
  if (m.type === "comptes-connus") {
    const o = await options();
    if (!vientDe(expediteur, `${o.atelier}/`)) return { ok: false };
    const connus = await lire("comptesConnus", {});
    for (const c of (m.liste || []).slice(0, 20)) if (Number.isInteger(c.id) && typeof c.courriel === "string") connus[c.id] = { type: c.type, courriel: c.courriel };
    await ecrire("comptesConnus", connus);
    return { ok: true };
  }
  if (m.type === "lire-quotas" && vientDe(expediteur, chrome.runtime.getURL(""))) return lireQuotas();
  if (m.type === "ouvrir") {
    const o = await options();
    // Les boutons « Ouvrir » d'Atelier, les tuiles de quotas du calendrier thermique et les anneaux de la fenêtre de l'extension.
    if (!vientDe(expediteur, `${o.atelier}/`) && !vientDe(expediteur, "https://calendrier.hamzahlal86.workers.dev/")
      && !vientDe(expediteur, chrome.runtime.getURL(""))) return { ok: false };
    const adresse = L.adresseSure(m.adresse);
    if (!adresse) return { ok: false };
    const connu = (await lire("comptesConnus", {}))[m.compteId];
    const courriel = m.courriel || (connu && connu.type === m.compteType ? connu.courriel : null);
    if (!courriel) {
      await chrome.tabs.create({ url: adresse }); // compte pas encore vu dans Atelier : lien ordinaire
    } else if (m.compteType === "google") {
      await ecrire("googleActif", courriel);
      await chrome.tabs.create({ url: L.adresseCompteGoogle(courriel, adresse) });
    } else {
      await ouvrirClaude(courriel, adresse);
    }
    return { ok: true };
  }
  if (m.type === "compte-claude-choisi" && vientDe(expediteur, chrome.runtime.getURL(""))) {
    await ecrire("claudeActif", m.courriel);
    await garderSessionActive();
    const enAttente = await lire("claudeEnAttente", null);
    await ecrire("claudeEnAttente", null);
    await noterEtat({ claudeInconnu: false });
    if (enAttente) envoyer({ ...enAttente, type: "claude", courriel: m.courriel });
    return { ok: true };
  }
  if (m.type === "compte-google-choisi" && vientDe(expediteur, chrome.runtime.getURL(""))) {
    await ecrire("googleActif", m.courriel);
    const enAttente = await lire("googleEnAttente", null);
    await ecrire("googleEnAttente", null);
    await noterEtat({ googleInconnu: false });
    if (enAttente) envoyer({ type: "google", courriel: m.courriel, quand: enAttente.quand, fenetres: enAttente.fenetres });
    return { ok: true };
  }
  return { ok: false };
}

// --- Mises à jour --------------------------------------------------------------------------------------
// Le programme de mise à jour (Windows : outils/installer-extension.ps1) copie la nouvelle version dans le dossier
// de l'extension; l'extension voit sur GitHub qu'une version plus récente existe et se recharge depuis ce dossier.
const MANIFESTE_DISTANT = "https://raw.githubusercontent.com/mizou5532/atelier/main/extension/manifest.json";

async function verifierMiseAJour(recharger) {
  const locale = chrome.runtime.getManifest().version;
  let distante;
  try {
    const r = await fetch(MANIFESTE_DISTANT, { cache: "no-store" });
    distante = (await r.json()).version;
  } catch {
    return;
  }
  const disponible = L.versionPlusRecente(distante, locale) ? distante : null;
  await ecrire("miseAJour", { locale, disponible, verifieeLe: Date.now() });
  if (disponible && recharger) {
    const essais = await lire("essaisRechargement", {});
    if (Date.now() - (essais[disponible] || 0) < 25 * 60_000) return;
    essais[disponible] = Date.now();
    await ecrire("essaisRechargement", essais);
    chrome.runtime.reload(); // relit le dossier : la nouvelle version s'il a déjà été mis à jour
  }
}

async function renvoyer() {
  const anciennes = await lire("aRenvoyer", null); // file des versions d'avant 1.6
  if (anciennes) { await chrome.storage.local.remove("aRenvoyer"); for (const lecture of Object.values(anciennes)) await envoyer(lecture); }
  await enFile(viderTout);
}

// Après une installation ou une mise à jour, les onglets déjà ouverts n'ont plus de capteur qui marche :
// on le remet tout de suite (sinon il faudrait recharger chaque onglet claude.ai ou Antigravity).
async function reinjecter() {
  const injecter = async (motif, fichiers, monde) => {
    for (const onglet of await chrome.tabs.query({ url: motif })) {
      try { await chrome.scripting.executeScript({ target: { tabId: onglet.id }, files: fichiers, world: monde }); } catch { /* onglet fermé ou spécial */ }
    }
  };
  await injecter("https://claude.ai/*", ["claude-page.js"], "MAIN");
  await injecter("https://claude.ai/*", ["logique.js", "claude-relais.js"], "ISOLATED");
  await injecter("https://antigravity.google.com/*", ["logique.js", "antigravity.js"], "ISOLATED");
}

const programmer = () => {
  chrome.alarms.create("miseAJour", { periodInMinutes: 30, delayInMinutes: 1 });
  chrome.alarms.create("renvoi", { periodInMinutes: 2 });
};
chrome.runtime.onInstalled.addListener(() => { programmer(); reinjecter(); });
chrome.runtime.onStartup.addListener(programmer);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "miseAJour") verifierMiseAJour(true);
  if (a.name === "renvoi") renvoyer();
  if (a.name === "vider") enFile(viderTout);
});

const EN_ORDRE = new Set(["compte-claude", "lecture", "diagnostic-claude", "compte-claude-choisi", "compte-google-choisi"]);
let ordre = Promise.resolve();
chrome.runtime.onMessage.addListener((message, expediteur, repondre) => {
  if (message && message.type === "mettre-a-jour" && vientDe(expediteur, chrome.runtime.getURL(""))) {
    repondre({ ok: true });
    chrome.runtime.reload();
    return false;
  }
  if (message && message.type === "verifier-mise-a-jour" && vientDe(expediteur, chrome.runtime.getURL(""))) {
    Promise.all([verifierMiseAJour(false), renvoyer()]).then(() => repondre({ ok: true }));
    return true;
  }
  // Les messages des pages sur les comptes et les lectures sont traités dans l'ordre d'arrivée
  // (le courriel du compte, puis ses chiffres) : jamais deux à la fois.
  const p = message && EN_ORDRE.has(message.type) ? (ordre = ordre.then(() => traiter(message, expediteur))) : traiter(message, expediteur);
  ordre = ordre.catch(() => undefined);
  p.then(repondre, (e) => repondre({ ok: false, erreur: String(e) }));
  return true;
});
