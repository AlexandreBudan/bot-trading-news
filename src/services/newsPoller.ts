import type { NewsItem, RawNewsItem } from "../domain/types.js";
import { toNewsItem } from "../domain/newsFactory.js";
import type { NewsSource } from "../sources/types.js";
import type { AppStateRepository } from "../storage/appStateRepository.js";
import type { NewsRepository } from "../storage/newsRepository.js";
import { errorMessage, type Logger } from "../utils/logger.js";
import type { SourceScheduler } from "./sourceScheduler.js";

const WARMED_UP_KEY = "poller.warmedUp";
const RETENTION_MS = 14 * 24 * 3_600_000;
/** Une source en panne n'est relogguée qu'une fois toutes les N tentatives, pour ne pas noyer les logs. */
const FAILURE_LOG_EVERY = 10;

export interface NewsSink {
  dispatch(items: readonly NewsItem[]): Promise<void>;
}

/** Ce dont le poller a besoin pour connaître les sources du cycle (implémenté par SourceProvider). */
export interface SourceList {
  current(): readonly NewsSource[];
}

export interface NewsPollerOptions {
  readonly intervalMs: number;
  readonly maxAgeMs: number;
}

/**
 * Boucle de collecte : sources → filtre d'âge → classification → dédoublonnage (BDD) → diffusion.
 *
 * Au tout premier démarrage, les articles déjà publiés sont enregistrés sans être envoyés
 * ("warm-up"), sinon le bot inonderait Discord avec plusieurs heures d'historique.
 */
export class NewsPoller {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly sources: SourceList,
    private readonly scheduler: SourceScheduler,
    private readonly newsRepo: NewsRepository,
    private readonly state: AppStateRepository,
    private readonly sink: NewsSink,
    private readonly logger: Logger,
    private readonly options: NewsPollerOptions,
  ) {}

  start(): void {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.options.intervalMs);
    this.logger.info("Collecte des news démarrée", { intervalSeconds: this.options.intervalMs / 1000 });
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Un cycle complet. Ne lève jamais : une erreur est logguée et le cycle suivant réessaie. */
  async tick(now = new Date()): Promise<NewsItem[]> {
    if (this.running) {
      this.logger.warn("Cycle précédent encore en cours, cycle ignoré");
      return [];
    }
    this.running = true;
    try {
      // 1. Collecte en parallèle, une source en échec n'empêche pas les autres
      const due = this.scheduler.due(this.sources.current(), now.getTime());
      const { items: rawItems, succeeded } = await this.collect(due, now.getTime());

      // 2. Filtre d'âge + enrichissement + dédoublonnage persistant
      const oldestAllowed = now.getTime() - this.options.maxAgeMs;
      const fresh = rawItems
        .filter((raw) => raw.publishedAt.getTime() >= oldestAllowed && raw.publishedAt.getTime() <= now.getTime() + 3_600_000)
        .map(toNewsItem)
        .filter((item) => this.newsRepo.insertIfNew(item, now))
        .sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());

      this.newsRepo.purgeOlderThan(new Date(now.getTime() - RETENTION_MS));

      // 3. Diffusion (sauf warm-up, validé seulement si au moins une source a répondu)
      if (this.state.get(WARMED_UP_KEY) !== "1") {
        if (succeeded === 0) return [];
        this.state.set(WARMED_UP_KEY, "1");
        this.logger.info("Premier démarrage : historique enregistré sans diffusion", { items: fresh.length });
        return [];
      }
      if (fresh.length > 0) {
        this.logger.info("Nouvelles news", { count: fresh.length });
        await this.sink.dispatch(fresh);
      }
      return fresh;
    } catch (error) {
      this.logger.error("Échec du cycle de collecte", { error: errorMessage(error) });
      return [];
    } finally {
      this.running = false;
    }
  }

  private async collect(sources: readonly NewsSource[], now: number): Promise<{ items: RawNewsItem[]; succeeded: number }> {
    const results = await Promise.allSettled(sources.map((source) => source.fetchLatest()));
    let succeeded = 0;
    const items = results.flatMap((result, index) => {
      const source = sources[index];
      if (!source) return [];
      if (result.status === "fulfilled") {
        succeeded++;
        const { recovered } = this.scheduler.recordSuccess(source, result.value.length, now);
        if (recovered) this.logger.info("Source rétablie", { source: source.id });
        return result.value;
      }
      const { failures, pauseMs } = this.scheduler.recordFailure(source, result.reason, now);
      if (failures === 1 || failures % FAILURE_LOG_EVERY === 0) {
        this.logger.warn("Source indisponible", {
          source: source.id,
          failures,
          retryInMinutes: Math.round(pauseMs / 60_000),
          error: errorMessage(result.reason),
        });
      }
      return [];
    });
    return { items, succeeded };
  }
}
