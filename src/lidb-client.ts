import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { LidbCompatEngine, type LidbExecResult } from "./lidb-compat-engine.js";

export type { LidbExecResult };

export interface LidbClientOptions {
  dataDir: string;
  embedPath?: string;
  /** Force in-process compat engine (tests). */
  forceCompat?: boolean;
}

function findEmbedBinary(explicit?: string): string | null {
  /* v8 ignore start — discovery paths; embed exercised in Linux CI */
  if (explicit && existsSync(explicit)) return explicit;
  const env = process.env.LIDB_EMBED;
  if (env && existsSync(env)) return env;

  const candidates = [
    resolve(process.cwd(), "../lidb/build/smoke/lidb_embed"),
    resolve(process.cwd(), "../lidb/build/smoke/lidb_embed.exe"),
    resolve(process.cwd(), "../lidb/build/win-smoke/Debug/lidb_embed.exe"),
    resolve(process.cwd(), "../lidb/build/win-smoke/Release/lidb_embed.exe"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
  /* v8 ignore stop */
}

export class LidbClient {
  private compat: LidbCompatEngine | null = null;
  private embed: string | null;
  private ready = false;

  constructor(private opts: LidbClientOptions) {
    this.embed = opts.forceCompat ? null : findEmbedBinary(opts.embedPath);
  }

  usesEmbed(): boolean {
    return this.embed !== null;
  }

  backend(): "lidb_embed" | "lidb_compat" {
    return this.embed ? "lidb_embed" : "lidb_compat";
  }

  openAndMigrate(): boolean {
    if (this.embed) {
      /* v8 ignore start — requires native lidb_embed binary (Linux CI) */
      const open = spawnSync(this.embed, ["open", this.opts.dataDir], {
        encoding: "utf8",
      });
      if (open.status !== 0) return false;
      const mig = spawnSync(this.embed, ["migrate", this.opts.dataDir], {
        encoding: "utf8",
      });
      this.ready = mig.status === 0;
      return this.ready;
      /* v8 ignore stop */
    }

    this.compat = new LidbCompatEngine(this.opts.dataDir);
    this.ready = this.compat.open() && this.compat.migrate();
    return this.ready;
  }

  probe(): boolean {
    try {
      const rows = this.exec("SELECT 1 AS ok", []);
      return rows.length > 0 && rows[0].ok === "1";
    } catch {
      return false;
    }
  }

  exec(sql: string, params: (string | number | null)[] = []): LidbRow[] {
    const strParams = params.map((p) => (p === null ? "" : String(p)));
    if (this.embed) {
      /* v8 ignore start */
      const proc = spawnSync(
        this.embed,
        ["exec-json", this.opts.dataDir, sql.replace(/\$(\d+)/g, "?")],
        { input: JSON.stringify(strParams), encoding: "utf8" }
      );
      if (proc.status !== 0) {
        throw new Error(proc.stderr?.trim() || "lidb_embed exec-json failed");
      }
      const parsed = JSON.parse(proc.stdout || "{}") as LidbExecResult;
      return parsed.rows;
      /* v8 ignore stop */
    }
    if (!this.compat) throw new Error("lidb client not initialized");
    return this.compat.exec(sql, strParams).rows;
  }
}

type LidbRow = Record<string, string>;

export function defaultDataDir(): string {
  if (process.env.LIDB_DATA_DIR) return process.env.LIDB_DATA_DIR;
  return join(process.cwd(), ".lidb-data");
}
