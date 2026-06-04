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
  /** When true, hold estimated tokens until debit or release. */
  reserve?: boolean;
}

export interface AuthorizeResult {
  authorized: boolean;
  requestId: string;
  reservationId?: string;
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
  reservationId?: string;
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

export interface ReleaseReservationInput {
  poolId: string;
  reservationId: string;
  requestId?: string;
  productId?: string;
}

export interface ReleaseReservationResult {
  released: boolean;
  releasedTokens?: number;
  reason?: string;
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
