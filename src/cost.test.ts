import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeCostTokens } from "./cost.js";

describe("computeCostTokens", () => {
  it("uses explicit tokens when provided", () => {
    assert.equal(computeCostTokens("sec-agent", "infer", 1, 250), 250);
  });

  it("applies operation base cost", () => {
    assert.equal(computeCostTokens("search-gateway", "search", 2), 10);
  });

  it("applies product multiplier for vault-api", () => {
    assert.equal(computeCostTokens("vault-api", "vault_read", 1), 1);
  });

  it("defaults unknown operations to 1", () => {
    assert.equal(computeCostTokens("li-mail", "unknown_op", 1), 1);
  });
});
