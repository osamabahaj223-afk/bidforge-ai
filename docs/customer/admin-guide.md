# BidForge AI — Administrator Guide

1. **Company Profiles & Branding:** Create one or more legal-entity profiles under Admin & Audit (`Company Profiles & Document Branding`). Upload a PNG, JPEG, or sanitized SVG logo, configure brand color and header/footer text, verify hidden-by-default registration/tax identifiers (`Show CR ID` / `Show Tax ID` off unless required), preview, and click **Enable Profile**.
2. **Tenant Onboarding & Roles:** Assign least-privilege roles (`bid_owner`, `contributor`, `technical_reviewer`, `commercial_reviewer`, `executive_approver`, `auditor`, `admin`).
2. **Rate Cards & Tax Profiles:** Review and approve SAR rate cards (`/api/admin/rate-cards`) and tax/procurement rulesets before enabling live tenders. Default tax/margin settings are placeholders requiring finance/legal sign-off.
3. **AI Provider Policy:** Keep `allow_external_inference` disabled unless customer policy permits external model processing and a subprocessor agreement is in place. Use the **Kill Switch** in Admin & Audit to halt all AI runs immediately if needed.
4. **Retention & Legal Hold:** Configure `source_days`, `derived_days`, and `export_days`. Activate **Legal Hold** during audits or disputes to block DSR deletion.
5. **Audit Integrity:** Periodically check the **Hash Chain Verified** badge in Admin & Audit (`/admin`).
