-- 0021: Agent collaboration workspace (SQLite). See the PostgreSQL file for notes.

CREATE TABLE IF NOT EXISTS bid_collab_topics (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  trigger_code TEXT NOT NULL,
  title_key TEXT NOT NULL,
  title_args_json TEXT NOT NULL DEFAULT '[]',
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'major', 'minor')),
  status TEXT NOT NULL CHECK (status IN ('reviewing', 'discussion_required', 'awaiting_agent', 'user_input_required',
    'revision_required', 'validating', 'agreed', 'blocked', 'approved')),
  owner_agent TEXT NOT NULL CHECK (owner_agent IN ('controller', 'technical', 'commercial', 'compliance')),
  agents_json TEXT NOT NULL DEFAULT '[]',
  about_json TEXT NOT NULL DEFAULT '[]',
  evidence_json TEXT NOT NULL DEFAULT '[]',
  evidence_hash TEXT NOT NULL,
  exchanges INTEGER NOT NULL DEFAULT 0,
  max_exchanges INTEGER NOT NULL DEFAULT 3,
  resolution TEXT CHECK (resolution IS NULL OR resolution IN ('cleared', 'answered', 'position_accepted', 'overridden', 'accepted_deviation')),
  resolution_note TEXT NOT NULL DEFAULT '',
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (bid_id, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_bid_collab_topics_bid ON bid_collab_topics(tenant_id, bid_id, status);

CREATE TABLE IF NOT EXISTS bid_collab_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES bid_collab_topics(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('controller', 'technical', 'commercial', 'compliance', 'user')),
  author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  addressed_to TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('finding', 'question', 'challenge', 'answer', 'proposal', 'agreement',
    'disagreement', 'escalation', 'decision', 'instruction')),
  body_key TEXT,
  body_args_json TEXT NOT NULL DEFAULT '[]',
  body_text TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (topic_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_bid_collab_messages_topic ON bid_collab_messages(tenant_id, topic_id, seq);
