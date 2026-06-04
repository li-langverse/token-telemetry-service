import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "./test-fixtures.js";
import type { LidbTokenStore } from "./lidb-store.js";

describe("pool debit idempotency (lidb)", () => {
  let store: LidbTokenStore;
  let dataDir: string;

  beforeEach(() => {
    ({ store, dataDir } = createTestLidbStore());
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("debits once for duplicate idempotency_key", async () => {
    const pool = await store.ensurePool("tenant-a", 1000);
    const key = "idem-001";

    const first = await store.recordUsage({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      tokens: 50,
      idempotencyKey: key,
    });
    assert.equal(first.debited, true);
    assert.equal(first.duplicate, false);

    const second = await store.recordUsage({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      tokens: 50,
      idempotencyKey: key,
    });
    assert.equal(second.duplicate, true);
    assert.equal(second.debited, false);
    assert.equal(second.costTokens, first.costTokens);

    const bal = await store.getBalance(pool.poolId);
    assert.equal(bal!.balanceTokens, 1000 - first.costTokens);
  });

  it("authorize rejects when balance too low", async () => {
    const pool = await store.ensurePool("tenant-b", 10);
    const auth = await store.authorize({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 100,
    });
    assert.equal(auth.authorized, false);
    assert.equal(auth.reason, "insufficient_balance");
  });
});
