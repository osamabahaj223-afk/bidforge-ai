# BidForge AI

**Governed B2B SaaS for RFP, RFQ, Tender, and Project Proposal Drafting**  
**Promise:** *"A sourced first draft, ready for your experts to review."*

> **Important Notice:** This repository is the MVP build and engineering/governance documentation pack. It is **not** a legal opinion, regulatory attestation, or ISO/NCA/PDPL certification statement. Tax profiles, procurement rules, retention schedules, and cloud/subprocessor terms require customer legal, finance, and security review before production use.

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
3. Run database migrations and seed the synthetic demo workspace:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000` and select one of the synthetic demo accounts (e.g., `owner@demo-najd.example` / `DemoBidForge!2026`).

## Supported MVP Flows
- **Multi-Tenant Auth & RBAC:** Signed HTTP-only cookies, tenant-scoped DB queries, 7 roles (`admin`, `bid_owner`, `contributor`, `technical_reviewer`, `commercial_reviewer`, `executive_approver`, `auditor`).
- **Secure Tender Intake:** Upload `.pdf`, `.docx`, `.xlsx`, `.txt` with extension allowlist, magic-byte inspection, ZIP-bomb bounds, malware heuristics, and private UUID storage outside webroot.
- **Requirement Matrix:** Extract requirements with page/section citations, origin badges (`Source Extracted` vs `Model Inferred`), status/owner tracking, and stale flags on source re-upload.
- **Knowledge & Grounded Drafting:** Versioned knowledge assets (`draft` -> `review` -> `approved` -> `retired`), conflict surfacing, per-bid disable toggle, indirect prompt-injection sanitization, `[NEEDS CONFIRMATION]` markers, scoped section regeneration with diffs, and English LTR / Arabic RTL-ready editing.
- **Deterministic SAR Estimator:** Server-side `decimal.js` arithmetic, configurable rate cards, gross margin vs markup breakdown, configurable VAT/tax profile (`Pending Authorized Review`), and margin-floor enforcement.
- **Version-Bound Approvals & Gated Export:** Immutable `bid_versions` hash binding, automatic approval invalidation on material edits, watermarked draft preview PDF/DOCX, and server-gated final PDF/DOCX export.
- **Audit & Admin:** Append-only SHA-256 hash-chained `audit_events` with integrity verification, kill switch, retention/legal hold settings, and DSR register.

## Known Limitations (MVP)
- OCR for scanned PDFs uses a bounded `OcrAdapter` interface with a deterministic placeholder fallback until an approved OCR service is wired.
- Default AI provider is `demo_deterministic` (non-AI grounded template fallback visibly labeled in outputs). External LLM calls require explicit admin opt-in, allowlisted HTTPS endpoint, and API key via Secrets Manager.
- PostgreSQL Row-Level Security migrations (`migrations/postgres/0001_init.sql`) are included; local dev/tests run on `node:sqlite` unless `DB_DIALECT=postgres` is configured.
- Native Arabic PDF font embedding requires loading a tenant-approved Arabic TTF/OTF font into `pdfkit` for production Arabic-only PDFs (DOCX export preserves full Unicode Arabic).

## Verification Commands
```bash
npm run typecheck
npm run lint
npm test
npm run build
```
