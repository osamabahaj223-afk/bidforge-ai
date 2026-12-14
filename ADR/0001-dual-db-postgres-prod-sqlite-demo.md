# ADR 0001: PostgreSQL for Production with `node:sqlite` Local Demo Adapter

## Status
Accepted

## Context
BidForge AI is a multi-tenant B2B SaaS requiring strict tenant isolation (Row-Level Security, ACID transactions, pgvector readiness) in production, while developers and automated verification environments need zero-dependency local execution without requiring a live PostgreSQL daemon.

## Decision
- Author canonical production migrations in `migrations/postgres/0001_init.sql` with `tenant_id` predicates and PostgreSQL RLS policies.
- Implement a clean `DatabaseAdapter` interface (`src/server/db/adapter.ts`) backed by `pg` (`PostgresAdapter`) for production and Node 22 built-in `node:sqlite` (`SqliteAdapter`) strictly for local demo and automated test execution.
- Enforce `if (nodeEnv === 'production' && dbDialect !== 'postgres') throw ...` in `src/server/config.ts` so SQLite can never accidentally run in production.

## Consequences
All SQL queries must use standard SQL compatible with both dialects and always pass explicit `tenant_id` parameters.

## Update (2026-11-26)
- The original implementation was never run on PostgreSQL and did not work there (boolean literals written
  for SQLite). Fixed; the full test suite now runs on both databases (`npm run test:postgres`).
- The local demo now runs on PostgreSQL in Docker (ADR 0005). SQLite remains for the fast test run only.
- Row-Level Security in `0001_init.sql` covered only some tables and was not enforced at runtime.
  Superseded by ADR 0003 and migration `0005_security_hardening.sql`.
- pgvector is not used; nothing depends on it.
