# PRIVACY.md — Privacy & PDPL Readiness Inventory (Requires Counsel Review)

> **Legal Notice:** This document is an engineering data inventory and template. It is **not** legal advice and does not establish compliance with the Saudi Personal Data Protection Law (PDPL) or SDAIA regulations. Qualified Saudi legal counsel must review all controller/processor terms, retention schedules, transfer mechanisms, and DPIAs prior to production use.

## 1. Roles & Scope (Requires Customer Agreement)
- **Customer Role:** Data Controller for uploaded tender documents, CRM notes, knowledge assets, and user accounts `[CONFIRM IN CUSTOMER DPA]`.
- **Operator Role:** Data Processor acting under documented customer instructions `[CONFIRM IN CUSTOMER DPA]`.

## 2. Application Data Inventory

| Data Category | Examples | Purpose | Storage | Current Lifecycle Support |
|---|---|---|---|---|
| Account & Auth | Name, work email, role, scrypt hash | Authentication, RBAC, SoD | DB (`users`, `memberships`) | Active membership (no automated self-delete UI) |
| Tender Documents | Uploaded RFP/RFQ/BOQ files, parsed pages | Requirement extraction & citations | Private `STORAGE_ROOT` + DB (`source_files`) | Policy days tracked in `retention_policies`; manual purge post-MVP |
| Derived Proposal Data | Drafts, retrieval events, estimates, branding | Grounded drafting & SAR pricing | DB (`draft_versions`, `estimates`, `bid_branding_snapshots`) | Immutable version history; manual purge post-MVP |
| Export Artifacts | Final/draft PDF & DOCX files | Authorized export download | Private `STORAGE_ROOT` + DB (`export_artifacts`) | Policy days tracked in `retention_policies` |
| Audit Trail | Actor ID, timestamp, event type, chain hash | Accountability & tamper verification | DB (`audit_events`) | Append-only SHA-256 hash chain |

## 3. Subprocessors & Cross-Border Transfer (Unconfigured in MVP)
- **Cloud Hosting, Database & Backups:** `[TBD — Must confirm provider, exact KSA region, backup residency, and DPA]`
- **External AI Model Provider (Optional):** Disabled by default (`allow_external_inference=false`, `training_opt_out=true`). If enabled by customer admin, document provider identity, processing region, zero-training terms, and SDAIA transfer authorization before enabling.
- **OCR / Malware Scanners:** MVP defaults to local deterministic stubs/heuristics (`demo-ocr-fallback`, `builtin_heuristic`); external endpoints require vendor assessment.

## 4. Data Subject Rights (DSR) Current Scope
- `/api/admin/dsr` provides an intake register (`incidents_dsr`) with automatic `blocked_legal_hold` flagging when `retention_policies.legal_hold` is enabled.
- Automated DSR data package generation and automated cascading erasure are **not yet implemented** in MVP and remain operational runbook procedures (`RUNBOOKS/data-subject-request.md`) until automated jobs are added.
- A formal Data Protection Impact Assessment (DPIA) is required before processing live tenders containing personal data (e.g., team CVs).
