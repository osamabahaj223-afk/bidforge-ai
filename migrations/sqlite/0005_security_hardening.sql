-- 0005: account lockout + server-side session revocation columns (SQLite demo/test mirror).
-- Row-Level Security and role grants are PostgreSQL-only; see migrations/postgres/0005.
ALTER TABLE users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until TEXT;
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_requirement_stable_code
  ON extracted_requirements(tenant_id, bid_id, stable_code);
