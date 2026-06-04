# Implementation status

**Updated:** 2026-06-04 · **Store:** lidb (primary) via `lidb_embed` or compat engine

## Done

- lidb schema: `token_pool`, `token_ledger`, `token_reservation`, `usage_metering`, `telemetry_events`
- `LidbTokenStore` — ledger balance, idempotent debits, reservations (hold/release/consume)
- REST: authorize (+ reserve), release, usage, balance
- Metadata redaction (`ghp_`, `github_pat_`, `sk-`)
- User story tests WP-020 / WP-030 under `src/stories/`
- Postgres path removed

## Next

- Vault-backed provider keys
- OTLP exporter
- RLS tenant policies via lidb/lis session (WP-020 full)
- Wire sec-agent as first consumer (P1)
