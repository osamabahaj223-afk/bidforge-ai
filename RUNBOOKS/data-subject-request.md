# Runbook: Data Subject Request (DSR) Handling

> **MVP Scope Note:** `/api/admin/dsr` logs DSR requests and automatically applies `blocked_legal_hold` if `retention_policies.legal_hold` is enabled. Automated export bundle generation and automated cascading database/storage purge jobs are **not yet implemented** in MVP; operators must execute steps 4–5 manually after authorization.

1. **Intake & Verification:** Verify requester identity and confirm customer Data Controller authorization before executing any export or deletion.
2. **Log Request:** Record request in Admin Console -> Privacy DSR Register (`/api/admin/dsr`) with `dsr_export` or `dsr_delete`.
3. **Legal Hold Check:** If `retention_policies.legal_hold` is enabled, `dsr_delete` automatically saves with status `blocked_legal_hold` and must not proceed until Legal clears the hold.
4. **Manual Execution (MVP):**
   - `dsr_export`: Query tenant-scoped personal/account records carefully, excluding other users' confidential data, and deliver via approved secure channel.
   - `dsr_delete`: Manually purge non-audit personal references and private `STORAGE_ROOT` objects while preserving append-only SHA-256 `audit_events` integrity.
5. **Closure:** Update the tracking status once fulfilled and notify requester within statutory timeframe `[COUNSEL CONFIRMATION REQUIRED]`.
