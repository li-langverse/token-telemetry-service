import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { computeCostTokens } from "./cost.js";
import type { TokenStore } from "./store.js";
import type {
  AuthorizeInput,
  AuthorizeResult,
  PoolBalance,
  RecordUsageInput,
  RecordUsageResult,
  UsageRow,
} from "./types.js";

export class PgTokenStore implements TokenStore {
  constructor(private pool: Pool) {}

  async ensurePool(
    tenantId: string,
    initialBalance = 10_000
  ): Promise<PoolBalance> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query<{ pool_id: string }>(
        `SELECT pool_id FROM token_pool WHERE tenant_id = $1`,
        [tenantId]
      );
      if (existing.rows[0]) {
        const bal = await this.getBalance(existing.rows[0].pool_id);
        await client.query("COMMIT");
        return bal!;
      }
      const ins = await client.query<{ pool_id: string }>(
        `INSERT INTO token_pool (tenant_id) VALUES ($1) RETURNING pool_id`,
        [tenantId]
      );
      const poolId = ins.rows[0].pool_id;
      await client.query(
        `INSERT INTO pool_balance (pool_id, balance_tokens) VALUES ($1, $2)`,
        [poolId, initialBalance]
      );
      await client.query("COMMIT");
      return { poolId, tenantId, balanceTokens: initialBalance };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  async getBalance(poolId: string): Promise<PoolBalance | null> {
    const r = await this.pool.query<{
      pool_id: string;
      tenant_id: string;
      balance_tokens: string;
    }>(
      `SELECT tp.pool_id, tp.tenant_id, pb.balance_tokens
       FROM token_pool tp
       JOIN pool_balance pb ON pb.pool_id = tp.pool_id
       WHERE tp.pool_id = $1`,
      [poolId]
    );
    const row = r.rows[0];
    if (!row) return null;
    return {
      poolId: row.pool_id,
      tenantId: row.tenant_id,
      balanceTokens: Number(row.balance_tokens),
    };
  }

  async findUsageByIdempotency(
    poolId: string,
    idempotencyKey: string
  ): Promise<UsageRow | null> {
    const r = await this.pool.query<{
      id: string;
      pool_id: string;
      product_id: string;
      operation: string;
      cost_tokens: string;
      idempotency_key: string;
    }>(
      `SELECT id, pool_id, product_id, operation, cost_tokens, idempotency_key
       FROM usage_metering
       WHERE pool_id = $1 AND idempotency_key = $2`,
      [poolId, idempotencyKey]
    );
    const row = r.rows[0];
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
    const bal = await this.getBalance(input.poolId);
    const requestId = randomUUID();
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
    if (bal.balanceTokens < ceiling) {
      return {
        authorized: false,
        requestId,
        ceilingTokens: ceiling,
        balanceAfterReserve: bal.balanceTokens,
        reason: "insufficient_balance",
      };
    }
    return {
      authorized: true,
      requestId,
      ceilingTokens: ceiling,
      balanceAfterReserve: bal.balanceTokens,
    };
  }

  async recordUsage(input: RecordUsageInput): Promise<RecordUsageResult> {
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

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const balRow = await client.query<{ balance_tokens: string }>(
        `SELECT balance_tokens FROM pool_balance WHERE pool_id = $1 FOR UPDATE`,
        [input.poolId]
      );
      if (!balRow.rows[0]) throw new Error("pool_not_found");
      const balance = Number(balRow.rows[0].balance_tokens);
      if (balance < costTokens) {
        await client.query("ROLLBACK");
        throw new Error("insufficient_balance");
      }
      const newBalance = balance - costTokens;
      await client.query(
        `UPDATE pool_balance SET balance_tokens = $1, updated_at = now() WHERE pool_id = $2`,
        [newBalance, input.poolId]
      );
      const usageId = randomUUID();
      await client.query(
        `INSERT INTO usage_metering
         (id, pool_id, product_id, operation, units, cost_tokens, idempotency_key, request_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          usageId,
          input.poolId,
          input.productId,
          input.operation,
          input.units ?? 1,
          costTokens,
          input.idempotencyKey,
          input.requestId ?? null,
          JSON.stringify(input.metadata ?? {}),
        ]
      );
      await client.query(
        `INSERT INTO telemetry_events
         (pool_id, product_id, event_type, request_id, tokens_in, tokens_out, latency_ms, metadata)
         VALUES ($1, $2, 'usage_debit', $3, 0, $4, $5, $6)`,
        [
          input.poolId,
          input.productId,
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
      await client.query("COMMIT");
      return {
        debited: true,
        costTokens,
        balance: newBalance,
        duplicate: false,
        usageId,
      };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
}
