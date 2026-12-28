import type { DatabaseSync } from "node:sqlite";

/**
 * Destinataire des news :
 * - guild : un serveur Discord (salons prioritaire / général) ;
 * - dm    : un utilisateur, en message privé (usage perso, sans serveur).
 */
export type Scope = { readonly kind: "guild"; readonly id: string } | { readonly kind: "dm"; readonly id: string };

export function scopeKey(scope: Scope): string {
  return `${scope.kind}:${scope.id}`;
}

export function parseScopeKey(key: string): Scope | undefined {
  const [kind, id] = key.split(":", 2);
  if (!id) return undefined;
  return kind === "guild" || kind === "dm" ? { kind, id } : undefined;
}

/**
 * - off    : pas de news générales
 * - marche : uniquement les news liées aux marchés / à la macro (défaut)
 * - tout   : tout ce que remontent les sources
 */
export const GENERAL_MODES = ["off", "marche", "tout"] as const;
export type GeneralMode = (typeof GENERAL_MODES)[number];

/** Pause sans date de fin : plus grande date représentable en JavaScript. */
export const PAUSE_INDEFINITE = 8_640_000_000_000_000;

export interface SubscriptionSettings {
  readonly scope: Scope;
  /** Mode serveur uniquement. */
  readonly priorityChannelId: string | null;
  /** Mode serveur uniquement. */
  readonly generalChannelId: string | null;
  readonly generalMode: GeneralMode;
  /** Mode serveur uniquement. */
  readonly alertRoleId: string | null;
  /** Mode MP uniquement : l'utilisateur reçoit les news en message privé. */
  readonly dmEnabled: boolean;
  /** Fin de pause (ms). Reste en base une fois passée : les news antérieures ne sont pas rattrapées. */
  readonly pausedUntil: number;
  /** Dernier envoi (ms) : espace les envois et délimite les news en attente. null = aucun envoi encore. */
  readonly lastPrioritySentAt: number | null;
  readonly lastGeneralSentAt: number | null;
}

export type SettingsPatch = Partial<Omit<SubscriptionSettings, "scope">>;

/** Liste blanche champ → colonne : seule source des noms de colonnes injectés dans le SQL. */
const COLUMNS: Readonly<Record<keyof SettingsPatch, string>> = {
  priorityChannelId: "priority_channel_id",
  generalChannelId: "general_channel_id",
  generalMode: "general_mode",
  alertRoleId: "alert_role_id",
  dmEnabled: "dm_enabled",
  pausedUntil: "paused_until",
  lastPrioritySentAt: "last_priority_sent_at",
  lastGeneralSentAt: "last_general_sent_at",
};

interface SettingsRow {
  scope_key: string;
  priority_channel_id: string | null;
  general_channel_id: string | null;
  general_mode: string;
  alert_role_id: string | null;
  dm_enabled: number;
  paused_until: number;
  last_priority_sent_at: number | null;
  last_general_sent_at: number | null;
}

export class SubscriptionRepository {
  constructor(private readonly db: DatabaseSync) {}

  getSettings(scope: Scope): SubscriptionSettings {
    const row = this.db.prepare("SELECT * FROM subscriptions WHERE scope_key = ?").get(scopeKey(scope)) as
      | SettingsRow
      | undefined;
    return row ? toSettings(scope, row) : defaultSettings(scope);
  }

  updateSettings(scope: Scope, patch: SettingsPatch): SubscriptionSettings {
    const key = scopeKey(scope);
    const fields = (Object.keys(patch) as (keyof SettingsPatch)[]).filter((field) => patch[field] !== undefined);
    this.db.prepare("INSERT INTO subscriptions (scope_key) VALUES (?) ON CONFLICT (scope_key) DO NOTHING").run(key);

    if (fields.length > 0) {
      const assignments = fields.map((field) => `${COLUMNS[field]} = ?`).join(", ");
      const values = fields.map((field) => toSqlValue(patch[field]));
      this.db.prepare(`UPDATE subscriptions SET ${assignments} WHERE scope_key = ?`).run(...values, key);
    }
    return this.getSettings(scope);
  }

  /** Abonnements actifs : serveur avec au moins un salon, ou MP activés. */
  listActive(): SubscriptionSettings[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM subscriptions
         WHERE (scope_key LIKE 'guild:%' AND (priority_channel_id IS NOT NULL OR general_channel_id IS NOT NULL))
            OR (scope_key LIKE 'dm:%' AND dm_enabled = 1)`,
      )
      .all() as unknown as SettingsRow[];
    return rows.flatMap((row) => {
      const scope = parseScopeKey(row.scope_key);
      return scope ? [toSettings(scope, row)] : [];
    });
  }

  getInstruments(scope: Scope): string[] {
    const rows = this.db
      .prepare("SELECT instrument_id FROM subscription_instruments WHERE scope_key = ? ORDER BY instrument_id")
      .all(scopeKey(scope)) as unknown as { instrument_id: string }[];
    return rows.map((row) => row.instrument_id);
  }

  /** @returns false si l'instrument était déjà prioritaire. */
  addInstrument(scope: Scope, instrumentId: string): boolean {
    const result = this.db
      .prepare("INSERT INTO subscription_instruments (scope_key, instrument_id) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .run(scopeKey(scope), instrumentId);
    return Number(result.changes) > 0;
  }

  /** @returns false si l'instrument n'était pas prioritaire. */
  removeInstrument(scope: Scope, instrumentId: string): boolean {
    const result = this.db
      .prepare("DELETE FROM subscription_instruments WHERE scope_key = ? AND instrument_id = ?")
      .run(scopeKey(scope), instrumentId);
    return Number(result.changes) > 0;
  }

  /** Union des instruments prioritaires de tous les abonnements (pilote les recherches Google News dédiées). */
  allPrioritizedInstrumentIds(): string[] {
    const rows = this.db
      .prepare("SELECT DISTINCT instrument_id FROM subscription_instruments ORDER BY instrument_id")
      .all() as unknown as { instrument_id: string }[];
    return rows.map((row) => row.instrument_id);
  }
}

function toSqlValue(value: SettingsPatch[keyof SettingsPatch]): string | number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  return value ?? null;
}

function defaultSettings(scope: Scope): SubscriptionSettings {
  return {
    scope,
    priorityChannelId: null,
    generalChannelId: null,
    generalMode: "marche",
    alertRoleId: null,
    dmEnabled: false,
    pausedUntil: 0,
    lastPrioritySentAt: null,
    lastGeneralSentAt: null,
  };
}

function toSettings(scope: Scope, row: SettingsRow): SubscriptionSettings {
  return {
    scope,
    priorityChannelId: row.priority_channel_id,
    generalChannelId: row.general_channel_id,
    generalMode: isGeneralMode(row.general_mode) ? row.general_mode : "marche",
    alertRoleId: row.alert_role_id,
    dmEnabled: row.dm_enabled === 1,
    pausedUntil: row.paused_until,
    lastPrioritySentAt: row.last_priority_sent_at,
    lastGeneralSentAt: row.last_general_sent_at,
  };
}

export function isPaused(settings: Pick<SubscriptionSettings, "pausedUntil">, now = Date.now()): boolean {
  return settings.pausedUntil > now;
}

export function isGeneralMode(value: string): value is GeneralMode {
  return (GENERAL_MODES as readonly string[]).includes(value);
}
