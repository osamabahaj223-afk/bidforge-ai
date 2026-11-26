# SECURITY.md — Security Baseline & Pre-Production Gaps

## 1. Implemented Application Security Controls
- **Safe Defaults & Demo Guard:** `ENABLE_DEMO_MODE` defaults to `false` across all environments and throws/refuses activation when `NODE_ENV=production`. `seedDemoDataIfEmpty` cannot seed demo credentials in production or when demo mode is off.
- **Authentication & Account Protections:** `crypto.scrypt` per-user salted password hashing; HMAC-SHA256 signed HTTP-only `SameSite=Lax` cookies (`Secure` on HTTPS); per-IP + per-account login throttling, temporary lockout after repeated failures, and failed/locked audit events.
- **Tenant-Scoped Authorization & Separation of Duties:** API routes and SSR pages resolve `tenantId` and `role` from verified sessions, wrap execution in `runWithTenantContext`, enforce granular RBAC permissions (`src/server/auth/session.ts`), and block a single reviewer from signing multiple stages or approving their own bid/draft/estimate (`src/app/api/bids/[id]/approvals/route.ts`).
- **Database Isolation Design:** Canonical PostgreSQL schema (`migrations/postgres/0001_init.sql`–`0005_hardening_rls_and_roles.sql`) defines fail-closed `FORCE ROW LEVEL SECURITY` (`USING` + `WITH CHECK`) across all tenant-owned tables and a non-superuser `bidforge_runtime` role.
- **Upload, Logo & CSP Hardening:**
  - `src/server/security/file-guard.ts`: Enforces extension allowlist, magic bytes, PE/ELF/PDF-JS/macro (`vbaProject.bin`) blocking, nested archive rejection, and pre-decompression ZIP header + streaming byte/ratio bounds.
  - `src/server/security/logo-guard.ts`: Validates PNG/JPEG dimensions/zlib streams and rejects SVG `<script>`, `<!DOCTYPE>`, `<style>`, `@import`, SMIL animations, `<use>`, `<image>`, `on*=` handlers, `data:`, and external URLs; served with `X-Content-Type-Options: nosniff` and sandboxed CSP.
  - `next.config.ts`: Enforces `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` (`object-src 'none'`, `frame-src 'none'`, no `unsafe-eval` in production).
- **Knowledge Integrity & Trusted Costing:** Editing approved knowledge asset content revokes approval until re-reviewed; estimator margin floors strictly override client-supplied costs with approved server `rate_versions` costs.
- **Tamper-Evident Audit Chain:** `src/server/services/audit.ts` canonicalizes metadata JSON deterministically (`canonicalJsonStringify`) and normalizes timestamps so SHA-256 hash-chain verification works identically across SQLite TEXT and PostgreSQL JSONB/TIMESTAMPTZ.

## 2. Not Yet Implemented / Pre-Production Requirements
- **Enterprise SSO (OIDC/SAML) & MFA:** Not implemented in MVP codebase; deployments requiring SSO/MFA must integrate an IdP proxy or add OIDC before onboarding enterprise customers.
- **Live PostgreSQL & Docker Verification:** Automated tests currently run on `node:sqlite` (local test runner lacks Docker/PostgreSQL daemon); RLS policies under `bidforge_runtime` and container Arabic PDF rendering must be executed and verified in the target staging environment.
- **Antivirus Daemon & Secrets Manager:** MVP uses `builtin_heuristic` upload inspection (`clamav_icap` is an unimplemented adapter flag) and reads env vars; production requires live ClamAV/ICAP, managed KMS/Secrets Manager, TLS ingress, WORM/SIEM audit export, and independent VAPT.

## 3. Vulnerability Disclosure
- Report security issues to `[SECURITY_CONTACT_PLACEHOLDER — assign monitored inbox prior to launch]` and do not disclose publicly prior to remediation.
