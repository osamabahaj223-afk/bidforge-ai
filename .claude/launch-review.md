reviewed: 2026-12-13
commit: v1.1 Phase 3 (local workspace; no remote push)
result: CONDITIONAL_PASS_LOCAL_DEMO (Production launch BLOCKED on Postgres/Docker CI & operational controls)

# Launch check — BidForge AI (v1.1)

`result: CONDITIONAL_PASS_LOCAL_DEMO` — For local demonstration and staging review, v1.1 builds cleanly, passes all local SQLite unit/integration/security/E2E suites, enforces TOTP MFA & forced password changes, enforces RBAC internal-cost isolation, and renders bilingual EN/AR UI & exports. For **production launch with live customer data**, `release_gate` remains **BLOCKED** until PostgreSQL 16 RLS CI (`TEST_DATABASE_URL`), Linux Docker Arabic PDF verification, hosting/region decisions, ClamAV/S3/Redis, and legal pages are completed.

Security review status: `.claude/security-review.md`, v1.1 Phase 2, result `CONDITIONAL_PASS_LOCAL_SQLITE`.

| # | Section | Item | Status | Priority | Evidence | Fix |
|---|---|---|---|---|---|---|
| 1 | 1 SEO & AEO | All items | N/A | — | Authenticated B2B app; pages are `noindex` (`src/app/layout.tsx`). No public marketing site in this repo | Revisit when a public site exists |
| 2 | 2 Social | Favicon | Pass | — | `src/app/icon.svg` | — |
| 3 | 2 Social | Open Graph / X cards | N/A | — | No public pages | — |
| 4 | 3 UX states | Real 404 page | Pass | — | `src/app/not-found.tsx`; `/nope` returns 404; screenshot `docs/screenshots/desktop-14-not-found.png` | — |
| 5 | 3 UX states | Real error page | Pass | — | `src/app/error.tsx`, `global-error.tsx` | Not triggered in a browser during this review |
| 6 | 3 UX states | Empty states | Pass | — | `src/components/ui/EmptyState.tsx`, used on lists | — |
| 7 | 3 UX states | Loading states | Pass | — | Four `loading.tsx` files, `Skeleton.tsx`, in-flight button states | — |
| 8 | 3 UX states | Form validation with clear messages | Pass | — | Screenshots `desktop-02`, `desktop-05`; API errors are surfaced, not swallowed | — |
| 9 | 3 UX states | Responsive | Partial | Medium | Screens captured at 1440px and 390px (`docs/screenshots/mobile-*`). Tablet widths and real devices not checked | Check on real devices |
| 10 | 3 UX states | Contrast and accessibility (WCAG 2.1 AA) | Partial | Medium | Addressed in the redesign by inspection; no axe or Lighthouse run | Run axe |
| 11 | 4 Performance | Images, caching, bundle | Partial | Low | First-load JS about 103–125 kB per route (build output); static assets hashed; no images beyond logos. No Lighthouse run | Run Lighthouse once hosted |
| 12 | 5 Domain & email | Custom domain, forced HTTPS | Needs decision | Blocker for production | Not hosted. App refuses a non-HTTPS base URL in production | Owner chooses hosting |
| 13 | 5 Domain & email | SPF / DKIM / DMARC, transactional email | N/A today | — | The app sends no email | Becomes required if password reset by email is added |
| 14 | 5 Domain & email | Staging separate from production | Needs decision | High | Only a local stack exists | — |
| 15 | 6 Operations | CI/CD pipeline | Fail | Blocker for production | `.github/workflows/ci.yml` written, never run (no git remote) | Create the repo and run it |
| 16 | 6 Operations | Rollback plan, tested | Partial | High | `RUNBOOKS/deployment-rollback.md` (image tags, forward-only migrations); not rehearsed | Rehearse on staging |
| 17 | 6 Operations | Backups automated and a restore tested | Partial | Blocker for production | Dump, restore and audit verification were run once by hand on the local stack. Nothing is automated | Schedule and location are owner decisions |
| 18 | 6 Operations | Uptime monitoring, error tracking, APM | Fail | High | None | Decide tooling |
| 19 | 6 Operations | Structured logging | Partial | Medium | `src/server/logger.ts` exists; most routes rely on the audit log, not request logs | — |
| 20 | 6 Operations | Health check endpoint | Pass | — | `/api/health` (checks the database); container HEALTHCHECK; compose healthchecks | — |
| 21 | 6 Operations | Spend caps and billing alerts | N/A today | — | No cloud or paid model in use | Required if an external model is enabled |
| 22 | 7 Analytics | Analytics, conversions | N/A | — | None installed | — |
| 23 | 7 Analytics | Bot protection on public forms | Partial | Medium | Login is the only public form: rate limit and lockout, no CAPTCHA | — |
| 24 | 8 Testing | Unit tests for core logic | Pass | — | Estimator, grounding, audit chain, versioning | — |
| 25 | 8 Testing | Integration tests at boundaries | Pass | — | 42 tests through the real route handlers, on SQLite and PostgreSQL | — |
| 26 | 8 Testing | Smoke test on the critical path | Pass | — | E2E test (intake → draft → estimate → approvals → export) plus live login, draft and PDF export on the local stack | — |
| 27 | 8 Testing | Regression tests for fixed bugs | Pass | — | `tests/security/hardening.test.ts` covers each fix from this revision | — |
| 28 | 8 Testing | Multiple devices and browsers | Fail | Medium | Chromium only, via a script | Test Safari, Firefox, Edge |
| 29 | 8 Testing | Slow network | Fail | Low | Not tested | — |
| 30 | 8 Testing | Attack your own app | Partial | Medium | Cross-tenant, injection, upload, CSRF, gate-bypass and RLS tests. No dynamic scan or pentest | ZAP baseline / Strix on the local stack (needs approval) |
| 31 | 9 AI | Evals for model behaviour | Fail | High if a model is enabled | None. Guardrail behaviour is tested with mocked model output only; no real model was exercised | Build an eval set before enabling a model for customers |
| 32 | 9 AI | Prompt-injection tested | Pass | — | Tests including rephrasing, zero-width characters, Arabic and frame-escape attempts | — |
| 33 | 9 AI | Fallback when the model is down | Pass | — | Falls back to the template engine, audited; tested | — |
| 34 | 9 AI | Token limits and overflow | Partial | Low | Inputs are bounded and a truncated answer is rejected; no token counting | — |
| 35 | 9 AI | Cost caps and per-user limits | Partial | Low | Per-user rate limit and max tokens per run; no spend cap | — |
| 36 | 10 Handoff | README | Pass | — | Setup, run, test, env vars | — |
| 37 | 10 Handoff | Architecture notes and ADRs | Pass | — | `ARCHITECTURE.md`, `ADR/0001`–`0005` | — |
| 38 | 10 Handoff | Runbooks | Pass | — | Five runbooks; commands exercised on the local stack | — |
| 39 | 10 Handoff | Owners and on-call | Needs decision | High | `[OWNER TO PROVIDE]` placeholders | — |
| 40 | 10 Handoff | Secrets handover | N/A today | — | No real secrets exist; local values are throwaway | — |
| 41 | 11 Accounts | Sign-up and email verification | N/A | — | Accounts are created by an admin, or by `npm run tenant:create` for the first admin | — |
| 42 | 11 Accounts | Password reset end to end | Partial | Medium | Self-service password change & forced temp-password change implemented (`0006`); email password reset awaits email provider (`OQ-003`) | Admin reset + self-service change active |
| 43 | 11 Accounts | Users can delete their account and data | Partial | Medium | Admin-run erasure (pseudonymisation); no self-service | — |
| 44 | 11 Accounts | Session expiry and logout across devices | Pass | — | 8-hour sessions; logout revokes every session of the user; tested | — |
| 45 | 12 Games | — | N/A | — | — | — |

## Top blockers before shipping to real users

1. Run PostgreSQL 16 RLS CI (`npm run test:postgres`) and Linux Docker Arabic PDF verification in GitHub Actions.
2. Hosting decisions: domain, HTTPS, KSA region, secrets manager, staging (`project-docs/open-questions.md`).
3. Provision live ClamAV/ICAP scanner, encrypted S3/object storage, distributed Redis rate limiting, and external OCR (`OCR_ENDPOINT_URL`) if scanned PDFs are required.
4. Automated, encrypted backups with a rehearsed restore; monitoring and error tracking.
5. Legal pages (Terms, Privacy Policy) and `[OWNER TO PROVIDE]` contacts/SLAs.
6. If an external LLM is enabled for customers: build and run a domain evaluation set against the live model.
