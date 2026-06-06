import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "../test-fixtures.js";
import type { LidbTokenStore } from "../lidb-store.js";
import { computeCostTokens } from "../cost.js";

/** WP-110: li-books product authorize/debit */
describe("WP-110 · li-books TTS product", () => {
  let store: LidbTokenStore;
  let dataDir: string;
  let poolId: string;

  beforeEach(async () => {
    ({ store, dataDir } = createTestLidbStore());
    poolId = (await store.ensurePool("books-user", 5000)).poolId;
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("authorizes and debits receipt_parse, chat_turn, law_rag_query", async () => {
    for (const operation of ["receipt_parse", "chat_turn", "law_rag_query"] as const) {
      const cost = computeCostTokens("li-books", operation, 1);
      assert.ok(cost > 0, operation);
      const usage = await store.recordUsage({
        poolId,
        productId: "li-books",
        operation,
        idempotencyKey: `books-${operation}`,
      });
      assert.equal(usage.costTokens, cost);
      assert.ok(usage.debited);
    }
    const bal = await store.getBalance(poolId);
    const total =
      computeCostTokens("li-books", "receipt_parse", 1) +
      computeCostTokens("li-books", "chat_turn", 1) +
      computeCostTokens("li-books", "law_rag_query", 1);
    assert.equal(bal!.balanceTokens, 5000 - total);
  });
});
