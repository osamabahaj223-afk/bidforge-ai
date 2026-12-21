-- 0024: Shared rate limits (postgres). Login, MFA and API rate limits were kept in the memory of one
-- web process, so a restart cleared them and two processes each allowed the full limit. Counts now live
-- here, one row per bucket and fixed time window. The bucket key is a keyed hash, never an email or
-- address in clear. Not tenant data (sign-in happens before a tenant is known), so no RLS.
CREATE TABLE IF NOT EXISTS rate_limit_hits (
  bucket_key TEXT NOT NULL,
  window_start BIGINT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_key, window_start)
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_hits_window ON rate_limit_hits(window_start);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limit_hits TO bidforge_app;
  END IF;
END $$;
