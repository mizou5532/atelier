// Atelier – quotas : logique pure de l'extension (aucun accès au réseau ni aux pages).
// Script classique : chargé comme script de contenu et par importScripts() dans le service d'arrière-plan.
(function (racine) {
  "use strict";

  const nombre = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const secondes = (iso) => {
    if (typeof iso !== "string") return null;
    const t = Date.parse(iso);
    return Number.isNaN(t) ? null : Math.floor(t / 1000);
  };
  const arrondi = (v) => Math.round(v * 10) / 10;
  const borne = (v) => Math.max(0, Math.min(100, v));

  /** Réponse de claude.ai `/api/organizations/{org}/usage` → fenêtres d'Atelier, et resets gratuits utilisables maintenant. */
  function lireUsageClaude(json, maintenant) {
    const fenetres = [];
    const ajouter = (cle, nom) => {
      const bloc = json && typeof json === "object" ? json[cle] : null;
      if (!bloc || typeof bloc !== "object") return;
      const utilise = nombre(bloc.utilization);
      if (utilise === null) return;
      fenetres.push({ fenetre: nom, reste: arrondi(borne(100 - utilise)), reinit_le: secondes(bloc.resets_at) });
    };
    ajouter("five_hour", "session");
    ajouter("seven_day", "semaine");
    ajouter("seven_day_sonnet", "semaine · Sonnet");
    ajouter("seven_day_opus", "semaine · Opus");

    const resetsDisponibles = [];
    const bloc = json && typeof json === "object" ? json.cedar_ember : null;
    const avecResets = !!(bloc && Array.isArray(bloc.grants));
    if (avecResets) {
      for (const g of bloc.grants.slice(0, 200)) {
        if (!g || typeof g !== "object" || g.paused === true) continue;
        const restants = nombre(g.resets_left) || 0;
        const debut = secondes(g.starts_at);
        const fin = secondes(g.ends_at);
        if (restants <= 0) continue;
        if (debut !== null && debut * 1000 > maintenant) continue;
        if (fin !== null && fin * 1000 <= maintenant) continue;
        for (let i = 0; i < Math.min(restants, 20); i++) resetsDisponibles.push({ expire_le: fin });
      }
    }
    return { fenetres, resetsDisponibles: resetsDisponibles.slice(0, 20), avecResets };
  }

  const COURRIEL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

  /** Le courriel du compte dans une réponse de claude.ai (clé `email_address`, 4 niveaux au plus). */
  function trouverCourriel(json, profondeur) {
    const p = profondeur === undefined ? 4 : profondeur;
    if (!json || typeof json !== "object" || p < 0) return null;
    if (typeof json.email_address === "string" && COURRIEL.test(json.email_address)) return json.email_address.trim().toLowerCase();
    for (const v of Object.values(json)) {
      const t = trouverCourriel(v, p - 1);
      if (t) return t;
    }
    return null;
  }

  function courrielDansTexte(texte) {
    const m = typeof texte === "string" ? texte.match(COURRIEL) : null;
    return m ? m[0].toLowerCase() : null;
  }

  /** « 5d 12h », « 3h 20m », « 45m », « 2 j 3 h » → millisecondes. */
  function duree(texte) {
    let ms = 0;
    let vu = false;
    const re = /(\d+(?:[.,]\d+)?)\s*(d|j|h|m)\b/gi;
    let m;
    while ((m = re.exec(texte))) {
      const v = Number(m[1].replace(",", "."));
      const u = m[2].toLowerCase();
      ms += v * (u === "d" || u === "j" ? 86_400_000 : u === "h" ? 3_600_000 : 60_000);
      vu = true;
    }
    return vu ? ms : null;
  }

  /** Texte du panneau « Usage » d'Antigravity → fenêtres d'Atelier (groupes Gemini, et Claude et GPT). */
  function lirePanneauAntigravity(texte, maintenant) {
    const resultats = [];
    let groupe = null;
    let courante = null;
    const fenetre = (nom) => {
      let f = resultats.find((x) => x.fenetre === nom);
      if (!f) { f = { fenetre: nom, reste: null, reinit_le: null }; resultats.push(f); }
      return f;
    };
    for (const brute of String(texte || "").split(/\n+/)) {
      const ligne = brute.trim();
      if (!ligne) continue;
      if (/claude\s*(and|et|&)\s*gpt/i.test(ligne)) { groupe = "Claude et GPT"; courante = null; }
      else if (/gemini/i.test(ligne) && /mod[eè]l/i.test(ligne)) { groupe = "Gemini"; courante = null; }
      if (groupe && /(weekly|hebdo)/i.test(ligne)) courante = fenetre(`${groupe} · semaine`);
      else if (groupe && /(\b5\s*-?\s*h(ours?)?\b|5\s*heures)/i.test(ligne) && /limi/i.test(ligne)) courante = fenetre(`${groupe} · 5 h`);
      if (!courante) continue;
      const reste = ligne.match(/(\d+(?:[.,]\d+)?)\s*%\s*(left|remaining|restants?)/i);
      if (reste) courante.reste = borne(Number(reste[1].replace(",", ".")));
      const utilise = ligne.match(/(\d+(?:[.,]\d+)?)\s*%\s*(used|utilis)/i);
      if (utilise && !reste) courante.reste = borne(100 - Number(utilise[1].replace(",", ".")));
      const reinit = ligne.match(/(?:resets?\s+in|r[ée]initialis\w*\s+dans)\s+(.+)$/i);
      if (reinit) {
        const ms = duree(reinit[1]);
        if (ms !== null) courante.reinit_le = Math.floor((maintenant + ms) / 1000);
      }
    }
    return resultats.filter((f) => f.reste !== null);
  }

  /** Au plus un envoi par minute, et seulement si les chiffres ont changé (plus un signe de vie toutes les 15 minutes). */
  function doitEnvoyer(precedent, empreinte, maintenant) {
    if (!precedent) return true;
    const ecoule = maintenant - precedent.quand;
    if (ecoule < 60_000) return false;
    if (precedent.empreinte === empreinte && ecoule < 15 * 60_000) return false;
    return true;
  }

  /** Empreinte d'une lecture : les % et le nombre de resets gratuits (pas les secondes des réinitialisations, qui bougent à chaque lecture). */
  function empreinteLecture(lecture) {
    const f = (lecture.fenetres || []).map((x) => `${x.fenetre}=${x.reste}`).sort().join("|");
    return `${f}#${lecture.resetsDisponibles ? lecture.resetsDisponibles.length : "-"}`;
  }

  /** Les témoins de claude.ai qui forment la session, sans ceux de Cloudflare (protection contre les robots). */
  function temoinsDeSession(temoins) {
    return (temoins || []).filter((t) => !/^(__cf|cf_|_cfuvid)/i.test(t.name));
  }

  function adresseCompteGoogle(courriel, suite) {
    return `https://accounts.google.com/AccountChooser?Email=${encodeURIComponent(courriel)}&continue=${encodeURIComponent(suite)}`;
  }

  /** « 1.0.10 » est plus récente que « 1.0.9 ». Une version illisible n'est jamais plus récente. */
  function versionPlusRecente(distante, locale) {
    const morceaux = (v) => (/^\d+(\.\d+)*$/.test(String(v)) ? String(v).split(".").map(Number) : null);
    const a = morceaux(distante);
    const b = morceaux(locale);
    if (!a || !b) return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return false;
  }

  racine.AtelierLogique = { versionPlusRecente, lireUsageClaude, trouverCourriel, courrielDansTexte, lirePanneauAntigravity, doitEnvoyer, empreinteLecture, temoinsDeSession, adresseCompteGoogle };
})(typeof globalThis !== "undefined" ? globalThis : self);
