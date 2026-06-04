import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "../test-fixtures.js";
import type { LidbTokenStore } from "../lidb-store.js";

/** WP-030 US: authorize then debit against unified pool */
describe("WP-030 · authorize and debit", () => {
  let store: LidbTokenStore;
  let dataDir: string;
  let poolId: string;

  beforeEach(async () => {
    ({ store, dataDir } = createTestLidbStore());
    const pool = await store.ensurePool("user-auth-debit", 1000);
    poolId = pool.poolId;
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("authorizes when balance sufficient then debits on usage", async () => {
    const auth = await store.authorize({
      poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 100,
    });
    assert.equal(auth.authorized, true);

    const usage = await store.recordUsage({
      poolId,
      productId: "sec-agent",
      operation: "infer",
      tokens: 100,
      idempotencyKey: "auth-debit-1",
      requestId: auth.requestId,
    });
    assert.equal(usage.debited, true);
    assert.equal(usage.balance, 900);
  });

  it("returns 402-equivalent when authorize exceeds balance", async () => {
    const auth = await store.authorize({
      poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 5000,
    });
    assert.equal(auth.authorized, false);
    assert.equal(auth.reason, "insufficient_balance");
  });
});
