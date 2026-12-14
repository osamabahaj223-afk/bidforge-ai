reviewed: 2026-12-14
commit: 3d03c02
result: FAIL

# Security review: BidForge AI (v1.1)

Result FAIL: High items that need the owner's decision are still open (#1, #2, #5, #7 legal and residency, #59 if external inference is enabled). The pipeline allows only PASS or FAIL; the earlier value `CONDITIONAL_PASS_LOCAL_SQLITE` is not one of them.

Update 2026-12-14 (pipeline 4.2.0):
- Owner decisions applied in commit `3d03c02`: secret scan in CI (#42 now Pass), project CLAUDE.md, auto-push limited to feature branches.
- Rows re-checked: #42, #48, #74 (git and GitHub now exist; CI ran and passed on commit `1deadf4`, including PostgreSQL tests with Row-Level Security). The top 5 risks are refreshed because #17 and #18 now pass.
- Focused review of the key dates and bid results change (commit `{C}`): see the section at the end.
- All other rows carry over from the 2026-12-13 review and were not re-run.

Earlier notes (2026-12-13, after v1.1 Phase 2 hardening):
- TOTP MFA for privileged roles + 8 recovery codes + forced temporary password change (`0006`, `tests/security/mfa-and-password.test.ts`) are **IMPLEMENTED AND TESTED**.
- RBAC internal-cost isolation across `/api/bids/[id]/boq`, `/api/bids/[id]/scenarios`, `/api/bids/[id]/quotes`, and `/api/bids/[id]/boq/export-xlsx` is **IMPLEMENTED AND TESTED**.
- Two-Envelope price-leakage gate (`leakage-guard.ts` inspecting Technical content + metadata) is **IMPLEMENTED AND TESTED**.
- Remaining production blockers before live customer data: PostgreSQL 16 RLS runtime verification in CI (`TEST_DATABASE_URL`), Linux Docker Arabic PDF verification, ClamAV/ICAP malware scanner, encrypted S3/object storage, distributed Redis rate limiting, and legal/residency decisions (`docs/open-questions.md`).

## Classification

| Question | Answer |
|---|---|
| Type | Web app + API, with an optional LLM feature |
| Users | Authenticated B2B customers (bid teams), role-based |
| Data | Personal data of account holders; confidential tender documents; commercial pricing and margins; credentials |
| Hosting | Not decided. Local Docker stack only today |
| Regulatory scope | Not confirmed by the owner (see "Needs decision") |
| Client delivery | Intended, so sections 8 and 9 apply in full |

Evidence base: code read in full for `src/server`, `src/app/api`, migrations and deploy files; `npm run verify` executed in Docker after the last edit (typecheck, lint, 41 tests on SQLite, 42 on PostgreSQL with row-level security enforced, production build: all passed); `npm audit`; live requests against the local stack. No external scanner was run (not installed; see "Needs decision").

## Findings table

| # | Section | Item | Status | Severity | Evidence | Fix |
|---|---|---|---|---|---|---|
| 1 | 1 Legal | Terms & Conditions page | Needs decision | High (before real users) | No such page in `src/app` | Owner supplies text; never invented here |
| 2 | 1 Legal | Privacy Policy page, linked in app | Needs decision | High (before real users) | `PRIVACY.md` is an engineering note, not a user-facing policy | Owner supplies text |
| 3 | 1 Legal | Cookie / tracking consent | N/A | - | One essential session cookie only; no analytics or trackers | Revisit if analytics is added |
| 4 | 1 Legal | User rights: access, export, delete | Partial | Medium | `src/app/api/admin/dsr/route.ts`, `src/server/services/privacy.ts`; test "manages users … fulfils data-subject requests" | Admin-run only, account holders only. No self-service; personal data inside uploaded documents is not indexed per person |
| 5 | 1 Legal | Data residency matches stated scope | Needs decision | High (before real users) | No hosting chosen | Owner decides region, backups, processors |
| 6 | 1 Legal | Third-party processors listed | Needs decision | Medium | `docs/customer/dpa-subprocessor-schedule.md` holds placeholders | Owner fills in |
| 7 | 1 Legal | Regulatory frameworks confirmed | Needs decision | High (before real users) | SOW §3 lists them as open | See questions below |
| 8 | 1 Legal | Open-source licences compatible | Partial | Low | Runtime deps are MIT/Apache/ISC-style by inspection of `package.json`; bundled DejaVu fonts carry their licence file. No licence scanner run | Run a licence scan before distribution |
| 9 | 2 Access | Deny by default, server-side authorisation on every request | Pass | - | Every route calls `requireApiAuth` (`src/server/auth/session.ts`); only `/api/health` and `/api/auth/login` are public | - |
| 10 | 2 Access | Object-level checks (no IDOR) | Pass | - | All queries filter `tenant_id` and parent id; security tests for cross-tenant access | - |
| 11 | 2 Access | Role and tenant isolation tested | Pass | - | `tests/security/*.test.ts`; PostgreSQL test proves a query with no tenant filter still sees only its tenant and that cross-tenant writes are rejected | - |
| 12 | 2 Access | Database-level isolation | Pass | - | `migrations/postgres/0005_security_hardening.sql` (RLS on every tenant table, WITH CHECK); restricted `bidforge_app` role; `src/server/db/postgres.ts` tenant-scoped connections | Identity tables (`users`, `memberships`, `tenants`) are exempt by design and scoped in code |
| 13 | 2 Access | No sensitive actions via GET | Pass | - | Mutations are POST/PATCH/DELETE; reading the export gate no longer writes | - |
| 14 | 2 Access | Admin routes protected | Pass | - | `admin:manage` permission on `/api/admin/*`; user-management guards (last admin, own admin) tested | - |
| 15 | 2 Access | Private file storage | Pass | - | Files under `STORAGE_ROOT` outside the web root, random names, download needs session + short-lived signed token | - |
| 16 | 2 Auth | Password hashing | Pass (note) | Low | scrypt via `node:crypto` (`src/server/security/crypto.ts`). The checklist names Argon2id/bcrypt; scrypt is a standard memory-hard KDF, not custom crypto. Parameters are Node defaults | Consider explicit cost parameters |
| 17 | 2 Auth | MFA for admin and privileged roles | **Pass (SQLite tested)** | - | `0006_mfa_and_password_policy.sql`, `src/server/security/totp.ts`, `tests/security/mfa-and-password.test.ts` | Enrolled & enforced for non-demo privileged roles |
| 18 | 2 Auth | Users can change their own password | **Pass (SQLite tested)** | - | `/api/auth/change-password`, `must_change_password` enforcement in `session.ts` | Forced on first login for temporary passwords |
| 19 | 2 Auth | Brute-force protection | Pass | - | Lockout after 5 misses for 15 min; per-account and per-address limits; generic errors; timing equalised (`src/app/api/auth/login/route.ts`); tested | Lockout can be abused to lock a known account for 15 min (accepted, in threat model) |
| 20 | 2 Auth | Secure password reset | Fail | Medium | Admin-initiated reset only; no email flow | Needs an email service (owner decision) |
| 21 | 2 Auth | Session cookies and invalidation | Pass | - | HttpOnly, SameSite=Lax, Secure over HTTPS (startup refuses non-HTTPS base URL in production except localhost); logout and deactivation revoke server-side via `session_version`; tested | Token is not rotated during its 8-hour life |
| 22 | 2 Injection | Parameterised queries | Pass | - | All SQL uses placeholders; interpolated identifiers are fixed strings | - |
| 23 | 2 Injection | No shell from user input | Pass | - | No `child_process` in `src/` | - |
| 24 | 2 Injection | Input validated at boundaries | Pass | - | Zod schemas on every body; partial-update schemas keep only supplied keys | - |
| 25 | 2 Injection | Output encoding / XSS | Pass | - | React escaping; preview HTML is server-built and escaped; CSP with per-request nonce, no `unsafe-inline`/`unsafe-eval` for scripts (`src/middleware.ts`) | `style-src 'unsafe-inline'` remains (needed by the preview) |
| 26 | 2 Injection | File uploads | Partial | Medium | Type allowlist, magic bytes, size cap enforced while streaming, bounded ZIP inflation, macro and PDF-script rejection, SVG checks and sandboxed serving; tested. Malware detection is heuristic only (`MALWARE_SCANNER=clamav_icap` is read but not wired) | Connect a real scanner before accepting untrusted files at scale |
| 27 | 2 Injection | SSRF | Pass | - | External model endpoint: HTTPS + host allowlist, redirects refused; local endpoint must be loopback/private (`src/server/services/llm.ts`) | No DNS pinning (allowlist is the control) |
| 28 | 2 Crypto | TLS / HSTS | Partial | Medium | HSTS header set; TLS termination is left to the hosting layer, not configured here | Owner chooses hosting / reverse proxy |
| 29 | 2 Crypto | Encryption at rest, keys in a vault | Fail | Medium | Uploads and exports are plain files on the volume; database encryption is the operator's layer; secrets come from environment variables | Encrypted volume / managed DB + secrets manager at deployment |
| 30 | 2 Crypto | PII minimised and masked | Partial | Low | Company registration/tax IDs hidden by default (tested); logs carry IDs not content. Not audited line by line | - |
| 31 | 2 Crypto | No sensitive data in URLs | Partial | Low | Export download URL carries a 5-minute signed token (also needs the session cookie) | Acceptable; could move to a header |
| 32 | 2 Config | Security headers | Pass | - | `next.config.ts`, `src/middleware.ts`; verified on live responses | - |
| 33 | 2 Config | CORS | Pass | - | No CORS headers: same-origin only | - |
| 34 | 2 Config | Debug / default accounts off in production | Pass | - | Demo mode is opt-in (`ENABLE_DEMO_MODE=true`); demo tenants unusable when off (tested); production-reference compose booted with no demo data | The local compose deliberately enables it, bound to 127.0.0.1 |
| 35 | 2 Config | Generic errors to users | Partial | Low | Most routes return fixed messages; the file-parse route returns the parser's message (truncated) | Map parser errors to fixed messages |
| 36 | 2 Config | Rate limiting and payload limits | Partial | Medium | Limits on login, uploads, exports, creation; upload size capped. Limits live in process memory, so they are per instance and reset on restart; JSON bodies have no explicit size cap | Shared store (e.g. Redis) before running more than one instance |
| 37 | 2 Config | CSRF | Pass | - | Origin / `Sec-Fetch-Site` check on every mutation (`src/server/security/csrf.ts`) + SameSite cookie; tested | - |
| 38 | 2 Logging | Security events logged | Pass | - | Login success/failure/lockout, approvals, exports, denials, settings, user changes, model fallbacks in the audit log | Permission denials (403) are not all audited |
| 39 | 2 Logging | No secrets in logs | Pass | - | Audit metadata carries IDs and flags only; temporary passwords are returned once and never stored or logged | - |
| 40 | 2 Logging | Alerts on anomalies | Fail | Medium | No monitoring or alerting | Decide tooling at deployment |
| 41 | 2 Logging | Tamper-resistant audit trail | Pass | - | Hash chain with canonical JSON, serialised per tenant; app role cannot UPDATE/DELETE `audit_events`; `npm run audit:verify`; tested on both databases | - |
| 42 | 3 Secrets | No secrets in repo | Pass | - | gitleaks v8.30.1 over every commit on 2026-12-14: no leaks. CI job `secrets` repeats the scan on every push and pull request. `.env.example` has placeholders only; `compose.yaml` has throwaway local-only passwords and says so | - |
| 43 | 3 Secrets | No secrets in client bundle; third-party calls server-side | Pass | - | Model calls happen only in `src/server/services/llm.ts`; no `NEXT_PUBLIC_` secrets | - |
| 44 | 3 Secrets | `.env` not served | Pass | - | `.dockerignore` excludes `.env*`; standalone image contains no env files | - |
| 45 | 3 Supply chain | Dependencies scanned | Partial | Low | `npm audit --omit=dev`: 0 vulnerabilities (zod upgraded to 4.6.7; postcss and uuid overridden). `npm audit` (dev): 3 advisories in the vitest test runner (2 critical, 1 moderate); it is not in the runtime image | Upgrade vitest to 5.x (breaking) |
| 46 | 3 Supply chain | Lockfile committed, versions pinned | Pass | - | `package-lock.json`; `npm ci` in the image | - |
| 47 | 3 Supply chain | SBOM | Partial | Low | `SBOM.md` describes how to generate one; none generated | Generate at release |
| 48 | 3 Supply chain | CI tokens least-privilege, branch protection | Partial | Medium | `.github/workflows/ci.yml` runs on GitHub with read-only permissions. Branch protection on `master` not checked in this review | Owner turns on branch protection with required checks |
| 49 | 4 API | Auth on every endpoint except listed public ones | Pass | - | See #9 | - |
| 50 | 4 API | No mass assignment | Pass | - | Explicit Zod schemas and column lists | - |
| 51 | 4 API | Pagination and limits | Partial | Low | Audit list capped at 200, DSR at 500; bids, requirements and knowledge lists are unpaginated | Add pagination before large tenants |
| 52 | 4 API | Versioning strategy | Fail | Low | Unversioned `/api/*` | Decide before external API consumers exist |
| 53 | 4 API | OpenAPI in sync | Pass | - | `OPENAPI.yaml`: 52 operations match 52 handlers (checked by script) | - |
| 54 | 4 API | Responses trimmed | Partial | Low | Several routes return `SELECT *` rows (no password hashes; user lists select explicit columns) | Replace `SELECT *` in list endpoints |
| 55 | 5 LLM | Prompt injection considered everywhere untrusted text reaches the model | Partial | Medium | Tender text, CRM notes and knowledge assets are normalised, screened and framed (`src/server/security/injection.ts`); tested including evasions. Screening is heuristic by nature | Containment is structural (next rows) |
| 56 | 5 LLM | Model output treated as untrusted | Pass | - | `src/server/services/grounding.ts`: unknown citations or pricing reject the draft; uncited lines are marked; text is rendered through escaping; tested | The guardrail checks that a citation exists and is accessible, not that it supports the sentence: human review remains essential |
| 57 | 5 LLM | Least-privilege tools, human approval for financial actions | Pass | - | The model has no tools; money is computed by `decimal.js` only and commercial sections never go to a model (tested); export needs approvals | - |
| 58 | 5 LLM | No secrets or other tenants' data in prompts | Pass | - | Prompt built from the tenant's own bid, requirements and approved assets | - |
| 59 | 5 LLM | Provider PII handling and residency confirmed | Needs decision | High if external inference is enabled | Off by default; needs deployment flag + tenant consent + allowlisted host. Local-model option keeps data inside the deployment | Owner decides provider and terms |
| 60 | 5 LLM | Cost and rate limits per user | Partial | Low | `max_tokens_per_run`, request timeout, per-user rate limit on draft runs; no spend cap | Add budget alerts with the provider |
| 61 | 6 Mobile | - | N/A | - | No mobile app | - |
| 62 | 7 Infra | Least privilege | Pass | - | Two DB roles; container runs as uid 1001; reference compose runs read-only root, `cap_drop: ALL`, `no-new-privileges` (booted and checked) | - |
| 63 | 7 Infra | Database not publicly reachable | Pass | - | No published DB port in either compose file (verified from host) | - |
| 64 | 7 Infra | IaC and image scanned | Needs decision | Medium | trivy / checkov not installed | See questions |
| 65 | 7 Infra | Backups automated, encrypted, restore tested | Partial | Medium | Runbook commands executed once on the local stack (dump, restore, audit verify). Nothing automated or encrypted | Owner decides schedule and location |
| 66 | 7 Infra | Separate dev / staging / prod | Needs decision | Medium | Only a local stack exists | - |
| 67 | 8 Design | Architecture written down, ADRs | Pass | - | `ARCHITECTURE.md`, `ADR/0001`–`0005` | - |
| 68 | 8 Design | Cross-cutting concerns centralised | Pass | - | Auth, CSRF, rate limit, audit, tenant scoping in `src/server` | - |
| 69 | 8 Design | No god modules | Partial | Low | UI split into focused components. `exporter.ts` (~1,600 lines) and `orchestrator.ts` (~1,000) remain large | Split when next touched |
| 70 | 8 Design | Transactions explicit, no partial writes | Partial | Low | Mutations with snapshots run in transactions. File upload writes the file before the DB row, so a failed insert can leave an orphan file | Clean up on failure |
| 71 | 8 Design | Idempotency for retried operations | Partial | Low | Re-processing a file is idempotent; other POSTs are not | - |
| 72 | 9 Practice | README: run in under 10 minutes | Pass | - | `docker compose up --build`; verified | - |
| 73 | 9 Practice | Tests: unit, integration, E2E | Partial | Medium | 42 API-level tests on two databases. No browser E2E for mutations (screens were walked by script, forms not exercised) | Add Playwright flows for login, approval, export |
| 74 | 9 Practice | CI gates | Pass | - | GitHub Actions on every pull request and push: typecheck, lint, tests on SQLite and PostgreSQL, build, `npm audit`, container image build. Both jobs passed on `1deadf4` | - |
| 75 | 9 Practice | Accessibility checks | Partial | Medium | Labels, focus rings, dialog focus handling and contrast addressed in the redesign; no axe or Lighthouse run | Run axe before launch |

## Top 5 risks to fix first

1. **No Terms, Privacy Policy or residency decision** (#1, #2, #5, #7). Real customer data cannot be accepted until the owner supplies the text and chooses the region.
2. **No browser tests for login, approval and export** (#73). Screens were walked by script, forms not exercised.
3. **Malware detection is heuristic only** (#26). Tender files come from outside the organisation.
4. **Rate limits and lockout counters are per process** (#36). They stop working as intended with more than one instance.
5. **No monitoring, alerting, automated backup or encryption at rest** (#29, #40, #65). These are deployment decisions that have not been made.

## Needs decision

1. Which regulatory frameworks apply: Saudi PDPL, NCA ECC/CCC, SAMA, GDPR, ISO 27001 or SOC 2 as a client requirement? Nothing in the repo claims any of them.
2. Which OWASP ASVS level is the target: 1, 2 or 3?
3. Who supplies the Terms & Conditions and Privacy Policy text, and the contact details the documents leave as `[OWNER TO PROVIDE]`?
4. Hosting: provider, region, backup location, secrets manager, TLS termination.
5. May scanners be run as throwaway containers (no host install): gitleaks, semgrep, trivy (filesystem, config, image), OWASP ZAP baseline against the local stack? They were not run in this review.
6. Closed: the repo is on GitHub, CI runs and scans for secrets. Still open: branch protection on `master`.
7. Password reset by email needs an email service: which one, or SSO instead?
8. If an external model provider will ever be used: which provider, region and contract terms?
9. Upgrade the test runner (vitest 3 → 5, breaking) to clear the three dev-only advisories now, or defer?

## Focused review: key dates and bid results (commit `8329bfc`, 2026-12-14)

Scope: `src/app/api/bids/[id]/tracking/route.ts`, `src/server/services/bid-tracking.ts`, `src/lib/bid-tracking/`, migration `0011` (SQLite and PostgreSQL), `src/components/bid/BidTrackingPanel.tsx`, dashboard KPI changes.

| Check | Status | Evidence |
|---|---|---|
| Authentication and permission on every handler | Pass | GET needs `bid:read`; PUT and PATCH need `bid:write` (`requireApiAuth`). Test: reviewer gets 403 on both writes |
| Tenant isolation | Pass | Every query filters on `tenant_id`; the bid is looked up in the caller's tenant first (404 otherwise). PostgreSQL tables have `tenant_isolation_*` policies with `WITH CHECK` and grants to the restricted role. Test: other tenant gets 404 and nothing is written; ran on SQLite and PostgreSQL |
| Input validation | Pass | Zod schemas: known kinds, results and loss reasons only, real calendar dates, amounts 0 to 1e15, text length caps, at most 20 dates. Test: invalid input returns 400 |
| Injection | Pass | Parameterised queries only |
| Sensitive data | Pass | Our price and the winning price are hidden from roles that cannot see BOQ costs (same rule as BOQ internal costs), and a save by such a role keeps the stored prices. Prices are not written to audit metadata. Tests cover both |
| Audit | Pass | `bid.key_dates_updated` and `bid.outcome_recorded` events on the hash chain |
| Output encoding | Pass | Text is rendered by React; no HTML injection paths |

No new findings.

## Focused review: CI secret scan and agent push rule (commit `3d03c02`, 2026-12-14)

| Check | Status | Evidence |
|---|---|---|
| CI permissions | Pass | Workflow keeps `contents: read`; the new job needs no secrets or tokens |
| Supply chain | Pass | gitleaks pinned to v8.30.1 and installed from the Go module proxy (checksummed) |
| Log exposure | Pass | `--redact` keeps any finding's value out of the build log |
| Agent push rule | Pass | `.agents/rules/coding-and-verification.md` rule 6 no longer allows pushing to `master` or release branches without the owner |

No new findings.

## Focused review: Gulf envelopes, bid agent and assistant fixes (PR 6, 2026-12-14)

Scope: `src/lib/gulf-tender/`, `src/lib/bid-agent/`, `src/server/services/{gulf-envelopes,bid-agent,leakage-guard,grounding,saudi-submission}.ts`, `src/app/api/bids/[id]/{envelopes,agent,assistant,submission-readiness}/`, `src/app/api/admin/users/route.ts`, migration `0012` (SQLite and PostgreSQL), the new panels.

| Check | Status | Evidence |
|---|---|---|
| Authentication and permission on every handler | Pass | GET needs `bid:read`; PUT, PATCH and every agent start or decision need `bid:write`; agent routes are rate limited. Tests: a technical reviewer gets 403 on envelope writes and agent decisions |
| Tenant isolation | Pass | Every query filters on `tenant_id`; bids and runs are looked up in the caller's tenant first (404 otherwise). The two new tables have `tenant_isolation_*` policies and grants to the restricted role. Tests ran on SQLite and on PostgreSQL 16 with RLS enforced (135 passed) |
| Input validation | Pass | Zod: known countries, documents and steps only, real dates, amounts 0 to 1e15, percentages 0 to 100, validity 1 to 730 days, text caps. Test: invalid input returns 400 |
| Bounded AI (AGENTS.md 3.1) | Pass | The agent proposes; a person accepts or skips each step; a step is claimed with a conditional update so it cannot be decided twice (409). Only ticked tender facts are applied, with the value the agent proposed. No export, rate card, send or outbound tool. A model may only reword clarification questions; its text is framed as untrusted on the way in and rejected unless it keeps the same questions and codes with no links or amounts |
| Money (D-004, D-007) | Pass | Bond amounts with decimal.js, rounded up per currency; never through a model. Roles that may not see prices get no offer value, estimated value, bond amount or amount-quoting messages, in the envelope, agent and Saudi screens, and their saves keep stored prices. Prices are not written to audit metadata |
| Tender Assistant | Pass | Knowledge text is framed; a model answer is kept only if `enforceGrounding` finds no unknown citation and no price. External providers still need consent (`resolveLlmTarget`). Tests: unknown citation and a price both fall back |
| Account takeover across workspaces | Pass (fixed) | A workspace admin gets 409 when deactivating, resetting or unlocking an account with a membership elsewhere. Test included |
| Audit | Pass | `bid.envelope_settings_updated`, `bid.submission_item_updated`, `ai.bid_agent_*` events on the hash chain |
| Injection and output encoding | Pass | Parameterised queries only; text rendered by React |

No new open findings. The overall result stays FAIL for the owner decisions listed above.
