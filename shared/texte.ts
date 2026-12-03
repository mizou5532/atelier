const ENTITES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " " };

/** Le texte lisible d'une page HTML : sans scripts, styles ni balises, espaces réduits, 20 000 caractères au plus. */
export function texteDe(html: string): string {
  return html
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (e) => ENTITES[e] ?? e)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20_000);
}
