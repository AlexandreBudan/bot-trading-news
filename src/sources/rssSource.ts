import Parser from "rss-parser";
import type { RawNewsItem } from "../domain/types.js";
import { getRaw, HttpError } from "./http.js";
import type { NewsSource } from "./types.js";

export interface RssSourceOptions {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  /**
   * Google News suffixe ses titres par " - Média". Activer pour extraire le vrai média
   * et garder un titre propre (meilleur dédoublonnage avec les flux directs).
   */
  readonly splitPublisherFromTitle?: boolean;
  readonly minIntervalMs?: number;
}

const parser = new Parser();

export class RssSource implements NewsSource {
  readonly id: string;
  readonly name: string;
  readonly minIntervalMs: number | undefined;
  /** Cache HTTP conditionnel : un flux inchangé répond 304, sans corps à télécharger ni à parser. */
  private etag: string | undefined;
  private lastModified: string | undefined;

  constructor(private readonly options: RssSourceOptions) {
    this.id = options.id;
    this.name = options.name;
    this.minIntervalMs = options.minIntervalMs;
  }

  async fetchLatest(): Promise<RawNewsItem[]> {
    const response = await getRaw({
      url: this.options.url,
      label: this.id,
      headers: {
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        ...(this.etag ? { "If-None-Match": this.etag } : {}),
        ...(this.lastModified ? { "If-Modified-Since": this.lastModified } : {}),
      },
    });
    if (response.status === 304) return [];
    if (!response.ok) throw new HttpError(response.status, this.id);

    this.etag = response.headers.get("etag") ?? undefined;
    this.lastModified = response.headers.get("last-modified") ?? undefined;

    const feed = await parser.parseString(await response.text());
    return feed.items.flatMap((item) => this.toRawItem(item));
  }

  private toRawItem(item: Parser.Item): RawNewsItem[] {
    const rawTitle = item.title?.trim();
    const url = item.link?.trim();
    if (!rawTitle || !url) return [];

    const { title, publisher } = this.options.splitPublisherFromTitle
      ? splitPublisher(rawTitle)
      : { title: rawTitle, publisher: undefined };
    const summary = cleanSummary(item.contentSnippet ?? item.summary, title);

    return [
      {
        sourceId: this.id,
        sourceName: publisher ?? this.name,
        title,
        url,
        ...(summary ? { summary } : {}),
        publishedAt: parseDate(item.isoDate ?? item.pubDate),
      },
    ];
  }
}

/** "Wall Street attendue en hausse - Zonebourse" → { title, publisher: "Zonebourse" } */
export function splitPublisher(rawTitle: string): { title: string; publisher: string | undefined } {
  const index = rawTitle.lastIndexOf(" - ");
  if (index <= 0) return { title: rawTitle, publisher: undefined };
  return { title: rawTitle.slice(0, index).trim(), publisher: rawTitle.slice(index + 3).trim() || undefined };
}

function cleanSummary(raw: string | undefined, title: string): string | undefined {
  const text = raw?.replace(/\s+/g, " ").trim();
  // Certains flux (Google News) répètent simplement le titre : inutile de l'afficher deux fois.
  if (!text || text.startsWith(title)) return undefined;
  return text;
}

function parseDate(raw: string | undefined): Date {
  const date = raw ? new Date(raw) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}
