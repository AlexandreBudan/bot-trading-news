import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MessageFlags, type ChatInputCommandInteraction, type Client, type MessageCreateOptions } from "discord.js";
import { pauseCommand, reprendreCommand } from "../src/discord/commands/pause.js";
import type { CommandContext } from "../src/discord/commands/types.js";
import { toNewsItem } from "../src/domain/newsFactory.js";
import { DiscordDispatcher } from "../src/services/dispatcher.js";
import { isQuietAt, parseQuietHours, type NotificationPolicy } from "../src/services/notificationPolicy.js";
import { openDatabase } from "../src/storage/db.js";
import { NewsRepository } from "../src/storage/newsRepository.js";
import { PAUSE_INDEFINITE, SubscriptionRepository, type Scope } from "../src/storage/subscriptionRepository.js";
import { createLogger } from "../src/utils/logger.js";

const MIN = 60_000;
const T0 = new Date("2026-12-01T10:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * MIN);
const ME: Scope = { kind: "dm", id: "42" };

const POLICY: NotificationPolicy = {
  priorityIntervalMs: 30 * MIN,
  generalIntervalMs: 120 * MIN,
  maxPerSend: 2,
  generalSilent: true,
  quietHours: undefined,
  timeZone: "Europe/Paris",
};

function setup(overrides: Partial<NotificationPolicy> = {}) {
  const db = openDatabase(":memory:");
  const subs = new SubscriptionRepository(db);
  const news = new NewsRepository(db);
  const sent: MessageCreateOptions[] = [];
  const discord = { fails: false };
  const client = {
    users: {
      createDM: async () => ({
        send: async (message: MessageCreateOptions) => {
          if (discord.fails) throw new Error("refusé");
          sent.push(message);
        },
      }),
    },
  } as unknown as Client;
  const dispatcher = new DiscordDispatcher(client, subs, news, { ...POLICY, ...overrides }, createLogger("error"));
  subs.addInstrument(ME, "US100");
  subs.updateSettings(ME, { dmEnabled: true });

  let counter = 0;
  const add = (minutes: number, title = "Nasdaq") => {
    const id = ++counter;
    const item = toNewsItem({ sourceId: "s", sourceName: "S", title: `${title} ${id}`, url: `https://a/${id}`, publishedAt: at(minutes) });
    news.insertIfNew(item, at(minutes));
  };
  return { subs, sent, discord, add, dispatch: (minutes: number) => dispatcher.dispatch(at(minutes)) };
}

describe("espacement des envois", () => {
  it("n'envoie pas l'historique, puis regroupe et plafonne", async () => {
    const { add, dispatch, sent } = setup();
    add(-5);
    await dispatch(0);
    assert.equal(sent.length, 0, "abonnement neuf : pas d'historique");

    for (const minute of [2, 4, 6]) add(minute);
    await dispatch(28);
    assert.equal(sent.length, 0, "délai non écoulé");

    await dispatch(30);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.embeds?.length, 2);
    assert.match(sent[0]?.content ?? "", /\+ 1 non affichée,/);
    assert.equal(sent[0]?.flags, undefined, "une alerte prioritaire notifie");

    await dispatch(60);
    assert.equal(sent.length, 1, "rien de renvoyé en double");
  });

  it("envoie le général en silencieux, à son propre rythme", async () => {
    const { add, dispatch, sent } = setup();
    await dispatch(0);
    add(1, "Fed rate cuts");
    await dispatch(30);
    assert.equal(sent.length, 0);
    await dispatch(120);
    assert.equal(sent[0]?.flags, MessageFlags.SuppressNotifications);
  });

  it("réessaie au cycle suivant si Discord refuse l'envoi", async () => {
    const { add, dispatch, sent, discord } = setup();
    await dispatch(0);
    add(1);
    discord.fails = true;
    await dispatch(30);
    discord.fails = false;
    await dispatch(32);
    assert.equal(sent.length, 1);
  });
});

describe("heures calmes", () => {
  it("gère une plage qui passe minuit, dans le fuseau configuré", () => {
    const quietHours = parseQuietHours("22:00-07:00");
    const quiet = (iso: string) => isQuietAt(new Date(iso), { quietHours, timeZone: "Europe/Paris" });
    assert.equal(quiet("2026-12-01T20:59:00Z"), false);
    assert.equal(quiet("2026-12-01T21:00:00Z"), true);
    assert.equal(quiet("2026-12-01T23:30:00Z"), true);
    assert.equal(quiet("2026-12-02T06:00:00Z"), false);
    assert.equal(parseQuietHours("25:00-07:00"), undefined);
  });

  it("garde les news en attente jusqu'à la fin de la plage", async () => {
    // T0 = 11:00 à Paris
    const { add, dispatch, sent } = setup({ quietHours: parseQuietHours("11:10-12:30") });
    await dispatch(0);
    add(20);
    await dispatch(40);
    assert.equal(sent.length, 0);
    await dispatch(90);
    assert.equal(sent.length, 1);
  });
});

describe("/pause et /reprendre", () => {
  const run = async (command: typeof pauseCommand, subs: SubscriptionRepository, heures: number | null = null) => {
    let content = "";
    const interaction = {
      user: { id: ME.id },
      options: { getInteger: () => heures },
      reply: async (message: { content: string }) => void (content = message.content),
    } as unknown as ChatInputCommandInteraction;
    await command.execute(interaction, { subscriptions: subs } as unknown as CommandContext, ME);
    return content;
  };

  it("coupe les envois et ne rattrape pas les news de la pause", async () => {
    const { subs, add, dispatch, sent } = setup();
    await dispatch(0);
    subs.updateSettings(ME, { pausedUntil: at(60).getTime() });
    add(10);
    await dispatch(40);
    await dispatch(62);
    assert.equal(sent.length, 0);
    add(64);
    await dispatch(64);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.embeds?.length, 1);
  });

  it("pause illimitée ou temporaire, puis reprise", async () => {
    const { subs } = setup();
    await run(pauseCommand, subs);
    assert.equal(subs.getSettings(ME).pausedUntil, PAUSE_INDEFINITE);

    await run(pauseCommand, subs, 2);
    assert.ok(Math.abs(subs.getSettings(ME).pausedUntil - Date.now() - 120 * MIN) < MIN);

    assert.match(await run(reprendreCommand, subs), /réactivées/);
    assert.ok(subs.getSettings(ME).pausedUntil <= Date.now());
    assert.match(await run(reprendreCommand, subs), /déjà actives/);
  });
});
