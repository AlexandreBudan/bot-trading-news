import type { NewsItem } from "../domain/types.js";

/** Plage horaire locale, en minutes depuis minuit. `start > end` = la plage passe minuit. */
export interface QuietHours {
  readonly startMinute: number;
  readonly endMinute: number;
}

/** Règles anti-flood, communes à toutes les destinations (variables NOTIFY_* du .env). */
export interface NotificationPolicy {
  /** Délai minimal entre deux envois prioritaires. 0 = à chaque cycle de collecte. */
  readonly priorityIntervalMs: number;
  /** Délai minimal entre deux envois généraux. */
  readonly generalIntervalMs: number;
  /** Nombre maximal de news par envoi ; le surplus est seulement compté. */
  readonly maxPerSend: number;
  /** News générales reçues sans son ni notification push. */
  readonly generalSilent: boolean;
  readonly quietHours: QuietHours | undefined;
  readonly timeZone: string;
}

const QUIET_HOURS_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

/** "22:00-07:00" → plage. @returns undefined si le format est invalide ou la plage vide. */
export function parseQuietHours(value: string): QuietHours | undefined {
  const match = QUIET_HOURS_PATTERN.exec(value);
  if (!match) return undefined;
  const [startHour = 0, startMin = 0, endHour = 0, endMin = 0] = match.slice(1).map(Number);
  const range = { startMinute: startHour * 60 + startMin, endMinute: endHour * 60 + endMin };
  return range.startMinute === range.endMinute ? undefined : range;
}

export function isQuietAt(now: Date, { quietHours, timeZone }: Pick<NotificationPolicy, "quietHours" | "timeZone">): boolean {
  if (!quietHours) return false;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const read = (type: "hour" | "minute") => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const minute = read("hour") * 60 + read("minute");
  const { startMinute, endMinute } = quietHours;
  return startMinute < endMinute
    ? minute >= startMinute && minute < endMinute
    : minute >= startMinute || minute < endMinute;
}

export function isDue(lastSentAt: number, intervalMs: number, now: Date): boolean {
  return now.getTime() - lastSentAt >= intervalMs;
}

/** Garde les plus récentes, dans l'ordre chronologique, et compte celles qui sont écartées. */
export function limitItems(items: readonly NewsItem[], max: number): { shown: NewsItem[]; hiddenCount: number } {
  const sorted = [...items].sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());
  const shown = sorted.slice(-max);
  return { shown, hiddenCount: sorted.length - shown.length };
}
