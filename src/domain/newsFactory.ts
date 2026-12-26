import { classify } from "./classifier.js";
import { normalizeTitle, normalizeUrl, sha1 } from "./text.js";
import type { NewsItem, RawNewsItem } from "./types.js";

/** Enrichit un article brut : identifiants de dédoublonnage + classification. */
export function toNewsItem(raw: RawNewsItem): NewsItem {
  return {
    ...raw,
    id: sha1(normalizeUrl(raw.url)),
    titleHash: sha1(normalizeTitle(raw.title)),
    ...classify(raw),
  };
}
