import { z } from "zod";
import type { RawNewsItem } from "../domain/types.js";
import type { Env } from "../config/env.js";
import { getJson, toUtcIsoSeconds } from "./http.js";
import { average, biasFromScore } from "./sentiment.js";
import type { NewsSource } from "./types.js";

const ResponseSchema = z.object({
  data: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
        published_at: z.string(),
        description: z.string().nullish(),
        snippet: z.string().nullish(),
        source: z.string().default(""),
        entities: z
          .array(z.object({ symbol: z.string(), sentiment_score: z.number().nullish() }))
          .default([]),
      }),
    )
    .default([]),
});

/**
 * Marketaux — news financières multilingues avec sentiment par entité citée.
 * Gratuit : 100 requêtes/jour → un appel toutes les 15 min (96/jour).
 */
export class MarketauxSource implements NewsSource {
  readonly id = "marketaux-news";
  readonly name = "Marketaux";
  readonly minIntervalMs = 15 * 60_000;

  constructor(
    private readonly apiKey: string,
    private readonly language: Env["NEWS_LANGUAGE"],
    private readonly lookbackMs: number,
  ) {}

  async fetchLatest(): Promise<RawNewsItem[]> {
    const url = new URL("https://api.marketaux.com/v1/news/all");
    url.searchParams.set("api_token", this.apiKey);
    url.searchParams.set("language", this.language === "fr" ? "fr,en" : "en");
    url.searchParams.set("must_have_entities", "true");
    url.searchParams.set("group_similar", "true");
    url.searchParams.set("published_after", toUtcIsoSeconds(new Date(Date.now() - this.lookbackMs)));

    const { data } = ResponseSchema.parse(await getJson({ url, label: this.id }));

    return data.flatMap((article) => {
      const title = article.title.trim();
      const publishedAt = new Date(article.published_at);
      if (!title || Number.isNaN(publishedAt.getTime())) return [];

      const score = average(article.entities.flatMap((entity) => entity.sentiment_score ?? []));
      const summary = (article.description ?? article.snippet ?? "").trim();
      return [
        {
          sourceId: this.id,
          sourceName: article.source.trim() || this.name,
          title,
          url: article.url,
          ...(summary ? { summary } : {}),
          publishedAt,
          tickers: article.entities.map((entity) => entity.symbol),
          ...(score !== undefined ? { sentiment: biasFromScore(score) } : {}),
        },
      ];
    });
  }
}
