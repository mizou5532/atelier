// Atelier – quotas : la fenêtre de l'extension (clic sur l'icône).
// Les quotas de tous les comptes en anneaux, comme sur le calendrier thermique. Pour chaque compte, un bouton ⓘ dit
// quand les chiffres ont été lus la dernière fois, d'où ils viennent et s'ils sont encore à jour.
// Les chiffres viennent d'Atelier (avec ta session Atelier dans Chrome). Rien n'est demandé à Google ni à Anthropic.
const L = globalThis.AtelierLogique;
const A = globalThis.AtelierAnneaux;
const ATELIER_PAR_DEFAUT = "https://atelier.hamzahlal86.workers.dev";
const ORIGINES = { barre: "barre d'état", ecran: "lu à l'écran", serveur: "serveur maison", main: "écrit à la main" };
const OUVRIR_PAR_DEFAUT = { claude: "https://claude.ai/", google: "https://antigravity.google.com/" };
const RELIRE = {
  claude: "Pour relire : ouvre ce compte, puis la page Utilisation de claude.ai (Réglages → Utilisation). L'extension relit toute seule.",
  google: "Pour relire : ouvre ce compte dans Antigravity, puis le menu du modèle → « View Usage ». L'extension relit toute seule.",
};

let donnees = null; // { quand, quotas } : la dernière réponse d'Atelier (gardée pour la prochaine ouverture)
let lecture = { ok: null }; // ce qu'Atelier a répondu cette fois-ci (null : pas encore)
let ouvertId = null; // le compte dont les détails sont ouverts
let atelier = ATELIER_PAR_DEFAUT;
let formatSemaine = "jours"; // Options → « Retour de la semaine »

const $ = (id) => document.getElementById(id);

/** Petit constructeur d'éléments (jamais de HTML en texte : les noms et courriels restent du texte). */
function creer(nom, attributs, ...enfants) {
  const e = document.createElement(nom);
  for (const [k, v] of Object.entries(attributs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "texte") e.textContent = v;
    else if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const x of enfants) if (x !== null && x !== undefined && x !== false) e.append(x);
  return e;
}

function iconeInfo() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({ width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  const forme = (nom, a) => { const e = document.createElementNS(NS, nom); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); svg.appendChild(e); };
  forme("circle", { cx: 12, cy: 12, r: 9.5 });
  forme("path", { d: "M12 11v5.5" });
  forme("circle", { cx: 12, cy: 7.6, r: 0.9, fill: "currentColor", stroke: "none" });
  return svg;
}

