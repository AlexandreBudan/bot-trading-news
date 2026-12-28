import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RawNewsItem } from "../src/domain/types.js";
import { NewsPoller } from "../src/services/newsPoller.js";
import { SourceScheduler } from "../src/services/sourceScheduler.js";
import type { NewsSource } from "../src/sources/types.js";
import { AppStateRepository } from "../src/storage/appStateRepository.js";
import { openDatabase } from "../src/storage/db.js";
import { NewsRepository } from "../src/storage/newsRepository.js";
import { createLogger } from "../src/utils/logger.js";

const MIN = 60_000;
const T0 = new Date("2026-11-12T13:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * MIN);

function setup() {
  const db = openDatabase(":memory:");
  const newsRepo = new NewsRepository(db);
  const dispatched: Date[] = [];
  let rssItems: RawNewsItem[] = [];
  const raw = (title: string, url: string, extra: Partial<RawNewsItem> = {}): RawNewsItem => ({
    sourceId: "rss",
    sourceName: "RSS",
    title,
    url,
    publishedAt: T0,
    ...extra,
  });

  const rss: NewsSource = { id: "rss", name: "RSS", fetchLatest: async () => rssItems };
  let apiCalls = 0;
  const api: NewsSource = {
    id: "api",
    name: "API",
    minIntervalMs: 60 * MIN,
    fetchLatest: async () => {
      apiCalls++;
      return [];
    },
  };
  const broken: NewsSource = { id: "broken", name: "Broken", fetchLatest: async () => Promise.reject(new Error("ECONNREFUSED")) };

  const scheduler = new SourceScheduler(2 * MIN);
  const poller = new NewsPoller(
    { current: () => [rss, api, broken] },
    scheduler,
    newsRepo,
    new AppStateRepository(db),
    { dispatch: async (now) => void dispatched.push(now) },
    createLogger("error"),
    { intervalMs: 2 * MIN, maxAgeMs: 6 * 60 * MIN, excludedKeywords: ["cotation bourse"] },
  );
  return {
    poller,
    scheduler,
    newsRepo,
    dispatched,
    raw,
    setRss: (items: RawNewsItem[]) => (rssItems = items),
    apiCalls: () => apiCalls,
  };
}

describe("NewsPoller", () => {
  it("warm-up, dédoublonnage, cadence par source et isolation des pannes", async () => {
    const ctx = setup();
    ctx.setRss([ctx.raw("Wall Street attendue en hausse", "https://a/1")]);

    // 1. Premier cycle : historique enregistré, rien n'est envoyé
    assert.equal((await ctx.poller.tick(at(0))).length, 0);
    assert.equal(ctx.dispatched.length, 0);

    // 2. Nouvelle news + doublon de titre + news trop vieille
    ctx.setRss([
      ctx.raw("Wall Street attendue en hausse", "https://a/1"),
      ctx.raw("Nasdaq futures slide as yields jump", "https://a/2", { publishedAt: at(1) }),
      ctx.raw("Nasdaq futures slide as yields jump", "https://b/autre-source", { publishedAt: at(1) }),
      ctx.raw("AXA Cours Action CS, Cotation Bourse Euronext Paris", "https://a/bruit", { publishedAt: at(1) }),
      ctx.raw("Old news", "https://a/old", { publishedAt: new Date(T0.getTime() - 7 * 60 * MIN) }),
    ]);
    const fresh = await ctx.poller.tick(at(2));
    assert.deepEqual(fresh.map((item) => item.url), ["https://a/2"]);
    assert.equal(ctx.dispatched.length, 1);
    assert.equal(fresh[0]?.bias, "bearish");

    // 3. L'API horaire n'a été appelée qu'une fois ; la source en panne est en backoff
    await ctx.poller.tick(at(4));
    assert.equal(ctx.apiCalls(), 1);
    assert.equal(ctx.dispatched.length, 2, "diffusion appelée même sans nouveauté");
    const broken = ctx.scheduler.statuses().find((status) => status.id === "broken");
    assert.ok(broken && broken.consecutiveFailures >= 1 && broken.lastError?.includes("ECONNREFUSED"));

    // 4. Le biais et son origine sont relus depuis la base
    const [stored] = ctx.newsRepo.findRecent({ since: T0, limit: 1, instrumentIds: ["US100"] });
    assert.equal(stored?.biasSource, "title");
  });
});
