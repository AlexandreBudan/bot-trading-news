import { z } from "zod";
import type { Bias, RawNewsItem } from "../domain/types.js";
import { getJson, toUtcIsoSeconds } from "./http.js";
import { majorityBias } from "./sentiment.js";
import type { NewsSource } from "./types.js";

const ResponseSchema = z.object({
  results: z
    .array(
      z.object({
        title: z.string(),
        article_url: z.string(),
        published_utc: z.string(),
        description: z.string().optional(),
        publisher: z.object({ name: z.string().default("") }).optional(),
        tickers: z.array(z.string()).default([]),
        insights: z.array(z.object({ ticker: z.string(), sentiment: z.string() })).default([]),
      }),
    )
    .default([]),
});

const SENTIMENT: Readonly<Record<string, Bias>> = { positive: "bullish", negative: "bearish", neutral: "neutral" };

/**
 * Massive (ex-Polygon.io) — news US avec sentiment par ticker.
 * Gratuit : 5 appels/min ; 2 min entre deux appels laisse de la marge pour d'autres usages de la clé.
 */
export class MassiveSource implements NewsSource {
  readonly id = "massive-news";
  readonly name = "Massive";
  readonly minIntervalMs = 2 * 60_000;

  constructor(
    private readonly apiKey: string,
    private readonly lookbackMs: number,
  ) {}

  async fetchLatest(): Promise<RawNewsItem[]> {
    const url = new URL("https://api.massive.com/v2/reference/news");
    url.searchParams.set("order", "desc");
    url.searchParams.set("sort", "published_utc");
    url.searchParams.set("limit", "50");
    url.searchParams.set("published_utc.gte", `${toUtcIsoSeconds(new Date(Date.now() - this.lookbackMs))}Z`);

    const { results } = ResponseSchema.parse(
      await getJson({ url, label: this.id, headers: { Authorization: `Bearer ${this.apiKey}` } }),
    );

    return results.flatMap((article) => {
      const title = article.title.trim();
      const publishedAt = new Date(article.published_utc);
      if (!title || Number.isNaN(publishedAt.getTime())) return [];
      const sentiment = majorityBias(article.insights.flatMap((insight) => SENTIMENT[insight.sentiment] ?? []));
      return [
        {
          sourceId: this.id,
          sourceName: article.publisher?.name.trim() || this.name,
          title,
          url: article.article_url,
          ...(article.description?.trim() ? { summary: article.description.trim() } : {}),
          publishedAt,
          tickers: article.tickers,
          ...(sentiment ? { sentiment } : {}),
        },
      ];
    });
  }
}
