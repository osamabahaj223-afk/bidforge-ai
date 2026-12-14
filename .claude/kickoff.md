reviewed: 2026-12-14
commit: 8329bfc
pipeline-version: 4.2.0

# Project Kickoff: BidForge AI (v1.1)

First kickoff: 2026-12-13 with an older pipeline (claude-pipeline-v2). Updated to pipeline 4.2.0 on 2026-12-14: Step 1 facts that changed (git and GitHub), and Step 4 setup (registers in `docs/`, spec-qa of `SOW.md`). The project CLAUDE.md is proposed in `docs/pipeline-and-competitor-review.md` and waits for approval (`docs/open-questions.md` Q-006). Earlier decisions are kept.

## Project profile

| Question | Answer |
|---|---|
| Languages / frameworks | TypeScript 5.8, Next.js 15 (App Router), React 19, Tailwind CSS 4, Zod 4, decimal.js, `pg`, `node:sqlite`, pdfkit, docx, exceljs, unpdf |
| Size | Medium: about 160 source/doc files, about 15k lines of TypeScript |
| Frontend | Yes, Next.js/React client components (`src/components`) |
| Runnable app with dev server | Yes, web app; runs locally in Docker (`docker compose up --build`) |
| Fast-moving third-party APIs | Yes, Next.js 15, React 19, Tailwind 4, Zod 4 |
| Security-sensitive | Yes, authentication, RBAC, multi-tenant data, personal data, file uploads, commercial pricing, optional model inference; intended for client delivery |
| Greenfield or existing | Existing codebase (MVP), being revised |
| Version control / remote | Git, hosted on GitHub (`osamabahaj223-afk/bidforge-ai`), default branch `master`. GitHub Actions CI runs typecheck, lint, tests on SQLite and PostgreSQL, build, dependency audit and a container image build |
| Already installed | No MCP servers found on PATH; none of SkillSpector, uv, Graphify, gitleaks, semgrep, trivy. Design skills already present in `~/.claude/skills` (redesign-skill, taste-skill and others) |

## Tool decision table

| Tool | Status | Reason for this project | Scope | Needs from owner |
|---|---|---|---|---|
| 1. SkillSpector | Recommend | Required gate before installing any other tool that runs local code. Not installed (`skillspector --help` fails; `uv` is also missing) | Global | Approval to install `uv` and SkillSpector |
| 2. Context7 | Recommend | The project sits on Next 15, React 19, Tailwind 4 and Zod 4, all of which changed recently. Remote MCP, runs no local code | Global | Approval; optional API key for higher rate limits |
| 3. agent-skills | Skip | The repo already has its own enforced workflow (`AGENTS.md`, `.agents/rules`, `npm run verify`, this pipeline) | - | - |
| 4. Graphify | Skip | Medium-size repo; the graph and its hook would add overhead | - | - |
| 5. anti-slop | Skip | A primary UI tool is already active (see redesign-skill), never stack | - | - |
| 6. ui-skills | Skip | Same conflict | - | - |
| 7. 21st-dev Magic | Skip | Same conflict; also needs an API key | - | - |
| 8. Reticle | Skip | Playwright (below) covers runtime checks; Reticle edits build config and agent files | - | - |
| 9. Strix | Recommend (on demand) | Security-sensitive multi-tenant app; worth one run against the local stack before any client pilot | On demand | Approval, plus an LLM API key; target is the local stack only |
| 10. Chisle | Skip | Default skip (token compression not requested) | - | - |
| 11. Karpathy guidelines | Recommend | Rules file only, no local code; matches "change only what is asked" | Global | Approval |
| 12. GitHub MCP | Revisit | The repo is now on GitHub. Not installed; changes reach GitHub as pull requests today | - | Owner decides whether to install it |
| 13. Playwright MCP | Recommend | Critical browser flows (login, drafting, approvals, export) have API-level tests only. This session used a throwaway Playwright *container* for screenshots; the MCP would make browser E2E repeatable | Project | Approval |
| 14. UI UX Pro Max | Skip | Same conflict as 5–7 | - | - |
| 15. Serena | Skip | Medium repo; plain search is enough | - | - |
| 16. Repomix | Skip | Only needed to hand the whole repo to an external reviewer | On demand | - |
| 17. Beads | Skip | `.claude/*.md` review files are enough for a project this size | - | - |
| 18. Firecrawl MCP | Skip | No scraping need | - | - |
| 19. RTK | Skip | Default skip | - | - |
| redesign-skill (already installed) | Active | Used as the single primary UI tool for the UI/UX revision | Global (pre-existing) | - |

Scanners named in the security checklist (gitleaks, semgrep, trivy, checkov, OWASP ZAP) are not installed either. They can be run as containers with no host install; that still counts as bringing in a new tool, so it is listed under "Needs decision" in `.claude/security-review.md`.

## What happens next (automatic once the pipeline is installed globally)

- Editing a security-sensitive file triggers a focused `pipeline-security-review`.
- Release commands (push to main, tags, deploys, publish, `docker push`) are blocked until `.claude/security-review.md` and `.claude/launch-review.md` both say `result: PASS` for the current code.

Note: the pipeline (`jawad-pipeline-v4.2.zip`) runs as hooks on the owner's machine. Where it is not installed, its checklists are followed by hand. To activate the hooks: unzip it and run `py install.py`, then restart Claude Code.
