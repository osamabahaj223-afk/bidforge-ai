# Entity Relationship Diagram & Database Migrations

Production schema: `migrations/postgres/0001_init.sql`, `0002_company_branding.sql`, `0003_templates_and_mapping.sql`, `0004_dual_proposal_documents.sql`, `0005_hardening_rls_and_roles.sql`  
Local demo/test schema: `migrations/sqlite/0001_init.sql` through `0004_dual_proposal_documents.sql`

```mermaid
erDiagram
  TENANTS ||--o{ MEMBERSHIPS : has
  USERS ||--o{ MEMBERSHIPS : belongs_to
  TENANTS ||--o{ COMPANY_PROFILES : brands
  COMPANY_PROFILES ||--o{ COMPANY_PROFILE_VERSIONS : versions
  COMPANY_PROFILES ||--o{ BRAND_ASSETS : stores_logo
  TENANTS ||--o{ DOCUMENT_TEMPLATES : templates
  DOCUMENT_TEMPLATES ||--o{ TEMPLATE_VERSIONS : versions
  TENANTS ||--o{ BIDS : owns
  BIDS ||--o{ BID_VERSIONS : "snapshots (technical & commercial)"
  BID_VERSIONS ||--o{ BID_BRANDING_SNAPSHOTS : freezes_branding
  BIDS ||--o{ SOURCE_FILES : ingests
  SOURCE_FILES ||--o{ EXTRACTED_REQUIREMENTS : "yields & maps to doc_type/section"
  TENANTS ||--o{ KNOWLEDGE_ASSETS : curates
  KNOWLEDGE_ASSETS ||--o{ ASSET_VERSIONS : versions
  BIDS ||--o{ DRAFT_SECTIONS : "contains (technical & commercial)"
  DRAFT_SECTIONS ||--o{ DRAFT_VERSIONS : versions
  BIDS ||--o{ ESTIMATES : prices
  BIDS ||--o{ FINDINGS : "evaluates per doc_type"
  BIDS ||--o{ APPROVALS : "gates per doc_type (SoD)"
  BIDS ||--o{ EXPORT_ARTIFACTS : "renders per doc_type"
  TENANTS ||--o{ AUDIT_EVENTS : "chains canonical JSON"
  TENANTS ||--o{ RETENTION_POLICIES : configures
  TENANTS ||--o{ PROVIDER_CONFIGS : configures
  TENANTS ||--o{ RATE_CARDS : defines
  RATE_CARDS ||--o{ RATE_VERSIONS : versions
  TENANTS ||--o{ RULE_SETS : defines
  RULE_SETS ||--o{ RULE_VERSIONS : versions
  TENANTS ||--o{ INCIDENTS_DSR : "register tracking"
```
