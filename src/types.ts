export type ProductId =
  | "sec-agent"
  | "search-gateway"
  | "vault-api"
  | "li-mail";

export interface AuthorizeInput {
  poolId: string;
  productId: ProductId | string;
  operation: string;
  estimatedTokens: number;
  idempotencyKey?: string;
}

export interface AuthorizeResult {
  authorized: boolean;
  requestId: string;
  ceilingTokens: number;
  balanceAfterReserve: number;
  reason?: string;
}

export interface RecordUsageInput {
  poolId: string;
  productId: ProductId | string;
  operation: string;
  tokens?: number;
  units?: number;
  idempotencyKey: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
  latencyMs?: number;
}

export interface RecordUsageResult {
  debited: boolean;
  costTokens: number;
  balance: number;
  duplicate: boolean;
  usageId: string;
}

export interface PoolBalance {
  poolId: string;
  tenantId: string;
  balanceTokens: number;
}

export interface UsageRow {
  id: string;
  poolId: string;
  productId: string;
  operation: string;
  costTokens: number;
  idempotencyKey: string;
}
