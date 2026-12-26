import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Client } from "discord.js";
import { setupOwnerDm } from "../src/discord/ownerSetup.js";
import { AppStateRepository } from "../src/storage/appStateRepository.js";
import { openDatabase } from "../src/storage/db.js";
import { SubscriptionRepository } from "../src/storage/subscriptionRepository.js";
import { createLogger } from "../src/utils/logger.js";

function fakeClient(dmWorks: boolean): { client: Client<true>; sent: () => number } {
  let sent = 0;
  const client = {
    application: { id: "1", fetch: async () => undefined, owner: { id: "42", tag: "moi" } },
    users: {
      createDM: async () => ({
        send: async () => {
          if (!dmWorks) throw new Error("refusé");
          sent += 1;
        },
      }),
    },
  };
  return { client: client as unknown as Client<true>, sent: () => sent };
}

function setup() {
  const db = openDatabase(":memory:");
  return { subs: new SubscriptionRepository(db), state: new AppStateRepository(db), logger: createLogger("error") };
}

describe("setupOwnerDm", () => {
  it("active les MP et les instruments du propriétaire, une seule fois", async () => {
    const { subs, state, logger } = setup();
    const { client, sent } = fakeClient(true);
    await setupOwnerDm(client, subs, state, ["US100", "FRA40"], logger);
    await setupOwnerDm(client, subs, state, ["US100", "FRA40"], logger);

    const scope = { kind: "dm", id: "42" } as const;
    assert.equal(subs.getSettings(scope).dmEnabled, true);
    assert.deepEqual(subs.getInstruments(scope), ["FRA40", "US100"]);
    assert.equal(sent(), 1);
  });

  it("n'active rien et réessaiera si le MP est refusé", async () => {
    const { subs, state, logger } = setup();
    await setupOwnerDm(fakeClient(false).client, subs, state, [], logger);
    assert.equal(subs.getSettings({ kind: "dm", id: "42" }).dmEnabled, false);

    const ok = fakeClient(true);
    await setupOwnerDm(ok.client, subs, state, [], logger);
    assert.equal(ok.sent(), 1);
  });
});
