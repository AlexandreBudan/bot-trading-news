import { createHash } from "node:crypto";

const TRACKING_PARAMS = /^(utm_|mc_|fbclid$|gclid$|cmpid$|__source$|taid$|mod$)/i;

/** Normalise une URL pour le dédoublonnage (paramètres de tracking, ancre, slash final). */
export function normalizeUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl.trim());
    url.hash = "";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
    return `${url.protocol}//${url.host}${path}${url.search}`;
  } catch {
    return rawUrl.trim();
  }
}

/** Titre réduit à ses lettres/chiffres, sans accents ni casse : "Wall Street attendue en hausse !" → "wall street attendue en hausse". */
export function normalizeTitle(title: string): string {
  return title
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function sha1(value: string): string {
  return createHash("sha1").update(value).digest("hex");
}

/** Coupe proprement un texte pour respecter les limites Discord. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Échappe une chaîne pour l'insérer telle quelle dans une RegExp. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Construit une RegExp qui trouve l'un des termes en "mot entier".
 * \b ne gère ni les accents ni les termes contenant "&" ou "/" : on utilise des
 * lookarounds Unicode à la place.
 */
export function buildTermsRegExp(terms: readonly string[]): RegExp | null {
  if (terms.length === 0) return null;
  // Les termes les plus longs d'abord, pour que "nasdaq 100" l'emporte sur "nasdaq".
  const alternatives = [...terms]
    .sort((a, b) => b.length - a.length)
    .map((term) => escapeRegExp(term.toLowerCase()).replace(/\s+/g, "[\\s-]+"));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}])`, "iu");
}
