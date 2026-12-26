import { z } from "zod";
import type { RawNewsItem } from "../domain/types.js";
import type { AppStateRepository } from "../storage/appStateRepository.js";
import { getJson } from "./http.js";
import type { NewsSource } from "./types.js";

const CURSOR_KEY = "finnhub.general.minId";

const ResponseSchema = z.array(
  z.object({
    id: z.number(),
    datetime: z.number(),
    headline: z.string(),
    source: z.string().default(""),
    summary: z.string().default(""),
    url: z.string(),
    related: z.string().default(""),
  }),
);

/**
 * Finnhub "general market news". Gratuit : 60 appels/min → un appel par minute suffit largement.
 * Le curseur `minId` est persisté pour ne demander que les nouveautés, même après un redémarrage.
 */
export class FinnhubSource implements NewsSource {
  readonly id = "finnhub-general";
  readonly name = "Finnhub";
  readonly minIntervalMs = 60_000;

  constructor(
    private readonly apiKey: string,
    private readonly state: AppStateRepository,
  ) {}

  async fetchLatest(): Promise<RawNewsItem[]> {
    const url = new URL("https://finnhub.io/api/v1/news");
    url.searchParams.set("category", "general");
    const minId = this.state.get(CURSOR_KEY);
    if (minId) url.searchParams.set("minId", minId);

    const articles = ResponseSchema.parse(
      await getJson({ url, label: this.id, headers: { "X-Finnhub-Token": this.apiKey } }),
    );
    const maxId = articles.reduce((max, article) => Math.max(max, article.id), Number(minId ?? 0));
    if (maxId > 0) this.state.set(CURSOR_KEY, String(maxId));

    return articles
      .filter((article) => article.headline.trim() && article.url.trim())
      .map((article) => ({
        sourceId: this.id,
        sourceName: article.source.trim() || this.name,
        title: article.headline.trim(),
        url: article.url.trim(),
        ...(article.summary.trim() ? { summary: article.summary.trim() } : {}),
        publishedAt: new Date(article.datetime * 1000),
        ...(article.related.trim() ? { tickers: article.related.split(",").map((t) => t.trim()).filter(Boolean) } : {}),
      }));
  }
}
