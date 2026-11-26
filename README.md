# BidForge AI

**Governed B2B SaaS Workspace for RFP, RFQ, Tender, and Proposal Drafting**  
**Promise:** *"A sourced first draft, ready for your experts to review."*

> **Important Notice:** This repository is an MVP application and engineering/governance documentation pack. It is **not** a legal opinion, regulatory attestation, or ISO/NCA/PDPL certification statement. Tax profiles, procurement rules, hosting residency, retention schedules, and subprocessor contracts require customer legal, finance, and security review before production use.

## Quick Start (Local Synthetic Demo Mode)

### Prerequisites
- Node.js `>= 22.0.0` (uses built-in `node:sqlite` for local demo/test mode; PostgreSQL `16+` required for production)
- npm `>= 10`

### Setup & Run
1. Copy `.env.example` to `.env.local` (never commit `.env.local` or real secrets).
2. Install dependencies:
   ```bash
   npm install
   ```
3. To explore the synthetic demo workspace locally (Demo mode is **OFF by default** for security):
   ```bash
   # Linux/macOS:
   ENABLE_DEMO_MODE=true npm run db:migrate && ENABLE_DEMO_MODE=true npm run db:seed && ENABLE_DEMO_MODE=true npm run dev
   ```
   ```powershell
   # Windows PowerShell:
   $env:ENABLE_DEMO_MODE='true'; npm.cmd run db:migrate; npm.cmd run db:seed; npm.cmd run dev
   ```
4. Open `http://localhost:3000` and select a local synthetic demo persona (`owner@demo-najd.example`, `tech@demo-najd.example`, `finance@demo-najd.example`, `exec@demo-najd.example`). Demo mode is strictly blocked when `NODE_ENV=production`.

## Implemented MVP Capabilities
- **Dual-Document Proposal Workspace:** Generates, edits, previews, approves, and exports separate **Technical Proposal** and **Commercial Proposal** packages linked to a shared bid and requirements matrix.
- **Auth, RBAC & Separation of Duties:** Signed HTTP-only cookies, `crypto.scrypt` password hashes, per-IP and per-account login throttling/lockout, tenant-scoped queries + request-scoped Postgres tenant context, 7 roles (`admin`, `bid_owner`, `contributor`, `technical_reviewer`, `commercial_reviewer`, `executive_approver`, `auditor`), and multi-stage separation-of-duties checks.
- **Secure Tender Intake:** Upload `.pdf`, `.docx`, `.xlsx`, `.txt` with extension allowlist, magic-byte inspection, pre-decompression ZIP-bomb size/ratio limits, malware heuristics, and private UUID storage outside webroot.
- **Deterministic Requirement Matrix:** Rule-based English/Arabic requirement extraction (no LLM call) with page/section citations, deduplicated reprocessing, status/owner tracking, section mapping, and stale flags on source re-upload.
- **Knowledge Library & Retrieval:** Versioned knowledge assets (`draft` -> `review` -> `approved` -> `retired`); editing approved content automatically revokes approval until re-reviewed; SQL keyword/ACL retrieval excludes retired, expired, unapproved, and per-bid disabled assets.
- **Grounded Section Drafting:** Bounded runs with English/Arabic prompt-injection framing; final export blocks unresolved `[NEEDS CONFIRMATION]` markers and missing mandatory citations.
- **Deterministic SAR Estimator:** Server-side `decimal.js` arithmetic enforcing trusted rate-card `unitCostRate` values from approved `rate_versions`, configurable VAT/tax profile (`Pending Authorized Review`), and executive exception gating on margin-floor breaches.
- **Version-Bound Approvals & Gated Export:** Live content-hash recomputation (`computeBidContentHash`), automatic approval invalidation on material edits (edits, requirement remapping, file reprocessing, template changes, pre-approval branding changes, or pricing changes), and server-gated PDF/DOCX export with Alpine Linux Noto Arabic font support.
- **Audit Trail & Admin Console:** Canonical JSON-normalized SHA-256 hash-chained `audit_events` compatible with PostgreSQL JSONB, Admin settings, company profiles/sanitized SVG logos, template analyzer, retention configuration, and DSR/incident register.

## Verified Scope & Current Limitations (MVP)
- **AI Execution:** By default (`AI_PROVIDER=demo_deterministic`, `AI_ALLOW_EXTERNAL_INFERENCE=false`), **no external AI model is called**; requirement extraction uses deterministic parser rules (`deterministic_parser`) and drafting uses visibly labeled deterministic templates. Optional `openai_compatible` or `gemini` model calls occur only for scoped section drafting when explicitly enabled by an admin with `training_opt_out=true`.
- **OCR:** Scanned PDF pages invoke a bounded `OcrAdapter` interface with a deterministic placeholder fallback until an external OCR provider is integrated.
- **Enterprise SSO/OIDC & MFA:** Not implemented in MVP (uses local scrypt email/password sessions; OIDC/SAML integration is post-MVP).
- **DSR & Automated Retention Deletion:** `/api/admin/dsr` and `retention_policies` provide a governance register and legal-hold tracking only; automated scheduled deletion workers and automated DSR export bundles are not implemented in MVP.
- **Database Verification:** PostgreSQL schema and forced RLS policies (`migrations/postgres/0001_init.sql`–`0005_hardening_rls_and_roles.sql`) are implemented alongside the `PostgresAdapter` scoped tenant context; automated Vitest runs execute against `node:sqlite`, so live PostgreSQL RLS & container runtime behavior must be verified in a Docker/PostgreSQL target environment before production launch.

## Verification Commands
```bash
npm run typecheck
npm run lint
npm test
npm run build
```
