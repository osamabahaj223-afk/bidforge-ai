# Changelog

## [0.1.0] - 2026-11-26
### Added
- Multi-tenant authentication, RBAC (7 roles), CSRF Origin checks, sliding-window rate limits, and security headers.
- Dual database layer: PostgreSQL production schema with RLS (`migrations/postgres/0001_init.sql`) and `node:sqlite` local demo/test adapter.
- Secure tender upload & multi-format parser (`.pdf`, `.docx`, `.xlsx`, `.txt`) with magic-byte checks, ZIP-bomb bounds, malware heuristics, and bounded OCR adapter.
- Requirement extraction with page/section citations, origin badges, response matrix, and stale tracking on re-upload.
- Versioned knowledge library (`draft`/`review`/`approved`/`retired`), conflict surfacing, per-bid disable toggle, and prompt-injection defense.
- Grounded section drafting with `[NEEDS CONFIRMATION]` markers, scoped regeneration diff view, and English LTR / Arabic RTL-ready layout.
- Deterministic `decimal.js` SAR estimator, configurable VAT/rulesets marked `Pending Authorized Review`, version-bound 4-stage approvals with automatic invalidation, and server-gated PDF/DOCX export.
- Tamper-evident SHA-256 hash-chained audit trail, DSR register, full launch documentation, and automated unit/integration/security/E2E test suite.
- Versioned Company Profiles (`CompanyProfile`, `CompanyProfileVersion`, `BrandAsset`, `DocumentTemplate`, `BidBrandingSnapshot`) with PNG/JPEG/SVG logo sanitization, hidden-by-default registration/tax identifiers, live branding preview, and frozen branding snapshots on approved exports.
