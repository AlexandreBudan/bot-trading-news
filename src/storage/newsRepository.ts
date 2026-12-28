import type { DatabaseSync } from "node:sqlite";
import type { Bias, BiasSource, NewsItem } from "../domain/types.js";

/** Fenêtre pendant laquelle un même titre (toutes sources confondues) est considéré comme un doublon. */
const DUPLICATE_TITLE_WINDOW_MS = 48 * 3_600_000;

export interface RecentNewsQuery {
  readonly since: Date;
  readonly limit: number;
  readonly instrumentIds?: readonly string[];
  readonly premarketOnly?: boolean;
}

interface NewsRow {
  id: string;
  title_hash: string;
  source_id: string;
  source_name: string;
  title: string;
  url: string;
  summary: string | null;
  published_at: number;
  instruments: string;
  bias: string;
  bias_source: string;
  is_premarket: number;
  is_market_related: number;
}

export class NewsRepository {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Insère l'article s'il est inédit (ni même URL, ni même titre récent).
   * @returns true si l'article vient d'être enregistré.
   */
  insertIfNew(item: NewsItem, now = new Date()): boolean {
    const duplicate = this.db
      .prepare("SELECT 1 FROM news_items WHERE id = ? OR (title_hash = ? AND published_at >= ?) LIMIT 1")
      .get(item.id, item.titleHash, item.publishedAt.getTime() - DUPLICATE_TITLE_WINDOW_MS);
    if (duplicate) return false;

    this.db
      .prepare(
        `INSERT INTO news_items
           (id, title_hash, source_id, source_name, title, url, summary, published_at, fetched_at,
            instruments, bias, bias_source, is_premarket, is_market_related)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        item.id,
        item.titleHash,
        item.sourceId,
        item.sourceName,
        item.title,
        item.url,
        item.summary ?? null,
        item.publishedAt.getTime(),
        now.getTime(),
        JSON.stringify(item.instruments),
        item.bias,
        item.biasSource,
        item.isPremarket ? 1 : 0,
        item.isMarketRelated ? 1 : 0,
      );
    return true;
  }

  findRecent({ since, limit, instrumentIds = [], premarketOnly = false }: RecentNewsQuery): NewsItem[] {
    const conditions = ["published_at >= ?"];
    const params: (string | number)[] = [since.getTime()];

    if (instrumentIds.length > 0) {
      conditions.push(
        `EXISTS (SELECT 1 FROM json_each(news_items.instruments) WHERE value IN (${instrumentIds.map(() => "?").join(", ")}))`,
      );
      params.push(...instrumentIds);
    }
    if (premarketOnly) conditions.push("is_premarket = 1");

    const rows = this.db
      .prepare(`SELECT * FROM news_items WHERE ${conditions.join(" AND ")} ORDER BY published_at DESC LIMIT ?`)
      .all(...params, limit) as unknown as NewsRow[];
    return rows.map(toNewsItem);
  }

  /** News collectées dans l'intervalle ]after, until] (dates en ms) : la file d'attente d'un abonnement. */
  findFetchedBetween(after: number, until: number): NewsItem[] {
    const rows = this.db
      .prepare("SELECT * FROM news_items WHERE fetched_at > ? AND fetched_at <= ? ORDER BY published_at")
      .all(after, until) as unknown as NewsRow[];
    return rows.map(toNewsItem);
  }

  /** Supprime l'historique ancien pour garder une base légère. @returns nombre de lignes supprimées. */
  purgeOlderThan(date: Date): number {
    const result = this.db.prepare("DELETE FROM news_items WHERE published_at < ?").run(date.getTime());
    return Number(result.changes);
  }
}

function toNewsItem(row: NewsRow): NewsItem {
  return {
    id: row.id,
    titleHash: row.title_hash,
    sourceId: row.source_id,
    sourceName: row.source_name,
    title: row.title,
    url: row.url,
    ...(row.summary ? { summary: row.summary } : {}),
    publishedAt: new Date(row.published_at),
    instruments: parseStringArray(row.instruments),
    bias: toBias(row.bias),
    biasSource: toBiasSource(row.bias_source),
    isPremarket: row.is_premarket === 1,
    isMarketRelated: row.is_market_related === 1,
  };
}

function parseStringArray(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function toBias(value: string): Bias {
  return value === "bullish" || value === "bearish" ? value : "neutral";
}

function toBiasSource(value: string): BiasSource {
  return value === "provider" || value === "none" ? value : "title";
}
