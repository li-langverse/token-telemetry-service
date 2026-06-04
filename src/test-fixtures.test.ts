import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createLidbStoreForTests } from "./test-fixtures.js";

describe("test-fixtures", () => {
  it("createLidbStoreForTests returns store", async () => {
    const store = createLidbStoreForTests();
    const pool = await store.ensurePool("fixture-1", 100);
    assert.ok(pool.poolId);
  });
});
