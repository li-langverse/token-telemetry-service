import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanupTestLidb, createTestLidbStore } from "./test-fixtures.js";
import type { LidbTokenStore } from "./lidb-store.js";

/** E2E smoke: fake product call path debits unified pool on lidb */
describe("e2e smoke — product debit (lidb)", () => {
  let store: LidbTokenStore;
  let dataDir: string;

  beforeEach(() => {
    ({ store, dataDir } = createTestLidbStore());
  });

  afterEach(() => cleanupTestLidb(dataDir));

  it("sec-agent infer debits same pool as li-mail", async () => {
    const pool = await store.ensurePool("user-smoke", 2000);

    const sec = await store.recordUsage({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      tokens: 80,
      idempotencyKey: "smoke-sec-1",
    });
    const mail = await store.recordUsage({
      poolId: pool.poolId,
      productId: "li-mail",
      operation: "mail_summarize",
      idempotencyKey: "smoke-mail-1",
    });

    const bal = await store.getBalance(pool.poolId);
    const expected = 2000 - sec.costTokens - mail.costTokens;
    assert.equal(bal!.balanceTokens, expected);
    assert.ok(sec.debited && mail.debited);
  });
});
