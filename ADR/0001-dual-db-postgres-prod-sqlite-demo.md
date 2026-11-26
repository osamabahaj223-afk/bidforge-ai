# ADR 0001: PostgreSQL for Production with `node:sqlite` Local Demo Adapter

## Status
Accepted

## Context
BidForge AI is a multi-tenant B2B SaaS requiring strict tenant isolation (forced Row-Level Security, ACID transactions, native JSONB) in production, while developers and local verification environments need zero-dependency local execution without requiring a live PostgreSQL daemon.

## Decision
- Author canonical production migrations in `migrations/postgres/0001_init.sql` through `0005_hardening_rls_and_roles.sql` with `tenant_id` predicates, `FORCE ROW LEVEL SECURITY` (`USING` + `WITH CHECK`), and a least-privilege `bidforge_runtime` role.
- Implement `DatabaseAdapter` (`src/server/db/adapter.ts`) backed by `pg` (`PostgresAdapter` with `AsyncLocalStorage` scoped tenant context) for production and Node 22 built-in `node:sqlite` (`SqliteAdapter`) strictly for local demo and automated test execution.
- Enforce `if (nodeEnv === 'production' && dbDialect !== 'postgres') throw ...` in `src/server/config.ts` so SQLite cannot run in production.

## Consequences
All SQL queries must use standard SQL compatible with both dialects, always pass explicit `tenant_id` predicates, execute within `runWithTenantContext` / `transaction(fn, tenantId)`, and be verified against a live PostgreSQL instance prior to production release.
