# token-telemetry-service (TTS)

Unified **per-tenant token pool** and telemetry ingest for li-db studio (WP-030).

## API

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/v1/pools/{pool_id}/authorize` | Check balance for estimated tokens |
| `POST` | `/v1/usage` | Debit pool + write `usage_metering` / `telemetry_events` |
| `GET` | `/v1/pools/{pool_id}/balance` | Current balance |
| `GET` | `/healthz` | Liveness |

OpenAPI: [`openapi/tts-v1.yaml`](openapi/tts-v1.yaml)

## Run

```bash
npm install && npm run build
# in-memory (dev)
npm start
# Postgres
DATABASE_URL=postgres://... npm start
```

Apply schema: `psql $DATABASE_URL -f migrations/001_initial.sql`

## Tests

```bash
npm test
```
