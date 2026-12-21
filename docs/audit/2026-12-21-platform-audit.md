# BidForge AI platform audit and build plan

Date: 2026-12-21. Code audited: `master` at `4a0ccb1` (PRs 1 to 25 merged).
Asked for by the owner's master development prompt (Part 1 and Part 20, deliverables A to J).
The owner's additional instructions of the same day (configuration, contract types, company roles,
collaborative agents, languages) are planned in `2026-12-21-configuration-and-collaboration-plan.md`,
which updates phases 3 and 4 below.

How this was done: every source module under `src/`, the 17 migrations and the 36 test files were read.
The SQLite suite and the type check were run on this commit:

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm test` (SQLite) | 36 files, 264 passed, 4 skipped (the 4 need local OCR or DWG tools) |
| `npm run test:postgres` | not run in this audit; CI runs it on every pull request |

Status words used below:

- **Working**: backend logic exists, is reachable from the UI or API, and has tests.
- **Partial**: some of the requested behaviour exists; the rest is listed.
- **Missing**: no code found.
- **Not wired**: code exists but nothing calls it outside tests.

Every claim cites the file it rests on. Nothing here says the app is compliant with any law.

---

## A. Existing architecture report

### A.1 Shape

A modular monolith (ADR 0002, `ARCHITECTURE.md`). One Next.js 15 App Router app serves the UI and the
HTTP API. The business rules sit in framework-free services.

| Layer | Where | Notes |
|---|---|---|
| UI | `src/app/*`, `src/components/{bid,admin,ui}` | React 19, Tailwind 4, Najd night and light themes (D-017), English and Arabic RTL, Hijri dates |
| API | `src/app/api/**` (68 route files) | Every route except health calls `requireApiAuth`: Origin check, signed cookie, role and tenant re-read, Zod bodies |
| Services | `src/server/services/*` (37 files) | Parser, OCR, orchestrator, agents, estimator, BOQ, exporter, compliance, audit, privacy |
| Pure logic | `src/lib/*` | Saudi and Gulf catalogues, bid agent rules, BOQ reader, i18n, templates |
| Data | PostgreSQL 16 with Row-Level Security (production), SQLite `node:sqlite` (tests and demo) | 17 migrations, kept in both folders (D-001) |
| Files | Private volume, random keys, tenant prefix | Short-lived signed download tokens |
| Side containers | `dwg-converter` (LibreDWG, no network) | PR 24 |
| CI | `.github/workflows/ci.yml` | Typecheck, lint, SQLite and PostgreSQL tests, build, dependency audit, gitleaks, image checks |

### A.2 Data model (about 60 tables)

- Tenancy and people: `tenants`, `users`, `memberships`.
- Bids: `bids`, `bid_versions`, `bid_key_dates`, `bid_outcomes`, `bid_no_bid_assessments`,
  `bid_tender_analyses`, `bid_submission_profiles`, `bid_submission_items`, `bid_branding_snapshots`,
  `bid_disabled_assets`.
- Documents and requirements: `source_files`, `extracted_requirements`, `citations`, `obligations_register`,
  `contract_risk_findings`.
- Drafting: `draft_sections`, `draft_sections_v`, `draft_versions`, `document_templates`,
  `template_versions`, `industry_pack_configs`.
- Commercial: `estimates`, `rate_cards`, `rate_versions`, `boq_items`, `boq_revisions`, `boq_validations`,
  `suppliers`, `supplier_quotes`, `epc_registers`.
- Governance: `approvals`, `approval_policies`, `export_artifacts`, `findings`, `rule_sets`,
  `rule_versions`, `compliance_standards_registry`, `audit_events`, `retention_policies`, `incidents_dsr`.
- Knowledge: `knowledge_assets`, `asset_versions`, `retrieval_events`, `company_profiles`,
  `company_profile_versions`, `brand_assets`.
- AI: `ai_runs`, `provider_configs`, `ai_provider_keys`, `ai_key_settings`, `ai_agent_keys`,
  `bid_agent_runs`, `bid_agent_steps`, `bid_pipeline_runs`, `bid_pipeline_agents`, `bid_pipeline_messages`,
  `bid_pipeline_activity`.

Full diagram: `docs/ERD.md`.

### A.3 The 20 areas in Part 1

| # | Area | Finding | Evidence |
|---|---|---|---|
| 1 | Frontend | Working. Dashboard, tenders, bid workspace with 8 steps (D-005), knowledge, suppliers, compliance, AI dashboard, admin, account | `src/app`, `src/components/bid/workflow.ts` |
| 2 | Backend | Working. Services behind thin routes | `src/server/services` |
| 3 | Database | Working. Tenant ID on every tenant table, RLS on PostgreSQL (`0005`) | `migrations/` |
| 4 | API | Working. 68 route files, documented in `OPENAPI.yaml` | `src/app/api` |
| 5 | Auth and RBAC | Working. scrypt passwords, HMAC session, MFA for 5 roles, 7 roles | `src/server/auth/session.ts:13-108`, `src/lib/types.ts:3-11` |
| 6 | AI models | Working. Up to 10 encrypted keys (OpenAI, Anthropic, Gemini), per-agent choice, external-inference consent, kill switch. One call, no retry | `src/server/services/llm.ts:184-239`, `ai-credentials.ts` |
| 7 | AI agents | Partial. Two systems: a 6-step bid agent and a 3-agent pipeline. Both deterministic; models only reword. No master controller | `src/lib/bid-agent/*`, `bid-pipeline.ts` |
| 8 | Upload and processing | Working for PDF, DOCX, XLSX, TXT, images, DXF, DWG. ZIP and TIFF are parsed but refused at upload. No CSV or PPTX | `file-guard.ts:13`, `parser.ts:87-99` |
| 9 | OCR and PDF text | Working. unpdf text layer, Tesseract Arabic and English or Gemini Vision per page, quality scoring | `parser.ts:463-515`, `ocr.ts`, `ocr-local.ts` |
| 10 | Word, Excel, PDF | Partial. PDF (pdfkit) and DOCX (docx) for proposals, XLSX for the BOQ only | `exporter.ts`, `exporter-xlsx.ts` |
| 11 | Costing and BOQ | Partial. decimal.js estimator; BOQ reader and validator; manpower helper not wired | `estimator.ts`, `boq.ts`, `boq-parser.ts` |
| 12 | Tender analysis | Partial. Rule-based requirement extraction, key facts by regex, contract risk keywords | `orchestrator.ts:102-322`, `pipeline.ts:375-501`, `contract-risk.ts` |
| 13 | Compliance | Partial. Completeness checks, Saudi checklist, Gulf envelopes. No regulatory versioning, no international framework | `compliance.ts`, `src/lib/saudi-tender`, `src/lib/gulf-tender` |
| 14 | Dashboards | Working. KPIs, AI dashboard, bid intelligence panel | `dashboard-kpis.ts`, `src/app/ai` |
| 15 | Design system | Working. Token-based themes, bundled IBM Plex Sans Arabic | `src/app/globals.css`, D-017 |
| 16 | Env and integrations | Working. `.env.example`, strict config checks, egress allowlist | `src/server/config.ts`, `ssrf.ts` |
| 17 | Errors and logging | Partial. Error boundaries, audit chain, typed failures. No structured app log or monitoring | `src/app/error.tsx`, `audit.ts` |
| 18 | Tests | Working. 264 tests: unit, integration, security, one end-to-end | `tests/` |
| 19 | Security and isolation | Working with one gap: RLS is not forced (`FORCE ROW LEVEL SECURITY` on one table only), so isolation relies on the app using the `bidforge_app` role | `migrations/postgres/0005:25-53`, `0014:38` |
| 20 | Deployment | Partial. Docker compose, non-root image. Hosting and region undecided (Q-001) | `compose.yaml`, `deploy/` |

### A.4 Working, incomplete, broken, missing

**Working and kept as is**

- Tenancy, RLS, RBAC, MFA, hash-chained audit, privacy (DSR, retention).
- Upload guards: magic bytes, EICAR, PDF active-content sanitising, OOXML macros, ZIP bombs, SSRF.
- OCR with quality scoring, Arabic and English.
- Requirement matrix with page and section, review status, risk, section mapping.
- Grounding guardrail: citations must exist, `[NEEDS CONFIRMATION]` on unsupported lines, no prices in
  technical text.
- Separate technical and commercial versions, approvals and export gates, price leakage scan (D-003).
- decimal.js estimator with margin floor and signed exception.
- Saudi submission readiness (1440H and 1448H terms, guarantee and validity dates).
- Gulf envelopes for 7 countries with sourced rules.
- AI keys per agent, activity log, agent discussion mode.

**Incomplete**

- Requirement IDs are `REQ-001`, not typed `TR-`, `CR-`, `LG-`. No clause, evidence or responsible-agent
  fields (`migrations/sqlite/0001_init.sql:174-198`).
- Intelligence panel shows saved bid fields; it is not a report generated from the documents. No
  evaluation method field (`bid-intelligence.ts:45-138`).
- Addendum diff compares lines between same-name versions only, never "modified", not linked to
  requirements (`addendum-diff.ts:16-52`).
- BOQ overheads, contingency and profit are flat amounts, not percentages (`boq.ts:112-146`).
- DOCX export: no page numbers, static table of contents, header and footer only when branding text is set,
  Arabic sets paragraph direction only (`exporter.ts:1187-1300,1393`).
- Knowledge records have no issue date, verification status or jurisdictions (another task is adding
  company documents to the company profile now).

**Broken or misleading**

- The create-bid form always sends `jurisdiction: 'KSA'` and `currency: 'SAR'`
  (`src/components/DashboardClient.tsx:210-213`).
- BOQ Excel export hardcodes VAT at 15% whatever the tax profile
  (`src/app/api/bids/[id]/boq/export-xlsx/route.ts:57`) and writes money as JavaScript floats
  (`exporter-xlsx.ts:52-53,113-123`).
- The BOQ reader strips minus signs and blanks values with more than 4 decimals
  (`boq-parser.ts:71-75`), so credits and fine rates are lost without warning.
- Parser output for tables, sheets and ZIP entries is thrown away after processing
  (`src/app/api/bids/[id]/files/[fileId]/process/route.ts:59-65`).
- `sha256_hash` is stored for every file but never compared, so the same file can be uploaded twice.
- ZIP and TIFF are supported by the parser but refused by the upload allowlist (`file-guard.ts:13`).
- The 3-agent pipeline shows "working" only while the browser request is open; there is no running state
  in the database (`PipelinePanel.tsx:443-455`).

**Missing**

- Manpower costing module (only `computeKsaManpowerBurden`, 7 cost items, used by one test).
- Payment schedule model (only a fixed 20/50/30 draft table marked `[NEEDS CONFIRMATION]`,
  `orchestrator.ts:834-848`).
- Master controller, task register, revision cycles with a limit, retries, escalation.
- Technical against commercial cross-check (headcount, duration, 24/7 against business hours).
- Versioned regulatory sources (version, effective date, retrieved date).
- International framework (World Bank, UNCITRAL, FIDIC, ISO as tender-cited standards).
- New bid configuration (language, industry, client category, contract type, submission structure,
  detail, strategy) and an agent instruction package for the user to approve.
- Six-step response method per requirement.
- Document control, revision history, appendices and confidentiality marking in exports.
- CSV and PPTX reading; PDF table extraction; automatic document classification.
- Readiness dashboard with the 10 indicators of Part 15.

### A.5 Architectural and database limits

- All drafting, agents and exports run inside the HTTP request. Long tenders can time out. No queue.
- Rate limiting is in-memory per process. File storage is a local volume (no object storage adapter).
- Requirements are one flat table; there is no register of evidence, assumptions or deviations.
- Regulatory knowledge is TypeScript constants; changing a rule needs a release.

### A.6 Security issues

| Issue | Severity | Fix phase |
|---|---|---|
| RLS not forced; a connection as the table owner would bypass it | Medium | 8 |
| No real malware scanner (heuristics only; ClamAV ICAP not wired, Q-004, Q-014) | Medium, open question | 8 |
| In-memory rate limit, lost on restart and not shared | Low | 8 |
| Prompt-injection screening is regex-based; fine for framing, not a guarantee | Low, documented | kept |

### A.7 Integration issues

- No Etimad API (Q-020). No SSO (Q-003). OCR endpoint provider undecided (Q-002).
- External AI calls need both consents (D-018); without a key every agent runs on rules, which is
  honest but means no generated prose.

---

## B. Feature gap matrix

| Module | Existing status | Required status | Action | Phase |
|---|---|---|---|---|
| Tender ingestion | Partial: 10 file types, no CSV/PPTX, ZIP blocked, tables dropped, no duplicate check | Production-ready, every format in Part 4, nothing silently discarded | Improve | 2 |
| OCR | Working: Tesseract or Gemini per page, quality score | Production-ready | Keep; add per-page OCR report to intelligence | 2 |
| Document classification | Missing (user picks type) | Automatic with confirmation | Add rule-based classifier | 2 |
| Requirement register | Partial: REQ codes, no clause/evidence/agent | Typed IDs, 13 fields of Part 4 | Extend table and extraction | 2 |
| Tender intelligence report | Partial: panel of saved fields | Generated report, 20 fields, sourced | Add generator and report | 2 |
| Addenda and versions | Partial: same-name versions, line diff | Amendment detection across files, linked to requirements | Improve | 2 |
| Jurisdiction selection | Broken in UI (always KSA) | Saudi, International, comparison; detected and confirmed | Fix and add | 3 |
| Saudi compliance | Partial: checklist, 1440H/1448H terms, hardcoded sources | Versioned sources with effective dates and applicability | Add regulatory registry, keep checklist | 3 |
| International compliance | Missing | Separate framework, applied only when cited | Add | 3 |
| New bid configuration | Missing | Part 5 options and instruction package | Add | 3 |
| Technical proposal | Partial: section catalogues, grounded drafting, TOC (another task is extending it) | Saudi/International × English/Arabic templates, six-step method | Build on the other task once merged | 6 |
| Commercial proposal | Partial: template-built sections | Part 9 templates, client forms preserved | Improve | 6 |
| AI agents | Partial: 3 deterministic agents, no controller | Master controller + 3 agents, revision limit, escalation, audit | Improve (keep the 3 agents) | 4 |
| Tech-commercial reconciliation | Missing | Critical inconsistency raised and blocking | Add | 4 |
| BOQ and costing | Partial: decimal estimator, flat overheads, float XLSX | Deterministic, percentages, reconciled totals | Improve | 5 |
| Manpower costing | Not wired (7 items) | 18 cost items, categories, durations, selling price, VAT | Build on the helper | 5 |
| Payment schedule | Missing | From tender terms, never invented | Add | 5 |
| Document export | Partial: PDF, DOCX, BOQ XLSX | DOCX/XLSX/PDF with control, TOC, page numbers, RTL | Improve | 6 |
| Arabic generation | Partial: UI RTL full, DOCX weak | Full RTL in every format | Improve | 6 |
| Company knowledge base | Partial (another task in progress) | Part 11 fields and isolation | Build on the other task | 6 |
| Bid/no-bid | Working: assessment table and panel | Evidence-backed recommendation, human decides | Extend inputs in phase 3, keep | 3 |
| Readiness dashboard | Partial: export gate, Saudi readiness | 10 indicators, critical fail blocks | Add | 7 |
| Security | Working, RLS not forced | Part 16 | Harden | 8 |

---

## C. Recommended target architecture

Keep the modular monolith, Next.js, PostgreSQL with RLS, decimal.js and the bounded-AI rule (AGENTS.md
3.1). Nothing found justifies a rewrite or a new stack.

Add, in this order:

1. **Tender repository** per bid: the files, the extracted pages and tables (now persisted), the typed
   requirement register, and new registers for evidence, assumptions, deviations and risks. All agents
   read and write through it; it is the "shared, version-controlled tender intelligence repository" of
   Part 6.
2. **Regulatory registry**: data, not code. One row per source version with effective dates, official
   link, retrieval date and verification state. Rules point at a source version.
3. **Master controller service** (`bid-controller.ts`) on top of the existing pipeline: task register,
   state machine, revision cycles with a configurable maximum, escalation to a person, and the
   cross-check engine. Agents stay deterministic first; models stay optional and checked.
4. **Commercial engine** module (`commercial/`): manpower cost model, BOQ costing with percentages, tax
   by tax profile, payment schedule, reconciliation. All decimal.js. One output feeds the customer view
   and a separate internal view.
5. **Document engine** upgrade on the existing exporter: shared document model, then DOCX, PDF and XLSX
   writers with document control, revision history and RTL.
6. **Background jobs** (phase 8): a database-backed job table so long runs leave the request.

---

## D. Database and data model plan

All changes are additive migrations in both `migrations/postgres` and `migrations/sqlite` (D-001), with
tenant ID and RLS policies.

| Migration | Adds | Phase |
|---|---|---|
| 0018 tender intelligence | `extracted_requirements`: `requirement_type` (technical, commercial, legal, administrative), `clause_ref`, `interpretation`, `responsible_agent`, `evidence_text`, `evidence_asset_id`. `source_files`: `doc_class`, `doc_class_confidence`, `duplicate_of`, `tables_json`. New `bid_intelligence_reports` (versioned JSON report with a source per field) | 2 |
| 0019 regulatory registry | `regulatory_sources` (framework, jurisdiction, title, instrument, version, published_on, effective_from, effective_to, official_url, retrieved_on, verification), `regulatory_rules` (source version, clause, rule text, applies_when, verification). `bids`: `framework` (saudi, international, comparison), `language`, `industry`, `client_category`, `contract_type`, `submission_structure`, `detail_level`, `bid_strategy`. New `bid_instruction_packages` (versioned, approved_by, approved_at) | 3 |
| 0020 controller | `bid_controller_tasks` (task code, agent, status, attempt, max_attempts, depends_on), `bid_controller_cycles` (cycle number, max_cycles, findings, escalated), `bid_registers` (assumption, risk, deviation, evidence entries with source) | 4 |
| 0021 commercial engine | `manpower_categories`, `manpower_cost_lines`, `bid_cost_settings` (overhead, contingency, margin as percentages), `payment_milestones` (from tender clause, with source) | 5 |
| 0022 documents | `export_artifacts`: `document_control_json`, `revision`; `bid_revision_history` | 6 |
| 0023 readiness | `bid_readiness_checks` (indicator, status, evidence) | 7 |

Existing columns are kept; old values are mapped (for example `REQ-001` stays readable, new rows get typed
codes).

---

## E. Three-agent communication architecture

Keep the three existing agents and give them the roles in Part 6. Put the Master Controller above them.

```mermaid
flowchart TD
  U[Person] -->|approves instruction package| MC[Master Controller]
  MC -->|tasks| T[Technical Bid Manager<br/>today: Proposal Writer]
  MC -->|tasks| C[Commercial Bid Manager<br/>new: uses commercial engine]
  MC -->|tasks| Q[Compliance and Quality Auditor<br/>today: Compliance Reviewer]
  T <-->|cross-check: headcount, duration, hours, quantities| C
  T --> R[(Tender repository<br/>requirements, evidence, assumptions, risks)]
  C --> R
  Q -->|reads only| R
  Q -->|findings| MC
  MC -->|revision cycle n of max| T
  MC -->|revision cycle n of max| C
  MC -->|unresolved after max| U
  Q -->|critical finding blocks| G[Approval and export gate]
```

Rules:

- The Tender Analyst stays as the controller's first step (reading and facts).
- Each task has an ID, status (pending, running, completed, failed, needs review), attempt count and a
  stored result. Status is written by the server as the work runs, so the UI never shows fake progress.
- A revision cycle is: auditor findings, then fixes by the owning agent, then a fresh audit. The maximum
  is a workspace setting (default 3). After the maximum, open findings go to the person.
- The auditor reads the repository only; it never edits the other agents' output. A critical open
  finding blocks approval and final export until fixed or accepted as a deviation by a person.
- Model calls keep the existing checks and gain a bounded retry (one retry on timeout or 5xx).
- Agents still never send, submit or pay (D-013).

---

## F. Saudi and international regulatory knowledge architecture

Two frameworks, never mixed. A bid has one framework, or "comparison", which shows both side by side
without merging requirements.

**Source records** hold: framework, jurisdiction, instrument (law, regulation, circular, standard,
client rule), title, version, published date, effective from and to, official link, date we read it, and
verification (confirmed from an official text, secondary source only, requires authorized review).

**Rules** point at one source version and a clause, say when they apply (buyer type, tender date,
procurement type, industry), and keep the verification flag. The engine picks the source version that is
in force on the tender's announcement and submission dates, and flags any tender that falls across a
change.

**What is verified today (read on 2026-12-21):**

| Item | What the official text says | Where read |
|---|---|---|
| New Government Tenders and Procurement Law | Published 22/03/1448H (4 September 2026). Art. 111: in force 120 days after publication in the Official Gazette, which is 2 January 2027 if that date is the gazette date. Art. 100 repeals the 1440H law (Royal Decree M/128) | Umm Al-Qura, decisions-and-regulations 4001762 |
| New Implementing Regulations | Published 24/06/1448H (4 December 2026) | Umm Al-Qura, decisions-and-regulations 4002573 (the commencement and transition articles were not readable on that page) |

**Secondary only, so marked "requires authorized review" until the official text is read:**

- Minister of Finance decision number 443 dated 12/06/1448H, 180 articles in 11 chapters, applying from
  2 January 2027 (Al Jubairi law firm summary).
- Payment periods, subcontracting cap of 50%, advance payment up to 10% (same summary).
- What happens to tenders announced before 2 January 2027. The app already notes that the decree keeps
  them under the 1440H law; the regulations' transition article still has to be read.

**International framework** sources to add as records, applied only when the tender or its contract cites
them: World Bank Procurement Regulations for IPF Borrowers and Standard Procurement Documents, UNCITRAL
Model Law on Public Procurement (2011), FIDIC forms (Red, Yellow, Silver books) by name only, ISO 9001,
ISO/IEC 27001, ISO 14001, ISO 45001, ISO 22301 as certificate requirements. The app will not reproduce
FIDIC or ISO text (both are paid, copyrighted documents); it records the clause the tender cites.

No article number goes in unless it was read in the official text.

---

## G. Technical and commercial document template plan

- One template definition per framework × language × envelope: Saudi English, Saudi Arabic,
  International English, International Arabic, each with a technical and a commercial list, using the
  section names in Parts 8 and 9.
- Sections are switched on by the tender: a section the RFP does not ask for is not forced in; a section
  the RFP names is added even if the template lacks it. The existing tender-driven TOC
  (`toc-generator.ts`) and the bilingual contents work in the other task are the base.
- Client forms and price schedules found in the tender are kept as they are and attached, not rebuilt.
- Each technical response uses the six steps of Part 10 (Requirement, Understanding, Proposed solution,
  Implementation, Evidence, Acceptance). Evidence links to an approved knowledge record or shows
  `[NEEDS CONFIRMATION]`.
- Arabic wording is written as procurement Arabic and listed in `docs/arabic-review.md` for a native
  reviewer (Q-011).

---

## H. Commercial calculation engine plan

All in decimal.js on the server, never in a model (D-004).

1. **Manpower model**: categories (role, nationality group, headcount, months), monthly cost items
   (basic, housing, transport, food, medical, iqama and work permit, recruitment, visa, mobilisation,
   demobilisation, air tickets, leave provision, end-of-service, GOSI, payroll admin, uniforms, PPE,
   accommodation, other). Outputs: monthly and annual cost per head and per category, mobilisation cost,
   contract cost, monthly and contract selling price, gross profit, margin, markup, VAT and customer total.
   Rates that depend on law (GOSI shares, end-of-service) are inputs with a default and a source flag,
   not hidden constants.
2. **BOQ costing**: overhead, contingency and profit as percentages of direct cost (amounts still
   allowed), client BOQ quantities and descriptions never changed; our prices sit beside them.
3. **Reconciliation**: line, section and grand totals; BOQ against estimate; manpower against technical
   headcount and duration; VAT against the tax profile. Any mismatch is a finding.
4. **Payment schedule**: milestones only from the tender clause, with the source; if the tender gives
   none, the schedule stays empty and asks.
5. **Excel**: decimal values, live formulas, input cells marked, formula cells locked, internal and
   customer versions, VAT from the tax profile.

---

## I. Development milestone plan

One pull request per phase, each with tests and an end-of-phase report. Phase order follows Part 18.

| Phase | Pull request | Done when |
|---|---|---|
| 1 | This audit | Owner has read it |
| 2 | Tender intelligence and requirement tracing | Typed IDs, clause and evidence fields, duplicate check, classification, persisted tables, CSV and ZIP upload, intelligence report generated from documents with a source per field |
| 3 | Frameworks and bid configuration | Regulatory registry with the verified sources above, jurisdiction fix, framework selection, bid configuration and instruction package |
| 4 | Master controller and three agents | Task register, revision limit, escalation, cross-check, auditor blocks approval |
| 5 | Commercial engine | Manpower model, percentage costing, reconciliation, payment schedule, Excel fixes |
| 6 | Proposal generation | Templates, six-step method, DOCX/PDF document control, page numbers, RTL |
| 7 | Quality and compliance | Readiness dashboard with the 10 indicators |
| 8 | Production readiness | Forced RLS, background jobs, monitoring, docs |

---

## J. Prioritized implementation backlog

| # | Item | Phase | Why first |
|---|---|---|---|
| 1 | Create-bid form sends the chosen jurisdiction and currency | 2 | Broken today |
| 2 | Duplicate upload check by hash | 2 | Data stored, unused |
| 3 | Allow ZIP upload; add CSV reading | 2 | Parser ready, gate blocks |
| 4 | Persist tables from DOCX and XLSX | 2 | Thrown away today |
| 5 | Typed requirement IDs, clause, interpretation, evidence, responsible agent | 2 | Basis for traceability |
| 6 | Rule-based document classification with confidence | 2 | Feeds intelligence |
| 7 | Generated tender intelligence report with a source per field | 2 | Part 4 |
| 8 | BOQ reader keeps negative and fine values, flags them | 2 | Silent loss today |
| 9 | Regulatory registry and verified 1448H dates | 3 | Legal accuracy |
| 10 | Framework selection and bid configuration | 3 | Part 5 |
| 11 | International framework records | 3 | Part 3B |
| 12 | Instruction package for approval | 3 | Part 5 |
| 13 | Controller, task register, revision limit | 4 | Part 6 and 7 |
| 14 | Cross-check engine | 4 | Part 7 example |
| 15 | Auditor finding blocks approval | 4 | Part 6 |
| 16 | Manpower costing model and screen | 5 | Missing |
| 17 | Percentage overheads, reconciliation | 5 | Part 6 |
| 18 | Excel: decimals, tax profile VAT, protection | 5 | Broken today |
| 19 | Payment schedule from tender clauses | 5 | Missing |
| 20 | DOCX page numbers, TOC field, RTL runs and tables | 6 | Part 12 |
| 21 | Document control, revision history, confidentiality | 6 | Part 12 |
| 22 | Template sets and six-step method | 6 | Parts 8 to 10 |
| 23 | Readiness dashboard | 7 | Part 15 |
| 24 | Force RLS, job table, monitoring | 8 | Part 16 |

## Coordination

Another task is moving company documents into the company profile, making expiry dates optional and
building a full bilingual technical table of contents. That work covers part of Parts 8 and 11. This plan
does not touch those files (`toc-generator.ts`, knowledge and company-profile screens and routes) until
it is merged, then builds on it.

## Not decided here (owner)

- Q-021 (which Gulf countries), Q-011 (Arabic reviewer), Q-010 (tax and margin sign-off), Q-005 (legal
  review) still apply. The regulatory registry will show these as open, not as answers.
