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

async function envoyer(lecture) {
  const cle = `${lecture.type}:${lecture.courriel}`;
  const envois = await lire("envois", {});
  const empreinte = L.empreinteLecture(lecture);
  const maintenant = Date.now();
  if (!L.doitEnvoyer(envois[cle], empreinte, maintenant)) return;
  const o = await options();
  const entetes = { "content-type": "application/json" };
  if (o.jetonId && o.jetonSecret) { entetes["CF-Access-Client-Id"] = o.jetonId; entetes["CF-Access-Client-Secret"] = o.jetonSecret; }
  const corps = { type: lecture.type, courriel: lecture.courriel, origine: "ecran", fenetres: lecture.fenetres };
  if (lecture.type === "claude" && lecture.resetsDisponibles) corps.resetsDisponibles = lecture.resetsDisponibles;
  let r;
  try {
    r = await fetch(`${o.atelier}/api/quotas/lecture`, { method: "POST", headers: entetes, body: JSON.stringify(corps), credentials: "include", redirect: "manual" });
  } catch {
    await noterEtat({ atelier: "erreur", atelierDepuis: maintenant, message: "Atelier injoignable (réseau)." });
    return;
  }
  if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403 || (r.headers.get("content-type") || "").includes("text/html")) {
    await noterEtat({ atelier: "reconnecter", atelierDepuis: maintenant, message: "Ouvre Atelier une fois pour te reconnecter (cadenas)." });
    return;
  }
  if (r.status !== 204 && r.status !== 202) {
    await noterEtat({ atelier: "erreur", atelierDepuis: maintenant, message: `Atelier a refusé la lecture (${r.status}).` });
    return;
  }
  const aRenvoyer = await lire("aRenvoyer", {});
  if (r.status === 202) aRenvoyer[cle] = lecture; // pas encore associé : on renverra tout seul
  else delete aRenvoyer[cle];
  await ecrire("aRenvoyer", aRenvoyer);
  if (r.status === 204) { envois[cle] = { empreinte, quand: maintenant }; await ecrire("envois", envois); }
  const lectures = await lire("lectures", {});
  lectures[cle] = { quand: maintenant, fenetres: lecture.fenetres, associer: r.status === 202 };
  await ecrire("lectures", lectures);
  await noterEtat({ atelier: "ok", atelierDepuis: maintenant, message: r.status === 202 ? `Nouveau compte (${lecture.courriel}) : associe-le une fois dans Atelier, page Quotas.` : "" });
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

const vientDe = (expediteur, debut) => typeof expediteur.url === "string" && expediteur.url.startsWith(debut);

async function traiter(m, expediteur) {
  if (m.type === "compte-claude" && vientDe(expediteur, "https://claude.ai/")) {
    await ecrire("claudeActif", m.courriel);
    await garderSessionActive();
    await noterEtat({ claudeInconnu: false });
    const enAttente = await lire("claudeEnAttente", null);
    if (enAttente && Date.now() - enAttente.quand < 30 * 60_000) {
      await ecrire("claudeEnAttente", null);
      await envoyer({ type: "claude", courriel: m.courriel, fenetres: enAttente.fenetres, resetsDisponibles: enAttente.resetsDisponibles });
    }
    return { ok: true };
  }
  if (m.type === "lecture" && m.source === "claude" && vientDe(expediteur, "https://claude.ai/")) {
    const courriel = await lire("claudeActif", null);
    if (!courriel) {
      await ecrire("claudeEnAttente", { quand: Date.now(), fenetres: m.fenetres, resetsDisponibles: m.resetsDisponibles });
      await noterEtat({ claudeInconnu: true, message: "Chiffres Claude reçus : il manque le courriel du compte (écris-le ci-dessous)." });
      return { ok: true };
    }
    await envoyer({ type: "claude", courriel, fenetres: m.fenetres, resetsDisponibles: m.resetsDisponibles });
    return { ok: true };
  }
  if (m.type === "lecture" && m.source === "antigravity" && vientDe(expediteur, "https://antigravity.google.com/")) {
    const courriel = m.courriel || (await lire("googleActif", null));
    if (!courriel) { await ecrire("googleEnAttente", { quand: Date.now(), fenetres: m.fenetres }); await noterEtat({ googleInconnu: true }); return { ok: true }; }
    if (m.courriel) await ecrire("googleActif", m.courriel);
    await noterEtat({ googleInconnu: false });
    await envoyer({ type: "google", courriel, fenetres: m.fenetres });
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
    if (enAttente) await envoyer({ type: "claude", courriel: m.courriel, fenetres: enAttente.fenetres, resetsDisponibles: enAttente.resetsDisponibles });
    return { ok: true };
  }
  if (m.type === "compte-google-choisi" && vientDe(expediteur, chrome.runtime.getURL(""))) {
    await ecrire("googleActif", m.courriel);
    const enAttente = await lire("googleEnAttente", null);
    await ecrire("googleEnAttente", null);
    await noterEtat({ googleInconnu: false });
    if (enAttente) await envoyer({ type: "google", courriel: m.courriel, fenetres: enAttente.fenetres });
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
  const aRenvoyer = await lire("aRenvoyer", {});
  for (const lecture of Object.values(aRenvoyer)) await envoyer(lecture);
}

const programmer = () => {
  chrome.alarms.create("miseAJour", { periodInMinutes: 30, delayInMinutes: 1 });
  chrome.alarms.create("renvoi", { periodInMinutes: 2 });
};
chrome.runtime.onInstalled.addListener(programmer);
chrome.runtime.onStartup.addListener(programmer);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "miseAJour") verifierMiseAJour(true);
  if (a.name === "renvoi") renvoyer();
});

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
  traiter(message, expediteur).then(repondre, (e) => repondre({ ok: false, erreur: String(e) }));
  return true;
});
