import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { MemoryTokenStore } from "./memory-store.js";
import { createTtsApp } from "./server.js";

describe("TTS HTTP integration", () => {
  let server: Server;
  let poolId: string;
  const port = 18_091;

  before(async () => {
    const store = new MemoryTokenStore();
    const pool = await store.ensurePool("integration-tenant", 500);
    poolId = pool.poolId;
    const handler = createTtsApp(store);
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((r) => server.listen(port, r));
  });

  after(() => {
    server.close();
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
});
