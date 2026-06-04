/**
 * In-process lidb native-catalog subset (SELECT + INSERT only).
 * Matches lidb_embed exec-json semantics when the binary is unavailable (e.g. Windows dev).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export type LidbRow = Record<string, string>;

export interface LidbExecResult {
  rows: LidbRow[];
  affected: number;
}

type TableMap = Map<string, LidbRow[]>;

function trim(s: string): string {
  return s.trim();
}

function flattenParams(sql: string): string {
  return sql.replace(/\$(\d+)/g, "?");
}

function splitTopLevelCommas(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuote = false;
  for (const c of s) {
    if (c === "'" && !inQuote) inQuote = true;
    else if (c === "'" && inQuote) inQuote = false;
    if (!inQuote && c === ",") {
      out.push(trim(cur));
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur) out.push(trim(cur));
  return out;
}

function selectAlias(q: string, lq: string, defaultAlias: string): string {
  const asPos = lq.indexOf(" as ");
  if (asPos === -1) return defaultAlias;
  let alias = trim(q.slice(asPos + 4));
  const fromPos = alias.toLowerCase().indexOf(" from ");
  if (fromPos !== -1) alias = trim(alias.slice(0, fromPos));
  const sp = alias.indexOf(" ");
  if (sp !== -1) alias = alias.slice(0, sp);
  return alias;
}

function unquoteLiteral(lit: string): string {
  const s = trim(lit);
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1);
  }
  return s;
}

function splitCsv(line: string): string[] {
  return line.split("|");
}

export class LidbCompatEngine {
  private tables: TableMap = new Map();
  private catalogPath: string;

  constructor(private dataDir: string) {
    this.catalogPath = join(dataDir, ".lidb", "catalog.heap");
  }

  open(): boolean {
    mkdirSync(join(this.dataDir, ".lidb"), { recursive: true });
    if (existsSync(this.catalogPath)) {
      this.replaySnapshot();
    }
    return true;
  }

  migrate(): boolean {
    if (!this.tables.has("schema_migrations")) {
      this.tables.set("schema_migrations", [
        { version: "005_token_telemetry", checksum: "tts-mvp" },
      ]);
      this.saveSnapshot();
    }
    return true;
  }

  exec(sql: string, params: string[] = []): LidbExecResult {
    const q = trim(flattenParams(sql).replace(/;+$/, ""));
    const lq = q.toLowerCase();
    if (lq.startsWith("select")) return this.execSelect(q, params);
    if (lq.startsWith("insert")) return this.execInsert(q, params);
    return { rows: [], affected: 0 };
  }

  private replaySnapshot(): void {
    const raw = readFileSync(this.catalogPath, "utf8");
    this.tables.clear();
    let current = "";
    for (const line of raw.split("\n")) {
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("@table:")) {
        current = line.slice(7);
        if (!this.tables.has(current)) this.tables.set(current, []);
        continue;
      }
      if (!current) continue;
      const row: LidbRow = {};
      for (const field of splitCsv(line)) {
        const eq = field.indexOf("=");
        if (eq === -1) continue;
        row[field.slice(0, eq)] = field.slice(eq + 1);
      }
      this.tables.get(current)!.push(row);
    }
  }

  private saveSnapshot(): void {
    let out = "";
    for (const [table, rows] of this.tables) {
      out += `@table:${table}\n`;
      for (const row of rows) {
        const parts = Object.entries(row).map(([k, v]) => `${k}=${v}`);
        out += `${parts.join("|")}\n`;
      }
    }
    writeFileSync(this.catalogPath, out, "utf8");
  }

  private execSelect(sql: string, params: string[]): LidbExecResult {
    const q = trim(sql.replace(/;+$/, ""));
    const lq = q.toLowerCase();

    if (lq.startsWith("select 1")) {
      const alias = lq.includes(" as ") ? trim(q.slice(q.toLowerCase().indexOf(" as ") + 4)) : "ok";
      return { rows: [{ [alias]: "1" }], affected: 0 };
    }

    const fromPos = lq.indexOf(" from ");
    if (fromPos === -1) return { rows: [], affected: 0 };

    let table = trim(q.slice(fromPos + 6));
    const sp = table.indexOf(" ");
    if (sp !== -1) table = table.slice(0, sp);

    const rows = this.tables.get(table) ?? [];
    let whereCol: string | undefined;
    let whereVal: string | undefined;

    const wherePos = lq.indexOf(" where ");
    if (wherePos !== -1) {
      let clause = trim(q.slice(wherePos + 7));
      const limitPos = clause.toLowerCase().indexOf(" limit ");
      if (limitPos !== -1) clause = trim(clause.slice(0, limitPos));
      const eq = clause.indexOf("=");
      if (eq !== -1) {
        whereCol = trim(clause.slice(0, eq));
        const rhs = trim(clause.slice(eq + 1));
        if (rhs === "?") {
          whereVal = params[0];
        } else {
          whereVal = unquoteLiteral(rhs);
        }
        const dot = whereCol.lastIndexOf(".");
        if (dot !== -1) whereCol = whereCol.slice(dot + 1);
      }
    }

    if (lq.includes("count(*)") || lq.includes("sum(")) {
      let filtered = rows;
      if (whereCol && whereVal !== undefined) {
        filtered = rows.filter((r) => r[whereCol!] === whereVal);
      }
      if (lq.includes("sum(")) {
        const sumCol = lq.includes("delta_tokens") ? "delta_tokens" : Object.keys(filtered[0] ?? {})[0];
        const total = filtered.reduce((acc, r) => acc + Number(r[sumCol] ?? 0), 0);
        const alias = selectAlias(q, lq, "sum");
        return { rows: [{ [alias]: String(total) }], affected: 0 };
      }
      const alias = selectAlias(q, lq, "count(*)");
      return { rows: [{ [alias]: String(filtered.length) }], affected: 0 };
    }

    const selPart = trim(q.slice(7, fromPos));
    const selectCols: string[] = [];
    if (selPart !== "*") {
      for (const part of splitTopLevelCommas(selPart)) {
        let pcol = trim(part);
        const asPos = pcol.toLowerCase().indexOf(" as ");
        if (asPos !== -1) pcol = trim(pcol.slice(asPos + 4));
        const dot = pcol.lastIndexOf(".");
        if (dot !== -1) pcol = pcol.slice(dot + 1);
        selectCols.push(pcol.toLowerCase());
      }
    }

    const out: LidbRow[] = [];
    for (const row of rows) {
      if (whereCol && whereVal !== undefined && row[whereCol] !== whereVal) continue;
      if (selPart === "*") {
        out.push({ ...row });
        continue;
      }
      const picked: LidbRow = {};
      for (const [k, v] of Object.entries(row)) {
        if (selectCols.includes(k.toLowerCase())) picked[k] = v;
      }
      if (Object.keys(picked).length) out.push(picked);
    }
    return { rows: out, affected: 0 };
  }

  private execInsert(sql: string, params: string[]): LidbExecResult {
    const q = trim(sql.replace(/;+$/, ""));
    const lq = q.toLowerCase();
    const intoPos = lq.indexOf("insert into ");
    if (intoPos === -1) return { rows: [], affected: 0 };

    const rest = q.slice(intoPos + 12);
    const colOpen = rest.indexOf("(");
    if (colOpen === -1) return { rows: [], affected: 0 };

    const table = trim(rest.slice(0, colOpen));
    let colClose = colOpen + 1;
    let depth = 1;
    while (colClose < rest.length && depth > 0) {
      if (rest[colClose] === "(") depth++;
      else if (rest[colClose] === ")") depth--;
      colClose++;
    }

    const colsPart = trim(rest.slice(colOpen + 1, colClose - 1));
    const restLq = rest.toLowerCase();
    const valsKw = restLq.indexOf(" values ", colClose);
    if (valsKw === -1) return { rows: [], affected: 0 };

    const valOpen = rest.indexOf("(", valsKw);
    if (valOpen === -1) return { rows: [], affected: 0 };

    let valClose = valOpen + 1;
    depth = 1;
    while (valClose < rest.length && depth > 0) {
      if (rest[valClose] === "(") depth++;
      else if (rest[valClose] === ")") depth--;
      valClose++;
    }

    const valsPart = trim(rest.slice(valOpen + 1, valClose - 1));
    const colNames = splitTopLevelCommas(colsPart);
    const rawVals = splitTopLevelCommas(valsPart);
    let paramI = 0;
    const row: LidbRow = {};

    for (let i = 0; i < colNames.length; i++) {
      let val = "";
      if (i < rawVals.length) {
        const rv = trim(rawVals[i]);
        if (rv === "?") {
          val = params[paramI++] ?? "";
        } else {
          val = unquoteLiteral(rv);
        }
      }
      row[colNames[i]] = val;
    }

    if (!this.tables.has(table)) this.tables.set(table, []);
    this.tables.get(table)!.push(row);
    this.saveSnapshot();
    return { rows: [], affected: 1 };
  }
}
