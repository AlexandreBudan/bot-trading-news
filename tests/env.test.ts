import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { loadEnv } from "../src/config/env.js";

const NO_FILE = "/fichier-inexistant/.env";
const initialEnv = { ...process.env };

function load(variables: Record<string, string>) {
  process.env = { DISCORD_TOKEN: "test", ...variables };
  return loadEnv(NO_FILE);
}

describe("variables de notification", () => {
  afterEach(() => {
    process.env = { ...initialEnv };
  });

  it("applique les défauts, y compris sur une ligne vide", () => {
    for (const env of [load({}), load({ NOTIFY_PRIORITY_INTERVAL_MINUTES: "", NOTIFY_GENERAL_SILENT: "", NOTIFY_QUIET_HOURS: "" })]) {
      assert.equal(env.NOTIFY_PRIORITY_INTERVAL_MINUTES, 30);
      assert.equal(env.NOTIFY_GENERAL_INTERVAL_MINUTES, 120);
      assert.equal(env.NOTIFY_GENERAL_SILENT, true);
      assert.equal(env.NOTIFY_QUIET_HOURS, undefined);
      assert.ok(env.EXCLUDED_TITLE_KEYWORDS.includes("cotation bourse"));
    }
  });

  it("lit les valeurs et permet de vider le filtre", () => {
    const env = load({ NOTIFY_QUIET_HOURS: "22:00-07:00", NOTIFY_GENERAL_SILENT: "false", EXCLUDED_TITLE_KEYWORDS: "" });
    assert.deepEqual(env.NOTIFY_QUIET_HOURS, { startMinute: 1320, endMinute: 420 });
    assert.equal(env.NOTIFY_GENERAL_SILENT, false);
    assert.deepEqual(env.EXCLUDED_TITLE_KEYWORDS, []);
  });

  it("refuse les valeurs invalides", () => {
    assert.throws(() => load({ NOTIFY_QUIET_HOURS: "22h-7h" }), /HH:MM-HH:MM/);
    assert.throws(() => load({ NOTIFY_MAX_PER_SEND: "0" }), /NOTIFY_MAX_PER_SEND/);
    assert.throws(() => load({ TIMEZONE: "Paris" }), /TIMEZONE/);
  });
});
