# PRIVACY.md — Privacy & PDPL Readiness Inventory (Requires Counsel Review)

> **Legal Notice:** This document is an engineering data inventory and placeholder template. It is **not** legal advice and does not establish compliance with the Saudi Personal Data Protection Law (PDPL) or SDAIA implementing/transfer regulations. Qualified Saudi legal counsel must review and complete all placeholders prior to production.

## 1. Roles & Scope (Placeholder)
- **Customer Role:** Typically **Data Controller** for tender documents, CRM notes, knowledge assets, and user rosters `[CONFIRM IN CUSTOMER DPA]`.
- **BidForge Operator Role:** Typically **Data Processor** acting on documented customer instructions `[CONFIRM IN CUSTOMER DPA]`.

## 2. Data Inventory

| Data Category | Examples | Purpose | Storage | Default Retention (Configurable) |
|---|---|---|---|---|
| Account & Auth | Name, work email, role, scrypt hash | Authentication & RBAC | DB (`users`, `memberships`) | Active membership + policy window |
| Tender Documents | Uploaded RFP/RFQ/BOQ files, extracted text | Requirement extraction & citations | Private Object Storage + DB | `retention_policies.source_days` (default 365d) |
| Derived Proposal Data | Draft sections, retrieval events, estimates | Grounded drafting & pricing | DB (`draft_versions`, `estimates`) | `retention_policies.derived_days` (default 365d) |
| Export Artifacts | Final/draft PDF & DOCX files | Approved customer download | Private Object Storage + DB | `retention_policies.export_days` (default 730d) |
| Audit Trail | Actor ID, timestamp, event type, chain hash | Accountability & security forensics | DB (`audit_events`) | Per legal/compliance retention schedule |

## 3. Subprocessors & Cross-Border Transfer Assessment (Placeholders)
- **Cloud Hosting & Database:** `[TBD — Provider, exact KSA region, backup residency, support access model]`
- **AI Inference Provider (Optional):** Disabled by default (`allow_external_inference=false`). If enabled by customer admin, document provider name, data processing region, zero-training contractual commitment, and transfer mechanism under SDAIA PDPL Transfer Regulations `[COUNSEL REVIEW REQUIRED]`.
- **OCR / Malware Scanning Providers:** `[TBD — Local vs external endpoint assessment]`

## 4. Data Subject Rights (DSR) & DPIA
- DSR requests (`dsr_export`, `dsr_delete`) are tracked in `incidents_dsr` and subject to `retention_policies.legal_hold`.
- A Data Protection Impact Assessment (DPIA) must be completed before onboarding production customer tenders containing personal data (e.g., staff CVs).
