/**
 * Client HTTP partagé par toutes les sources : timeout, User-Agent, erreurs typées.
 * Les URL ne sont JAMAIS incluses dans les erreurs, car certaines API exigent la clé en paramètre d'URL.
 */
export const HTTP_TIMEOUT_MS = 15_000;
export const USER_AGENT = "Mozilla/5.0 (compatible; BotTradingNews/0.2)";

/** Erreur HTTP exploitable par le planificateur (429/402 → pause plus longue). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly sourceLabel: string,
    detail?: string,
  ) {
    super(`${sourceLabel} : HTTP ${status}${detail ? ` (${detail})` : ""}`);
    this.name = "HttpError";
  }

  /** Quota ou limite de débit atteint : inutile de réessayer tout de suite. */
  get isRateLimited(): boolean {
    return this.status === 429 || this.status === 402;
  }
}

/** Erreur fonctionnelle renvoyée avec un HTTP 200 (ex. Alpha Vantage quand le quota est épuisé). */
export class QuotaExceededError extends Error {
  constructor(sourceLabel: string, detail: string) {
    super(`${sourceLabel} : quota atteint (${detail})`);
    this.name = "QuotaExceededError";
  }
}

export interface HttpRequest {
  readonly url: URL | string;
  readonly label: string;
  readonly headers?: Record<string, string>;
}

/** GET avec timeout. Lève HttpError si le statut n'est pas 2xx (304 inclus : à gérer via `getRaw`). */
export async function getRaw({ url, label, headers = {} }: HttpRequest): Promise<Response> {
  try {
    return await fetch(url, {
      headers: { "User-Agent": USER_AGENT, ...headers },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
  } catch (error) {
    // Message réseau générique (DNS, timeout…), sans l'URL.
    const reason = error instanceof Error ? (error.cause instanceof Error ? error.cause.message : error.message) : String(error);
    throw new Error(`${label} : ${reason}`);
  }
}

export async function getJson(request: HttpRequest): Promise<unknown> {
  const response = await getRaw({ ...request, headers: { Accept: "application/json", ...request.headers } });
  if (!response.ok) throw new HttpError(response.status, request.label, await errorDetail(response));
  return response.json();
}

async function errorDetail(response: Response): Promise<string | undefined> {
  try {
    const text = (await response.text()).replace(/\s+/g, " ").trim();
    return text ? text.slice(0, 120) : undefined;
  } catch {
    return undefined;
  }
}

/** Date au format attendu par plusieurs API : "2026-11-12T14:05:00" (UTC, sans millisecondes ni "Z"). */
export function toUtcIsoSeconds(date: Date): string {
  return date.toISOString().slice(0, 19);
}
