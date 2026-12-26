import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EmbedBuilder } from "discord.js";
import { buildNewsEmbed, embedLength, EMBED_LIMITS, packEmbeds } from "../src/discord/embeds.js";
import { toNewsItem } from "../src/domain/newsFactory.js";
import { planDispatch } from "../src/services/dispatcher.js";
import type { GeneralMode } from "../src/storage/subscriptionRepository.js";

const settings = (generalMode: GeneralMode) => ({ generalMode });

const item = (title: string, url: string) =>
  toNewsItem({ sourceId: "s", sourceName: "S", title, url, publishedAt: new Date() });

const nasdaq = item("Nasdaq futures rise before the bell", "https://a.com/1");
const fed = item("Fed's Powell signals patience on rate cuts", "https://a.com/2");
const lifestyle = item("Best hiking trails to visit this fall", "https://a.com/3");

describe("planDispatch", () => {
  it("route les instruments prioritaires et filtre le général en mode marché", () => {
    const plan = planDispatch([nasdaq, fed, lifestyle], settings("marche"), new Set(["US100"]));
    assert.deepEqual(plan.priority, [nasdaq]);
    assert.deepEqual(plan.general, [fed]);
  });

  it("envoie tout en mode tout, rien en mode off, sans doublon", () => {
    assert.deepEqual(planDispatch([nasdaq, fed, lifestyle], settings("tout"), new Set(["US100"])).general, [fed, lifestyle]);
    assert.deepEqual(planDispatch([nasdaq, fed], settings("off"), new Set()).general, []);
  });
});

describe("packEmbeds", () => {
  it("respecte 10 embeds et 6000 caractères par message", () => {
    const embeds = Array.from({ length: 25 }, (_, i) =>
      buildNewsEmbed(item(`Titre ${i} ${"x".repeat(200)}`, `https://a.com/${i}`)).setDescription("y".repeat(350)),
    );
    const messages = packEmbeds(embeds);
    assert.equal(messages.flat().length, 25);
    for (const message of messages) {
      assert.ok(message.length <= EMBED_LIMITS.embedsPerMessage);
      assert.ok(message.reduce((total, embed) => total + embedLength(embed), 0) <= EMBED_LIMITS.charsPerMessage);
    }
  });

  it("compte les champs dans la longueur", () => {
    const embed = new EmbedBuilder().setTitle("abc").addFields({ name: "n", value: "vv" });
    assert.equal(embedLength(embed), 6);
  });
});
