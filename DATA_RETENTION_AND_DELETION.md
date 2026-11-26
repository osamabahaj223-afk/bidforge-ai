# DATA_RETENTION_AND_DELETION.md

## 1. Retention Scopes (Configurable Per Tenant)
Configured in `retention_policies`:
- **Source Files (`source_days`):** Original uploaded RFP/RFQ/BOQ objects in private storage and `extracted_pages_json`.
- **Derived Data (`derived_days`):** `extracted_requirements`, `draft_versions`, `retrieval_events`, `ai_runs`, and vector embeddings (when enabled in PostgreSQL/pgvector).
- **Export Artifacts (`export_days`):** Versioned PDF/DOCX artifacts in private storage.
- **Encrypted Backups:** Rolling expiry schedule (sample 30 days) documented per hosting provider; deletion from live DB propagates via backup aging unless legal hold applies.
- **Audit Events:** Retained per contractual/regulatory obligation with minimized PII (stores actor IDs and resource IDs, not full document bodies).

## 2. Deletion & Legal Hold Workflow
1. DSR deletion requests (`incidents_dsr.record_type = 'dsr_delete'`) first check `retention_policies.legal_hold`.
2. If `legal_hold = true`, the request transitions to `blocked_legal_hold` and logs an audit event.
3. When permitted, deletion removes:
   - Private storage objects (`source_files.storage_key`, `export_artifacts.storage_key`)
   - Cascading DB rows (`source_files`, `extracted_requirements`, `draft_versions`, `retrieval_events`, `estimates`, vector index rows)
   - Verification hash/record logged to `audit_events`.
