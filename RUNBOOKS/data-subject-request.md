# Runbook: Data Subject Request (DSR) Handling

1. **Intake & Verification:** Verify requester identity and confirm customer Data Controller authorization before executing any export or deletion.
2. **Log Request:** Record request in Admin Console -> Privacy DSR Register (`/api/admin/dsr`) with `dsr_export` or `dsr_delete`.
3. **Legal Hold Check:** If `retention_policies.legal_hold` is enabled, deletion automatically transitions to `blocked_legal_hold` and must not proceed until Legal clears the hold.
4. **Execution:**
   - `dsr_export`: Export tenant-scoped personal/account records in machine-readable JSON, excluding other users' confidential data.
   - `dsr_delete`: Purge non-audit personal references and uploaded objects per `DATA_RETENTION_AND_DELETION.md`, preserving anonymized audit chain integrity.
5. **Closure:** Mark record `completed` with timestamp and notify requester within statutory PDPL timeframe `[COUNSEL CONFIRMATION REQUIRED]`.
