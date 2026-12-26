import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SourceScheduler } from "../src/services/sourceScheduler.js";
import { HttpError, QuotaExceededError } from "../src/sources/http.js";
import type { NewsSource } from "../src/sources/types.js";

const source = (id: string, minIntervalMs?: number): NewsSource => ({
  id,
  name: id,
  ...(minIntervalMs ? { minIntervalMs } : {}),
  fetchLatest: async () => [],
});
const MIN = 60_000;

describe("SourceScheduler", () => {
  it("respecte la cadence propre à chaque source", () => {
    const scheduler = new SourceScheduler(2 * MIN);
    const rss = source("rss");
    const alpha = source("alpha", 60 * MIN);
    assert.deepEqual(scheduler.due([rss, alpha], 0).map((s) => s.id), ["rss", "alpha"], "jamais vues → dues");

    scheduler.recordSuccess(rss, 3, 0);
    scheduler.recordSuccess(alpha, 3, 0);
    assert.deepEqual(scheduler.due([rss, alpha], 2 * MIN).map((s) => s.id), ["rss"]);
    assert.deepEqual(scheduler.due([rss, alpha], 60 * MIN).map((s) => s.id), ["rss", "alpha"]);
  });

  it("applique un backoff exponentiel plafonné", () => {
    const scheduler = new SourceScheduler(2 * MIN);
    const rss = source("rss");
    assert.equal(scheduler.recordFailure(rss, new Error("boom"), 0).pauseMs, 2 * MIN);
    assert.equal(scheduler.recordFailure(rss, new Error("boom"), 0).pauseMs, 4 * MIN);
    for (let i = 0; i < 10; i++) scheduler.recordFailure(rss, new Error("boom"), 0);
    assert.equal(scheduler.recordFailure(rss, new Error("boom"), 0).pauseMs, 60 * MIN);
    assert.equal(scheduler.recordSuccess(rss, 1, 0).recovered, true);
    assert.equal(scheduler.statuses()[0]?.consecutiveFailures, 0);
  });

  it("met en pause longue après un 429 ou un quota épuisé", () => {
    const scheduler = new SourceScheduler(2 * MIN);
    assert.equal(scheduler.recordFailure(source("a"), new HttpError(429, "a"), 0).pauseMs, 60 * MIN);
    assert.equal(scheduler.recordFailure(source("b"), new QuotaExceededError("b", "limit"), 0).pauseMs, 60 * MIN);
    assert.equal(scheduler.recordFailure(source("c"), new HttpError(500, "c"), 0).pauseMs, 2 * MIN);
  });
});
