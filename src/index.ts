import type { Client } from "discord.js";
import { loadEnv } from "./config/env.js";
import { startDiscordBot } from "./discord/client.js";
import { setupOwnerDm } from "./discord/ownerSetup.js";
import { DiscordDispatcher } from "./services/dispatcher.js";
import { NewsPoller } from "./services/newsPoller.js";
import type { NotificationPolicy } from "./services/notificationPolicy.js";
import { SourceScheduler } from "./services/sourceScheduler.js";
import { SourceProvider } from "./sources/catalog.js";
import { AppStateRepository } from "./storage/appStateRepository.js";
import { openDatabase } from "./storage/db.js";
import { NewsRepository } from "./storage/newsRepository.js";
import { SubscriptionRepository } from "./storage/subscriptionRepository.js";
import { createLogger, errorMessage } from "./utils/logger.js";

async function main(): Promise<void> {
  // 1. Configuration & infrastructure
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const db = openDatabase(env.DATABASE_PATH);
  const newsRepo = new NewsRepository(db);
  const subscriptions = new SubscriptionRepository(db);
  const state = new AppStateRepository(db);
  const sources = new SourceProvider(env, state, () => subscriptions.allPrioritizedInstrumentIds());
  const notificationPolicy: NotificationPolicy = {
    priorityIntervalMs: env.NOTIFY_PRIORITY_INTERVAL_MINUTES * 60_000,
    generalIntervalMs: env.NOTIFY_GENERAL_INTERVAL_MINUTES * 60_000,
    maxPerSend: env.NOTIFY_MAX_PER_SEND,
    generalSilent: env.NOTIFY_GENERAL_SILENT,
    quietHours: env.NOTIFY_QUIET_HOURS,
    timeZone: env.TIMEZONE,
  };
  const scheduler = new SourceScheduler(env.POLL_INTERVAL_SECONDS * 1000);

  // 2. Discord, puis collecte une fois la connexion établie
  let poller: NewsPoller | undefined;
  const client: Client = await startDiscordBot({
    token: env.DISCORD_TOKEN,
    context: { subscriptions, newsRepo, env, sourceStatus: () => scheduler.statuses() },
    logger,
    onReady: (readyClient) => {
      const dispatcher = new DiscordDispatcher(readyClient, subscriptions, newsRepo, notificationPolicy, logger);
      poller = new NewsPoller(sources, scheduler, newsRepo, state, dispatcher, logger, {
        intervalMs: env.POLL_INTERVAL_SECONDS * 1000,
        maxAgeMs: env.MAX_NEWS_AGE_HOURS * 3_600_000,
        excludedKeywords: env.EXCLUDED_TITLE_KEYWORDS,
      });
      poller.start();
      void setupOwnerDm(readyClient, subscriptions, state, env.OWNER_INSTRUMENTS, logger);
    },
  });

  // 3. Arrêt propre (Ctrl+C, docker stop)
  const shutdown = async (signal: string): Promise<void> => {
    logger.info("Arrêt demandé", { signal });
    poller?.stop();
    await client.destroy();
    db.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  console.error(`Démarrage impossible : ${errorMessage(error)}`);
  process.exit(1);
});
