# Runbook: Backup & Restore

1. **Production Targets (Configurable Pending SLA Sign-Off):** Target RPO <= 4 hours, RTO <= 8 hours.
2. **Database Backups (PostgreSQL):**
   - Automated encrypted daily snapshots + WAL archiving in verified target region.
   - Verify backup encryption key (KMS/CMK) is separate from DB host.
3. **Object Storage Backups:**
   - Enable versioning + cross-zone encrypted replication within approved region for `STORAGE_ROOT` / S3-compatible bucket.
4. **Restore Procedure & Drill:**
   ```bash
   # Example PostgreSQL restore into isolated staging database:
   pg_restore --clean --if-exists --dbname="$STAGING_DATABASE_URL" backup_YYYYMMDD.dump
   npm run db:migrate
   ```
5. **Verification:** Run `verifyAuditChain` across restored tenants and validate random `source_files.sha256_hash` checksums against restored object storage before cutting over traffic.
