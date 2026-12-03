// Atelier – quotas, sur Atelier et sur le calendrier thermique : le bouton « Ouvrir » d'un compte (ou une tuile de quotas)
// demande à l'extension d'ouvrir le bon compte. Sur Atelier (derrière le cadenas), l'extension apprend aussi quel courriel
// va avec quel compte, pour que le calendrier n'ait jamais à afficher de courriel.
document.documentElement.dataset.atelierExtension = "1";
const SUR_ATELIER = location.hostname === "atelier.hamzahlal86.workers.dev" || location.hostname === "127.0.0.1";

function apprendre() {
  const liste = [];
  for (const a of document.querySelectorAll("a[data-compte][data-type][data-courriel]")) {
    if (a.dataset.courriel) liste.push({ id: Number(a.dataset.compte), type: a.dataset.type, courriel: a.dataset.courriel });
  }
  if (liste.length) { try { chrome.runtime.sendMessage({ type: "comptes-connus", liste }); } catch { /* extension rechargée */ } }
}
if (SUR_ATELIER) {
  let minuterie = null;
  new MutationObserver(() => { if (!minuterie) minuterie = setTimeout(() => { minuterie = null; apprendre(); }, 800); })
    .observe(document.documentElement, { childList: true, subtree: true });
}

document.addEventListener("click", (e) => {
  const lien = e.target && e.target.closest ? e.target.closest("a[data-compte][data-type]") : null;
  if (!lien) return;
  const type = lien.dataset.type;
  if (type !== "claude" && type !== "google") return;
  e.preventDefault();
  e.stopPropagation();
  const message = { type: "ouvrir", compteType: type, compteId: Number(lien.dataset.compte), courriel: lien.dataset.courriel || null, adresse: lien.href };
  try { chrome.runtime.sendMessage(message); } catch { window.open(lien.href, "_blank", "noopener"); }
}, true);
