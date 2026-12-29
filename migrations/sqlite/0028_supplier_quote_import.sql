-- 0028: Supplier quotations read from an uploaded file (sqlite).
-- supplier_quote_files keeps each uploaded quotation (stored like a source file, outside the tender's own
-- files so it is never mined for tender requirements). supplier_quotes gains what an imported line needs:
-- its wording and unit, the cost per unit in the bid currency before VAT (the server's cost basis for the
-- estimate line it prices), the exchange rate and VAT treatment used, and the margin the team chose.
CREATE TABLE IF NOT EXISTS supplier_quote_files (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  scan_status TEXT NOT NULL DEFAULT 'clean',
  read_method TEXT NOT NULL DEFAULT 'none',
  lines_found INTEGER NOT NULL DEFAULT 0,
  uploader_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_supplier_quote_files_bid ON supplier_quote_files(tenant_id, bid_id);

ALTER TABLE supplier_quotes ADD COLUMN quote_file_id TEXT REFERENCES supplier_quote_files(id) ON DELETE SET NULL;
ALTER TABLE supplier_quotes ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE supplier_quotes ADD COLUMN unit TEXT NOT NULL DEFAULT '';
ALTER TABLE supplier_quotes ADD COLUMN exchange_rate TEXT NOT NULL DEFAULT '1';
ALTER TABLE supplier_quotes ADD COLUMN prices_include_vat INTEGER NOT NULL DEFAULT 0;
ALTER TABLE supplier_quotes ADD COLUMN unit_cost_bid TEXT;
ALTER TABLE supplier_quotes ADD COLUMN margin_mode TEXT;
ALTER TABLE supplier_quotes ADD COLUMN margin_value TEXT;
ALTER TABLE supplier_quotes ADD COLUMN unit_sell_bid TEXT;
