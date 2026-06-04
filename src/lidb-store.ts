import { randomUUID } from "node:crypto";
import { computeCostTokens } from "./cost.js";
import { LidbClient } from "./lidb-client.js";
import type { TokenStore } from "./store.js";
import type {
  AuthorizeInput,
  AuthorizeResult,
  PoolBalance,
  RecordUsageInput,
  RecordUsageResult,
  ReleaseReservationInput,
  ReleaseReservationResult,
  UsageRow,
} from "./types.js";

export class LidbTokenStore implements TokenStore {
  private client: LidbClient;
  private mutex = Promise.resolve();

  constructor(client: LidbClient) {
    this.client = client;
    if (!client.openAndMigrate()) {
      throw new Error("lidb_open_failed");
    }
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.mutex.then(fn, fn);
    this.mutex = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private balanceFromLedger(poolId: string): number {
    const rows = this.client.exec(
      "SELECT delta_tokens FROM token_ledger WHERE pool_id = ?",
      [poolId]
    );
    return rows.reduce((acc, r) => acc + Number(r.delta_tokens ?? 0), 0);
  }

  private reservationStatus(reservationId: string): string | null {
    const rows = this.client.exec(
      "SELECT status FROM token_reservation WHERE reservation_id = ?",
      [reservationId]
    );
    if (!rows.length) return null;
    return rows[rows.length - 1].status ?? null;
  }

  private activeReserved(poolId: string): number {
    const rows = this.client.exec(
      "SELECT reservation_id, reserved_tokens, status FROM token_reservation WHERE pool_id = ?",
      [poolId]
    );
    const latest = new Map<string, { tokens: number; status: string }>();
    for (const r of rows) {
      latest.set(r.reservation_id, {
        tokens: Number(r.reserved_tokens ?? 0),
        status: r.status ?? "active",
      });
    }
    let total = 0;
    for (const entry of latest.values()) {
      if (entry.status === "active") total += entry.tokens;
    }
    return total;
  }

  private availableBalance(poolId: string): number {
    return this.balanceFromLedger(poolId) - this.activeReserved(poolId);
  }

  async ensurePool(
    tenantId: string,
    initialBalance = 10_000
  ): Promise<PoolBalance> {
    return this.withLock(async () => {
      const existing = this.client.exec(
        "SELECT pool_id FROM token_pool WHERE tenant_id = ?",
        [tenantId]
      );
      if (existing[0]) {
        const poolId = existing[0].pool_id;
        const bal = await this.getBalance(poolId);
        return bal!;
      }

      const poolId = randomUUID();
      this.client.exec(
        "INSERT INTO token_pool (pool_id, tenant_id) VALUES (?, ?)",
        [poolId, tenantId]
      );
      this.client.exec(
        "INSERT INTO token_ledger (id, pool_id, delta_tokens, reason) VALUES (?, ?, ?, ?)",
        [randomUUID(), poolId, initialBalance, "initial_grant"]
      );
      return { poolId, tenantId, balanceTokens: initialBalance };
    });
  }

  async getBalance(poolId: string): Promise<PoolBalance | null> {
    const pool = this.client.exec(
      "SELECT pool_id, tenant_id FROM token_pool WHERE pool_id = ?",
      [poolId]
    );
    if (!pool[0]) return null;
    return {
      poolId: pool[0].pool_id,
      tenantId: pool[0].tenant_id,
      balanceTokens: this.balanceFromLedger(poolId),
    };
  }

  async findUsageByIdempotency(
    poolId: string,
    idempotencyKey: string
  ): Promise<UsageRow | null> {
    const rows = this.client.exec(
      `SELECT id, pool_id, product_id, operation, cost_tokens, idempotency_key
       FROM usage_metering WHERE idempotency_key = ?`,
      [idempotencyKey]
    );
    const row = rows.find((r) => r.pool_id === poolId);
    if (!row) return null;
    return {
      id: row.id,
      poolId: row.pool_id,
      productId: row.product_id,
      operation: row.operation,
      costTokens: Number(row.cost_tokens),
      idempotencyKey: row.idempotency_key,
    };
  }

  async authorize(input: AuthorizeInput): Promise<AuthorizeResult> {
    return this.withLock(async () => {
      const requestId = randomUUID();
      const bal = await this.getBalance(input.poolId);
      if (!bal) {
        return {
          authorized: false,
          requestId,
          ceilingTokens: 0,
          balanceAfterReserve: 0,
          reason: "pool_not_found",
        };
      }

      const ceiling = input.estimatedTokens;
      const available = this.availableBalance(input.poolId);
      if (available < ceiling) {
        return {
          authorized: false,
          requestId,
          ceilingTokens: ceiling,
          balanceAfterReserve: bal.balanceTokens,
          reason: "insufficient_balance",
        };
      }

      let reservationId: string | undefined;
      if (input.reserve) {
        reservationId = randomUUID();
        this.client.exec(
          `INSERT INTO token_reservation
           (reservation_id, pool_id, request_id, reserved_tokens, status, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            reservationId,
            input.poolId,
            requestId,
            ceiling,
            "active",
            input.idempotencyKey ?? requestId,
          ]
        );
        this.client.exec(
          `INSERT INTO telemetry_events
           (id, pool_id, product_id, event_type, request_id, tokens_out, metadata)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            input.poolId,
            input.productId,
            "reservation_hold",
            requestId,
            ceiling,
            JSON.stringify({ operation: input.operation }),
          ]
        );
      }

      return {
        authorized: true,
        requestId,
        reservationId,
        ceilingTokens: ceiling,
        balanceAfterReserve: bal.balanceTokens,
      };
    });
  }

