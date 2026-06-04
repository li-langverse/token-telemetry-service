import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "../test-fixtures.js";
import type { LidbTokenStore } from "../lidb-store.js";

/** WP-030 US: idempotent usage debits */
describe("WP-030 · idempotency", () => {
  let store: LidbTokenStore;
  let dataDir: string;
  let poolId: string;

  beforeEach(async () => {
    ({ store, dataDir } = createTestLidbStore());
    poolId = (await store.ensurePool("idem-tenant", 800)).poolId;
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("debits once for duplicate idempotency_key", async () => {
    const key = "idem-wp030";
    const first = await store.recordUsage({
      poolId,
      productId: "search-gateway",
      operation: "search",
      tokens: 10,
      idempotencyKey: key,
    });
    const second = await store.recordUsage({
      poolId,
      productId: "search-gateway",
      operation: "search",
      tokens: 10,
      idempotencyKey: key,
    });
    assert.equal(first.debited, true);
    assert.equal(second.duplicate, true);
    assert.equal(second.debited, false);
    const bal = await store.getBalance(poolId);
    assert.equal(bal!.balanceTokens, 800 - first.costTokens);
  });
});
