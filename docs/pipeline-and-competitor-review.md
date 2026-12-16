# Pipeline check and competitor comparison

Reviewed 2026-12-14 against Jawad pipeline 4.2.0, on `master` at `1deadf4` plus pull request 5.

## 1. How closely BidForge AI follows pipeline 4.2

| Pipeline item | Before this change | Now | Where |
|---|---|---|---|
| Kickoff record with `reviewed`, `commit` and `pipeline-version` in the first five lines | Partly: written by hand with an older pipeline; no commit hash or version, so the hooks treat kickoff as outdated | Followed. Header added, profile updated for git and GitHub | `.claude/kickoff.md` |
| Open questions register with `- [ ]` lines | Missing in `docs/`; a table in `project-docs/` the hooks cannot count | Followed. Open items, including the spec-qa findings; answered items moved to Resolved | `docs/open-questions.md` |
| Decisions log with locked decisions | In another folder and format | Followed. Earlier decisions kept as locked | `docs/decisions.md` |
| Pre-launch register | A status summary, not a list of items | Followed. 18 items with area, need and owner | `docs/pre-launch.md` |
| Project CLAUDE.md | Missing (`AGENTS.md` and `.agents/rules/` cover part of it) | Followed. Approved and added | `CLAUDE.md` |
| Spec-qa on the scope document | Not run | Run on `SOW.md`; findings below and in open questions | Section 3 |
| Security review header `result: PASS` or `FAIL` with a commit hash | Not followed: `CONDITIONAL_PASS_LOCAL_SQLITE` and no hash, so the release gate always blocks; several rows out of date | Followed. Honest `FAIL` (High items wait on owner decisions); stale rows updated; focused review of the new feature added | `.claude/security-review.md` |
| Launch check header | Same problem (`CONDITIONAL_PASS_LOCAL_DEMO`) | Followed. Honest `FAIL` (hosting, backups, legal, monitoring open) | `.claude/launch-review.md` |
| Release gate on push to `master`, tags and deploys | Enforced only where the hooks are installed. `.agents/rules/coding-and-verification.md` rule 6 told agents to push without asking | Followed. Rule 6 now allows pushing without asking only to feature branches; `master`, tags, merges and deploys need the owner (D-010) | `.agents/rules/` |
| Changes go through review and sign-off | Followed: pull requests with CI | Followed | GitHub |
| Run in Docker | Followed: `compose.yaml` with a `tools` service; CI builds the image | Followed | `README.md` |
| Never guess; honest claims | Mostly. SOW-03 claims a malware scan adapter that is not wired (Q-014) | Flagged | `SOW.md` |
| MVP and V1 only | SOW uses "Phase 2" | Flagged (Q-012) | `SOW.md` |
| No em dash in documents | About 170 em dashes across Markdown files | Removed from the pipeline files and registers. Others left untouched (`README.md`, `SOW.md`, `AGENTS.md`, `docs/customer/export-limitations.md`) | - |
| ADRs in `docs/adr/` | ADRs are in `ADR/` at the root | Left in place; noted in `docs/decisions.md` | `ADR/` |

What blocks a release under the pipeline today: both reviews say `FAIL` because owner decisions are open (hosting and region, legal pages, residency, backups, monitoring). Nothing in code blocks it.

## 2. Comparison with other bidding apps

Features were read from each product's own website on 2026-12-14. Claims are the vendors' own. "Not stated" means the site did not say either way.

| Feature | BidForge AI | Loopio | Responsive | AutogenAI | Etimad tender CRM for Odoo | GCC tender software (dnetsoft) |
|---|---|---|---|---|---|---|
| Tender intake and requirement extraction | Yes, with page citations | Yes | Yes | Yes | No | Not stated |
| Approved answer library | Yes (knowledge library with lifecycle) | Yes | Yes | Not stated | No | No |
| AI drafting with sources | Yes, bounded, `[NEEDS CONFIRMATION]` flags | Yes | Yes | Yes | No | No |
| Go or no-go scoring | Yes | Partly | Yes | Yes (qualify) | No | No |
| BOQ, pricing, margin and VAT | Yes (exact math) | No | No | No | Yes | Yes (BOQ import) |
| Supplier quotes compared | Yes | No | No | No | Yes | No |
| Review and approval steps | Yes, bound to a version | Yes | Yes | Yes | Not stated | Yes |
| Saudi document checklist, guarantees, Hijri dates | Yes | No | No | No | Partly (Hijri) | No |
| Several key dates per tender (enquiries, site visit, opening, award) | **Added in PR 5** | Yes (deadlines) | Yes (project tasks) | Not stated | Yes (deadline alerts) | Yes (tender calendar) |
| Won or lost result, loss reasons, win rate | **Added in PR 5** | Yes (analytics) | Yes (analytics) | Not stated | Yes (won or lost status) | Not stated |
| Tenders fetched from Etimad automatically | No (SOW Phase 2) | No | No | No | Yes | Yes |
| Deadline reminders by email or chat | No (no email service) | Not stated | Not stated | Not stated | Yes | Not stated |
| CRM, SharePoint and other integrations | No (SOW Phase 2) | Yes (many) | Yes | Not stated | Odoo only | Not stated |
| Project created from a won bid | No | No | No | No | Yes | No |
| SSO and third-party security certification | No (Q-003) | Yes | Yes | Not stated | Not stated | Not stated |

