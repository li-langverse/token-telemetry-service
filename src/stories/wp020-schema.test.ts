import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "../test-fixtures.js";
import type { LidbTokenStore } from "../lidb-store.js";

/** WP-020: schema + ledger balance integrity */
describe("WP-020 · lidb token pool schema", () => {
  let store: LidbTokenStore;
  let dataDir: string;

  beforeEach(() => {
    ({ store, dataDir } = createTestLidbStore());
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("creates one pool per tenant with initial ledger grant", async () => {
    const pool = await store.ensurePool("tenant-wp020", 5000);
    const again = await store.ensurePool("tenant-wp020", 999);
    assert.equal(again.poolId, pool.poolId);
    const bal = await store.getBalance(pool.poolId);
    assert.equal(bal!.balanceTokens, 5000);
  });

  it("ledger debits reduce balance (property: balance == sum(ledger))", async () => {
    const pool = await store.ensurePool("tenant-ledger", 1000);
    await store.recordUsage({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      tokens: 100,
      idempotencyKey: "wp020-ledger-1",
    });
    const bal = await store.getBalance(pool.poolId);
    assert.equal(bal!.balanceTokens, 900);
  });
});
