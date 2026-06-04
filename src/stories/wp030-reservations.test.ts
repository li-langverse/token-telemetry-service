import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "../test-fixtures.js";
import type { LidbTokenStore } from "../lidb-store.js";

/** WP-030 US: reservation hold → release or consume */
describe("WP-030 · token reservations", () => {
  let store: LidbTokenStore;
  let dataDir: string;
  let poolId: string;

  beforeEach(async () => {
    ({ store, dataDir } = createTestLidbStore());
    poolId = (await store.ensurePool("reserve-tenant", 500)).poolId;
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("reserve blocks concurrent authorize until release", async () => {
    const auth = await store.authorize({
      poolId,
      productId: "vault-api",
      operation: "vault_read",
      estimatedTokens: 400,
      reserve: true,
    });
    assert.equal(auth.authorized, true);
    assert.ok(auth.reservationId);

    const blocked = await store.authorize({
      poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 200,
    });
    assert.equal(blocked.authorized, false);

    const released = await store.releaseReservation({
      poolId,
      reservationId: auth.reservationId!,
    });
    assert.equal(released.released, true);

    const ok = await store.authorize({
      poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 100,
      reserve: true,
    });
    assert.equal(ok.authorized, true);
  });

  it("consume reservation on usage debit", async () => {
    const auth = await store.authorize({
      poolId,
      productId: "li-mail",
      operation: "mail_summarize",
      estimatedTokens: 50,
      reserve: true,
    });
    const usage = await store.recordUsage({
      poolId,
      productId: "li-mail",
      operation: "mail_summarize",
      tokens: 50,
      idempotencyKey: "res-consume-1",
      reservationId: auth.reservationId,
      requestId: auth.requestId,
    });
    assert.equal(usage.debited, true);
    assert.equal(usage.balance, 450);
  });
});
