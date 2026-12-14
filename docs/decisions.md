# Decisions log

Every decision and every correction from the project owner is recorded here. Locked items are not changed without the owner's explicit approval.
Bigger architectural decisions also get an ADR in `docs/adr/`. Existing ADRs are in `ADR/` at the repo root.

| ID | Date | Decision | Reason | Source (who decided, where) | Locked |
|---|---|---|---|---|---|
| D-001 | 2026-12-13 | Keep both databases: PostgreSQL 16 for production and SQLite (`node:sqlite`) for local demo and fast tests. Every migration updates both | PostgreSQL enforces Row-Level Security (`tenant_isolation_*`); SQLite needs no setup | Owner, recorded as DEC-001 in the earlier decisions file | yes |
| D-002 | 2026-12-13 | Mandatory and commercial requirements never fill priced BOQ lines on their own; a user converts an obligation to a cost line only when justified | Obligations are not cost items by default | Owner, DEC-002 | yes |
| D-003 | 2026-12-13 | Technical and commercial proposals keep separate versions, templates, approvals and export gates; the technical export is blocked if it contains prices | Two-envelope tenders must not leak prices into the technical envelope | Owner, DEC-003 | yes |
| D-004 | 2026-12-13 | All money math (BOQ totals, EPC rollups, margin, 15% VAT) runs on the server with `decimal.js`, never in a model | Exact, repeatable figures | Owner, DEC-004 | yes |
| D-005 | 2026-12-13 | Six-item main navigation and an eight-step tender workspace, in English and Arabic | Matches the tender lifecycle | Owner, DEC-005 | yes |
| D-006 | 2026-12-14 | Project registers live in `docs/` (open questions, decisions, pre-launch) in the pipeline 4.2 format; the old `project-docs/` copies were merged into them | Pipeline 4.2 hooks and the launch check read `docs/` | Owner asked for the pipeline to be followed (task of 2026-12-14); applied in PR 5 | no |
| D-007 | 2026-12-14 | Our offer price and the winning price on a bid result follow the BOQ cost rule: only roles that can see estimates, commercial or executive approval, or admin see them. They stay out of the audit log | Same sensitivity as BOQ internal costs | Owner approved on 2026-12-14 (PR 5) | yes |
| D-008 | 2026-12-14 | Recording a bid result never blocks on missing details; missing loss reasons, award date or prices show as warnings | Results often arrive in pieces | Proposed in PR 5; needs owner confirmation | no |
| D-009 | 2026-12-14 | The repo has a project `CLAUDE.md` (pipeline 4.2 kickoff Step 4.3) | Keeps every session on the same purpose, run steps and registers | Owner approved on 2026-12-14 (PR 5) | yes |
| D-010 | 2026-12-14 | AI agents may commit and push without asking only to feature branches. `master`, `main`, release and production branches, tags, merges and deploys need the owner, through a reviewed pull request and the release gate | The pipeline requires sign-off and gates releases | Owner chose "feature branches only" on 2026-12-14 (PR 5) | yes |
| D-011 | 2026-12-14 | CI scans every commit for passwords, keys and tokens with gitleaks (pinned version, redacted output); a finding fails the build | Closes security review #42 | Owner approved on 2026-12-14 (PR 5) | yes |
