import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LidbClient, defaultDataDir } from "../lidb-client.js";
import { LidbTokenStore } from "../lidb-store.js";
import { MemoryTokenStore } from "../memory-store.js";
import { startTtsServer } from "../server.js";
import type { TokenStore } from "../store.js";

export function createStoreFromEnv(): TokenStore {
  const forceMemory = process.env.TTS_MEMORY === "1";
  if (forceMemory) {
    return new MemoryTokenStore();
  }

  const dataDir =
    process.env.LIDB_DATA_DIR ??
    (process.env.NODE_ENV === "test"
      ? mkdtempSync(join(tmpdir(), "tts-lidb-"))
      : defaultDataDir());

  const client = new LidbClient({
    dataDir,
    forceCompat:
      process.env.LIDB_FORCE_COMPAT === "1" || process.env.NODE_ENV === "test",
  });

  try {
    return new LidbTokenStore(client);
  } catch (e) {
    console.warn(
      `[tts] lidb unavailable (${e instanceof Error ? e.message : e}) — falling back to memory`
    );
    return new MemoryTokenStore();
  }
}

const store = createStoreFromEnv();
const port = Number(process.env.TTS_PORT ?? 8090);
await startTtsServer({ store, port });
console.log(`[tts] listening on :${port} (lidb primary store)`);
