import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MemoryTokenStore } from "./memory-store.js";

describe("MemoryTokenStore full coverage", () => {
  it("releaseReservation not found and pool mismatch", async () => {
    const store = new MemoryTokenStore();
    const pool = await store.ensurePool("m2", 100);
    assert.equal(
      (await store.releaseReservation({ poolId: pool.poolId, reservationId: "x" })).reason,
      "reservation_not_found"
    );
    const auth = await store.authorize({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 10,
      reserve: true,
    });
    assert.equal(
      (
        await store.releaseReservation({
          poolId: "other",
          reservationId: auth.reservationId!,
        })
      ).reason,
      "pool_mismatch"
    );
  });

  it("reservation consume and insufficient balance on debit", async () => {
    const store = new MemoryTokenStore();
    const pool = await store.ensurePool("m3", 20);
    const auth = await store.authorize({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 15,
      reserve: true,
    });
    await store.recordUsage({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      tokens: 15,
      idempotencyKey: "c1",
      reservationId: auth.reservationId,
    });
    await assert.rejects(
      () =>
        store.recordUsage({
          poolId: pool.poolId,
          productId: "sec-agent",
          operation: "infer",
          tokens: 100,
          idempotencyKey: "c2",
        }),
      /insufficient_balance/
    );
  });

  it("authorize pool_not_found", async () => {
    const store = new MemoryTokenStore();
    const r = await store.authorize({
      poolId: "missing",
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 1,
    });
    assert.equal(r.reason, "pool_not_found");
  });

  it("release not_active after first release", async () => {
    const store = new MemoryTokenStore();
    const pool = await store.ensurePool("m4", 100);
    const auth = await store.authorize({
      poolId: pool.poolId,
      productId: "sec-agent",
      operation: "infer",
      estimatedTokens: 10,
      reserve: true,
    });
    await store.releaseReservation({
      poolId: pool.poolId,
      reservationId: auth.reservationId!,
    });
    const again = await store.releaseReservation({
      poolId: pool.poolId,
      reservationId: auth.reservationId!,
    });
    assert.equal(again.reason, "reservation_not_active");
  });
});
