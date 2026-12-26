import { z } from "zod";
import type { Bias, RawNewsItem } from "../domain/types.js";
import { getJson, QuotaExceededError } from "./http.js";
import type { NewsSource } from "./types.js";

const ResponseSchema = z.object({
  feed: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
        time_published: z.string(),
        summary: z.string().default(""),
        source: z.string().default(""),
        overall_sentiment_label: z.string().default(""),
        ticker_sentiment: z.array(z.object({ ticker: z.string() })).default([]),
      }),
    )
    .default([]),
});

/** Libellés Alpha Vantage → biais. */
const LABELS: Readonly<Record<string, Bias>> = {
  Bullish: "bullish",
  "Somewhat-Bullish": "bullish",
  Neutral: "neutral",
  "Somewhat-Bearish": "bearish",
  Bearish: "bearish",
};

/**
 * Alpha Vantage NEWS_SENTIMENT, thème "financial_markets".
 * Gratuit : 25 requêtes/jour → un appel par heure (24/jour).
 */
export class AlphaVantageSource implements NewsSource {
  readonly id = "alphavantage-news";
  readonly name = "Alpha Vantage";
  readonly minIntervalMs = 60 * 60_000;

  constructor(
    private readonly apiKey: string,
    private readonly lookbackMs: number,
  ) {}

  async fetchLatest(): Promise<RawNewsItem[]> {
    const url = new URL("https://www.alphavantage.co/query");
    url.searchParams.set("function", "NEWS_SENTIMENT");
    url.searchParams.set("topics", "financial_markets");
    url.searchParams.set("sort", "LATEST");
    url.searchParams.set("limit", "50");
    url.searchParams.set("time_from", formatAlphaVantageTime(new Date(Date.now() - this.lookbackMs)));
    url.searchParams.set("apikey", this.apiKey);

    const body = await getJson({ url, label: this.id });
    // Quota épuisé : Alpha Vantage répond 200 avec un message au lieu d'un code d'erreur.
    const notice = readNotice(body);
    if (notice) throw new QuotaExceededError(this.id, notice.slice(0, 120));

    const { feed } = ResponseSchema.parse(body);
    return feed.flatMap((article) => {
      const title = article.title.trim();
      const publishedAt = parseAlphaVantageTime(article.time_published);
      if (!title || !publishedAt) return [];
      const sentiment = LABELS[article.overall_sentiment_label];
      return [
        {
          sourceId: this.id,
          sourceName: article.source.trim() || this.name,
          title,
          url: article.url,
          ...(article.summary.trim() ? { summary: article.summary.trim() } : {}),
          publishedAt,
          tickers: article.ticker_sentiment.map((entry) => entry.ticker),
          ...(sentiment ? { sentiment } : {}),
        },
      ];
    });
  }
}

function readNotice(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  for (const key of ["Information", "Note", "Error Message"]) {
    const value = (body as Record<string, unknown>)[key];
    if (typeof value === "string") return value;
  }
  return undefined;
}

/** "20261112T143000" (UTC, d'après la documentation) → Date. */
export function parseAlphaVantageTime(value: string): Date | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second = "00"] = match;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Date → "20261112T1430" (format du paramètre time_from). */
export function formatAlphaVantageTime(date: Date): string {
  return date.toISOString().slice(0, 16).replace(/[-:]/g, "");
}
