# Production Release Checklist

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` pass with zero errors.
- [ ] `DB_DIALECT=postgres` configured against managed PostgreSQL with TLS and RLS verified under non-superuser role.
- [ ] `ENABLE_DEMO_MODE=false` in production; all synthetic demo accounts removed or disabled.
- [ ] `SESSION_SECRET`, `FILE_TOKEN_SECRET`, and provider API keys stored in managed Secrets Manager (rotated <= 90 days).
- [ ] Private object storage encryption, region residency, and backup restore drill verified (`RUNBOOKS/backup-restore.md`).
- [ ] Production ClamAV/ICAP malware scanner and SSO/OIDC + MFA configured.
- [ ] Saudi legal/privacy counsel reviewed `PRIVACY.md`, DPA, subprocessor schedule, and transfer assessment.
- [ ] Customer finance/tax owner signed off `rule_versions` tax profile and margin floor policy.
- [ ] Threat model, SAST/DAST, SBOM (`SBOM.md`), and penetration test critical/high findings resolved or formally accepted by named owner.
