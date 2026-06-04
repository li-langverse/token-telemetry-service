import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "./test-fixtures.js";
import type { LidbTokenStore } from "./lidb-store.js";

describe("LidbTokenStore full coverage", () => {
  let store: LidbTokenStore;
  let dataDir: string;
  let poolId: string;

  beforeEach(async () => {
    ({ store, dataDir } = createTestLidbStore());
    poolId = (await store.ensurePool("cov-tenant", 300)).poolId;
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("authorize returns pool_not_found", async () => {
    const r = await store.authorize({
      poolId: "00000000-0000-4000-8000-000000000001",
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 1,
    });
    assert.equal(r.reason, "pool_not_found");
  });

  it("releaseReservation pool_mismatch and not_active", async () => {
    const auth = await store.authorize({
      poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 10,
      reserve: true,
    });
    const mismatch = await store.releaseReservation({
      poolId: "00000000-0000-4000-8000-000000000002",
      reservationId: auth.reservationId!,
    });
    assert.equal(mismatch.reason, "pool_mismatch");

    await store.releaseReservation({
      poolId,
      reservationId: auth.reservationId!,
    });
    const again = await store.releaseReservation({
      poolId,
      reservationId: auth.reservationId!,
    });
    assert.equal(again.reason, "reservation_not_active");
  });

  it("recordUsage reservation_not_found", async () => {
    await assert.rejects(
      () =>
        store.recordUsage({
          poolId,
          productId: "sec-agent",
          operation: "infer",
          tokens: 5,
          idempotencyKey: "res-miss",
          reservationId: "00000000-0000-4000-8000-000000000099",
        }),
      /reservation_not_found/
    );
  });

  it("getBalance returns null for unknown pool", async () => {
    assert.equal(await store.getBalance("nope"), null);
  });
});
