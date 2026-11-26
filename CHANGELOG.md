# Changelog

## [0.2.0] - 2026-11-26
### Security, Dual-Document & Release Hardening
- **Demo Mode Default Off:** `ENABLE_DEMO_MODE` defaults to `false` across all environments and cannot run in `NODE_ENV=production`; `LoginClient` no longer embeds demo credentials unless explicitly running in local non-production demo mode.
- **Auth Protections:** Added per-IP and per-account login throttling, temporary lockout after repeated failures, and failed/locked audit event logging.
- **Separation of Duties & Export Fingerprint Re-Verification:** Blocked single users/authors/estimate-preparers from approving multiple or conflicting stages; updated `computeBidContentHash` to include full bid headers, mappings, draft content, templates, and branding hashes, verified live at export time; wired snapshot invalidation across requirement remapping, file processing, template updates, and pre-approval profile/logo edits.
- **Knowledge Approval Revocation & Trusted Rate-Card Costing:** Editing knowledge asset content or provenance revokes prior approval until re-reviewed; estimator overrides client-supplied `unitCostRate` and totals from approved server `rate_versions`.
- **Upload, Logo SVG, Prompt-Injection & AI Truthfulness:** Added streaming ZIP decompression byte caps and pre-decompression header checks; tightened SVG sanitization and sandboxed logo download CSP; tightened Next.js production CSP; added bilingual English/Arabic prompt-injection and requirement extraction patterns; logged extraction accurately as `deterministic_parser` and updated Gemini/OpenAI external opt-in schema checks plus final-export blockers on `[NEEDS CONFIRMATION]` and missing mandatory citations.
- **PostgreSQL RLS, Canonical JSONB Audit & Docker Arabic PDF:** Added `migrations/postgres/0005_hardening_rls_and_roles.sql` (`FORCE ROW LEVEL SECURITY` across all tenant-owned tables + `bidforge_runtime`), `AsyncLocalStorage` tenant context in `PostgresAdapter`, canonical JSON SHA-256 hashing (`canonicalJsonStringify`) for JSONB compatibility, updated `deploy/Dockerfile` (dev/prod build split, `font-noto-arabic`, non-root writable `/app/storage`), `.dockerignore`, persistent `bidforge_storage` volume in `deploy/docker-compose.yml`, and cover/header/footer Arabic RTL PDF support.
- **Documentation & Seed Cleanup:** Removed unverified `AES-256`/`TLS 1.3`/`RPO/RTO` claims from seeded `approved` assets (`ka_demo_sec` marked `draft`), and reconciled docs to accurately distinguish implemented controls from post-MVP items (OIDC SSO, ClamAV daemon, automated retention/DSR workers, pgvector).

## [0.1.0] - 2026-11-26
### Added
- Initial BidForge AI MVP with separate Technical & Commercial Proposal workspace, DOCX template analysis, rich Markdown-free formatting, Arabic RTL support, `decimal.js` estimator, SHA-256 audit chain, and company branding snapshots.
