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
