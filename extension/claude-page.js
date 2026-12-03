// Atelier – quotas, dans la page claude.ai (monde de la page).
// Observe seulement les réponses que la page reçoit déjà (usage et compte). N'envoie aucune requête et ne change rien.
(() => {
  const original = window.fetch;
  if (typeof original !== "function" || original.__atelierQuotas) return;
  const CIBLE = /^\/api\//; // toutes les réponses JSON de l'API de claude.ai que la page reçoit déjà
  const enveloppe = async function (...args) {
    const reponse = await original.apply(this, args);
    try {
      const brute = typeof args[0] === "string" ? args[0] : args[0] instanceof URL ? args[0].href : args[0] && args[0].url;
      const chemin = brute ? new URL(brute, location.href).pathname : "";
      const taille = Number(reponse.headers.get("content-length") || 0);
      if (reponse.ok && CIBLE.test(chemin) && (reponse.headers.get("content-type") || "").includes("json") && taille < 2_000_000) {
        reponse.clone().json().then((donnees) => window.postMessage({ atelierQuotas: true, chemin, donnees }, location.origin), () => undefined);
      }
    } catch {
      // Jamais d'erreur visible dans la page.
    }
    return reponse;
  };
  enveloppe.__atelierQuotas = true;
  window.fetch = enveloppe;
})();
