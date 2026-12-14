# ADR 0003: Enforced Row-Level Security with two database roles and tenant-scoped connections

## Status
Accepted (2026-11-26). Supersedes the RLS part of ADR 0001.

## Context
Tenant isolation relied on every query remembering `WHERE tenant_id = ?`. Row-Level Security policies
existed for some tables but did nothing: the application connected as the table owner (and in the compose
file as a superuser), which bypasses RLS, and most queries never set the tenant context. About sixteen
tenant-owned tables had no policy. One forgotten filter would have leaked data across tenants with no
backstop.

## Decision
1. **Two roles.** `bidforge_owner` owns the schema and runs migrations and seeding. `bidforge_app` is the
   only role the web process uses: no DDL, not an owner, `NOBYPASSRLS`
   (`deploy/postgres-init/01-roles.sh`). RLS is not `FORCE`d, so the owner can still migrate and seed.
2. **RLS on every tenant table**, generated from the catalogue: any table with a `tenant_id` column gets a
   policy with `USING` and `WITH CHECK` comparing it to `current_setting('app.current_tenant_id', true)`
   (`migrations/postgres/0005_security_hardening.sql`).
3. **Tenant-scoped connections.** `DatabaseAdapter.forTenant(tenantId)` returns a handle whose every
   statement runs in a transaction that first sets the tenant context. `requireApiAuth` hands routes that
   handle; request code does not use the root adapter.
4. **Identity tables are exempt**: `users`, `tenants`, `memberships`. They answer "who is this and which
   tenant are they in", which must be known before a tenant context can exist (login, session lookup).
   Access to them is scoped explicitly in code.
5. **Append-only audit log** for the runtime role (`UPDATE`/`DELETE` revoked on `audit_events`).
6. **The web process does not migrate** when `DB_AUTO_MIGRATE=false`; a one-shot job does, as the owner.
7. **Both dialects are tested.** The suite runs on SQLite and on PostgreSQL, where the harness connects the
   application as `bidforge_app`. A dedicated test asserts that unfiltered queries see nothing outside
   the tenant and that cross-tenant writes are rejected.

## Consequences
- Explicit tenant filters stay (defence in depth, and SQLite has no RLS).
- Each scoped statement costs extra round trips (`BEGIN`, set context, statement, `COMMIT`). Acceptable at
  MVP scale; revisit with per-request transactions if latency matters.
- The PostgreSQL adapter normalises result types (booleans, bigints, timestamps, JSON) to match SQLite so
  one code path serves both.
- Operators must provision two roles and must never give the app the owner URL.
- A bug in code that runs as the owner (migrations, seed, maintenance scripts) is not covered by RLS.
