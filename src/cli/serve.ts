import pg from "pg";
import { MemoryTokenStore } from "../memory-store.js";
import { PgTokenStore } from "../pg-store.js";
import { startTtsServer } from "../server.js";

const dbUrl = process.env.DATABASE_URL;
const store = dbUrl
  ? new PgTokenStore(new pg.Pool({ connectionString: dbUrl }))
  : new MemoryTokenStore();

if (!dbUrl) {
  console.warn(
    "[tts] DATABASE_URL unset — using in-memory store (dev/test only)"
  );
}

const port = Number(process.env.TTS_PORT ?? 8090);
await startTtsServer({ store, port });
console.log(`[tts] listening on :${port}`);
