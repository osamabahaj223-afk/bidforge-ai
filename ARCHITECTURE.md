# ARCHITECTURE.md — BidForge AI System Architecture

## 1. High-Level Component Architecture

```mermaid
flowchart LR
  Browser["Web Browser (Next.js App Router, LTR/RTL)"] -->|"HTTPS + CSRF Origin + Signed Cookie"| API["Next.js Server APIs (Zod + RBAC + Rate Limit)"]
  API -->|"Tenant-Scoped Repo + RLS"| DB["PostgreSQL (Prod) / node:sqlite (Local Demo)"]
  API -->|"UUID Keys Outside Webroot"| ObjStore["Private Object Storage"]
  API -->|"Bounded Typed Stages"| Orch["AI Workflow Orchestrator"]
  Orch -->|"Injection Scan + Schema Check"| Parser["Sandboxed Parsers (PDF/DOCX/XLSX/TXT + OCR Adapter)"]
  Orch -->|"Only when allow_external_inference=true & HTTPS allowlisted"| ExtAI["External AI Provider (Optional)"]
  API -->|"Deterministic Math (decimal.js)"| Est["Estimator & Compliance Engine"]
  API -->|"Server Export Gate Check"| Exp["PDFKit / DOCX Renderer"]
  API -->|"SHA-256 Hash Chain"| Audit["Append-Only Audit Log"]
```

## 2. Trust Boundaries

1. **Client Browser <-> API Boundary:** Untrusted client payloads. Enforced by Zod schemas, CSRF Origin checks, sliding-window rate limits, scrypt + HMAC-SHA256 HTTP-only cookies, and server-side RBAC. Client-supplied `tenantId`, `role`, `margin`, or `approvalState` are never trusted.
2. **Uploaded Documents / CRM Notes <-> Orchestrator Boundary:** All tender files and CRM notes are untrusted input. Enforced via `inspectUploadedFile()` (extension allowlist, magic bytes, ZIP-bomb decompression ratio/size limits, malware heuristics) and `scanAndFrameUntrustedText()` (delimiter isolation + directive neutralization). No URLs inside documents are ever fetched.
3. **Tenant A <-> Tenant B Boundary:** Enforced in every SQL query (`WHERE tenant_id = ?`), PostgreSQL RLS policies (`app.current_tenant_id`), isolated storage prefixes (`storage/<tenantId>/...`), and short-lived file tokens bound to `tenantId`.
4. **AI Assistant <-> Commercial & Governance Authority Boundary:** AI stages have zero write access to rate cards, approval records, or export endpoints. All monetary math uses `decimal.js` deterministically; final export re-checks permissions, `version_hash`, blockers, and margin exceptions on the server.
5. **Application <-> External Model Provider Boundary:** Gated by `provider_configs.allow_external_inference`, `kill_switch`, `training_opt_out`, and SSRF egress allowlist (`validateOutboundEndpoint`).

## 3. Approval & Export Gate Sequence

```mermaid
sequenceDiagram
  participant Owner as Bid Owner
  participant API as Server API
  participant Ver as Versioning Service
  participant Rev as Reviewers (Tech/Comm/Exec)
  participant Gate as Export Gate

  Owner->>API: Edit requirement / draft / estimate
  API->>Ver: Compute content_hash & create BidVersion
  Ver->>Ver: Mark prior approvals on old hash as INVALIDATED
  Rev->>API: POST /approvals (stage, bidVersionId, versionHash)
  API->>API: Verify role permission + exact current versionHash
  Owner->>API: POST /exports (mode=final, format=pdf|docx)
  API->>Gate: Re-check RBAC, all stages approved, 0 open blockers, margin floor/exception
  Gate-->>Owner: 403 Denied (with reasons) OR 201 Signed Download URL
```
