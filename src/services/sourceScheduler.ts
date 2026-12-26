import { HttpError, QuotaExceededError } from "../sources/http.js";
import type { NewsSource } from "../sources/types.js";

/** Pause minimale après un 429/402 ou un quota épuisé. */
const RATE_LIMIT_PAUSE_MS = 60 * 60_000;
/** Plafond du backoff exponentiel sur erreurs ordinaires (réseau, 5xx…). */
const MAX_BACKOFF_MS = 60 * 60_000;
/** Marge pour qu'une source "due dans 1 s" ne rate pas le cycle en cours. */
const SCHEDULING_TOLERANCE_MS = 5_000;

export interface SourceStatus {
  readonly id: string;
  readonly name: string;
  readonly intervalMs: number;
  readonly nextRunAt: Date;
  readonly lastSuccessAt?: Date;
  readonly lastItemCount?: number;
  readonly lastError?: string;
  readonly consecutiveFailures: number;
}

interface MutableStatus {
  id: string;
  name: string;
  intervalMs: number;
  nextRunAt: number;
  lastSuccessAt?: number;
  lastItemCount?: number;
  lastError?: string;
  consecutiveFailures: number;
}

/**
 * Décide quelles sources interroger à chaque cycle :
 * - chaque source a sa propre cadence (quota de l'offre gratuite) ;
 * - en cas d'échec, backoff exponentiel ; en cas de limite atteinte, pause longue.
 * Conserve aussi l'état de santé affiché par /statut.
 */
export class SourceScheduler {
  private readonly states = new Map<string, MutableStatus>();

  constructor(private readonly baseIntervalMs: number) {}

  /** Sources à interroger maintenant. Une source jamais vue est due immédiatement. */
  due(sources: readonly NewsSource[], now = Date.now()): NewsSource[] {
    return sources.filter((source) => this.state(source).nextRunAt <= now + SCHEDULING_TOLERANCE_MS);
  }

  recordSuccess(source: NewsSource, itemCount: number, now = Date.now()): { recovered: boolean } {
    const state = this.state(source);
    const recovered = state.consecutiveFailures > 0;
    state.consecutiveFailures = 0;
    delete state.lastError;
    state.lastSuccessAt = now;
    state.lastItemCount = itemCount;
    state.nextRunAt = now + state.intervalMs;
    return { recovered };
  }

  /** @returns le nombre d'échecs consécutifs et la pause appliquée. */
  recordFailure(source: NewsSource, error: unknown, now = Date.now()): { failures: number; pauseMs: number } {
    const state = this.state(source);
    state.consecutiveFailures++;
    state.lastError = error instanceof Error ? error.message : String(error);

    const backoff = Math.min(MAX_BACKOFF_MS, state.intervalMs * 2 ** (state.consecutiveFailures - 1));
    const pauseMs = isRateLimit(error) ? Math.max(backoff, RATE_LIMIT_PAUSE_MS) : backoff;
    state.nextRunAt = now + pauseMs;
    return { failures: state.consecutiveFailures, pauseMs };
  }

  statuses(): SourceStatus[] {
    return [...this.states.values()].map((state) => ({
      ...state,
      nextRunAt: new Date(state.nextRunAt),
      ...(state.lastSuccessAt !== undefined ? { lastSuccessAt: new Date(state.lastSuccessAt) } : {}),
    })) as SourceStatus[];
  }

  private state(source: NewsSource): MutableStatus {
    let state = this.states.get(source.id);
    if (!state) {
      state = {
        id: source.id,
        name: source.name,
        intervalMs: Math.max(this.baseIntervalMs, source.minIntervalMs ?? 0),
        nextRunAt: 0,
        consecutiveFailures: 0,
      };
      this.states.set(source.id, state);
    }
    return state;
  }
}

export function isRateLimit(error: unknown): boolean {
  return (error instanceof HttpError && error.isRateLimited) || error instanceof QuotaExceededError;
}
