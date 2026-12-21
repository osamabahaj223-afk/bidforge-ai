# Configuration, contract types, company roles, collaborative agents and languages

Date: 2026-12-21. Extends `docs/audit/2026-12-21-platform-audit.md` with the owner's additional master
instructions of the same day (dynamic configuration, contract-type catalogue, company and business
relationships, collaborative agents, language controls, acceptance tests A to F). Nothing in the first
plan is dropped; phases 3 and 4 grow and change order slightly.

Answers section 9 of those instructions, items 1 to 10.

---

## 1. Current architecture assessment (what exists for these topics)

| Topic | What the code has today | Evidence |
|---|---|---|
| Bid configuration | One create-bid dialog: title, customer, reference, deadline, response language (en, ar, bilingual), one "practice" (`bidType`, default `IT_SI`), company profile, two templates, CRM notes. Jurisdiction and currency are sent as fixed values `KSA` and `SAR`. Gulf country, bid bond, validity and two-envelope are set later in the submission profile. No change history of these choices | `src/components/DashboardClient.tsx:141-230`, `src/lib/types.ts:60-75`, `migrations/*/0012_gulf_envelopes_and_bid_agent.sql` |
| "Illustrative product configuration" screen | Not found in the repository. The only "Illustrative" text is in the investor deck (`docs/deck/build-deck.cjs:415`). It may be on a deployed site or in a deck slide; it is treated here as the create-bid dialog, which is the configuration the code has | search of `src/` and `docs/` |
| Contract type | One free-text `bidType` and industry packs (IT/SI, manpower, EPC/construction, consulting). EPC register has a contract model field. No catalogue, no multi-select, no separation from pricing model | `src/lib/proposal-templates/industry-packs.ts`, `src/app/api/bids/[id]/epc/route.ts` |
| Company relationships | One company profile per bid (`bids.company_profile_id`). No parties, roles, JV, consortium, subcontractor or related-party model | `migrations/*/0002_company_branding.sql` |
| Agents | Three agents in the pipeline: Tender Analyst, Proposal Writer, Compliance Reviewer. Discussion mode runs all three at once and exchanges three fixed rounds of server-written messages (`bid_pipeline_messages`), a model may reword. Each agent then proposes, and a person accepts or skips. No commercial agent, no statuses beyond idle/proposed/accepted/skipped/failed, no questions to the person inside the discussion, no decision records, runs inside the HTTP request | `src/server/services/bid-pipeline.ts:1212-1383`, `migrations/*/0013`, `0015` |
| Languages | Interface: English or Arabic per user, switch in the header, saved on the user (`preferred_language`) and a cookie. Output: one `response_language` per bid (en, ar, bilingual). Pages record their detected script. No separate agent, per-document, source or report language | `src/components/AppShell.tsx:184`, `src/app/api/account/preferences/route.ts`, `src/lib/types.ts:67`, `src/server/services/parser.ts` |

## 2. Configuration gaps and proposed improvements

| Need (instructions) | Gap | Change |
|---|---|---|
| Dynamic, project-specific configuration | Fixed dialog, single values, two fixed hidden values | A versioned **bid configuration** with sections that can each be set, left unknown or skipped, multi-select where it fits, custom entries, and follow-up questions shown only when an earlier answer makes them relevant |
| Detect from documents, ask only what is missing | Only Gulf facts are detected, in the bid agent | Use the tender intelligence report (PR 28) to pre-fill sections as "detected" with the file and page; the person confirms. Conflicts and critical gaps become questions |
| Change during the project with tracking | No history | Every save is a new configuration version with who, when and a note. A change that affects approved documents marks them for review through the existing approval invalidation |
| No forced fields | Title, customer, reference, deadline are required | Keep only title required at creation. Everything else can be added later; readiness checks report what is still unknown |
| Never one config for all tenders | `bidType` drives templates | Templates and packs are suggested from the configuration, never forced; several industries and contract types can apply |

## 3. Contract-type catalogue and data model

Six separate dimensions, never interchangeable:

| Dimension | Values (initial, extensible) | Selection |
|---|---|---|
| Legal contract type | Categories A to D and F of the instructions: 19 services and manpower types, 11 technology and software, 9 supply and procurement, 13 construction, engineering and EPC (FIDIC-based only "where applicable"), 8 other and custom | Multi-select, plus custom entries |
| Commercial pricing model | Category E: fixed price or lump sum, time and materials, cost plus, unit rate or schedule of rates, milestone-based, output-based, performance-based, retainer, recurring subscription, hybrid, reimbursable expenses, provisional sums | Multi-select, plus custom |
| Procurement method | Open tender, limited tender, invited bid, RFQ, RFP, RFI, ITT, two-envelope, single-envelope, negotiated, framework procurement, direct award, two-stage, reverse auction, other | Multi-select; checked against the tender report and the framework |
| Delivery model | In-house, outsourced, subcontracted, JV or consortium, hybrid, other | Multi-select |
| Duration and renewal | Duration (months or years), start, renewal options, extension periods | Structured fields, any can be unknown |
| Payment structure | Advance, monthly in arrears, milestone, on delivery, retention, other; percentages only as written in the tender | Multi-select with source |

