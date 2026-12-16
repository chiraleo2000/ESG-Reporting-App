-- System settings: persisted runtime configuration managed from Settings > Administration.
-- Idempotent migration (safe to run repeatedly on live PostgreSQL instances).
--
-- Each row stores one settings section (theme, database, llm, cache, security).
-- Secret fields (for example the LLM API key) are stored AES-256-GCM encrypted
-- inside the JSON value as "enc:v1:<iv>:<tag>:<ciphertext>" and are never returned
-- to clients in plaintext.

CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}',
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_settings_updated ON system_settings(updated_at DESC);

-- Per-user theme preferences live in users.metadata -> 'theme' (existing JSONB column),
-- so no further schema change is required.
