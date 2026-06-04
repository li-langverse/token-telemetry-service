import { randomUUID } from "node:crypto";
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

interface PoolState {
  tenantId: string;
  balance: number;
}

export class MemoryTokenStore implements TokenStore {
  private pools = new Map<string, PoolState>();
  private tenantToPool = new Map<string, string>();
  private usage = new Map<string, UsageRow>();

  async ensurePool(
    tenantId: string,
    initialBalance = 10_000
  ): Promise<PoolBalance> {
    let poolId = this.tenantToPool.get(tenantId);
    if (!poolId) {
      poolId = randomUUID();
      this.tenantToPool.set(tenantId, poolId);
      this.pools.set(poolId, { tenantId, balance: initialBalance });
    }
    const p = this.pools.get(poolId)!;
    return { poolId, tenantId: p.tenantId, balanceTokens: p.balance };
  }

  async getBalance(poolId: string): Promise<PoolBalance | null> {
    const p = this.pools.get(poolId);
    if (!p) return null;
    return { poolId, tenantId: p.tenantId, balanceTokens: p.balance };
  }

  async findUsageByIdempotency(
    poolId: string,
    idempotencyKey: string
  ): Promise<UsageRow | null> {
    return this.usage.get(`${poolId}:${idempotencyKey}`) ?? null;
  }

  async authorize(input: AuthorizeInput): Promise<AuthorizeResult> {
    const p = this.pools.get(input.poolId);
    const requestId = randomUUID();
    if (!p) {
      return {
        authorized: false,
        requestId,
        ceilingTokens: 0,
        balanceAfterReserve: 0,
        reason: "pool_not_found",
      };
    }
    const ceiling = input.estimatedTokens;
    if (p.balance < ceiling) {
      return {
        authorized: false,
        requestId,
        ceilingTokens: ceiling,
        balanceAfterReserve: p.balance,
        reason: "insufficient_balance",
      };
    }
    return {
      authorized: true,
      requestId,
      ceilingTokens: ceiling,
      balanceAfterReserve: p.balance,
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

    const p = this.pools.get(input.poolId);
    if (!p) {
      throw new Error("pool_not_found");
    }

    const costTokens = computeCostTokens(
      input.productId,
      input.operation,
      input.units ?? 1,
      input.tokens ?? undefined
    );

    if (p.balance < costTokens) {
      throw new Error("insufficient_balance");
    }

    p.balance -= costTokens;
    const usageId = randomUUID();
    const row: UsageRow = {
      id: usageId,
      poolId: input.poolId,
      productId: input.productId,
      operation: input.operation,
      costTokens,
      idempotencyKey: input.idempotencyKey,
    };
    this.usage.set(`${input.poolId}:${input.idempotencyKey}`, row);

    return {
      debited: true,
      costTokens,
      balance: p.balance,
      duplicate: false,
      usageId,
    };
  }
}
