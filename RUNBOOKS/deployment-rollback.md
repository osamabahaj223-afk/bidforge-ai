# Runbook: Deployment & Rollback

1. **Pre-Deploy Gate:** All CI checks (`npm run typecheck`, `npm run lint`, `npm test`, `npm run build`), SBOM generation, and SAST/dependency checks must pass.
2. **Database Migration Safety:** Run backward-compatible migrations (`npm run db:migrate`) before rolling application containers. Never run destructive `DROP` migrations without a verified backup.
3. **Rollback Steps:**
   - Revert container tag / deployment artifact to previous signed release SHA.
   - If a migration introduced an issue, restore from pre-deploy snapshot (do not run ad-hoc manual SQL edits on production without peer review).
   - Verify `/api/health` returns `200 OK` and run smoke test on login and bid read.
