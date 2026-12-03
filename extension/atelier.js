// Atelier – quotas, sur Atelier : le bouton « Ouvrir » d'un compte demande à l'extension d'ouvrir le bon compte.
document.documentElement.dataset.atelierExtension = "1";
document.addEventListener("click", (e) => {
  const lien = e.target && e.target.closest ? e.target.closest("a[data-compte][data-type]") : null;
  if (!lien) return;
  const courriel = lien.dataset.courriel;
  const type = lien.dataset.type;
  if (!courriel || (type !== "claude" && type !== "google")) return; // sans courriel connu : lien ordinaire
  e.preventDefault();
  e.stopPropagation();
  try { chrome.runtime.sendMessage({ type: "ouvrir", compteType: type, courriel, adresse: lien.href }); } catch { window.open(lien.href, "_blank", "noopener"); }
}, true);
