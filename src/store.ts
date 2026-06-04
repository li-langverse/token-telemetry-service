import type {
  AuthorizeInput,
  AuthorizeResult,
  PoolBalance,
  RecordUsageInput,
  RecordUsageResult,
  UsageRow,
} from "./types.js";

export interface TokenStore {
  ensurePool(tenantId: string, initialBalance?: number): Promise<PoolBalance>;
  getBalance(poolId: string): Promise<PoolBalance | null>;
  authorize(input: AuthorizeInput): Promise<AuthorizeResult>;
  recordUsage(input: RecordUsageInput): Promise<RecordUsageResult>;
  findUsageByIdempotency(
    poolId: string,
    idempotencyKey: string
  ): Promise<UsageRow | null>;
}
