# COMPLIANCE_CONTROL_MATRIX.md — Engineering Control Status Matrix

> **Important Disclaimer:** This matrix tracks engineering control status and remaining assessment work. It is **not** a claim of SDAIA PDPL compliance, NCA ECC/CCC compliance, or ISO/IEC 27001 certification. Formal compliance depends on customer infrastructure, legal contracts, operational processes, and independent third-party audits.

| Control Domain | Reference Framework | Repository Artifact | Current Code Status | Remaining Work Before Production |
|---|---|---|---|---|
| Authentication & Session Security | ISO 27001 A.5.17 / A.8.5 | `src/server/auth/session.ts`, `api/auth/login/route.ts` | Scrypt hashing, signed HTTP-only cookies, login rate limits & account lockout implemented; Demo mode OFF by default | Implement/integrate enterprise OIDC/SAML SSO & MFA (not in MVP) |
| Tenant Isolation & Least Privilege | ISO 27001 A.5.15 / A.8.3; NCA ECC | `migrations/postgres/0005_hardening_rls_and_roles.sql`, `postgres.ts` | Tenant SQL filters + `FORCE ROW LEVEL SECURITY` + `bidforge_runtime` role written; SQLite isolated tests pass | Execute live PostgreSQL integration suite as `bidforge_runtime` in CI/staging |
| Approval Separation of Duties | Governance / Commercial Control | `api/bids/[id]/approvals/route.ts`, `versioning.ts`, `exporter.ts` | Enforced server-side with live hash verification & margin/citation/confirmation blockers | Customer policy sign-off (`approval_policies`, `rate_versions`) |
| Audit Logging & Chain Integrity | ISO 27001 A.8.15; NCA ECC | `src/server/services/audit.ts`, `crypto.ts` | Canonical JSON SHA-256 hash chain implemented | Configure immutable WORM/SIEM shipping in production infrastructure |
| Upload, Logo & CSP Defense | ISO 27001 A.8.7 | `file-guard.ts`, `logo-guard.ts`, `next.config.ts` | Extension/magic/ZIP-stream caps, strict SVG sanitizer, and CSP headers implemented | Connect live ClamAV/ICAP daemon & network egress firewall |
| Privacy & DSR Tracking | SDAIA PDPL | `PRIVACY.md`, `/api/admin/dsr` | Register & legal-hold status tracking (`incidents_dsr`) only; **no automated purge or export execution** | Build automated DSR export/deletion jobs; complete Saudi counsel DPA/DPIA review |
| Requirements & Quality Verification | ISO/IEC/IEEE 29148; ISO 25010 | `extracted_requirements`, `tests/` | Dual-document requirement matrix, citations, and Vitest security/integration/E2E tests implemented | Run Docker build, staging DAST, VAPT, and independent audit |
