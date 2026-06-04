import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LidbClient } from "./lidb-client.js";
import { LidbTokenStore } from "./lidb-store.js";
import type { TokenStore } from "./store.js";

export function createTestLidbStore(): { store: LidbTokenStore; dataDir: string } {
  const dataDir = mkdtempSync(join(tmpdir(), "tts-lidb-test-"));
  const client = new LidbClient({ dataDir, forceCompat: true });
  return { store: new LidbTokenStore(client), dataDir };
}

export function cleanupTestLidb(dataDir: string): void {
  rmSync(dataDir, { recursive: true, force: true });
}

export function createLidbStoreForTests(): TokenStore {
  return createTestLidbStore().store;
}
