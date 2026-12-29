-- 0030: Who a bid is for (postgres).
-- buyer_sector is government, private or oil_gas; oil_gas_buyer names the oil and gas buyer (Saudi Aramco,
-- ADNOC, QatarEnergy, an operator in Oman, or another one) and is set only for oil and gas bids. The
-- buyer type picks the sections a bid starts with, the buyer checklist and what the agents check.
-- Existing bids keep what they did before: a customer named Aramco is Saudi Aramco, a bid whose
-- submission profile says private is private, everyone else stays government.
ALTER TABLE bids ADD COLUMN IF NOT EXISTS buyer_sector TEXT NOT NULL DEFAULT 'government'
  CHECK (buyer_sector IN ('government', 'private', 'oil_gas'));
ALTER TABLE bids ADD COLUMN IF NOT EXISTS oil_gas_buyer TEXT
  CHECK (oil_gas_buyer IS NULL OR oil_gas_buyer IN ('saudi_aramco', 'adnoc', 'qatarenergy', 'oman_operator', 'other'));

UPDATE bids
SET buyer_sector = 'oil_gas', oil_gas_buyer = 'saudi_aramco'
WHERE customer_name ILIKE '%aramco%' OR customer_name LIKE '%أرامكو%' OR customer_name LIKE '%ارامكو%';

UPDATE bids
SET buyer_sector = 'private'
WHERE buyer_sector = 'government'
  AND EXISTS (
    SELECT 1 FROM bid_submission_profiles p
    WHERE p.bid_id = bids.id AND p.tenant_id = bids.tenant_id AND p.sector = 'private'
  );
