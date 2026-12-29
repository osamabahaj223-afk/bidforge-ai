-- 0030: Who a bid is for (sqlite). See the postgres file for the meaning of each column.
ALTER TABLE bids ADD COLUMN buyer_sector TEXT NOT NULL DEFAULT 'government'
  CHECK (buyer_sector IN ('government', 'private', 'oil_gas'));
ALTER TABLE bids ADD COLUMN oil_gas_buyer TEXT
  CHECK (oil_gas_buyer IS NULL OR oil_gas_buyer IN ('saudi_aramco', 'adnoc', 'qatarenergy', 'oman_operator', 'other'));

UPDATE bids
SET buyer_sector = 'oil_gas', oil_gas_buyer = 'saudi_aramco'
WHERE lower(customer_name) LIKE '%aramco%' OR customer_name LIKE '%أرامكو%' OR customer_name LIKE '%ارامكو%';

UPDATE bids
SET buyer_sector = 'private'
WHERE buyer_sector = 'government'
  AND EXISTS (
    SELECT 1 FROM bid_submission_profiles p
    WHERE p.bid_id = bids.id AND p.tenant_id = bids.tenant_id AND p.sector = 'private'
  );