const famille = (q) => (q.type === "claude" ? "claude" : "gemini");
function initiale(q) {
  const lettre = typeof q.courriel === "string" ? q.courriel.trim().charAt(0).toUpperCase() : "";
  return /^[A-Z0-9]$/.test(lettre) ? lettre : `${q.type === "claude" ? "C" : "G"}${String(q.nom || "").replace(/\D/g, "") || q.compteId}`;
}
const depuis = (quand, maintenant) => L.depuisTexte((maintenant - quand) / 60_000);
const nomFenetre = (q, f) => {
  const { cinq, semaine } = L.fenetresPrincipales(q);
  if (f === cinq) return "5 h";
  if (f === semaine) return "Semaine";
  const t = String(f.fenetre || "").replace(/^Gemini · /, "Gemini ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const pourcent = (u) => (u === null ? "—" : `${u} %`);

function phraseCompte(q) {
  const { cinq, semaine } = L.fenetresPrincipales(q);
  const morceau = (nom, f) => {
    const u = L.utilisePct(f);
    if (u === null) return `${nom} : inconnu`;
    const r = L.retourLong(f, Date.now());
    return `${nom} : ${u} % utilisés${r ? `, ${r}` : ""}`;
  };
  return `Ouvrir ${q.nom} · ${morceau("5 h", cinq)} · ${morceau("semaine", semaine)}`;
}
const phraseLu = (fr) => (fr.niveau === "jamais" ? "jamais lu" : `lu ${L.depuisTexte(fr.depuisMin)}`);

function ligne(f, profond, u, retour) {
  const fort = u !== null && u >= 80;
  return creer("span", { class: "ligne" },
    creer("i", { class: "pas", style: `background: var(--q-${f}${profond ? "2" : ""})` }),
    creer("b", { class: fort ? "fort" : null, style: fort ? `color: var(--q-${f})` : null, texte: pourcent(u) }),
    retour ? creer("span", { class: "retour", texte: `↻ ${retour}` }) : null);
}

function carte(q, maintenant) {
  const { cinq, semaine } = L.fenetresPrincipales(q);
  const f = famille(q);
  const fr = L.fraicheur(q.fenetres, maintenant);
  const u5 = L.utilisePct(cinq);
  const us = L.utilisePct(semaine);
  const ouvert = ouvertId === q.compteId;
  const info = creer("button", {
    class: "info", type: "button", "data-focus": `info-${q.compteId}`, "aria-expanded": String(ouvert), "aria-controls": `detail-${q.compteId}`,
    "aria-label": `Détails de ${q.nom} (${phraseLu(fr)})`, title: `Détails · ${phraseLu(fr)}`, onclick: () => basculer(q.compteId),
  }, iconeInfo(), fr.niveau === "frais" ? null : creer("i", { class: `point ${fr.niveau}` }));
  const dessin = A.dessinerAnneaux({ taille: 84, famille: f, cinq: u5, semaine: us, lettre: initiale(q), cadeau: (q.resetsDisponibles?.nombre ?? 0) > 0 });
  return creer("article", { class: `compte${ouvert ? " ouvert" : ""}`, "data-compte": q.compteId, "data-type": q.type },
    creer("div", { class: "compte-tete" }, creer("span", { class: "nom", texte: q.nom }), info),
    creer("button", { class: "anneaux", type: "button", "data-focus": `anneaux-${q.compteId}`, "aria-label": phraseCompte(q), title: `Ouvrir ${q.nom}`, onclick: () => ouvrir(q) }, dessin),
    creer("div", { class: "lignes" }, ligne(f, false, u5, L.retourCourt(cinq)), ligne(f, true, us, L.retourSemaine(semaine, formatSemaine, maintenant))),
    creer("p", { class: `lu ${fr.niveau}` }, creer("i", { class: `point ${fr.niveau}` }), phraseLu(fr)));
}

function rangeeDetail(q, f, nom, couleur, maintenant) {
  const u = L.utilisePct(f);
  const lu = f && typeof f.majLe === "string" && !Number.isNaN(Date.parse(f.majLe))
    ? `${depuis(Date.parse(f.majLe), maintenant).replace(/^il y a/, "lu il y a").replace(/^à l'instant/, "lu à l'instant")} · ${ORIGINES[f.origine] || "automatique"}${f.etat === "a_confirmer" ? " · à confirmer" : ""}`
    : null;
  return creer("div", null,
    creer("dt", null, creer("i", couleur ? { class: "pas", style: `background: ${couleur}` } : { class: "pas creux" }), nom),
    creer("dd", null,
      creer("b", { texte: u === null ? "— pas encore lu" : `${u} % utilisés` }),
      L.retourLong(f, maintenant) ? creer("span", { texte: L.retourLong(f, maintenant) }) : null,
      lu ? creer("span", { texte: lu }) : null));
}

function detail(q, maintenant) {
  const fr = L.fraicheur(q.fenetres, maintenant);
  const { cinq, semaine, autres } = L.fenetresPrincipales(q);
  const f = famille(q);
  const derniere = (q.fenetres || []).reduce((a, x) => (Date.parse(x.majLe) > (a ? Date.parse(a.majLe) : -Infinity) ? x : a), null);
  const quand = fr.le ? `${L.depuisTexte(fr.depuisMin)} (${L.momentTexte(fr.le, maintenant)}${derniere && ORIGINES[derniere.origine] ? `, ${ORIGINES[derniere.origine]}` : ""})` : "";
  const statut = {
    frais: `À jour : dernière lecture ${quand}.`,
    vieux: `Un peu vieux : dernière lecture ${quand}. Les chiffres ont peut-être bougé depuis.`,
    perime: `Plus à jour : dernière lecture ${quand}. Si tu as utilisé ce compte depuis, la lecture ne se fait plus : à vérifier.`,
    jamais: "Jamais lu pour l'instant.",
  }[fr.niveau];
  const notes = [];
  const n = q.resetsDisponibles?.nombre ?? 0;
  if (n > 0) {
    const fin = q.resetsDisponibles.prochaineFin ? Date.parse(q.resetsDisponibles.prochaineFin) : NaN;
    notes.push(creer("p", { class: "note cadeau-texte", texte: `Reset gratuit disponible : ${n}${Number.isNaN(fin) ? "" : ` (jusqu'à ${L.momentTexte(fin, maintenant)})`}.` }));
  } else if (q.resetRecu && !Number.isNaN(Date.parse(q.resetRecu.le))) {
    notes.push(creer("p", { class: "note", texte: `Reset gratuit reçu ${L.momentTexte(Date.parse(q.resetRecu.le), maintenant)}.` }));
  }
  if (fr.niveau !== "frais" && RELIRE[q.type]) notes.push(creer("p", { class: "note", texte: RELIRE[q.type] }));
  return creer("section", { class: "detail", id: `detail-${q.compteId}`, "aria-label": `Détails de ${q.nom}` },
    creer("div", { class: "detail-tete" },
      creer("b", { texte: q.nom }),
      creer("span", { class: "courriel", texte: q.courriel || "courriel pas encore associé", title: q.courriel || "" }),
      creer("button", { class: "fermer", type: "button", "aria-label": "Fermer les détails", title: "Fermer", texte: "×", onclick: () => basculer(q.compteId) })),
    creer("p", { class: `statut ${fr.niveau}` }, creer("i", { class: `point ${fr.niveau}` }), creer("span", { texte: statut })),
    creer("dl", { class: "fenetres" },
      rangeeDetail(q, cinq, "5 h", `var(--q-${f})`, maintenant),
      rangeeDetail(q, semaine, "Semaine", `var(--q-${f}2)`, maintenant),
      ...autres.map((x) => rangeeDetail(q, x, nomFenetre(q, x), null, maintenant))),
    ...notes,
    creer("button", { class: "bouton principal", type: "button", texte: `Ouvrir ${q.nom}`, onclick: () => ouvrir(q) }));
}

function afficherComptes() {
  const zone = $("comptes");
  const actif = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focus : null;
  const maintenant = Date.now();
  const quotas = donnees ? donnees.quotas : [];
  if (!quotas.length) {
    zone.replaceChildren(creer("p", { class: "vide", texte: lecture.ok === null ? "Lecture des quotas dans Atelier…" : "Pas encore de chiffres à montrer." }));
    return;
  }
  if (!quotas.some((q) => q.compteId === ouvertId)) ouvertId = null;
  const elements = quotas.map((q) => carte(q, maintenant));
  const i = quotas.findIndex((q) => q.compteId === ouvertId);
  if (i >= 0) elements.splice(Math.min(quotas.length - 1, i | 1) + 1, 0, detail(quotas[i], maintenant)); // sous la rangée du compte
  zone.replaceChildren(...elements);
  if (actif) { const e = zone.querySelector(`[data-focus="${actif}"]`); if (e) e.focus(); }
}

function basculer(id) {
  ouvertId = ouvertId === id ? null : id;
  afficherComptes();
  const e = $("comptes").querySelector(`[data-focus="info-${id}"]`);
  if (e) e.focus();
  const d = ouvertId === null ? null : $(`detail-${id}`);
  if (d) d.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function ouvrir(q) {
  const adresse = L.adresseSure(q.ouvrir) || OUVRIR_PAR_DEFAUT[q.type];
  try {
    await chrome.runtime.sendMessage({ type: "ouvrir", compteType: q.type, compteId: q.compteId, courriel: q.courriel || null, adresse });
  } catch { /* l'extension vient d'être rechargée */ }
  window.close();
}

function afficherAtelier() {
  const st = $("sousTitre");
  const maintenant = Date.now();
  if (lecture.ok === null) st.textContent = donnees ? `Relu dans Atelier ${depuis(donnees.quand, maintenant)} · mise à jour…` : "Lecture dans Atelier…";
  else if (lecture.ok) st.textContent = `Relu dans Atelier ${depuis(donnees.quand, maintenant)}`;
  else st.textContent = donnees ? `Chiffres gardés d'Atelier, relus ${depuis(donnees.quand, maintenant)}` : "Atelier n'a pas répondu.";

  const boite = $("alerteAtelier");
  const textes = {
    reconnecter: ["Atelier demande de te reconnecter.", " Ouvre Atelier une fois (cadenas), puis rouvre cette fenêtre."],
    reseau: ["Atelier injoignable.", " Vérifie ta connexion internet, puis appuie sur ↻."],
    erreur: ["Atelier a eu un problème", `${lecture.statut ? ` (code ${lecture.statut})` : ""}. Réessaie dans un instant avec ↻.`],
  };
  const t = lecture.ok === false ? textes[lecture.raison] || textes.erreur : null;
  boite.hidden = !t;
  if (t) {
    $("alerteTexte").replaceChildren(creer("b", { texte: t[0] }), t[1]);
    $("alerteLien").href = `${atelier}/quotas`;
    $("alerteLien").hidden = lecture.raison === "reseau";
  }
}

async function relire() {
  const bouton = $("rafraichir");
  bouton.setAttribute("aria-busy", "true");
  bouton.disabled = true;
  try {
    lecture = (await chrome.runtime.sendMessage({ type: "lire-quotas" })) || { ok: false, raison: "erreur" };
  } catch {
    lecture = { ok: false, raison: "erreur" };
  }
  if (lecture.ok) donnees = { quand: lecture.quand, quotas: lecture.quotas };
  bouton.removeAttribute("aria-busy");
  bouton.disabled = false;
  afficherAtelier();
  afficherComptes();
}

async function afficherExtension() {
  const d = await chrome.storage.local.get(["etat", "lectures", "sessionsClaude", "claudeActif", "miseAJour", "captures", "aEnvoyer"]);
  const maintenant = Date.now();
  const maj = d.miseAJour || {};
  const version = chrome.runtime.getManifest().version;
  $("version").textContent = maj.disponible ? `Version ${version} · la ${maj.disponible} est disponible.` : `Version ${version}.`;
  $("mettreAJour").hidden = !maj.disponible;
  const etat = d.etat || {};
  // Un problème d'envoi (ou une consigne) s'affiche en haut, sauf s'il redit l'alerte de lecture.
  const doublon = etat.atelier === "reconnecter" && lecture.ok === false && lecture.raison === "reconnecter";
  const message = etat.message || (etat.atelier === "erreur" ? "Atelier n'a pas accepté le dernier envoi." : "");
  $("etat").hidden = !message || doublon;
  $("etat").textContent = message;
  $("etat").classList.toggle("alerte", etat.atelier === "reconnecter" || etat.atelier === "erreur");
  $("envoi").textContent = etat.atelier === "ok" ? `Envois vers Atelier : relié ✓ (dernier envoi ${depuis(etat.atelierDepuis, maintenant)}).`
    : etat.atelier === "reconnecter" ? "Envois vers Atelier : en pause, il faut te reconnecter à Atelier."
      : etat.atelier === "erreur" ? "Envois vers Atelier : le dernier n'a pas marché." : "Rien envoyé d'ici pour l'instant.";
  $("google").hidden = !etat.googleInconnu;
  $("claude").hidden = !etat.claudeInconnu;

  const aEnvoyer = d.aEnvoyer || {};
  const cles = [...new Set([...Object.keys(d.lectures || {}), ...Object.keys(aEnvoyer)])];
  if (cles.length) {
    $("lectures").replaceChildren(...cles.map((cle) => {
      const [type, courriel] = cle.split(":");
      const l = (d.lectures || {})[cle];
      const nom = `${type === "claude" ? "Claude" : "Google"} · ${courriel}`;
      if (aEnvoyer[cle]) return creer("li", { texte: `${nom} — ${L.resumeFenetres(aEnvoyer[cle].fenetres)} : en attente d'envoi (repart toute seule)`, class: "attente" });
      return creer("li", { texte: `${nom} — ${L.resumeFenetres(l.fenetres)} (${depuis(l.quand, maintenant)})` });
    }));
  }
  const captures = (d.captures || []).slice(0, 6);
  if (captures.length) {
    $("captures").replaceChildren(...captures.map((c) => c.quoi === "illisible"
      ? creer("li", { texte: `${depuis(c.quand, maintenant)} · quota vu mais pas compris (${c.chemin || "?"}) : l'extension doit être ajustée.`, class: "attente" })
      : creer("li", { texte: `${depuis(c.quand, maintenant)} · ${c.origine === "conversation" ? "sous une conversation" : "page Usage"} · ${c.courriel || "compte inconnu"} — ${c.resume || "—"}` })));
  }
  const courriels = Object.keys(d.sessionsClaude || {});
  if (courriels.length) $("sessions").replaceChildren(...courriels.map((c) => creer("li", { texte: `${c}${c === d.claudeActif ? " (actif)" : ""}` })));
}

$("choisirClaude").addEventListener("click", async () => {
  const courriel = $("courrielClaude").value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(courriel)) return;
  await chrome.runtime.sendMessage({ type: "compte-claude-choisi", courriel });
  await afficherExtension();
});

$("choisirGoogle").addEventListener("click", async () => {
  const courriel = $("courrielGoogle").value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(courriel)) return;
  await chrome.runtime.sendMessage({ type: "compte-google-choisi", courriel });
  await afficherExtension();
});

$("mettreAJour").addEventListener("click", () => chrome.runtime.sendMessage({ type: "mettre-a-jour" }));
$("rafraichir").addEventListener("click", relire);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && ouvertId !== null) { e.preventDefault(); basculer(ouvertId); }
});
chrome.storage.onChanged.addListener((changements) => {
  if (changements.etat || changements.lectures || changements.sessionsClaude || changements.miseAJour || changements.captures || changements.aEnvoyer) afficherExtension();
  if (changements.options) { formatSemaine = (changements.options.newValue || {}).retourSemaine || "jours"; afficherComptes(); }
});

(async function demarrer() {
  const d = await chrome.storage.local.get(["options", "quotasAtelier"]);
  atelier = ((d.options && d.options.atelier) || ATELIER_PAR_DEFAUT).replace(/\/+$/, "");
  formatSemaine = (d.options && d.options.retourSemaine) || "jours";
  $("ouvrirAtelier").href = `${atelier}/quotas`;
  if (d.quotasAtelier && Array.isArray(d.quotasAtelier.quotas)) donnees = d.quotasAtelier; // tout de suite, puis relu
  afficherAtelier();
  afficherComptes();
  afficherExtension();
  relire().then(afficherExtension);
  chrome.runtime.sendMessage({ type: "verifier-mise-a-jour" }).then(afficherExtension, afficherExtension);
  setInterval(() => { afficherAtelier(); afficherComptes(); }, 30_000); // les « il y a » restent justes
})();
