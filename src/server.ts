import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { redactMetadata } from "./redact.js";
import type { TokenStore } from "./store.js";
import type { AuthorizeInput, RecordUsageInput } from "./types.js";

export interface TtsServerOptions {
  store: TokenStore;
  port?: number;
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as T) : ({} as T);
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown
): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export function createTtsApp(store: TokenStore) {
  return async function handle(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";

    try {
      const poolMatch = url.pathname.match(
        /^\/v1\/pools\/([^/]+)\/authorize$/
      );
      if (method === "POST" && poolMatch) {
        const body = await readJson<{
          product_id: string;
          operation: string;
          estimated_tokens: number;
          reserve?: boolean;
          idempotency_key?: string;
        }>(req);
        const input: AuthorizeInput = {
          poolId: poolMatch[1],
          productId: body.product_id,
          operation: body.operation,
          estimatedTokens: body.estimated_tokens ?? 0,
          reserve: body.reserve,
          idempotencyKey: body.idempotency_key,
        };
        const result = await store.authorize(input);
        send(res, result.authorized ? 200 : 402, {
          authorized: result.authorized,
          request_id: result.requestId,
          reservation_id: result.reservationId,
          ceiling_tokens: result.ceilingTokens,
          balance_after_reserve: result.balanceAfterReserve,
          reason: result.reason,
        });
        return;
      }

      const releaseMatch = url.pathname.match(
        /^\/v1\/pools\/([^/]+)\/reservations\/([^/]+)\/release$/
      );
      if (method === "POST" && releaseMatch) {
        const body = await readJson<{ request_id?: string; product_id?: string }>(
          req
        );
        const result = await store.releaseReservation({
          poolId: releaseMatch[1],
          reservationId: releaseMatch[2],
          requestId: body.request_id,
          productId: body.product_id,
        });
        send(res, result.released ? 200 : 404, result);
        return;
      }

      const balanceMatch = url.pathname.match(/^\/v1\/pools\/([^/]+)\/balance$/);
      if (method === "GET" && balanceMatch) {
        const bal = await store.getBalance(balanceMatch[1]);
        if (!bal) {
          send(res, 404, { error: "pool_not_found" });
          return;
        }
        send(res, 200, {
          pool_id: bal.poolId,
          tenant_id: bal.tenantId,
          balance_tokens: bal.balanceTokens,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/usage") {
        const body = await readJson<{
          pool_id: string;
          product_id: string;
          operation: string;
          tokens?: number;
          units?: number;
          idempotency_key: string;
          request_id?: string;
          reservation_id?: string;
          metadata?: Record<string, unknown>;
          latency_ms?: number;
        }>(req);
        if (!body.idempotency_key) {
          send(res, 400, { error: "idempotency_key_required" });
          return;
        }
        const input: RecordUsageInput = {
          poolId: body.pool_id,
          productId: body.product_id,
          operation: body.operation,
          tokens: body.tokens,
          units: body.units,
          idempotencyKey: body.idempotency_key,
          requestId: body.request_id,
          reservationId: body.reservation_id,
          metadata: body.metadata
            ? redactMetadata(body.metadata)
            : undefined,
          latencyMs: body.latency_ms,
        };
        try {
          const result = await store.recordUsage(input);
          send(res, 200, {
            debited: result.debited,
            cost_tokens: result.costTokens,
            balance_tokens: result.balance,
            duplicate: result.duplicate,
            usage_id: result.usageId,
          });
        } catch (e) {
          const msg = e instanceof Error ? e.message : "error";
          if (msg === "insufficient_balance") {
            send(res, 402, { error: msg });
            return;
          }
          if (msg === "pool_not_found" || msg === "reservation_not_found") {
            send(res, 404, { error: msg });
            return;
          }
          throw e;
        }
        return;
      }

      if (method === "GET" && url.pathname === "/healthz") {
        send(res, 200, { ok: true });
        return;
      }

      send(res, 404, { error: "not_found" });
    } catch (e) {
      send(res, 500, {
        error: e instanceof Error ? e.message : "internal_error",
      });
    }
  };
}

export function startTtsServer(opts: TtsServerOptions): Promise<Server> {
  const handler = createTtsApp(opts.store);
  const server = createServer((req, res) => {
    void handler(req, res);
  });
  const port = opts.port ?? Number(process.env.TTS_PORT ?? 8090);
  return new Promise<Server>((resolve) => {
    server.listen(port, () => resolve(server));
  });
}
