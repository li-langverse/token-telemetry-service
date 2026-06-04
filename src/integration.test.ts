import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { cleanupTestLidb, createTestLidbStore } from "./test-fixtures.js";
import { createTtsApp } from "./server.js";
import type { LidbTokenStore } from "./lidb-store.js";

describe("TTS HTTP integration (lidb)", () => {
  let server: Server;
  let store: LidbTokenStore;
  let dataDir: string;
  let poolId: string;
  const port = 18_091;

  before(async () => {
    ({ store, dataDir } = createTestLidbStore());
    const pool = await store.ensurePool("integration-tenant", 500);
    poolId = pool.poolId;
    const handler = createTtsApp(store);
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(port, r));
  });

  after(() => {
    server.close();
    cleanupTestLidb(dataDir);
  });

  async function post(path: string, body: unknown) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  }

  it("authorize then usage debits balance", async () => {
    const auth = await post(`/v1/pools/${poolId}/authorize`, {
      product_id: "search-gateway",
      operation: "search",
      estimated_tokens: 5,
    });
    assert.equal(auth.status, 200);
    assert.equal(auth.json.authorized, true);

    const usage = await post("/v1/usage", {
      pool_id: poolId,
      product_id: "search-gateway",
      operation: "search",
      tokens: 5,
      idempotency_key: "integ-1",
    });
    assert.equal(usage.status, 200);
    assert.equal(usage.json.debited, true);

    const balRes = await fetch(`http://127.0.0.1:${port}/v1/pools/${poolId}/balance`);
    const bal = await balRes.json();
    assert.ok(bal.balance_tokens < 500);
  });

  it("reservation release endpoint", async () => {
    const auth = await post(`/v1/pools/${poolId}/authorize`, {
      product_id: "vault-api",
      operation: "vault_read",
      estimated_tokens: 20,
      reserve: true,
    });
    const rel = await post(
      `/v1/pools/${poolId}/reservations/${auth.json.reservation_id}/release`,
      {}
    );
    assert.equal(rel.status, 200);
    assert.equal(rel.json.released, true);
  });
});

describe("TTS HTTP error paths", () => {
  let server: Server;
  let store: LidbTokenStore;
  let dataDir: string;
  const port = 18_092;

  beforeEach(async () => {
    ({ store, dataDir } = createTestLidbStore());
    const handler = createTtsApp(store);
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(port, r));
  });

  afterEach(() => {
    server.close();
    cleanupTestLidb(dataDir);
  });

  it("404 for unknown pool balance", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/v1/pools/nope/balance`);
    assert.equal(res.status, 404);
  });

  it("400 when idempotency_key missing", async () => {
    const pool = await store.ensurePool("err-tenant", 100);
    const res = await fetch(`http://127.0.0.1:${port}/v1/usage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pool_id: pool.poolId, product_id: "sec-agent", operation: "infer" }),
    });
    assert.equal(res.status, 400);
  });

  it("healthz ok", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(res.status, 200);
  });
});
