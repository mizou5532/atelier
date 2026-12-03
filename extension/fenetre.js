const ATELIER_PAR_DEFAUT = "https://atelier.hamzahlal86.workers.dev";
const ilYa = (quand) => {
  const min = Math.round((Date.now() - quand) / 60_000);
  return min < 1 ? "à l'instant" : min < 60 ? `il y a ${min} min` : `il y a ${Math.round(min / 60)} h`;
};
const texte = (el, t) => { el.textContent = t; return el; };

async function afficher() {
  const d = await chrome.storage.local.get(["etat", "lectures", "sessionsClaude", "claudeActif", "options", "miseAJour"]);
  const maj = d.miseAJour || {};
  const version = chrome.runtime.getManifest().version;
  texte(document.getElementById("version"), maj.disponible ? `Version ${version} · la ${maj.disponible} est disponible.` : `Version ${version}.`);
  document.getElementById("mettreAJour").hidden = !maj.disponible;
  const etat = d.etat || {};
  const atelier = ((d.options && d.options.atelier) || ATELIER_PAR_DEFAUT).replace(/\/+$/, "");
  document.getElementById("ouvrirAtelier").href = `${atelier}/quotas`;
  const boite = document.getElementById("etat");
  boite.classList.toggle("alerte", etat.atelier === "reconnecter" || etat.atelier === "erreur");
  texte(boite, etat.atelier === "ok" ? `Atelier relié ✓ (envoi ${ilYa(etat.atelierDepuis)})${etat.message ? ` · ${etat.message}` : ""}`
    : etat.message || "Rien envoyé pour l'instant.");
  document.getElementById("google").hidden = !etat.googleInconnu;
  document.getElementById("claude").hidden = !etat.claudeInconnu;

  const lectures = document.getElementById("lectures");
  const entrees = Object.entries(d.lectures || {});
  if (entrees.length) {
    lectures.replaceChildren(...entrees.map(([cle, l]) => {
      const [type, courriel] = cle.split(":");
      const resume = l.fenetres.map((f) => `${f.fenetre} ${100 - f.reste} % utilisés`).join(" · ");
      return texte(document.createElement("li"), `${type === "claude" ? "Claude" : "Google"} · ${courriel} — ${resume} (${ilYa(l.quand)})`);
    }));
  }
  const sessions = document.getElementById("sessions");
  const courriels = Object.keys(d.sessionsClaude || {});
  if (courriels.length) {
    sessions.replaceChildren(...courriels.map((c) => texte(document.createElement("li"), `${c}${c === d.claudeActif ? " (actif)" : ""}`)));
  }
}

document.getElementById("choisirClaude").addEventListener("click", async () => {
  const courriel = document.getElementById("courrielClaude").value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(courriel)) return;
  await chrome.runtime.sendMessage({ type: "compte-claude-choisi", courriel });
  await afficher();
});

document.getElementById("choisirGoogle").addEventListener("click", async () => {
  const courriel = document.getElementById("courrielGoogle").value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(courriel)) return;
  await chrome.runtime.sendMessage({ type: "compte-google-choisi", courriel });
  await afficher();
});

document.getElementById("mettreAJour").addEventListener("click", () => chrome.runtime.sendMessage({ type: "mettre-a-jour" }));

chrome.runtime.sendMessage({ type: "verifier-mise-a-jour" }).then(afficher, afficher);
afficher();
