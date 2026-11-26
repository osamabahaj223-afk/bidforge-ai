# DATA_RETENTION_AND_DELETION.md — Retention Configuration & Current Scope

> **Implementation Notice:** This document reflects **only** what is implemented in the current MVP codebase. Do not represent manual register entries as automated deletion or automated data-subject fulfillment.

## 1. Configurable Retention Metadata (`retention_policies`)
Tenant administrators can store policy targets in Admin & Audit (`/api/admin/settings`):
- `source_days` (integer days, default `365`): target retention window for uploaded source files.
- `derived_days` (integer days, default `365`): target retention window for derived requirements, draft versions, retrieval logs, and estimates.
- `export_days` (integer days, default `730`): target retention window for exported PDF/DOCX artifacts.
- `legal_hold` (boolean): operational hold flag recorded per tenant.

## 2. Privacy / DSR Register (`/api/admin/dsr`)
- `POST /api/admin/dsr` logs an `incident`, `dsr_export`, or `dsr_delete` entry into `incidents_dsr` and writes an audit event.
- If `retention_policies.legal_hold` is active when logging `dsr_delete`, the record status is automatically saved as `blocked_legal_hold`.

## 3. Not Implemented in MVP (Post-MVP Roadmap)
- **Automated Purge Scheduler:** No background cron/worker currently deletes expired `source_files`, `export_artifacts`, database rows, or storage blobs automatically when `source_days`/`derived_days`/`export_days` elapse.
- **Automated DSR Export/Deletion Execution:** Fulfilling a `dsr_export` or `dsr_delete` request requires manual operator action with Database/Object Storage tooling while preserving audit chain integrity; no automated deletion endpoint or vector index cleanup exists (no vector store/`pgvector` is used in MVP).
- **Backup Lifecycle:** Backup retention and cryptographic erasure depend on the customer's chosen hosting provider and must be verified per `RUNBOOKS/backup-restore.md`.
