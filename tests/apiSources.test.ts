import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { toNewsItem } from "../src/domain/newsFactory.js";
import {
  AlphaVantageSource,
  formatAlphaVantageTime,
  parseAlphaVantageTime,
} from "../src/sources/alphaVantageSource.js";
import { QuotaExceededError } from "../src/sources/http.js";
import { MarketauxSource } from "../src/sources/marketauxSource.js";
import { MassiveSource } from "../src/sources/massiveSource.js";
import { RssSource } from "../src/sources/rssSource.js";

const realFetch = globalThis.fetch;
const calls: { url: string; headers: Record<string, string> }[] = [];

/** Remplace fetch par une suite de réponses prédéfinies. */
function mockFetch(...responses: Response[]): void {
  calls.length = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
    const response = responses.shift();
    if (!response) throw new Error("fetch inattendu");
    return response;
  }) as typeof fetch;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("MassiveSource", () => {
  it("mappe articles, tickers et sentiment, avec la clé en en-tête", async () => {
    mockFetch(
      json({
        results: [
          {
            title: "Tech rally lifts Nasdaq",
            article_url: "https://ex.com/1",
            published_utc: "2026-11-12T13:00:00Z",
            publisher: { name: "Benzinga" },
            tickers: ["QQQ", "NVDA"],
            insights: [
              { ticker: "QQQ", sentiment: "positive" },
              { ticker: "NVDA", sentiment: "positive" },
            ],
          },
        ],
      }),
    );
    const [item] = await new MassiveSource("secret", 3_600_000).fetchLatest();
    assert.equal(item?.sourceName, "Benzinga");
    assert.equal(item?.sentiment, "bullish");
    assert.deepEqual(item?.tickers, ["QQQ", "NVDA"]);
    assert.equal(calls[0]?.url.includes("secret"), false, "clé jamais dans l'URL");
    assert.equal(calls[0]?.headers.Authorization, "Bearer secret");
    assert.ok(toNewsItem(item!).instruments.includes("US100"), "QQQ → US100");
  });
});

describe("MarketauxSource", () => {
  it("calcule le biais depuis le score moyen des entités", async () => {
    mockFetch(
      json({
        data: [
          {
            title: "Bank earnings in focus",
            url: "https://ex.com/2",
            published_at: "2026-11-12T12:00:00.000000Z",
            description: "Banks report.",
            source: "reuters.com",
            entities: [
              { symbol: "JPM", sentiment_score: -0.6 },
              { symbol: "SPY", sentiment_score: -0.2 },
            ],
          },
        ],
      }),
    );
    const [item] = await new MarketauxSource("k", "fr", 3_600_000).fetchLatest();
    assert.equal(item?.sentiment, "bearish");
    const news = toNewsItem(item!);
    assert.equal(news.bias, "bearish");
    assert.equal(news.biasSource, "provider", "titre neutre → biais de l'API");
    assert.ok(news.instruments.includes("US500"), "SPY → US500");
    assert.ok(calls[0]?.url.includes("language=fr%2Cen"));
  });

  it("remonte une erreur HTTP sans divulguer la clé", async () => {
    mockFetch(json({ error: { code: "usage_limit_reached" } }, 402));
    await assert.rejects(new MarketauxSource("super-secret", "fr", 1).fetchLatest(), (error: Error) => {
      assert.ok(error.message.includes("402"));
      assert.equal(error.message.includes("super-secret"), false);
      return true;
    });
  });
});

describe("AlphaVantageSource", () => {
  it("convertit les dates et libellés", async () => {
    mockFetch(
      json({
        feed: [
          {
            title: "Stocks steady before Fed decision",
            url: "https://ex.com/3",
            time_published: "20261112T133000",
            summary: "Markets wait.",
            source: "Benzinga",
            overall_sentiment_label: "Somewhat-Bullish",
            ticker_sentiment: [{ ticker: "CRYPTO:BTC" }],
          },
        ],
      }),
    );
    const [item] = await new AlphaVantageSource("k", 3_600_000).fetchLatest();
    assert.equal(item?.publishedAt.toISOString(), "2026-11-12T13:30:00.000Z");
    assert.equal(item?.sentiment, "bullish");
    assert.ok(toNewsItem(item!).instruments.includes("BTC"));
  });

  it("détecte le quota épuisé renvoyé en HTTP 200", async () => {
    mockFetch(json({ Information: "We have detected your API key... 25 requests per day." }));
    await assert.rejects(new AlphaVantageSource("k", 1).fetchLatest(), QuotaExceededError);
  });

  it("formate/parse le temps Alpha Vantage", () => {
    assert.equal(formatAlphaVantageTime(new Date("2026-11-12T08:05:59Z")), "20261112T0805");
    assert.equal(parseAlphaVantageTime("20261112T0805")?.toISOString(), "2026-11-12T08:05:00.000Z");
    assert.equal(parseAlphaVantageTime("n'importe quoi"), undefined);
  });
});

describe("RssSource", () => {
  it("utilise ETag/Last-Modified et gère le 304", async () => {
    const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
      <item><title>Nasdaq futures rise - Zonebourse</title><link>https://ex.com/4</link><pubDate>Thu, 12 Nov 2026 13:00:00 GMT</pubDate></item>
      </channel></rss>`;
    mockFetch(
      new Response(rss, { status: 200, headers: { etag: '"v1"', "last-modified": "Thu, 12 Nov 2026 13:00:00 GMT" } }),
      new Response(null, { status: 304 }),
    );
    const source = new RssSource({ id: "g", name: "Google News", url: "https://news.example/rss", splitPublisherFromTitle: true });

    const first = await source.fetchLatest();
    assert.equal(first[0]?.title, "Nasdaq futures rise");
    assert.equal(first[0]?.sourceName, "Zonebourse");

    assert.deepEqual(await source.fetchLatest(), []);
    assert.equal(calls[1]?.headers["If-None-Match"], '"v1"');
  });
});
