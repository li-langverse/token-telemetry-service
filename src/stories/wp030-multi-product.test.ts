import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "../test-fixtures.js";
import type { LidbTokenStore } from "../lidb-store.js";

/** WP-030 US: multi-product routing shares one pool */
describe("WP-030 · multi-product unified pool", () => {
  let store: LidbTokenStore;
  let dataDir: string;
  let poolId: string;

  beforeEach(async () => {
    ({ store, dataDir } = createTestLidbStore());
    poolId = (await store.ensurePool("multi-product-user", 2000)).poolId;
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("sec-agent and li-mail debits share one balance", async () => {
    const sec = await store.recordUsage({
      poolId,
      productId: "sec-agent",
      operation: "infer",
      tokens: 80,
      idempotencyKey: "mp-sec",
    });
    const mail = await store.recordUsage({
      poolId,
      productId: "li-mail",
      operation: "mail_summarize",
      idempotencyKey: "mp-mail",
    });
    const bal = await store.getBalance(poolId);
    assert.equal(bal!.balanceTokens, 2000 - sec.costTokens - mail.costTokens);
    assert.ok(sec.debited && mail.debited);
  });
});