Where BidForge AI is ahead: exact commercial math, two-envelope price leakage checks, Saudi government documents and guarantees, tenant isolation tested on PostgreSQL, and an audit hash chain. None of the global tools covers Saudi submission rules.

Gaps that remain, most useful first:
1. Etimad tender feed (Q-020). Saudi tools lead with it; it is the biggest time saver for local teams.
2. Reminders for key dates by email or chat, as the Etimad CRM does. Needs an email or messaging service (Q-015).
3. Integrations (CRM, SharePoint, Teams). Listed as Phase 2 in the SOW.
4. SSO and a security certification, which enterprise buyers ask for.
5. Turning a won bid into a delivery project.

## 3. Spec-qa of `SOW.md`

The document was not edited. Each finding is an open question until the owner decides.

| Location | Finding | Kind | Question |
|---|---|---|---|
| Section 1, SOW-03 | Lists a malware scan adapter as MVP acceptance; only a heuristic check runs (`src/server/config.ts`, security review #26) | Claim beyond evidence | Q-014 |
| Section 1, SOW-11 | Demo workspace named `Demo KSA IT & Consultancy`; the seed creates "Najd Systems & Advisory" and "Red Sea Engineering Group" | Inconsistent with the code | Q-013 |
| Section 1 | Saudi submission readiness and key dates and bid results are built but not in the scope table | Scope not recorded | Q-012 |
| Section 2 | "Phase 2 Candidates" instead of MVP and V1 | Scope naming | Q-012 |
| Section 2 against security review #20 | Outbound email is out of scope, but password reset by email needs it | Contradiction | Q-015 |
| Whole document | GTPL, PDPL, NCA ECC, CCC, DPIA, ZATCA, CMK/BYOK, DSR used without a glossary | Undefined terms | Q-017 |
| Whole document | Calendar not stated; screens show Gregorian and Hijri | Dates not specified | Q-016 |
| Section 3, items 4 and 5 | Tax and margin sign-off and Arabic template ownership were not in the open questions register | Open items not tracked | Q-010, Q-011 |

## 4. Project CLAUDE.md

Approved by the owner on 2026-12-14 (D-009) and added at the repo root. Built only from the repo; it points to the existing rules instead of repeating them. The text below matches the file.

```markdown
# BidForge AI

Bid and tender workspace for KSA-based IT, engineering and consulting firms: reads tender files, builds the requirement matrix, drafts sourced proposal sections, prices the BOQ, checks Saudi and Gulf submission documents in separate technical and commercial envelopes, runs a step-by-step bid agent that a person reviews, routes approvals and exports.

## Architecture
- Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, Zod 4, decimal.js.
- PostgreSQL 16 in production with Row-Level Security; SQLite (`node:sqlite`) for the local demo and tests. Migrations in `migrations/postgres/` and `migrations/sqlite/`, always both.
- API routes in `src/app/api/`, services in `src/server/services/`, pure logic in `src/lib/`, screens in `src/components/`.
- Decisions: `ADR/` and `docs/decisions.md`.

## Run (Docker only)
- `docker compose up --build` starts the app with demo data.
- `docker compose run --rm tools npm run verify` runs typecheck, lint, tests on SQLite and PostgreSQL, and the build.

## Environments
- Local Docker stack only. Production hosting and region are not decided (`docs/open-questions.md` Q-001).

## Languages
- English and Arabic (right to left), Gregorian and Hijri dates.

## Regulatory scope
- Saudi procurement law (1440H and 1448H), PDPL and NCA questions are open; the app makes no compliance claims (`AGENTS.md` section 2).

## Rules and registers
- Engineering and AI safety rules: `AGENTS.md`, `.agents/rules/`.
- Open questions: `docs/open-questions.md`. Decisions: `docs/decisions.md`. Pre-launch: `docs/pre-launch.md`.
- Reviews: `.claude/kickoff.md`, `.claude/security-review.md`, `.claude/launch-review.md`.
```
