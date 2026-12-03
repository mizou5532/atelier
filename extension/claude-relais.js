// Atelier – quotas, sur claude.ai : transmet au service de l'extension ce que la page a reçu (usage, courriel du compte).
window.addEventListener("message", (e) => {
  if (e.source !== window || !e.data || e.data.atelierQuotas !== true) return;
  const L = globalThis.AtelierLogique;
  const { chemin, donnees } = e.data;
  try {
    if (/\/usage\/?$/.test(chemin)) {
      const r = L.lireUsageClaude(donnees, Date.now());
      if (r.fenetres.length || r.avecResets) {
        chrome.runtime.sendMessage({ type: "lecture", source: "claude", fenetres: r.fenetres, resetsDisponibles: r.avecResets ? r.resetsDisponibles : undefined });
      }
    } else {
      const courriel = L.trouverCourriel(donnees);
      if (courriel) chrome.runtime.sendMessage({ type: "compte-claude", courriel });
    }
  } catch {
    // L'extension a peut-être été rechargée : on ignore.
  }
});
