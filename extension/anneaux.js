// Atelier – quotas : les anneaux de la fenêtre de l'extension (même dessin que le calendrier thermique, style A1).
// Anneau extérieur : la limite de 5 h. Anneau intérieur : la semaine. Au centre : l'initiale du compte.
// Construit avec le DOM (createElementNS), jamais avec du texte HTML : rien de ce qui vient d'Atelier n'est interprété.
(function (racine) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";

  function el(nom, attributs, parent) {
    const e = document.createElementNS(NS, nom);
    for (const [k, v] of Object.entries(attributs)) e.setAttribute(k, String(v));
    if (parent) parent.appendChild(e);
    return e;
  }

  const pt = (m, r, a) => [m + r * Math.cos(a), m + r * Math.sin(a)];
  function arc(m, r, debut, fin) {
    const [x1, y1] = pt(m, r, debut);
    const [x2, y2] = pt(m, r, fin);
    return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${fin - debut > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  }

  /** Une piste pâle, puis la part utilisée (en partant de midi, dans le sens des aiguilles). Inconnu : la piste seule. */
  function anneau(svg, m, r, ep, pct, couleur) {
    const D = -Math.PI / 2;
    el("circle", { class: "piste", cx: m, cy: m, r, fill: "none", stroke: couleur, "stroke-width": ep }, svg);
    const p = typeof pct === "number" ? Math.max(0, Math.min(100, pct)) : 0;
    if (p >= 100) el("circle", { cx: m, cy: m, r, fill: "none", stroke: couleur, "stroke-width": ep }, svg);
    else if (p > 0) el("path", { d: arc(m, r, D, D + (Math.PI * 2 * p) / 100), fill: "none", stroke: couleur, "stroke-width": ep, "stroke-linecap": "round" }, svg);
  }

  function cadeau(svg, x, y, couleur) {
    const g = el("g", { transform: `translate(${x} ${y})`, class: "cadeau" }, svg);
    el("circle", { r: 12, fill: "var(--card)" }, g);
    el("circle", { r: 10, fill: couleur }, g);
    el("rect", { x: -5, y: -1, width: 10, height: 6.5, rx: 1, fill: "var(--card)" }, g);
    el("rect", { x: -6, y: -4.5, width: 12, height: 3.5, rx: 1, fill: "var(--card)" }, g);
    el("rect", { x: -0.9, y: -4.5, width: 1.8, height: 10, fill: couleur }, g);
    el("path", { d: "M0 -4.5 C -3 -9, -6 -5, 0 -4.5 C 6 -5, 3 -9, 0 -4.5", fill: "none", stroke: "var(--card)", "stroke-width": 1.4 }, g);
  }

  /**
   * @param {{ taille: number, famille: "claude"|"gemini", cinq: number|null, semaine: number|null, lettre: string, cadeau: boolean }} o
   *   cinq et semaine : % utilisés (null = inconnu).
   */
  function dessinerAnneaux(o) {
    const S = o.taille;
    const k = S / 108;
    const ep = 10 * k;
    const ecart = 4 * k;
    const m = S / 2;
    const r1 = m - ep / 2;
    const r2 = r1 - ep - ecart;
    const svg = el("svg", { class: "dessin-anneaux", width: S, height: S, viewBox: `0 0 ${S} ${S}`, "aria-hidden": "true", focusable: "false" });
    anneau(svg, m, r1, ep, o.cinq, `var(--q-${o.famille})`);
    anneau(svg, m, r2, ep, o.semaine, `var(--q-${o.famille}2)`);
    const lettre = String(o.lettre || "").slice(0, 3);
    const t = el("text", {
      x: m, y: m, "text-anchor": "middle", "dominant-baseline": "central", fill: "var(--ink)",
      "font-family": "Georgia, 'Times New Roman', serif", "font-size": (29 * k * (lettre.length > 1 ? 0.72 : 1)).toFixed(1), "font-weight": 500,
    }, svg);
    t.textContent = lettre;
    if (o.cadeau) cadeau(svg, S - 10, 10, `var(--q-${o.famille})`);
    return svg;
  }

  racine.AtelierAnneaux = { dessinerAnneaux };
})(typeof globalThis !== "undefined" ? globalThis : self);