Stored as codes from `src/lib/configuration/catalogue.ts` (English and Arabic labels) plus custom
entries `{ code: 'custom', label }`. Every value keeps its origin: `user`, `detected` (with file and
page) or `confirmed`.

Data model (migration 0020, both databases, RLS):

- `bid_configurations`: `id, tenant_id, bid_id, version, config_json, change_note, changed_by, created_at`.
  `bids.configuration_version` points at the current one. `config_json` is validated by a Zod schema.
- Field shape inside `config_json`: `{ state: 'set' | 'unknown' | 'skipped', values: [...], origin, evidence? }`.

## 4. Company and business relationship model

- `bid_parties`: `id, tenant_id, bid_id, name, company_profile_id (nullable, our own companies only),
  roles (multi: bidding company, contracting entity, end client, project owner, beneficiary, main
  contractor, subcontractor, JV member, consortium member, technology partner, delivery partner, supplier,
  related company, authorised signatory), relationship_to_bidder (independent, parent, subsidiary, group
  company, related party, sister company, affiliate, JV, consortium, strategic partner, main contractor
  and subcontractor, employer and service provider, client and supplier, local and international partner,
  manufacturer and authorised distributor, reseller and end customer, custom), relationship_status
  (stated by the user, supported by evidence, unconfirmed), evidence_note, credential_scope`.
- Roles belong to the bid, not to the company, so one organisation can be bidder in one project and
  subcontractor in another.
