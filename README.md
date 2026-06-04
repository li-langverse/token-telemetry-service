# token-telemetry-service (TTS)

Unified **per-tenant token pool** and telemetry ingest for li-db studio (WP-030). **Primary store: lidb** (not Postgres).

## Storage

| Table | Role |
|-------|------|
| `token_pool` | One pool per tenant |
| `token_ledger` | Append-only balance (sum of `delta_tokens`) |
| `token_reservation` | Authorize hold → release/consume |
| `usage_metering` | Idempotent debits per product call |
| `telemetry_events` | Audit trail (reservation, debit) |

Schema: [`migrations/001_initial.sql`](migrations/001_initial.sql) mirrored in [`../lidb/migrations/005_token_telemetry.sql`](../lidb/migrations/005_token_telemetry.sql).

## Connection

```bash
export LIDB_DATA_DIR=/var/lib/tts   # persistent lidb data directory
export LIDB_EMBED=/path/to/lidb_embed  # optional; auto-discovered from ../lidb/build
npm start
```

When `lidb_embed` is unavailable (e.g. Windows dev), the service uses an in-process **lidb compat engine** that matches `lidb_embed exec-json` SELECT/INSERT semantics. Set `LIDB_FORCE_COMPAT=1` to force compat mode.

`TTS_MEMORY=1` enables in-memory fallback for local smoke only — **not** for production.

## API

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/v1/pools/{pool_id}/authorize` | Check/reserve estimated tokens (`reserve: true`) |
| `POST` | `/v1/pools/{pool_id}/reservations/{id}/release` | Release held reservation |
| `POST` | `/v1/usage` | Debit pool + write metering/telemetry |
| `GET` | `/v1/pools/{pool_id}/balance` | Current ledger balance |
| `GET` | `/healthz` | Liveness |

OpenAPI: [`openapi/tts-v1.yaml`](openapi/tts-v1.yaml)

## Tests

```bash
npm test                 # unit + integration + e2e + user stories
npm run test:coverage    # 100% line gate on src/ (stories excluded)
```

User story tests live under `src/stories/` (WP-020, WP-030).

## Coverage exclusions

| Path | Reason |
|------|--------|
| `src/cli/serve.ts` | Process entrypoint; exercised via integration/e2e |
| `src/stories/**` | User-story test specs, not production code |

Postgres / `DATABASE_URL` support was **removed** — lidb is the platform data plane for TTS.
