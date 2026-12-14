# Data model

Schema source of truth: `migrations/postgres/` (production) mirrored by `migrations/sqlite/` (tests).

| Migration | Adds |
|---|---|
| `0001_init` | Tenants, users, memberships, policies, bids, files, requirements, knowledge, drafts, estimates, findings, approvals, exports, audit, DSR register |
| `0002_company_branding` | Company profiles and versions, brand assets, document templates and versions, branding snapshots |
| `0003_templates_and_mapping` | Template metadata, section numbering/optional flag, requirement-to-section mapping columns |
| `0004_dual_proposal_documents` | `document_type` on versions, sections, approvals, findings and exports; per-document status and template columns on bids |
| `0005_security_hardening` | `users.failed_login_count`, `locked_until`, `session_version`; unique requirement code per bid; RLS on every tenant table; grants for the runtime role (PostgreSQL only) |

Every table below except `tenants`, `users` and `schema_migrations` carries `tenant_id`. On PostgreSQL
all of those except `memberships` have a Row-Level Security policy.

```mermaid
erDiagram
  TENANTS ||--o{ MEMBERSHIPS : has
  USERS ||--o{ MEMBERSHIPS : belongs_to
  TENANTS ||--o{ RETENTION_POLICIES : configures
  TENANTS ||--|| PROVIDER_CONFIGS : configures
  TENANTS ||--o{ APPROVAL_POLICIES : configures
  TENANTS ||--o{ RATE_CARDS : prices_with
  RATE_CARDS ||--o{ RATE_VERSIONS : versions
  TENANTS ||--o{ RULE_SETS : rules
  RULE_SETS ||--o{ RULE_VERSIONS : versions

  TENANTS ||--o{ COMPANY_PROFILES : brands
  COMPANY_PROFILES ||--o{ COMPANY_PROFILE_VERSIONS : versions
  COMPANY_PROFILES ||--o{ BRAND_ASSETS : logo
  TENANTS ||--o{ DOCUMENT_TEMPLATES : templates
  DOCUMENT_TEMPLATES ||--o{ TEMPLATE_VERSIONS : versions

  TENANTS ||--o{ BIDS : owns
  BIDS }o--o| COMPANY_PROFILES : uses
  BIDS }o--o| DOCUMENT_TEMPLATES : laid_out_by
  BIDS ||--o{ BID_VERSIONS : snapshots
  BID_VERSIONS ||--o{ BID_BRANDING_SNAPSHOTS : freezes
  BIDS ||--o{ SOURCE_FILES : ingests
  SOURCE_FILES ||--o{ EXTRACTED_REQUIREMENTS : yields
  BIDS ||--o{ EXTRACTED_REQUIREMENTS : tracks
  BIDS ||--o{ DRAFT_SECTIONS : contains
  DRAFT_SECTIONS ||--o{ DRAFT_VERSIONS : versions
  DRAFT_VERSIONS ||--o{ CITATIONS : cites
  BIDS ||--o{ AI_RUNS : records
  AI_RUNS ||--o{ RETRIEVAL_EVENTS : retrieved
  BIDS ||--o{ ESTIMATES : prices
  RATE_VERSIONS ||--o{ ESTIMATES : cost_basis
  BIDS ||--o{ FINDINGS : evaluates
  BIDS ||--o{ APPROVALS : gates
  BID_VERSIONS ||--o{ APPROVALS : bound_to
  BIDS ||--o{ EXPORT_ARTIFACTS : renders
  BID_VERSIONS ||--o{ EXPORT_ARTIFACTS : of_version

  TENANTS ||--o{ KNOWLEDGE_ASSETS : curates
  KNOWLEDGE_ASSETS ||--o{ ASSET_VERSIONS : versions
  BIDS ||--o{ BID_DISABLED_ASSETS : excludes
  KNOWLEDGE_ASSETS ||--o{ BID_DISABLED_ASSETS : excluded_in

  TENANTS ||--o{ AUDIT_EVENTS : chains
  TENANTS ||--o{ INCIDENTS_DSR : tracks

  BIDS ||--o| BID_SUBMISSION_PROFILES : "tender country and envelope facts"
  BIDS ||--o{ BID_AGENT_RUNS : reviewed_by_agent
  BID_AGENT_RUNS ||--o{ BID_AGENT_STEPS : proposes
```

Notes:

- **Immutable history.** `bid_versions`, `draft_versions`, `asset_versions`, `rate_versions`,
  `template_versions`, `company_profile_versions` and `estimates` are insert-only in application code;
  "current" pointers live on the parent row.
- **Approvals** store `bid_version_id` and `version_hash`; they count only while that hash equals the
  live content hash.
- **`audit_events`** rows carry `prev_hash` and `event_hash`. The runtime database role may insert and
  read them, not update or delete.
- **`citations`** exists in the schema; current code stores a draft's citations in
  `draft_versions.citations_json`.
- JSON columns are `JSONB` on PostgreSQL and `TEXT` on SQLite; the adapter returns both as JSON text.
- No vector or embedding tables exist.
- **`bid_agent_runs` / `bid_agent_steps`** (migration `0012`): one row per agent step with its proposed
  output, the person's decision (`accepted` or `skipped`), note and time. `UNIQUE(run_id, step_key)`.
