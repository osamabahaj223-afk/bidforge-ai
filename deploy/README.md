# Deployment

Files here:

| File | Purpose |
|---|---|
| `Dockerfile` | Multi-stage image. Target `runner` = the web app (non-root, standalone Next.js, health check). Target `migrator` = one-shot migration job. |
| `docker-compose.yml` | Production-reference single-host stack (no demo data, hardened containers, database not published). |
| `postgres-init/01-roles.sh` | Creates the two application database roles the first time the data volume is initialised. |

For running on a developer machine use `../compose.yaml` (see the root README).

## 1. Database roles

| Role | Used by | Notes |
|---|---|---|
| `bidforge_owner` | `migrate` job and maintenance scripts | Owns the schema, runs DDL. Not subject to Row-Level Security. |
| `bidforge_app` | the web application | No DDL, not an owner, cannot bypass RLS, cannot update or delete audit rows. |

**The web application must only ever be given the `bidforge_app` URL.** Tenant isolation at the database
level depends on it. With a managed PostgreSQL service, create the same two roles yourself using the SQL in
`postgres-init/01-roles.sh`. Apply **all** files in `migrations/postgres/` in order (the `migrate` job
does this); `0005_security_hardening.sql` grants the runtime role its rights and must run after
`bidforge_app` exists.

With `DB_AUTO_MIGRATE=false` (the reference stack) the web process checks its own connection before it
serves anything. It refuses to start, with the reason in the log, if its role is a superuser, has
`BYPASSRLS`, owns any table with tenant data, or if Row-Level Security is off on such a table. There is no
switch to turn this off. Admin → System health shows the same check.

## 2. Start the reference stack

Provide the six required values from your secret store (the stack refuses to start without them):

```bash
export POSTGRES_ADMIN_PASSWORD=...   # superuser, bootstrap only
export BIDFORGE_OWNER_PASSWORD=...   # URL-safe, e.g. openssl rand -hex 32
export BIDFORGE_APP_PASSWORD=...     # URL-safe
export SESSION_SECRET=...            # openssl rand -hex 32
export FILE_TOKEN_SECRET=...         # openssl rand -hex 32, different from SESSION_SECRET
export APP_BASE_URL=https://bids.your-domain.example

docker compose -f deploy/docker-compose.yml config -q      # validate
docker compose -f deploy/docker-compose.yml up -d --build
```

Order of events: `postgres` becomes healthy → `migrate` applies migrations and exits 0 → `app` starts and
its health check (`GET /api/health`) turns healthy. The app listens on `127.0.0.1:3000`
(`BIDFORGE_HTTP_PORT` to change). On its first request (the health check triggers it) the app verifies that every
migration has been applied, and reports unhealthy otherwise.

Role passwords are set only when the data volume is first created. To change them later see
`../RUNBOOKS/key-rotation.md`.

## 3. What you must add around it

- **TLS.** Terminate HTTPS in a reverse proxy in front of the app and forward to `127.0.0.1:3000`. The app
  refuses to start in production with a non-HTTPS `APP_BASE_URL`. Set `TRUSTED_PROXY_HOPS` to the number
  of proxies that append `X-Forwarded-For` (reference default: 1).
- **Storage.** The `storage` volume holds uploads, logos and exports in plain files. Put it and `pgdata`
  on encrypted storage. There is no object-storage adapter.
- **Backups.** None are configured. See `../RUNBOOKS/backup-restore.md`.
- **More than one app instance.** Rate limits and login throttling are kept in the database (migration
  0024), so every instance shares them and a restart does not clear them. The storage volume must still
  be shared between instances.
- **Scheduling.** Run the retention purge on a schedule if you want retention enforced
  (`../DATA_RETENTION_AND_DELETION.md`).
- **Monitoring.** Scrape `/api/health` (anonymous, says only ok or unavailable). Collect container stdout:
  unhandled request errors are written as one JSON line each (`"event":"request.unhandled_error"`, with the
  path, method, route and error digest; no bodies, headers, cookies or query strings, and email addresses
  masked), so a log collector can alert on `"level":"error"`. Admins see the database, schema, runtime
  role, storage, audit chain, file scanning and AI status in Admin → System health
  (`/api/admin/system-health`).
- **File scanning.** The `clamav` service (official ClamAV image) scans every upload after the built-in
  checks (`MALWARE_SCANNER=clamd`, the default here). An infected file is quarantined; a file ClamAV
  cannot scan is refused, so uploads stop if ClamAV is down. It needs about 2 GB of memory (briefly
  double during signature reloads; `CLAMAV_MEM_LIMIT`, default 4g) and outbound HTTPS to
  `database.clamav.net` for signature updates. The first start downloads signatures for several minutes
  before the app starts. Admin → System health shows the ClamAV version and signature date. To run
  without it, set `MALWARE_SCANNER=builtin_heuristic` and start the stack without the `clamav` service
  (`docker compose ... up -d postgres migrate app`).
- **First workspace and admin.** With demo mode off the database starts empty and there is no sign-up
  screen. Create the first workspace with the migration image (schema-owner role):
  `docker compose -f deploy/docker-compose.yml run --rm migrate npx tsx scripts/create-tenant.ts --name "Acme Systems" --slug acme --admin-email admin@acme.example --admin-name "A. Admin" --margin-floor 20`.
  It prints the admin's temporary password once. The margin floor must be given; the tax profile starts
  unconfigured (Requires Authorized Review), the provider starts as the template engine, and the rate card
  starts empty. Further users are added in Admin → Users.

## 4. Container hardening in the reference stack

`app` and `migrate` run as UID 1001 with a read-only root filesystem, all capabilities dropped and
`no-new-privileges`. Writable paths: `/tmp`, `/app/.next/cache` (tmpfs) and the storage volume.

## 5. Residency and compliance

Choice of hosting provider, region, backup location and subprocessors is the owner's and must be
verified contractually before any statement about where data is processed:
**Requires Authorized Review**. `[OWNER TO PROVIDE: hosting provider and region]`
