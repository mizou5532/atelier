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


  // --- Fenêtre de l'extension : anneaux et fraîcheur des lectures (mêmes règles que le calendrier thermique) ---

  /** % utilisés d'une fenêtre d'Atelier : réinitialisée → 0, bloquée → 100, inconnue → null (affichée « — », jamais 0). */
  function utilisePct(f) {
    if (!f || typeof f !== "object") return null;
    if (f.etat === "plein") return 0;
    if (f.etat === "bloque") return 100;
    return typeof f.reste === "number" && Number.isFinite(f.reste) ? Math.max(0, Math.min(100, Math.round(100 - f.reste))) : null;
  }

  /** Quand ça revient, en très court : « 4 h », « 29 min », « ven. ». */
  function retourCourt(f) {
    if (!f || !f.reinit || f.etat === "plein") return null;
    const { relatif, jour } = f.reinit;
    if (typeof relatif !== "string") return null;
    return /jour/.test(relatif) ? String(jour || "") || null : relatif.replace(/^dans /, "");
  }

  /** Quand ça revient, en clair : « revient dans 3 h (à 17 h) », « revient dans 2 j 12 h (ven. à 21 h) ». */
  function retourLong(f, maintenant) {
    if (!f) return null;
    if (f.etat === "plein") return "déjà réinitialisée";
    if (!f.reinit || typeof f.reinit.relatif !== "string") return null;
    const { relatif, heure, jour } = f.reinit;
    const min = minutesAvant(f.reinit, maintenant);
    if (relatif === "maintenant" || (min !== null && min <= 0)) return "revient maintenant";
    const loin = min !== null ? min >= JOUR_MIN : /jour/.test(relatif);
    const dans = min !== null ? (loin ? joursHeures(min) : dureeCourte(min)) : relatif.replace(/^dans /, "");
    return `revient dans ${dans} (${loin ? `${jour} ` : ""}à ${heure})`;
  }

  // --- Retour de la semaine, au choix (réglage « Retour de la semaine ») ---
  const JOUR_MIN = 24 * 60;
  const FORMATS_SEMAINE = ["jours", "joursHeures", "heures", "jour", "jourHeure"];
  /** Minutes avant le retour, d'après l'heure exacte envoyée par Atelier (null si Atelier ne l'a pas donnée). */
  function minutesAvant(reinit, maintenant) {
    const t = reinit && typeof reinit.le === "string" ? Date.parse(reinit.le) : NaN;
    return Number.isNaN(t) || typeof maintenant !== "number" ? null : Math.ceil((t - maintenant) / 60_000);
  }
  /** « 29 min », « 5 h », « 60 h ». */
  const dureeCourte = (min) => (min < 60 ? `${Math.max(1, min)} min` : `${Math.round(min / 60)} h`);
  /** « 2 j 12 h », « 3 j ». */
  function joursHeures(min) {
    const h = Math.round(min / 60);
    return h % 24 ? `${Math.floor(h / 24)} j ${h % 24} h` : `${h / 24} j`;
  }

  /**
   * Quand revient une limite de la semaine, selon le format choisi :
   * jours « 3 jours » (par défaut) · joursHeures « 2 j 12 h » · heures « 60 h » · jour « ven. » · jourHeure « ven. 21 h ».
   * À moins de 24 h, « jours », « joursHeures » et « jour » donnent la durée (« 5 h »).
   */
  function retourSemaine(f, format, maintenant) {
    if (!f || !f.reinit || f.etat === "plein") return null;
    const choix = FORMATS_SEMAINE.includes(format) ? format : "jours";
    const { jour, heure } = f.reinit;
    if (choix === "jourHeure" && jour && heure) return `${jour} ${heure}`;
    const min = minutesAvant(f.reinit, maintenant);
    if (min === null) { // Atelier plus ancien : seulement le texte « dans 3 jours »
      if (choix === "jour" || choix === "jourHeure") return retourCourt(f);
      return typeof f.reinit.relatif === "string" ? f.reinit.relatif.replace(/^dans /, "") : null;
    }
    if (min <= 0) return "maintenant";
    if (choix === "heures" || min < JOUR_MIN) return dureeCourte(min);
    if (choix === "jour") return jour || dureeCourte(min);
    if (choix === "joursHeures") return joursHeures(min);
    const j = Math.round(min / JOUR_MIN);
    return `${j} jour${j > 1 ? "s" : ""}`;
  }

  /** Les deux fenêtres des anneaux (5 h dehors, semaine dedans) et les autres limites du compte. */
  function fenetresPrincipales(q) {
    const toutes = q && Array.isArray(q.fenetres) ? q.fenetres : [];
    const google = q && q.type === "google";
    const nomCinq = google ? "Gemini · 5 h" : "session";
    const nomSemaine = google ? "Gemini · semaine" : "semaine";
    return {
      cinq: toutes.find((f) => f.fenetre === nomCinq) || null,
      semaine: toutes.find((f) => f.fenetre === nomSemaine) || null,
      autres: toutes.filter((f) => f.fenetre !== nomCinq && f.fenetre !== nomSemaine),
    };
  }

  const FRAIS_MIN = 180; // jusqu'à 3 h : à jour
  const VIEUX_MIN = 24 * 60; // jusqu'à 24 h : un peu vieux; au-delà : plus à jour (Atelier dit « à confirmer »)

  /** La lecture la plus récente parmi les fenêtres d'un compte, et ce qu'elle vaut encore. */
  function fraicheur(fenetres, maintenant) {
    let dernier = null;
    for (const f of Array.isArray(fenetres) ? fenetres : []) {
      const t = f && typeof f.majLe === "string" ? Date.parse(f.majLe) : NaN;
      if (!Number.isNaN(t) && (dernier === null || t > dernier)) dernier = t;
    }
    if (dernier === null) return { niveau: "jamais", depuisMin: null, le: null };
    const depuisMin = Math.max(0, Math.floor((maintenant - dernier) / 60_000));
    return { niveau: depuisMin <= FRAIS_MIN ? "frais" : depuisMin <= VIEUX_MIN ? "vieux" : "perime", depuisMin, le: dernier };
  }

  /** « à l'instant », « il y a 12 min », « il y a 3 h 20 », « il y a 2 jours ». */
  function depuisTexte(min) {
    if (typeof min !== "number" || !Number.isFinite(min)) return "jamais";
    if (min < 1) return "à l'instant";
    if (min < 60) return `il y a ${Math.floor(min)} min`;
    if (min < 24 * 60) {
      const h = Math.floor(min / 60);
      const m = Math.floor(min % 60);
      return h < 10 && m >= 5 ? `il y a ${h} h ${String(m).padStart(2, "0")}` : `il y a ${h} h`;
    }
    const j = Math.floor(min / (24 * 60));
    return `il y a ${j} jour${j > 1 ? "s" : ""}`;
  }

  /** « aujourd'hui à 14 h 05 », « hier à 22 h », « lun. 1 déc. à 9 h 30 » (fuseau de l'ordinateur, ou celui donné). */
  function momentTexte(quand, maintenant, fuseau) {
    const o = fuseau ? { timeZone: fuseau } : {};
    const date = new Intl.DateTimeFormat("en-CA", { ...o, year: "numeric", month: "2-digit", day: "2-digit" });
    const civil = (t) => { const [a, m, j] = date.format(new Date(t)).split("-").map(Number); return Date.UTC(a, m - 1, j) / 86_400_000; };
    const [h, mi] = new Intl.DateTimeFormat("fr-CA", { ...o, hour: "numeric", minute: "2-digit", hourCycle: "h23" })
      .format(new Date(quand)).split(/\D+/).filter(Boolean).map(Number);
    const heure = mi ? `${h} h ${String(mi).padStart(2, "0")}` : `${h} h`;
    const ecart = civil(maintenant) - civil(quand);
    if (ecart === 0) return `aujourd'hui à ${heure}`;
    if (ecart === 1) return `hier à ${heure}`;
    const jour = new Intl.DateTimeFormat("fr-CA", { ...o, weekday: "short", day: "numeric", month: "short" }).format(new Date(quand));
    return `${jour} à ${heure}`;
  }

  /** Une adresse qu'on peut ouvrir dans un onglet : https seulement (jamais javascript:, data:, chrome:…). */
  function adresseSure(adresse) {
    try {
      const u = new URL(String(adresse));
      return u.protocol === "https:" ? u.href : null;
    } catch {
      return null;
    }
  }

  racine.AtelierLogique = { FORMATS_SEMAINE, retourSemaine, utilisePct, retourCourt, retourLong, fenetresPrincipales, fraicheur, depuisTexte, momentTexte, adresseSure, versionPlusRecente, lireUsageClaude, trouverCourriel, courrielDansTexte, lirePanneauAntigravity, doitEnvoyer, empreinteLecture, temoinsDeSession, adresseCompteGoogle };
})(typeof globalThis !== "undefined" ? globalThis : self);
