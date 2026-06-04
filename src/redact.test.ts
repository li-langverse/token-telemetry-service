import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { redactMetadata } from "./redact.js";

describe("redactMetadata", () => {
  it("strips github and openai tokens from strings", () => {
    const out = redactMetadata({
      note: "token ghp_abc123xyz and github_pat_abcdef",
      key: "sk-secretvalue",
    });
    assert.equal(out.note, "token [REDACTED] and [REDACTED]");
    assert.equal(out.key, "[REDACTED]");
  });

  it("recurses into nested objects", () => {
    const out = redactMetadata({
      outer: { inner: "ghp_leaked" },
      num: 42,
    });
    assert.deepEqual(out, { outer: { inner: "[REDACTED]" }, num: 42 });
  });
});
