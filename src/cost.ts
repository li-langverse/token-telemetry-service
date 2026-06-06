import type { ProductId } from "./types.js";

/** Base token cost per operation (extend via env or config later). */
const OPERATION_COST: Record<string, number> = {
  infer: 100,
  embed: 10,
  search: 5,
  vault_read: 2,
  vault_write: 5,
  mail_summarize: 50,
  mail_send: 20,
  receipt_parse: 120,
  chat_turn: 80,
  law_rag_query: 15,
  default: 1,
};

const PRODUCT_MULTIPLIER: Record<string, number> = {
  "sec-agent": 1,
  "search-gateway": 1,
  "vault-api": 0.5,
  "li-mail": 1,
  "li-books": 1,
};

export function computeCostTokens(
  productId: ProductId | string,
  operation: string,
  units = 1,
  explicitTokens?: number
): number {
  if (explicitTokens !== undefined && explicitTokens > 0) {
    return Math.ceil(explicitTokens);
  }
  const base = OPERATION_COST[operation] ?? OPERATION_COST.default;
  const mult = PRODUCT_MULTIPLIER[productId] ?? 1;
  return Math.max(1, Math.ceil(base * mult * units));
}
