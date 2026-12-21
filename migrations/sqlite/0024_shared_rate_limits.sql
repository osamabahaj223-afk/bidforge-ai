-- 0024: Shared rate limits (sqlite). Counts live in the database, one row per bucket and fixed time
-- window, so a restart does not clear them and several processes share one limit. The bucket key is a
-- keyed hash, never an email or address in clear.
CREATE TABLE IF NOT EXISTS rate_limit_hits (
  bucket_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_key, window_start)
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_hits_window ON rate_limit_hits(window_start);
