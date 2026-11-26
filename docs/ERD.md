# Entity Relationship Diagram & Database Migrations

Production schema: `migrations/postgres/0001_init.sql` & `0002_company_branding.sql`  
Local demo/test schema: `migrations/sqlite/0001_init.sql` & `0002_company_branding.sql`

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
  BIDS ||--o{ BID_VERSIONS : snapshots
  BID_VERSIONS ||--o{ BID_BRANDING_SNAPSHOTS : freezes_branding
  BIDS ||--o{ SOURCE_FILES : ingests
  SOURCE_FILES ||--o{ EXTRACTED_REQUIREMENTS : yields
  TENANTS ||--o{ KNOWLEDGE_ASSETS : curates
  KNOWLEDGE_ASSETS ||--o{ ASSET_VERSIONS : versions
  BIDS ||--o{ DRAFT_SECTIONS : contains
  DRAFT_SECTIONS ||--o{ DRAFT_VERSIONS : versions
  BIDS ||--o{ ESTIMATES : prices
  BIDS ||--o{ FINDINGS : evaluates
  BIDS ||--o{ APPROVALS : gates
  BIDS ||--o{ EXPORT_ARTIFACTS : renders
  TENANTS ||--o{ AUDIT_EVENTS : chains
  TENANTS ||--o{ RETENTION_POLICIES : configures
  TENANTS ||--o{ PROVIDER_CONFIGS : configures
  TENANTS ||--o{ INCIDENTS_DSR : tracks
```
