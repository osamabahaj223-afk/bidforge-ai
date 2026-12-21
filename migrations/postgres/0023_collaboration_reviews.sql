-- 0023: Agent review record (postgres). Each run of the Master Bid Controller's review stores the content
-- hash of the technical and commercial documents it looked at. The final export gate requires a review
-- whose hash matches the document's live content (owner's decision, 2026-12-21).
CREATE TABLE IF NOT EXISTS bid_collab_reviews (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  technical_hash TEXT NOT NULL,
  commercial_hash TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bid_collab_reviews_bid ON bid_collab_reviews(tenant_id, bid_id, created_at);

ALTER TABLE bid_collab_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_bid_collab_reviews ON bid_collab_reviews;
CREATE POLICY tenant_isolation_bid_collab_reviews ON bid_collab_reviews
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_collab_reviews TO bidforge_app;
  END IF;
END $$;
