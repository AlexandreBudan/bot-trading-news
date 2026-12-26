import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { toNewsItem } from "../src/domain/newsFactory.js";
import type { RawNewsItem } from "../src/domain/types.js";
import { openDatabase } from "../src/storage/db.js";
import { parseScopeKey, scopeKey, SubscriptionRepository, type Scope } from "../src/storage/subscriptionRepository.js";
import { NewsRepository } from "../src/storage/newsRepository.js";

const NOW = new Date("2026-11-12T13:00:00Z");

function raw(overrides: Partial<RawNewsItem> = {}): RawNewsItem {
  return {
    sourceId: "test",
    sourceName: "Test",
    title: "Nasdaq futures rise ahead of the open",
    url: "https://example.com/a",
    publishedAt: NOW,
    ...overrides,
  };
}

describe("NewsRepository", () => {
  let repo: NewsRepository;
  beforeEach(() => {
    repo = new NewsRepository(openDatabase(":memory:"));
  });

  it("ignore la même URL et le même titre venant d'une autre source", () => {
    assert.equal(repo.insertIfNew(toNewsItem(raw()), NOW), true);
    assert.equal(repo.insertIfNew(toNewsItem(raw({ url: "https://example.com/a?utm_source=x" })), NOW), false);
    assert.equal(repo.insertIfNew(toNewsItem(raw({ url: "https://other.com/b", sourceId: "other" })), NOW), false);
    assert.equal(repo.insertIfNew(toNewsItem(raw({ url: "https://other.com/c", title: "Oil slides" })), NOW), true);
  });

  it("filtre par instrument et pré-ouverture", () => {
    repo.insertIfNew(toNewsItem(raw()), NOW);
    repo.insertIfNew(toNewsItem(raw({ url: "https://x.com/2", title: "Le CAC 40 termine en baisse" })), NOW);

    const since = new Date(NOW.getTime() - 3_600_000);
    assert.equal(repo.findRecent({ since, limit: 10, instrumentIds: ["US100"] }).length, 1);
    assert.equal(repo.findRecent({ since, limit: 10, instrumentIds: ["FRA40", "US100"] }).length, 2);
    assert.equal(repo.findRecent({ since, limit: 10, premarketOnly: true }).length, 1);
    assert.deepEqual(repo.findRecent({ since, limit: 10, instrumentIds: ["US100"] })[0]?.instruments.includes("US100"), true);
  });
});

describe("SubscriptionRepository", () => {
  const guild: Scope = { kind: "guild", id: "g1" };
  const me: Scope = { kind: "dm", id: "u1" };

  it("sérialise et relit une clé de scope", () => {
    assert.equal(scopeKey(me), "dm:u1");
    assert.deepEqual(parseScopeKey("guild:g1"), guild);
    assert.equal(parseScopeKey("autre:x"), undefined);
  });

  it("isole serveur et MP, et ne liste que les abonnements actifs", () => {
    const repo = new SubscriptionRepository(openDatabase(":memory:"));
    assert.equal(repo.getSettings(me).generalMode, "marche");
    assert.deepEqual(repo.listActive(), []);

    repo.updateSettings(me, { generalMode: "off" });
    assert.deepEqual(repo.listActive(), [], "MP non activés → inactif");
    repo.updateSettings(me, { dmEnabled: true });
    repo.updateSettings(guild, { priorityChannelId: "c1", alertRoleId: "r1" });
    repo.updateSettings(guild, { alertRoleId: null });

    const active = repo.listActive();
    assert.equal(active.length, 2);
    assert.equal(repo.getSettings(me).dmEnabled, true);
    assert.equal(repo.getSettings(me).generalMode, "off");
    assert.equal(repo.getSettings(guild).alertRoleId, null);
    assert.equal(repo.getSettings(guild).dmEnabled, false);

    repo.updateSettings(me, { dmEnabled: false });
    assert.deepEqual(repo.listActive().map((s) => s.scope), [guild]);
  });

  it("gère les instruments prioritaires par scope", () => {
    const repo = new SubscriptionRepository(openDatabase(":memory:"));
    assert.equal(repo.addInstrument(me, "US100"), true);
    assert.equal(repo.addInstrument(me, "US100"), false);
    repo.addInstrument(guild, "FRA40");
    assert.deepEqual(repo.getInstruments(me), ["US100"]);
    assert.deepEqual(repo.allPrioritizedInstrumentIds(), ["FRA40", "US100"]);
    assert.equal(repo.removeInstrument(me, "US100"), true);
    assert.deepEqual(repo.getInstruments(me), []);
  });
});
