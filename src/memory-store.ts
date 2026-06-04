import { randomUUID } from "node:crypto";
import { computeCostTokens } from "./cost.js";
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

interface PoolState {
  tenantId: string;
  balance: number;
}

interface ReservationState {
  poolId: string;
  reservedTokens: number;
  status: "active" | "released" | "consumed";
}

export class MemoryTokenStore implements TokenStore {
  private pools = new Map<string, PoolState>();
  private tenantToPool = new Map<string, string>();
  private usage = new Map<string, UsageRow>();
  private reservations = new Map<string, ReservationState>();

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

  private activeReserved(poolId: string): number {
    let total = 0;
    for (const [id, r] of this.reservations) {
      if (r.poolId === poolId && r.status === "active") {
        total += r.reservedTokens;
      }
      void id;
    }
    return total;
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
    const available = p.balance - this.activeReserved(input.poolId);
    if (available < ceiling) {
      return {
        authorized: false,
        requestId,
        ceilingTokens: ceiling,
        balanceAfterReserve: p.balance,
        reason: "insufficient_balance",
      };
    }

    let reservationId: string | undefined;
    if (input.reserve) {
      reservationId = randomUUID();
      this.reservations.set(reservationId, {
        poolId: input.poolId,
        reservedTokens: ceiling,
        status: "active",
      });
    }

    return {
      authorized: true,
      requestId,
      reservationId,
      ceilingTokens: ceiling,
      balanceAfterReserve: p.balance,
    };
  }

  async releaseReservation(
    input: ReleaseReservationInput
  ): Promise<ReleaseReservationResult> {
    const r = this.reservations.get(input.reservationId);
    if (!r) return { released: false, reason: "reservation_not_found" };
    if (r.poolId !== input.poolId) return { released: false, reason: "pool_mismatch" };
    if (r.status !== "active") return { released: false, reason: "reservation_not_active" };
    r.status = "released";
    return { released: true, releasedTokens: r.reservedTokens };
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

    if (input.reservationId) {
      const r = this.reservations.get(input.reservationId);
      if (!r || r.status !== "active") throw new Error("reservation_not_found");
      r.status = "consumed";
    }

    const costTokens = computeCostTokens(
      input.productId,
      input.operation,
      input.units ?? 1,
      input.tokens ?? undefined
    );

    const available = p.balance - this.activeReserved(input.poolId);
    if (available < costTokens) {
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
