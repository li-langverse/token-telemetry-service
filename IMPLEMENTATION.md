# Implementation status

**Started:** 2026-06-04 (WP-030 MVP bridge, TypeScript)

## Done

- SQL migrations: `token_pool`, `pool_balance`, `usage_metering`, `telemetry_events`
- REST: authorize, usage (idempotent), balance
- In-memory store for dev/tests; `PgTokenStore` when `DATABASE_URL` set
- Metadata redaction (`ghp_`, `github_pat_`, `sk-`)
- OpenAPI contract `openapi/tts-v1.yaml`
- Unit + integration + e2e smoke tests

## Next

- Vault-backed provider keys (no keys in repo)
- Reservation → actual debit (WP-030 full)
- RLS policies on Supabase (WP-020)
- OTLP exporter
- Wire sec-agent as first consumer (P1)
