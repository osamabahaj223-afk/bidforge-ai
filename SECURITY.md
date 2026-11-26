# SECURITY.md — Security Baseline & Vulnerability Process

## 1. Implemented Security Controls
- **Authentication & Sessions:** Password hashing via `crypto.scrypt` with per-user 16-byte random salt; HMAC-SHA256 signed HTTP-only `SameSite=Lax` cookies (`Secure` in production). Enterprise deployments require OIDC/SAML SSO + MFA.
- **Tenant-Scoped Authorization (RBAC):** Every API route resolves `tenantId` and `role` from the verified session and enforces granular permissions (`src/server/auth/session.ts`). Database queries include `tenant_id` predicates and PostgreSQL Row-Level Security (`migrations/postgres/0001_init.sql`).
- **Upload & Parser Hardening:** `src/server/security/file-guard.ts` enforces allowlisted extensions (`.pdf`, `.docx`, `.xlsx`, `.txt`), byte/page limits, magic-byte sniffing, EICAR/executable/PDF-JS/macro (`vbaProject.bin`) rejection, and ZIP-bomb decompression ratio/size caps.
- **SSRF & Egress Control:** `src/server/security/ssrf.ts` rejects non-HTTPS URLs, private/loopback/metadata IPs (`169.254.169.254`, `10.0.0.0/8`, `127.0.0.1`), and unallowlisted domains.
- **CSRF, XSS & Security Headers:** `next.config.ts` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy`. Mutating API routes validate Origin headers (`verifyCsrfOrigin`).
- **Tamper-Evident Audit Trail:** `src/server/services/audit.ts` chains `audit_events` with SHA-256 hashes (`prev_hash` -> `event_hash`) and provides `/api/audit` verification.
- **Secret Hygiene:** No secrets in source code, git fixtures, or logs (`src/server/logger.ts` redacts sensitive keys and truncates long strings).

## 2. Vulnerability Disclosure
- Report security issues to `[SECURITY_CONTACT_PLACEHOLDER — e.g., security@bidforge.example]` with reproduction details. Do not disclose vulnerabilities publicly prior to remediation.

## 3. Pre-Production Security Checklist
- Enable PostgreSQL with TLS and verify RLS policies with non-superuser DB role.
- Integrate production ClamAV/ICAP malware scanner adapter and cloud Secrets Manager.
- Run SAST, DAST, dependency/SBOM scan, and independent penetration test prior to customer onboarding.
