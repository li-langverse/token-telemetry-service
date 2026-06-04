-- WP-020 / TTS MVP — unified token pool + telemetry (sec-agent aligned)

CREATE TABLE IF NOT EXISTS token_pool (
  pool_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     TEXT NOT NULL UNIQUE,
  label         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pool_balance (
  pool_id       UUID PRIMARY KEY REFERENCES token_pool(pool_id) ON DELETE CASCADE,
  balance_tokens BIGINT NOT NULL DEFAULT 0 CHECK (balance_tokens >= 0),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS usage_metering (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id         UUID NOT NULL REFERENCES token_pool(pool_id),
  product_id      TEXT NOT NULL,
  operation       TEXT NOT NULL,
  units           NUMERIC NOT NULL DEFAULT 1,
  cost_tokens     BIGINT NOT NULL,
  idempotency_key TEXT,
  request_id      TEXT,
  metadata        JSONB NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pool_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_usage_metering_pool_created
  ON usage_metering (pool_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_metering_product
  ON usage_metering (product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS telemetry_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id         UUID NOT NULL REFERENCES token_pool(pool_id),
  product_id      TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  request_id      TEXT,
  tokens_in       BIGINT NOT NULL DEFAULT 0,
  tokens_out      BIGINT NOT NULL DEFAULT 0,
  latency_ms      INTEGER,
  metadata        JSONB NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_events_pool_created
  ON telemetry_events (pool_id, created_at DESC);