  async releaseReservation(
    input: ReleaseReservationInput
  ): Promise<ReleaseReservationResult> {
    return this.withLock(async () => {
      const rows = this.client.exec(
        "SELECT reservation_id, pool_id, reserved_tokens, status FROM token_reservation WHERE reservation_id = ?",
        [input.reservationId]
      );
      const row = rows[rows.length - 1];
      if (!row) {
        return { released: false, reason: "reservation_not_found" };
      }
      const status = this.reservationStatus(input.reservationId);
      if (status !== "active") {
        return { released: false, reason: "reservation_not_active" };
      }
      if (row.pool_id !== input.poolId) {
        return { released: false, reason: "pool_mismatch" };
      }

      this.client.exec(
        `INSERT INTO token_reservation
         (reservation_id, pool_id, request_id, reserved_tokens, status)
         VALUES (?, ?, ?, ?, ?)`,
        [
          input.reservationId,
          input.poolId,
          input.requestId ?? row.reservation_id,
          row.reserved_tokens,
          "released",
        ]
      );
      this.client.exec(
        `INSERT INTO telemetry_events
         (id, pool_id, product_id, event_type, request_id, metadata)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(),
          input.poolId,
          input.productId ?? "tts",
          "reservation_release",
          input.requestId ?? input.reservationId,
          JSON.stringify({ reservation_id: input.reservationId }),
        ]
      );
      return { released: true, releasedTokens: Number(row.reserved_tokens) };
    });
  }

  async recordUsage(input: RecordUsageInput): Promise<RecordUsageResult> {
    return this.withLock(async () => {
      const existing = await this.findUsageByIdempotency(
        input.poolId,
        input.idempotencyKey
      );
      if (existing) {
        const bal = await this.getBalance(input.poolId);
        return {
          debited: false,
          costTokens: existing.costTokens,
          balance: bal?.balanceTokens ?? 0,
          duplicate: true,
          usageId: existing.id,
        };
      }

      const costTokens = computeCostTokens(
        input.productId,
        input.operation,
        input.units ?? 1,
        input.tokens ?? undefined
      );

      const bal = await this.getBalance(input.poolId);
      if (!bal) throw new Error("pool_not_found");

      if (input.reservationId) {
        if (this.reservationStatus(input.reservationId) !== "active") {
          throw new Error("reservation_not_found");
        }
        const resRows = this.client.exec(
          "SELECT reserved_tokens FROM token_reservation WHERE reservation_id = ?",
          [input.reservationId]
        );
        const reserved = resRows[resRows.length - 1]?.reserved_tokens ?? "0";
        this.client.exec(
          `INSERT INTO token_reservation
           (reservation_id, pool_id, request_id, reserved_tokens, status)
           VALUES (?, ?, ?, ?, ?)`,
          [
            input.reservationId,
            input.poolId,
            input.requestId ?? input.reservationId,
            reserved,
            "consumed",
          ]
        );
      }

      const available = this.availableBalance(input.poolId);
      if (available < costTokens) throw new Error("insufficient_balance");

      const usageId = randomUUID();
      this.client.exec(
        `INSERT INTO token_ledger (id, pool_id, delta_tokens, reason, ref_id)
         VALUES (?, ?, ?, ?, ?)`,
        [usageId, input.poolId, -costTokens, "usage_debit", usageId]
      );
      this.client.exec(
        `INSERT INTO usage_metering
         (id, pool_id, product_id, operation, units, cost_tokens, idempotency_key, request_id, reservation_id, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          usageId,
          input.poolId,
          input.productId,
          input.operation,
          String(input.units ?? 1),
          costTokens,
          input.idempotencyKey,
          input.requestId ?? null,
          input.reservationId ?? null,
          JSON.stringify(input.metadata ?? {}),
        ]
      );
      this.client.exec(
        `INSERT INTO telemetry_events
         (id, pool_id, product_id, event_type, request_id, tokens_out, latency_ms, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(),
          input.poolId,
          input.productId,
          "usage_debit",
          input.requestId ?? usageId,
          costTokens,
          input.latencyMs ?? null,
          JSON.stringify({
            operation: input.operation,
            idempotency_key: input.idempotencyKey,
            ...input.metadata,
          }),
        ]
      );

      const newBalance = this.balanceFromLedger(input.poolId);
      return {
        debited: true,
        costTokens,
        balance: newBalance,
        duplicate: false,
        usageId,
      };
    });
  }
}
