// Atelier – quotas, sur claude.ai : transmet au service de l'extension ce que la page a reçu
// (le compte connecté, l'usage de la page Utilisation, et le quota qui passe dans une conversation).
(() => {
  // Réinjecté après une mise à jour de l'extension (ou deux fois) : la nouvelle copie remplace l'ancienne.
  if (typeof globalThis.__atelierRelaisArreter === "function") { try { globalThis.__atelierRelaisArreter(); } catch { /* rien */ } }
  const L = globalThis.AtelierLogique;

  const vivant = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch { return false; } };
  const envoyer = (message) => {
    if (!vivant()) return; // extension rechargée : cette copie ne sert plus, la nouvelle prend le relais
    try { chrome.runtime.sendMessage(message).catch(() => undefined); } catch { /* rien */ }
  };
  const lecture = (fenetres, chemin, origine, extra) => envoyer({
    type: "lecture", source: "claude", origine, org: L.orgDansChemin(chemin), chemin: L.cheminSansId(chemin), fenetres, ...extra,
  });
  const diagnostic = (chemin, quoi, detail) => envoyer({ type: "diagnostic-claude", chemin: L.cheminSansId(chemin), quoi, detail });

  /** Une erreur « limite atteinte » (429) dont le message est lui-même du JSON. */
  function limiteDansErreur(donnees) {
    const message = donnees && donnees.error && typeof donnees.error.message === "string" ? donnees.error.message : null;
    if (!message || !message.trim().startsWith("{")) return null;
    try { return JSON.parse(message); } catch { return null; }
  }

  const ecouter = (e) => {
    if (e.source !== window || !e.data || e.data.atelierQuotas !== 2 || !vivant()) return;
    const { genre, chemin } = e.data;
    try {
      if (genre === "json") {
        const d = e.data.donnees;
        const compte = L.compteDansReponse(chemin, d);
        if (compte) envoyer({ type: "compte-claude", courriel: compte.courriel, orgs: compte.orgs });
        if (d && typeof d === "object" && ("five_hour" in d || "seven_day" in d)) {
          const r = L.lireUsageClaude(d, Date.now());
          if (r.fenetres.length || r.avecResets) lecture(r.fenetres, chemin, "page", { resetsDisponibles: r.avecResets ? r.resetsDisponibles : undefined });
          else diagnostic(chemin, "usage-vide");
          return;
        }
        const limite = limiteDansErreur(d) || d;
        if (/message_limit|"windows"|exceeded_limit/.test(JSON.stringify(limite).slice(0, 200_000))) {
          const r = L.lireLimiteClaude(limite);
          if (r.fenetres.length) lecture(r.fenetres, chemin, "conversation");
        }
      } else if (genre === "flux-json") {
        const r = L.lireLimiteClaude(e.data.donnees);
        if (r.fenetres.length) lecture(r.fenetres, chemin, "conversation");
        else if (/"windows"/.test(JSON.stringify(e.data.donnees).slice(0, 50_000))) diagnostic(chemin, "flux-illisible", "JSON sans fenêtres connues");
      } else if (genre === "flux-octets") {
        const octets = e.data.octets instanceof Uint8Array ? e.data.octets : new Uint8Array(e.data.octets || []);
        const r = L.lireOctetsClaude(octets);
        if (r.fenetres.length) lecture(r.fenetres, chemin, "conversation");
        else {
          // Un quota est passé mais pas sous une forme connue : on le signale (la forme seulement, jamais le contenu).
          // Pas pour une réponse de Claude qui parle simplement de « message_limit », de « 5h » ou de « 7d » dans son texte :
          // il faut un champ qui porte exactement ce nom, ou du JSON où c'est une clé ou un type.
          const texte = new TextDecoder().decode(octets);
          const forme = L.structureProto(octets);
          if (/:"(5h|7d|five_hour|seven_day|message_limit|exceeded_limit)"/.test(forme) || /"type"\s*:\s*"message_limit"|"message_limit"\s*:/.test(texte)) {
            diagnostic(chemin, "flux-illisible", forme);
          }
        }
      }
    } catch {
      // Rien ne doit casser la page.
    }
  };
  window.addEventListener("message", ecouter);
  globalThis.__atelierRelaisArreter = () => window.removeEventListener("message", ecouter);
})();
