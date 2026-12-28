import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Migrations versionnées via `PRAGMA user_version`.
 * Règle : on n'édite JAMAIS une migration déjà livrée, on en ajoute une nouvelle.
 */
const MIGRATIONS: readonly string[] = [
  /* v1 */ `
    CREATE TABLE news_items (
      id                TEXT PRIMARY KEY,
      title_hash        TEXT    NOT NULL,
      source_id         TEXT    NOT NULL,
      source_name       TEXT    NOT NULL,
      title             TEXT    NOT NULL,
      url               TEXT    NOT NULL,
      summary           TEXT,
      published_at      INTEGER NOT NULL,
      fetched_at        INTEGER NOT NULL,
      instruments       TEXT    NOT NULL DEFAULT '[]',
      bias              TEXT    NOT NULL,
      is_premarket      INTEGER NOT NULL,
      is_market_related INTEGER NOT NULL
    );
    CREATE INDEX idx_news_title_hash ON news_items (title_hash);
    CREATE INDEX idx_news_published_at ON news_items (published_at);

    -- Un abonnement = un serveur ("guild:<id>") ou un utilisateur en MP ("dm:<userId>").
    CREATE TABLE subscriptions (
      scope_key           TEXT PRIMARY KEY,
      priority_channel_id TEXT,
      general_channel_id  TEXT,
      general_mode        TEXT    NOT NULL DEFAULT 'marche',
      alert_role_id       TEXT,
      dm_enabled          INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE subscription_instruments (
      scope_key     TEXT NOT NULL,
      instrument_id TEXT NOT NULL,
      PRIMARY KEY (scope_key, instrument_id)
    );

    CREATE TABLE app_state (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `,
  /* v2 : origine du biais (titre / API / aucun) */ `
    ALTER TABLE news_items ADD COLUMN bias_source TEXT NOT NULL DEFAULT 'title';
  `,
  /* v3 : pause et espacement des envois (dates en ms ; NULL = aucun envoi encore) */ `
    ALTER TABLE subscriptions ADD COLUMN paused_until INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE subscriptions ADD COLUMN last_priority_sent_at INTEGER;
    ALTER TABLE subscriptions ADD COLUMN last_general_sent_at INTEGER;
  `,
];

/** Ouvre (et crée si besoin) la base, puis applique les migrations manquantes. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
  const current = row?.user_version ?? 0;

  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version] ?? "");
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw new Error(`Échec de la migration v${version + 1} : ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
