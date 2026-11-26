# Deployment & Secrets Manager Instructions

1. **Database:** Provision PostgreSQL 16+ in your contractually verified target cloud region. Apply `migrations/postgres/0001_init.sql` and run application traffic under a non-superuser role so Row-Level Security policies are enforced.
2. **Secrets Manager:** Store `DATABASE_URL`, `SESSION_SECRET`, `FILE_TOKEN_SECRET`, and optional `AI_API_KEY` in AWS Secrets Manager / GCP Secret Manager / Azure Key Vault (never in `.env` files baked into images).
3. **Private Storage:** Mount or configure an encrypted private object bucket outside webroot (`STORAGE_ROOT` or S3 adapter) with TLS and access logs enabled.
4. **Residency Verification:** Verify contractual region availability, backup location, support access controls, and subprocessor locations prior to claiming in-Kingdom processing.
