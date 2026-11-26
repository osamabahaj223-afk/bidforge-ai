# BidForge AI — Administrator Guide

1. **Company Profiles & Document Templates:** Create versioned company profiles under Admin & Audit, upload PNG/JPEG/sanitized SVG logos, verify `Show CR ID` / `Show Tax ID` stay hidden by default, preview cover/headers, and configure separate `Technical` and `Commercial` document templates (via form or approved `.docx` upload analyzer).
2. **Rate Cards & Tax Profiles:** Maintain approved SAR `rate_versions` (`/api/admin/rate-cards`); estimator line-item `unitCostRate` values are always enforced server-side from approved rate cards. Review and sign off `rule_versions` tax/procurement rulesets before live use.
3. **AI Provider Policy:** Keep `allow_external_inference` disabled (`demo_deterministic` default) unless explicitly approved under a customer DPA with `training_opt_out = true` and an allowlisted HTTPS endpoint. Toggle **Kill Switch** in Admin & Audit to halt all extraction/drafting runs immediately.
4. **Retention & DSR Tracking Register:** Configure target `source_days`, `derived_days`, and `export_days` metadata, activate **Legal Hold** during audits, and log DSR requests in `/api/admin/dsr` (manual operator fulfillment in MVP).
5. **Audit Integrity:** Inspect the canonical SHA-256 **Hash Chain Verified** status in Admin & Audit (`/admin`).
