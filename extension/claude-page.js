// Atelier – quotas, dans la page claude.ai (monde de la page).
// Observe seulement les réponses que la page reçoit déjà : réponses JSON (page Utilisation, compte), et le flux d'une
// conversation, où passe le quota affiché sous la zone de saisie (« message_limit »). N'envoie aucune requête,
// ne change rien à ce que la page reçoit, et ne garde jamais le texte des conversations.
(() => {
  const VERSION = 2; // version des messages envoyés au relais
  const actuel = window.fetch;
  if (typeof actuel !== "function") return;
  // Réinjecté après une mise à jour de l'extension : on remplace l'ancien capteur (on garde le vrai fetch de la page).
  const original = actuel.__atelierOriginal || actuel;
  const CIBLE = /^\/api\//;
  const MARQUES = ["message_limit", "5h", "7d", "five_hour", "seven_day", "exceeded"].map((m) => new TextEncoder().encode(m));
  const MAX_FLUX = 20_000_000; // octets lus au plus par flux (bien plus qu'une longue réponse)

  const poster = (message) => {
    try { window.postMessage({ atelierQuotas: VERSION, ...message }, location.origin); } catch { /* jamais d'erreur visible */ }
  };

  function contient(octets, marque) {
    outer: for (let i = 0; i + marque.length <= octets.length; i++) {
      for (let j = 0; j < marque.length; j++) if (octets[i + j] !== marque[j]) continue outer;
      return true;
    }
    return false;
  }
  const marquee = (octets) => MARQUES.some((m) => contient(octets, m));

  /** Flux texte (SSE, lignes JSON) : seuls les événements qui parlent de limites sont transmis. */
  function lecteurTexte(chemin) {
    const dec = new TextDecoder();
    let reste = "";
    const traiter = (bloc) => {
      if (!/message_limit|"windows"/.test(bloc)) return;
      const donnees = bloc.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n") || bloc.trim();
      try { poster({ genre: "flux-json", chemin, donnees: JSON.parse(donnees) }); }
      catch { poster({ genre: "flux-octets", chemin, octets: new TextEncoder().encode(bloc.slice(0, 20_000)) }); }
    };
    return {
      ajouter(octets) {
        reste += dec.decode(octets, { stream: true });
        const blocs = reste.split(/\r?\n\r?\n|\r\r/);
        reste = blocs.pop();
        if (reste.length > 2_000_000) reste = reste.slice(-200_000);
        for (const b of blocs) traiter(b);
      },
      finir() { reste += dec.decode(); if (reste.trim()) traiter(reste); },
    };
  }

  /** Flux en trames (Connect / gRPC-Web : 1 octet d'options, 4 octets de longueur, puis le message). */
  function lecteurTrames(chemin, json) {
    let tampon = new Uint8Array(0);
    const envoyerTrame = async (options, charge) => {
      let octets = charge;
      if (options & 0x01) { // compressée (gzip)
        try { octets = new Uint8Array(await new Response(new Blob([charge]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()); } catch { return; }
      }
      if (!marquee(octets)) return;
      if (json || options & 0x02 || options & 0x80) {
        try { poster({ genre: "flux-json", chemin, donnees: JSON.parse(new TextDecoder().decode(octets)) }); return; } catch { /* pas du JSON */ }
      }
      poster({ genre: "flux-octets", chemin, octets: octets.slice(0, 200_000) });
    };
    return {
      ajouter(octets) {
        const t = new Uint8Array(tampon.length + octets.length);
        t.set(tampon); t.set(octets, tampon.length); tampon = t;
        while (tampon.length >= 5) {
          const longueur = ((tampon[1] << 24) >>> 0) + (tampon[2] << 16) + (tampon[3] << 8) + tampon[4];
          if (longueur > 50_000_000) { tampon = new Uint8Array(0); return; } // pas des trames : on laisse tomber
          if (tampon.length < 5 + longueur) return;
          envoyerTrame(tampon[0], tampon.slice(5, 5 + longueur));
          tampon = tampon.slice(5 + longueur);
        }
      },
      finir() {},
    };
  }

  async function lireFlux(reponse, chemin, type) {
    const lecteur = reponse.body && reponse.body.getReader();
    if (!lecteur) return;
    const trames = /connect|grpc|proto|octet-stream/i.test(type);
    const traitement = trames ? lecteurTrames(chemin, /json/i.test(type)) : lecteurTexte(chemin);
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        total += value.length;
        traitement.ajouter(value);
        if (total > MAX_FLUX) { lecteur.cancel().catch(() => undefined); break; }
      }
      traitement.finir();
    } catch {
      // Flux coupé (bouton Arrêter, page fermée) : rien à faire.
    }
  }

  function observer(chemin, reponse) {
    if (!reponse || !CIBLE.test(chemin)) return;
    const type = reponse.headers.get("content-type") || "";
    if (!reponse.ok && reponse.status !== 429) return;
    if (/event-stream|ndjson|jsonl|connect|grpc|proto|octet-stream/i.test(type)) {
      lireFlux(reponse.clone(), chemin, type);
      return;
    }
    const taille = Number(reponse.headers.get("content-length") || 0);
    if (/json/i.test(type) && taille < 2_000_000) {
      reponse.clone().json().then((donnees) => poster({ genre: "json", chemin, donnees, statut: reponse.status }), () => undefined);
    }
  }

  const cheminDe = (entree) => {
    try {
      const brute = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree && entree.url;
      return brute ? new URL(brute, location.href).pathname : "";
    } catch { return ""; }
  };

  const enveloppe = async function (...args) {
    const reponse = await original.apply(this, args);
    try { observer(cheminDe(args[0]), reponse); } catch { /* jamais d'erreur visible dans la page */ }
    return reponse;
  };
  enveloppe.__atelierQuotas = true;
  enveloppe.__atelierVersion = VERSION;
  enveloppe.__atelierOriginal = original;
  window.fetch = enveloppe;

  // Les anciennes requêtes XMLHttpRequest (au cas où la page s'en sert encore pour une partie).
  const XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (XHR) {
    const ouvrir = XHR.__atelierOpen || XHR.open;
    XHR.__atelierOpen = ouvrir;
    XHR.open = function (methode, adresse, ...reste) {
      try {
        const chemin = cheminDe(String(adresse));
        if (CIBLE.test(chemin)) {
          this.addEventListener("load", () => {
            try {
              const type = this.getResponseHeader("content-type") || "";
              if (this.status < 200 || this.status >= 300 || !/json/i.test(type)) return;
              const donnees = this.responseType === "json" ? this.response : (this.responseType === "" || this.responseType === "text") && this.responseText.length < 2_000_000 ? JSON.parse(this.responseText) : null;
              if (donnees) poster({ genre: "json", chemin, donnees, statut: this.status });
            } catch { /* rien */ }
          });
        }
      } catch { /* rien */ }
      return ouvrir.call(this, methode, adresse, ...reste);
    };
  }
})();
