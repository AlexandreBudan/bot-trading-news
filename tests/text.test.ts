import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeTitle, normalizeUrl, truncate } from "../src/domain/text.js";
import { splitPublisher } from "../src/sources/rssSource.js";

describe("normalizeUrl", () => {
  it("retire tracking, ancre, www et slash final", () => {
    assert.equal(
      normalizeUrl("https://www.CNBC.com/2026/11/12/stocks.html/?utm_source=rss&b=2&a=1#top"),
      "https://cnbc.com/2026/11/12/stocks.html?a=1&b=2",
    );
  });
  it("laisse une URL invalide intacte", () => {
    assert.equal(normalizeUrl("pas une url"), "pas une url");
  });
});

describe("normalizeTitle", () => {
  it("ignore accents, casse et ponctuation", () => {
    assert.equal(normalizeTitle("Wall Street : attendue en HAUSSE !"), normalizeTitle("wall street attendue en hausse"));
  });
});

describe("splitPublisher", () => {
  it("extrait le média d'un titre Google News", () => {
    assert.deepEqual(splitPublisher("Wall Street attendue en hausse - Zonebourse"), {
      title: "Wall Street attendue en hausse",
      publisher: "Zonebourse",
    });
  });
  it("laisse un titre sans séparateur", () => {
    assert.deepEqual(splitPublisher("Nasdaq rallies"), { title: "Nasdaq rallies", publisher: undefined });
  });
});

describe("truncate", () => {
  it("coupe avec une ellipse en respectant la longueur", () => {
    const result = truncate("a".repeat(20), 10);
    assert.equal(result.length, 10);
    assert.ok(result.endsWith("…"));
  });
});