- Rules enforced on the server:
  - Related-party status is never set by detection; detection can only suggest, and it stays
    "unconfirmed" until the person confirms.
  - Knowledge records (certificates, references, financials) carry the owning company profile. Drafting
    and agents use a record only for the party that owns it. Using another party's record needs an
    explicit basis recorded by the person (for example "JV agreement lets us cite the partner's ISO
    certificate"), and the proposal then names the party it belongs to.
  - Confidential company information is never copied between parties.
  - Tender clauses on conflicts of interest, related parties, JV and consortium eligibility and
    subcontracting limits are surfaced as compliance findings for the person.

## 5. Collaborative multi-agent architecture

Build on the existing discussion mode, do not add a parallel system.

- **Roles.** Master Bid Controller (the server orchestration that owns the run), Agent 1 Technical Bid
  Manager (today's Proposal Writer, widened), Agent 2 Commercial Bid Manager (new; uses the commercial
  engine), Agent 3 Legal, Compliance and Quality Auditor (today's Compliance Reviewer, widened). The Tender
  Analyst becomes the controller's reading step and feeds the shared context.
- **Shared context.** Tender intelligence report, requirement register with trace codes, configuration,
  parties, evidence records and the current drafts and estimate. Every agent reads the same version.
- **Structured messages** (extends `bid_pipeline_messages`): `kind` = finding, question, challenge,
  answer, proposal, agreement, disagreement, escalation, decision; `about` = requirement trace codes,
  sections, BOQ lines or parties; `evidence`; `status`.
- **Topics, not chatter.** A discussion opens only on a trigger the server can see, for example:
  technical headcount, hours or duration differs from the estimate; a technical item has no cost line; a
  contract clause on payment, liability, penalty, retention or guarantee affects the price; a compliance
  gap on a requirement the technical agent answered; a party role or credential question. No trigger, no
  message.
- **Statuses** per topic and per agent: Reviewing, Discussion required, Awaiting another agent, User
  input required, Revision required, Validating, Agreed, Blocked, Approved. Stored in the database and
  updated as the server works, so the screen shows real progress only.
- **Bounded cycles.** Each topic allows at most N exchanges (workspace setting, default 3). Unresolved
  after N, or a material disagreement, becomes "User input required" with both positions and their
  evidence.
- **The person in the loop.** The person can answer a question, add an instruction, accept one
  position or override with a reason; each is a decision record in the audit log.
- **Gate.** Final document generation and approval wait while a critical topic is open, unless the person
  records it as an accepted deviation.
- **Collaboration workspace screen.** Topics with their status, the exchange, the evidence, proposed
  changes, decisions, open items and approval requests, filterable by agent and status.
- Agents still never send, submit, pay or change data without a person's acceptance (D-013), and money
  is still computed by the server (D-004).

## 6. Language and localisation architecture

| Setting | Where it lives | Default |
|---|---|---|
| Interface language | User preference (exists: English or Arabic, header switch) | Browser or last choice |
| Agent discussion language | Bid configuration | Interface language |
| Technical proposal language | Bid configuration, per document (en, ar, bilingual) | From tender language |
| Commercial proposal language | Bid configuration, per document | From tender language |
| Compliance matrix and reports | Bid configuration (en, ar, bilingual) | Interface language |
| Source language | Detected per page (exists) and shown per file; never changed | Detected |

Rules:

- Changing the interface language never changes a document.
- Changing a document's output language on a document that has approvals asks for confirmation, creates
  a new version and invalidates the approvals through the existing versioning.
- No outside translation service is used for client documents (owner's rule); Arabic wording comes from
  the built-in templates and catalogues, and model text only where a model is already allowed.
- "Bilingual" for the interface is not a separate mode: screens are English or Arabic. Bilingual applies
  to documents and reports, where side-by-side columns are useful. Other interface languages can be added
  later as catalogues.

## 7. UI and UX plan

- Create-bid dialog becomes a short start (title, optional files) and opens the bid on a new **Project
  setup** step with collapsible sections: jurisdiction, languages, industries, client category, company
  and relationships, contract types, pricing models, procurement method, delivery model, duration and
  renewal, payment structure, proposal requirements, detail, strategy, instructions.
- Each section shows chips for multi-select, "Add your own", "Not known yet" and "Skip", and a detected
  value with its source and a Confirm button.
- Follow-up questions appear only when relevant (for example, consortium members only when "consortium"
  is chosen; FIDIC only when a construction type is chosen).
- A history panel lists configuration versions with who and what changed.
- The agents step gains the collaboration workspace (topics, statuses, exchanges, decisions).
- All new text through `tr()`, with Arabic entries and RTL layout.

## 8. Backend and database changes

| Migration | Content | Phase |
|---|---|---|
| 0020 configuration | `bid_configurations`, `bids.configuration_version`, `bid_parties`, language fields in config | 3a |
| 0021 regulatory registry | `regulatory_sources`, `regulatory_rules`, bid framework selection | 3b |
| 0022 collaboration | `bid_agent_topics` (trigger, status, cycle, max_cycles), message kind and status on `bid_pipeline_messages`, `bid_decisions` | 4 |
| later | commercial engine, documents, readiness as in the first plan | 5 to 8 |

APIs: `GET/PUT /api/bids/[id]/configuration` (PUT creates a version, needs `bid:write`), `GET
/api/bids/[id]/configuration/history`, `GET/POST/PATCH/DELETE /api/bids/[id]/parties`, collaboration
endpoints under the existing pipeline route.

## 9. Testing and acceptance criteria

Each acceptance test becomes an automated test against the API (SQLite and PostgreSQL):

| Test | Automated check | Phase |
|---|---|---|
| A. Multiple contract types | Save manpower supply + managed services as contract types and time and materials as pricing model; read back; types and pricing stay in their own fields; a pricing code is refused as a contract type | 3a |
| B. Related companies | Add parent, subsidiary and subcontractor with roles; related-party status stays unconfirmed until the person confirms; a subsidiary's certificate is not used for the parent without a recorded basis; agents open topics on credentials, delivery, pricing and contract responsibility | 3a and 4 |
| C. Collaborative agents | A technical plan with more engineers than the estimate opens a commercial topic; a contract clause opens a compliance topic; unresolved after the cycle limit becomes "User input required"; final generation waits | 4 |
| D. Dynamic configuration | Change a government IT tender to a private managed-services opportunity; a new version is saved, requirements, files and drafts stay, history shows both | 3a |
| E. Language switching | Interface Arabic, agent discussion English, technical proposal bilingual; each setting is read back independently; an approved document is not retranslated without confirmation | 3a (settings), 6 (outputs) |
| F. Uncertain information | A tender that names no contract type or contracting entity leaves those fields "unknown" and lists them as questions; nothing is filled in | 3a |

## 10. Implementation sequence and dependencies

1. **Phase 2** (PR 28): tender intelligence, needed to pre-fill the configuration.
2. **Phase 3a**: configuration, contract catalogue, parties and relationships, language settings,
   create-bid fix (jurisdiction and currency). Tests A, D, E (settings), F.
3. **Phase 3b**: regulatory registry and Saudi and international frameworks, using the configuration's
   jurisdiction. Depends on 3a.
4. **Phase 4**: controller, commercial agent, collaboration topics and workspace, cycle limits, gate.
   Depends on 2, 3a and the cost model of phase 5 for the commercial agent's checks; the cross-check uses
   the existing estimate first and switches to the full engine when phase 5 lands. Tests B (agents), C.
5. **Phase 5**: commercial engine. **Phase 6**: documents and per-document output language (test E
   outputs). **Phase 7**: readiness. **Phase 8**: production.

Dependencies outside the code: native Arabic review (Q-011), legal review of related-party and JV rules
(Q-005), and where the "illustrative product configuration" screen lives.
