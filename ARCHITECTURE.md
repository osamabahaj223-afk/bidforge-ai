# ARCHITECTURE.md — BidForge AI System Architecture

## 1. High-Level Component Architecture

```mermaid
flowchart LR
  Browser["Web Browser (Next.js App Router, LTR/RTL)"] -->|"HTTPS + CSRF Origin + Signed Cookie"| API["Next.js Server APIs (Zod + RBAC + Rate Limit)"]
  API -->|"Tenant-Scoped Repo + AsyncLocalStorage + RLS"| DB["PostgreSQL (Prod: Forced RLS) / node:sqlite (Local Demo/Test)"]
  API -->|"UUID Keys Outside Webroot"| ObjStore["Private Object Storage (STORAGE_ROOT)"]
  API -->|"Bounded Typed Stages"| Orch["Workflow Orchestrator"]
  Orch -->|"Injection Scan + Archive Limits"| Parser["Deterministic Parsers (PDF/DOCX/XLSX/TXT + OCR Stub)"]
  Orch -->|"Drafting Only when allow_external_inference=true & training_opt_out=true"| ExtAI["External AI Provider (Opt-in HTTPS Allowlist)"]
  API -->|"Deterministic Math (decimal.js) + Trusted Rate Cards"| Est["Estimator & Compliance Engine"]
  API -->|"Live Fingerprint + Approval Gate"| Exp["PDFKit / DOCX Exporter (Technical & Commercial)"]
  API -->|"Canonical JSON SHA-256 Hash Chain"| Audit["Append-Only Audit Log"]
```

## 2. Trust Boundaries & Implemented Enforcement

1. **Client Browser <-> API Boundary:** Untrusted client payloads. Enforced via Zod schemas, CSRF Origin checks, sliding-window IP/account rate limiting & temporary account lockout, `scrypt` + HMAC-SHA256 HTTP-only cookies, and server-side RBAC. Client-supplied `tenantId`, `userId`, `role`, `unitCostRate`, margins, totals, and approval states are never trusted.
2. **Uploaded Documents / CRM Notes <-> Orchestrator Boundary:** All tender files and CRM notes are untrusted data. `inspectUploadedFile()` enforces allowlisted extensions, magic bytes, pre-decompression ZIP header & streaming byte caps, macro/script rejection, and heuristic checks. `scanAndFrameUntrustedText()` strips bidi control characters and neutralizes English and Arabic injection directives. Embedded URLs are never fetched.
3. **Tenant A <-> Tenant B Boundary:** Authenticated API routes and SSR pages execute inside `runWithTenantContext(session.tenantId, ...)` so `PostgresAdapter` sets transaction-local `app.current_tenant_id`, backed by `migrations/postgres/0005_hardening_rls_and_roles.sql` (`FORCE ROW LEVEL SECURITY` + `bidforge_runtime` least-privilege role), explicit `WHERE tenant_id = ?` predicates, isolated `STORAGE_ROOT/<tenantId>/...` paths, and `tenantId`-bound file download tokens. *(Note: Local test runs execute against `node:sqlite`; live PostgreSQL RLS enforcement must be verified against the target PostgreSQL cluster.)*
4. **AI / Extraction <-> Commercial & Governance Authority Boundary:** Requirement extraction (`deterministic_parser`), knowledge retrieval (SQL keyword/ACL matching — no vector database/`pgvector` in MVP), compliance checks, and pricing calculations (`decimal.js` against approved server `rate_versions` costs) execute deterministically without LLM writes or outbound triggers.
5. **Dual-Document Versioning & Approval Gate:** `Technical Proposal` and `Commercial Proposal` track separate `draft_sections`, `bid_versions`, `approvals`, `export_artifacts`, and `template_id` bindings. `computeBidContentHash` hashes active header metadata, requirements, mappings, sections, template layout, branding version, and estimate totals; material changes (edits, remapping, reprocessing, template edits, pricing saves) create new snapshots and invalidate prior approvals. Final export re-verifies RBAC, live hash match, separation of duties, 0 open blockers (including `[NEEDS CONFIRMATION]` markers and missing mandatory citations), and margin exceptions.
6. **External Model Provider Boundary:** Disabled by default (`allow_external_inference=false`). External calls occur **only** for section drafting when explicitly enabled alongside `training_opt_out=true`, using HTTPS allowlisted endpoints (`validateOutboundEndpoint`).
