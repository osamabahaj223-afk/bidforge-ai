# BidForge AI — Scope of Work & Implementation Backlog (MVP Release 1)

**Status:** Discovery / MVP Build Specification (Not a legal opinion or certification statement)  
**Target Market:** KSA-based IT agencies, engineering consultancies, systems integrators, professional services firms, and B2B service providers  
**Product Promise:** *"A sourced first draft, ready for your experts to review."*

---

## 1. MVP Scope & Acceptance Matrix

| ID | Capability | MVP Acceptance Criteria | Verification Method |
|---|---|---|---|
| SOW-01 | Multi-Tenant Auth & RBAC | Authenticated sessions with HTTP-only signed cookies; tenant isolation enforced in DB queries & API layer; roles (`admin`, `bid_owner`, `contributor`, `technical_reviewer`, `commercial_reviewer`, `executive_approver`, `auditor`). | Unit + Integration + IDOR security tests |
| SOW-02 | Bid Workspace & Dashboard | Create/list bids scoped to tenant; track customer, opportunity, jurisdiction, deadline, language, currency, confidentiality, readiness indicators, and next action. | Integration + E2E test |
| SOW-03 | Secure Tender Intake & Parsing | Upload allowlisted PDF/DOCX/XLSX/TXT; verify actual magic bytes, size/page limits, ZIP-bomb bounds, malware scan adapter; private UUID storage outside webroot; parse requirements, dates, evaluation criteria, deliverables, commercial terms with page/section citations; distinguish source text from model inference; re-upload versions & marks downstream stale. | Unit + Security (malicious file / bomb) + Integration tests |
| SOW-04 | Requirement / Response Matrix | Stable IDs (`REQ-001`..), category, mandatory flag + confidence, deadline, source citation quote, review status (`unreviewed`, `compliant`, `partial`, `exception`, `clarification`, `not_applicable`), owner assignment, response notes. | Integration + E2E test |
| SOW-05 | Knowledge Library & ACL Retrieval | Lifecycle (`draft`, `review`, `approved`, `retired`), tags, version, provenance, confidentiality, expiry; retired/expired excluded by default; conflict surfacing; user can disable source per bid; retrieval strictly limited to tenant & permitted assets. | Unit + Integration + Cross-tenant security test |
| SOW-06 | Grounded Section Drafting | Scoped bounded runs per user action; every capability/compliance claim carries verified citation or `[NEEDS CONFIRMATION]` flag; prompt-injection defense treating uploaded content as untrusted data; scoped section regeneration with diff; English LTR & Arabic RTL-ready layout. | Security (prompt injection) + Integration + RTL UI check |
| SOW-07 | Deterministic Estimator & Commercial Controls | `decimal.js` server-side math; configurable SAR default & rate cards; explicit gross margin `(sell - cost) / sell` vs markup; configurable VAT/tax profile marked `requires_confirmation` until reviewed; below-floor blocks final export unless authorized exception signed. No universal 22% or fixed GTPL rule hard-coded. | Unit (pricing/tax/margin) + Export gate tests |
| SOW-08 | Compliance Checker & Readiness | Rule-based checklist against configurable rulesets with source/version/rationale; legal/regulatory checks advisory requiring human resolution. | Integration test |
| SOW-09 | Version-Bound Approvals & Export Gate | Configurable approval stages bound to immutable `bid_version` + `version_hash`; material edits invalidate affected approvals; final PDF/DOCX export re-checks permissions, version, approvals, blockers, and exceptions server-side; pre-approval export carries draft watermark. | Integration + Security (gate bypass) + E2E test |
| SOW-10 | Tamper-Evident Audit & Admin Console | Append-only hash-chained `audit_events` for intake, extraction, edits, approvals, policy changes, exceptions, exports, and security events; admin UI for users, roles, rate cards, rulesets, retention, AI provider/region config, DSR export/deletion. | Unit (hash verification) + Integration test |
| SOW-11 | Demo Mode & Synthetic Fixtures | Clearly labeled synthetic demo workspace (`Demo KSA IT & Consultancy`) with fictional RFP, fictional knowledge assets, and deterministic demo fallback marked as non-AI sample output. Zero real customer data. | E2E test |
| SOW-12 | Company Profiles & Branded Export Snapshots | Multiple versioned legal-entity/brand profiles; validated & sanitized PNG/JPEG/SVG logos stored privately (remote URLs rejected); sensitive CR/Tax identifiers hidden by default; non-final cover/header/footer preview; frozen `BidBrandingSnapshot` on approved versions so profile edits never mutate historical exports. | Integration & security tests (`company-branding.test.ts`) |

---

## 2. Explicitly Out of MVP Scope (Phase 2 / Never)

- **Phase 2 Candidates:** External CRM connectors (Salesforce/HubSpot/Dynamics), M365/Google Drive/SharePoint connectors, Etimad API integration, CAD/BIM/P&ID drawing takeoff, Arabic-first automated translation, CMK/BYOK, single-tenant on-prem packages.
- **Not In Scope:** Autonomous bid submission, outbound email sending, contract signing, legal advice, certifying PDPL/NCA/ISO compliance, or generic model training on customer data.

---

## 3. Open Decisions Requiring Customer / Legal / Security Sign-off

1. Cloud provider, exact KSA region, backup residency, and subprocessor DPA execution.
2. PDPL Controller/Processor roles, DPIA completion, and transfer impact assessment if external inference is enabled.
3. Customer-specific NCA ECC 2-2024 / CCC applicability and enterprise SSO (OIDC) provider details.
4. Tax profile sign-off (ZATCA VAT applicability), margin floor policy, and exception approval authority.
5. Arabic translation quality owner and approved legal/commercial proposal templates.
