# Architecture

Style: a **modular monolith**. One Next.js application serves the UI and the HTTP API; business rules
live in framework-independent services under `src/server/services/`. Chosen because the MVP has one team
and one deployable; the service modules keep the option of splitting later. Decisions are recorded in
[ADR/](ADR/).

## 1. Components

```mermaid
flowchart LR
  Browser["Browser (Next.js App Router UI)"] -->|"HTTPS, signed cookie, Origin check"| API["API routes: auth, RBAC, Zod validation, rate limit"]
  API -->|"tenant-scoped connection"| DB[("PostgreSQL 16 with Row-Level Security")]
  API -->|"random keys, outside web root"| Store["Private file storage (volume)"]
  API --> Guard["Upload guards: type, size, ZIP, SVG"]
  API --> Orch["Orchestrator: bounded stages"]
  Orch --> Rules["Rule-based requirement extraction"]
  Orch --> Tpl["Deterministic draft templates"]
  Orch -.->|"optional, technical sections only"| LLM["Model endpoint (local or allowlisted external)"]
  LLM -.-> Ground["Grounding guardrail"]
  API --> Est["Estimator (decimal.js) and compliance rules"]
  API --> Gate["Export gate"] --> Exp["PDF / DOCX renderer"]
  API --> Audit["Hash-chained audit log"]
```

| Module | Path | Responsibility |
|---|---|---|
| Auth and sessions | `src/server/auth/session.ts` | Session resolution, role permissions, `requireApiAuth` |
| Database | `src/server/db/` | `DatabaseAdapter` interface; PostgreSQL adapter (production) and SQLite adapter (tests) |
| Security guards | `src/server/security/` | Crypto, CSRF origin check, rate limit, upload/logo/ZIP inspection, SSRF allowlist, prompt-injection screening |
| Orchestrator | `src/server/services/orchestrator.ts` | Requirement extraction, knowledge retrieval, section drafting |
| Model access | `src/server/services/llm.ts` | The single bounded model call |
| Grounding | `src/server/services/grounding.ts` | Citation validation and `[NEEDS CONFIRMATION]` marking |
| Estimator | `src/server/services/estimator.ts` | All monetary arithmetic |
| Compliance | `src/server/services/compliance.ts` | Deterministic blockers and warnings |
| Versioning | `src/server/services/versioning.ts` | Content hash, snapshots, approval invalidation |
| Exporter | `src/server/services/exporter.ts` | Export gate, PDF and DOCX rendering |
| Audit | `src/server/services/audit.ts` | Append and verify the hash chain |
| Privacy | `src/server/services/privacy.ts` | Data-subject export/erasure, retention purge |
| Page CSP | `src/middleware.ts` | Per-request script nonce |

## 2. Trust boundaries

1. **Browser → API.** Every route calls `requireApiAuth`: Origin check on mutating requests, signed
   session cookie, user/role/tenant re-read from the database on each request, permission check. Request
   bodies are validated with Zod. The client never supplies tenant, role, cost rate, margin or approval
   state that the server trusts.
2. **Uploaded documents, CRM notes, knowledge text → application.** All of it is untrusted data. Files
   pass `inspectUploadedFile`; text passes `scanAndFrameUntrustedText` before it is used in extraction or
   placed in a model prompt. URLs inside documents are never fetched.
3. **Tenant A ↔ Tenant B.** Two independent layers: explicit `tenant_id` predicates in every query, and
   PostgreSQL Row-Level Security on every tenant-owned table. Stored files are keyed under the tenant ID
   and downloads need a short-lived token bound to tenant and resource.
4. **Model ↔ everything else.** The model receives one prompt and returns text. It has no tools, no
   database access and no network access of its own. Its text is validated before storage. Money, approvals
   and exports are outside its reach by construction.
5. **Application → model endpoint.** A local endpoint must be loopback/private and comes only from server
   configuration. An external endpoint must be HTTPS on a fixed host allowlist and needs deployment-level
   and tenant-level consent. Redirects are not followed. A per-tenant kill switch stops drafting.

## 3. Tenant isolation in the database

Two roles (created by `deploy/postgres-init/01-roles.sh`):

| Role | Used by | Rights |
|---|---|---|
| `bidforge_owner` | migration/seed job, maintenance scripts | Owns the schema; DDL. Table owners are not subject to RLS. |
| `bidforge_app` | the web application | No DDL, not an owner, `NOBYPASSRLS`. `SELECT/INSERT/UPDATE/DELETE` on tables; no `UPDATE/DELETE` on `audit_events`. |

Migration `0005_security_hardening.sql` enables RLS with `USING` and `WITH CHECK` on every table that has
a `tenant_id` column. The policy compares `tenant_id` with the session setting `app.current_tenant_id`.

Request code never uses the root adapter. `requireApiAuth` returns `auth.db`, and `tenantDb(tenantId)`
gives the same thing: a handle whose every statement runs inside a transaction that first sets
`app.current_tenant_id`. A query that forgot its tenant filter therefore still returns only the caller's
rows, and a write into another tenant is rejected.

Exempt from RLS, deliberately: `users`, `tenants` and `memberships`. These identify who the caller is
and which tenant they belong to, which must be answered before any tenant context exists. Queries on them
are always scoped explicitly.

SQLite (tests only) has no RLS; `forTenant` is a no-op there. The whole suite also runs on PostgreSQL.

## 4. Approval and export gate

```mermaid
sequenceDiagram
  participant U as Author
  participant API as API
  participant V as Versioning
  participant R as Reviewers
  participant G as Export gate

  U->>API: Edit requirement / section / estimate / mapping
  API->>V: Recompute content hash, create bid version
  V->>V: Invalidate approvals bound to another hash
  R->>API: POST approvals (stage, bidVersionId, versionHash)
  API->>V: Snapshot first (catches unsnapshotted drift)
  API->>API: Reject stale hash (409); reject second stage by same person (409)
  U->>API: POST exports (final)
  API->>G: Recompute live hash; require all stages on that hash; no blockers; margin rule
  G-->>U: 403 with reasons, or 201 with a short-lived download URL
```

The content hash covers: bid header fields, company profile, template **and template version**,
requirement text/status/response/mapping, section versions, and (commercial) the estimate row. The gate
recomputes it from live data on every evaluation, so a change that bypassed a snapshot still invalidates
approvals.

Blockers for final export: missing approvals, unreviewed mandatory requirements, empty sections,
unresolved `[NEEDS CONFIRMATION]` markers, no estimate (commercial), margin below floor or manually
entered cost rates without a signed executive exception.

## 5. Runtime topology

Local and reference deployments use the same shape: `postgres` → one-shot `migrate` job → `app`
(standalone Next.js server, non-root, health check on `/api/health`), with a volume for stored files.
See [compose.yaml](compose.yaml) and [deploy/docker-compose.yml](deploy/docker-compose.yml).

Not built: background workers or queues (drafting and export run in the request), shared rate-limit
store, object-storage adapter (files are on a mounted volume), SSO.
