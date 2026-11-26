# Production Release Checklist

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` pass with zero errors.
- [ ] Docker image builds (`docker build -f deploy/Dockerfile .`), persists `/app/storage`, runs as non-root `nextjs`, and passes Arabic RTL PDF rendering check (cover + body + headers).
- [ ] Managed PostgreSQL `16+` provisioned with migrations `0001`–`0005` applied and cross-tenant RLS denial verified using unprivileged `bidforge_runtime` login role + JSONB audit chain verification passed.
- [ ] `ENABLE_DEMO_MODE=false` verified in production environment; zero demo accounts exist in production database.
- [ ] `SESSION_SECRET`, `FILE_TOKEN_SECRET`, and optional `AI_API_KEY` stored in managed Secrets Manager (rotated `<= 90` days).
- [ ] Enterprise OIDC/SAML SSO + MFA and live ClamAV/ICAP malware scanner integrated (not present in MVP build).
- [ ] Private object storage encryption, region residency, automated backup/restore drill (`RUNBOOKS/backup-restore.md`), and DSR/retention automation plan verified.
- [ ] Saudi legal/privacy counsel reviewed `PRIVACY.md`, DPA, subprocessor schedule, and transfer impact assessment.
- [ ] Customer finance/tax owner signed off `rule_versions` tax profile and approved `rate_versions`.
- [ ] Independent VAPT, SAST/DAST, and SBOM (`SBOM.md`) critical/high findings resolved or formally accepted.
