import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LidbCompatEngine } from "./lidb-compat-engine.js";
import { LidbClient, defaultDataDir } from "./lidb-client.js";

describe("LidbCompatEngine", () => {
  let dataDir: string;
  let engine: LidbCompatEngine;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "lidb-compat-"));
    engine = new LidbCompatEngine(dataDir);
    engine.open();
    engine.migrate();
  });

  afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

  it("SELECT 1 probe", () => {
    const r = engine.exec("SELECT 1 AS ok", []);
    assert.equal(r.rows[0].ok, "1");
  });

  it("INSERT + SELECT round trip", () => {
    engine.exec(
      "INSERT INTO token_pool (pool_id, tenant_id) VALUES (?, ?)",
      ["p1", "t1"]
    );
    const rows = engine.exec(
      "SELECT pool_id FROM token_pool WHERE tenant_id = ?",
      ["t1"]
    );
    assert.equal(rows.rows[0].pool_id, "p1");
  });

  it("count and sum aggregations", () => {
    engine.exec("INSERT INTO token_ledger (id, pool_id, delta_tokens) VALUES (?, ?, ?)", [
      "l1",
      "p1",
      "10",
    ]);
    engine.exec("INSERT INTO token_ledger (id, pool_id, delta_tokens) VALUES (?, ?, ?)", [
      "l2",
      "p1",
      "5",
    ]);
    const count = engine.exec("SELECT COUNT(*) AS n FROM token_ledger WHERE pool_id = ?", [
      "p1",
    ]);
    assert.equal(count.rows[0].n, "2");
    const sum = engine.exec(
      "SELECT SUM(delta_tokens) AS total FROM token_ledger WHERE pool_id = ?",
      ["p1"]
    );
    assert.equal(sum.rows[0].total, "15");
  });
});

describe("LidbClient", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "lidb-client-"));
  });

  afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

  it("probe returns false when exec throws", () => {
    const client = new LidbClient({ dataDir, forceCompat: true });
    assert.equal(client.openAndMigrate(), true);
    const internal = client as unknown as {
      compat: { exec: () => { rows: Record<string, string>[] } };
    };
    internal.compat = {
      exec: () => {
        throw new Error("fail");
      },
    };
    assert.equal(client.probe(), false);
  });

  it("usesEmbed false in compat mode", () => {
    const client = new LidbClient({ dataDir, forceCompat: true });
    assert.equal(client.usesEmbed(), false);
    assert.equal(client.backend(), "lidb_compat");
    assert.equal(client.openAndMigrate(), true);
    assert.equal(client.probe(), true);
  });

  it("exec throws when not initialized", () => {
    const client = new LidbClient({ dataDir, forceCompat: true });
    assert.throws(() => client.exec("SELECT 1 AS ok", []), /not initialized/);
  });
});

describe("defaultDataDir", () => {
  it("returns cwd path when env unset", () => {
    const prev = process.env.LIDB_DATA_DIR;
    delete process.env.LIDB_DATA_DIR;
    assert.ok(defaultDataDir().includes(".lidb-data"));
    if (prev) process.env.LIDB_DATA_DIR = prev;
  });
});
