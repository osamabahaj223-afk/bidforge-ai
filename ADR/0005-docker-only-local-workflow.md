# ADR 0005: Docker-only local workflow on PostgreSQL

## Status
Accepted (2026-11-26).

## Context
The documented local setup installed Node and dependencies on the host and ran on SQLite. Consequences:
the production database path was never exercised and was broken; behaviour depended on host fonts and
Node version (Arabic PDF output worked only where Windows fonts existed); the container image did not
build. The owner's working rule is that project code runs in containers, not on the host.

## Decision
1. `compose.yaml` at the repository root is the local stack: PostgreSQL 16, a one-shot `migrate` job
   (schema owner), and the app (restricted role), built from the same `deploy/Dockerfile` used for
   production. The app is published on `127.0.0.1:3000` only; the database is not published.
2. A `tools` service (Node 22 image, source bind-mounted, dependencies in a named volume) runs every npm
   script: `docker compose run --rm tools npm run verify`. A throwaway `testdb` service backs the
   PostgreSQL test run.
3. The local stack enables demo mode explicitly; nothing else does.
4. Fonts needed for PDF output are bundled in `assets/fonts/` so output is identical everywhere.
5. `deploy/docker-compose.yml` is the production-reference variant of the same topology with required
   secrets, no demo data and hardened containers.

## Consequences
- One command starts a production-shaped stack; local and production differ in configuration, not shape.
- No host Node installation is needed or documented. Editor tooling that wants `node_modules` on the host
  is the developer's own choice and is not part of the workflow.
- First build takes a few minutes; bind-mounted tooling on Windows is slower than native.
- SQLite remains only as the fast in-process test database.
