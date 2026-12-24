# Security

This describes the controls that exist in the code today, where each lives, and what is not built.
It is not a certification or compliance statement.

## 1. Reporting a vulnerability

Email `[OWNER TO PROVIDE: security contact email]` with steps to reproduce. Please do not disclose
publicly before a fix is available.

## 2. Implemented controls

Each of these has code and automated tests (`tests/security/`, `tests/integration/`, `tests/e2e/`).

### Authentication and sessions
- Passwords hashed with scrypt and a per-user random salt; constant-time comparison (`src/server/security/crypto.ts`).
- Login failures return one generic message. An unknown email spends the same hashing work, so timing
  does not reveal which addresses exist.
- **Lockout:** 5 consecutive wrong passwords lock the account for 15 minutes. Failures and lockouts are audited.
- **Rate limits:** login is limited per target account and per client address; expensive routes (upload,
  draft, export, admin) are limited per user. Limits are held **in memory per instance** and are not
  shared across replicas.
- Client address is taken from `X-Forwarded-For` only for the number of proxies set in
  `TRUSTED_PROXY_HOPS` (default 0 = header ignored).
- Session is an HMAC-SHA256 signed, `HttpOnly`, `SameSite=Lax` cookie, 8-hour lifetime, `Secure` whenever
  `APP_BASE_URL` is HTTPS.
- **Server-side revocation:** the token carries the user's `session_version`. Logout, deactivation, role
  change and password reset increment it, which invalidates every outstanding token for that user.
- User status, role and tenant are re-read from the database on every request.

### Authorization and tenant isolation
- Seven roles with explicit permissions; checked on the server in every route (`src/server/auth/session.ts`).
- Every query filters by the session's tenant, and child records are checked against their parent bid.
- **PostgreSQL Row-Level Security** on every tenant-owned table, with `WITH CHECK`
  (`migrations/postgres/0005_security_hardening.sql`). The application connects as `bidforge_app`
  (no DDL, not a table owner, cannot bypass RLS) and every statement runs with the tenant context set.
  Details: [ARCHITECTURE.md](ARCHITECTURE.md) §3.
- Downloads require the session **and** a short-lived HMAC token bound to tenant and resource.

### Approvals, export and commercial integrity
- Approvals are bound to a content hash; the export gate recomputes the hash from live data.
- Separation of duties: one person cannot approve two stages of the same document version. No role can
  override this, and the export gate counts one signature per person.
- `[NEEDS CONFIRMATION]` markers, unreviewed mandatory requirements and empty sections block final export.
- Cost rates are taken from the approved rate card on the server. Manually entered costs and below-floor
  margins need a signed executive exception.
- All monetary arithmetic uses `decimal.js` on the server.

### Input handling
- Zod validation on every request body.
- All SQL is parameterised.
- **Uploads:** the multipart body is read with a hard byte cap before parsing (HTTP 413 over the limit);
  extension allowlist; magic-byte checks; executables, EICAR test signature, PDF JavaScript/Launch actions
  and Office macros rejected; archives inspected entry by entry with streamed inflation, so a ZIP bomb is
  stopped at the size limit instead of being expanded.
- **Logos:** PNG/JPEG validated by header and dimensions (inflate bounded); SVG checked against decoded
  character references for script, event handlers, external and `data:` references; served with
  `Content-Security-Policy: default-src 'none'; sandbox` and `nosniff`.
- Files are stored under random names outside the web root (tender uploads with owner-only file permissions).
- Preview HTML is built from an escaped document model.
- Outbound calls: external model endpoints must be HTTPS on a fixed host allowlist; redirects are not
  followed (`src/server/security/ssrf.ts`, `src/server/services/llm.ts`).

### Browser protections
- Origin / `Sec-Fetch-Site` check on every mutating request (CSRF).
- Page CSP with a per-request script nonce and `strict-dynamic`; no `unsafe-inline` or `unsafe-eval` for
  scripts in production (`src/middleware.ts`). Inline styles are allowed. API responses carry
  `default-src 'none'`.
- `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Strict-Transport-Security`
  (`next.config.ts`).

### Audit
- Every security-relevant action writes an `audit_events` row chained by SHA-256 over a canonical
  (key-sorted) form, serialised per tenant so concurrent writes cannot fork the chain.
- The application role cannot update or delete audit rows.
- `GET /api/audit` and `npm run audit:verify` re-verify the chain.

### Configuration and secrets
- In production the app refuses to start with missing, short (<32 chars), placeholder or identical
  secrets, with a non-PostgreSQL database, or with a non-HTTPS `APP_BASE_URL` (localhost excepted).
- Demo mode is opt-in (`ENABLE_DEMO_MODE=true`). With it off, demo tenants cannot sign in.
- `/api/health` returns only a status.
- Container runs as a non-root user; the database is not published by the provided compose files.

## 3. Not implemented

State these to customers plainly:

| Gap | Note |
|---|---|
| SSO (OIDC/SAML) and MFA | Not built. `users.mfa_enabled` exists but is unused. |
| Self-service password reset, password policy/expiry | Admin resets a password and passes on a one-time temporary password. |
| Shared rate-limit store | In-memory only; a multi-instance deployment needs a gateway or shared store. |
| Antivirus engine | ClamAV (clamd) scans every upload when `MALWARE_SCANNER=clamd`, the default in `deploy/docker-compose.yml`; infected or unscannable files are refused. Without it, heuristic checks only. |
| Encryption at rest by the application | Files and database rely on the storage layer (encrypted volumes / managed database). |
| Object-storage adapter | Files live on a mounted volume. |
| Central log shipping, alerting, SIEM export | Structured logs go to stdout only. |
| DNS-pinning for outbound calls | Mitigated by the fixed host allowlist. |
| Independent penetration test, SAST/DAST in CI | CI runs lint, tests, dependency audit and image build only. |

## 4. Before production

- Terminate TLS in front of the app and set `APP_BASE_URL` to the HTTPS origin; set `TRUSTED_PROXY_HOPS`.
- Use the two database roles; give the app only `bidforge_app`. Require TLS to the database.
- Generate both secrets (`openssl rand -base64 48`), keep them in a secret store, rotate per
  [RUNBOOKS/key-rotation.md](RUNBOOKS/key-rotation.md).
- Keep `ENABLE_DEMO_MODE` unset.
- Put storage and database on encrypted, backed-up media; test a restore ([RUNBOOKS/backup-restore.md](RUNBOOKS/backup-restore.md)).
- Commission an independent security assessment. Compliance scope is **Requires Authorized Review**.
