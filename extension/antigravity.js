// Atelier – quotas, sur Antigravity : lit le panneau « Usage » quand il s'ouvre (menu du modèle → View Usage). Ne clique sur rien.
(() => {
  // Réinjecté après une mise à jour de l'extension : la nouvelle copie remplace l'ancienne.
  if (typeof globalThis.__atelierAntigravityArreter === "function") { try { globalThis.__atelierAntigravityArreter(); } catch { /* rien */ } }
  const L = globalThis.AtelierLogique;
  let dernier = "";
  let minuterie = null;

  const IGNORES = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA)$/;

  /** Les panneaux possibles : autour de chaque « Weekly limit » visible dans la page (jamais le texte d'un script). */
  function panneaux() {
    const marcheur = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && !IGNORES.test(n.parentElement.tagName) && /(weekly limit|limite hebdo)/i.test(n.nodeValue || "")
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    const trouves = [];
    for (let noeud = marcheur.nextNode(); noeud && trouves.length < 10; noeud = marcheur.nextNode()) {
      // Le plus grand conteneur autour du panneau qui reste petit (il peut inclure la liste des modèles, sans effet sur la lecture).
      let choisi = null;
      for (let el = noeud.parentElement; el && el !== document.body; el = el.parentElement) {
        const t = el.textContent || "";
        if (t.length > 4000) break;
        if (/%\s*(left|restant)/i.test(t)) choisi = el;
      }
      if (choisi && !trouves.includes(choisi)) trouves.push(choisi);
    }
    return trouves;
  }

  const BLOCS = /^(DIV|P|LI|UL|OL|SECTION|ARTICLE|HEADER|FOOTER|H[1-6]|TR|TD|TH|TABLE|BUTTON|LABEL|DIALOG|MENU|NAV|BR)$/;

  /** Le texte du panneau, une ligne par bloc, même si la page n'est pas affichée (innerText colle alors tout). */
  function texteDe(el) {
    const morceaux = [];
    const parcourir = (n) => {
      if (n.nodeType === Node.TEXT_NODE) { morceaux.push(n.nodeValue); return; }
      if (n.nodeType !== Node.ELEMENT_NODE || /^(SCRIPT|STYLE|SVG)$/i.test(n.tagName)) return;
      const bloc = BLOCS.test(n.tagName);
      if (bloc) morceaux.push("\n");
      for (const enfant of n.childNodes) parcourir(enfant);
      if (bloc) morceaux.push("\n");
    };
    parcourir(el);
    return morceaux.join("").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  }

  function courriel() {
    for (const el of document.querySelectorAll("[aria-label*='@'], [title*='@'], img[alt*='@'], [data-email]")) {
      const c = L.courrielDansTexte([el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("alt"), el.getAttribute("data-email")].join(" "));
      if (c) return c;
    }
    return null;
  }

  function lire() {
    minuterie = null;
    try { if (!chrome.runtime || !chrome.runtime.id) { arreter(); return; } } catch { arreter(); return; } // extension rechargée
    for (const p of panneaux()) {
      const texte = texteDe(p);
      const fenetres = L.lirePanneauAntigravity(texte, Date.now());
      if (!fenetres.length) continue;
      if (texte === dernier) return;
      dernier = texte;
      try { chrome.runtime.sendMessage({ type: "lecture", source: "antigravity", fenetres, courriel: courriel() }); } catch { /* extension rechargée */ }
      return;
    }
  }

  const observateur = new MutationObserver(() => { if (!minuterie) minuterie = setTimeout(lire, 400); });
  observateur.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  function arreter() { observateur.disconnect(); clearTimeout(minuterie); minuterie = null; }
  globalThis.__atelierAntigravityArreter = arreter;
  lire();
})();
