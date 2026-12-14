# Runbook: backup and restore

The application takes no backups itself. Two things must be backed up **together**: the PostgreSQL
database and the storage volume (uploads, logos, exports). A database without its files, or the reverse,
is an incomplete restore.

Commands assume the reference stack (`deploy/docker-compose.yml`). Set once per shell:

```bash
C="docker compose -f deploy/docker-compose.yml"
export MSYS_NO_PATHCONV=1   # only needed in Git Bash on Windows, harmless elsewhere
```

These commands were exercised against the local stack (`compose.yaml`) on 2026-11-26: dump, file archive,
restore, audit verification and health check all succeeded.

Targets (RPO/RTO), schedule, retention and off-site location: `[OWNER TO PROVIDE: backup schedule, retention and location]`.

## Back up

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

# 1. Database (custom format, consistent snapshot)
$C exec -T postgres pg_dump -U postgres -d bidforge -Fc > "bidforge-db-$STAMP.dump"

# 2. Stored files
$C run --rm --no-deps -T --entrypoint tar app -C /data -czf - storage > "bidforge-storage-$STAMP.tgz"

# 3. Sanity check: both files exist and are not empty
ls -l "bidforge-db-$STAMP.dump" "bidforge-storage-$STAMP.tgz"
```

Encrypt both files and move them off the host. They contain tender documents and pricing.

## Restore

Restore into a stopped application so nothing writes during the restore.

```bash
$C stop app

# 1. Database: replace contents with the dump
$C exec -T postgres pg_restore -U postgres -d bidforge --clean --if-exists < bidforge-db-YYYYMMDDTHHMMSSZ.dump

# 2. Stored files: unpack into the storage volume (same-named files are overwritten).
#    For a clean restore, start from a new empty storage volume.
$C run --rm --no-deps -T --entrypoint tar app -C /data -xzf - < bidforge-storage-YYYYMMDDTHHMMSSZ.tgz

# 3. Bring the schema up to the current release (applies only missing migrations)
$C run --rm migrate

# 4. Verify the audit chain of every tenant BEFORE opening to users
$C run --rm migrate npx tsx scripts/verify-audit.ts

# 5. Start and check health
$C start app
curl -fsS http://127.0.0.1:3000/api/health
```

Step 4 prints `OK (<n> events)` per tenant and exits non-zero if any chain is broken. A broken chain after
a restore means the dump was altered or is inconsistent: do not go live on it; treat it as an incident.

If the roles `bidforge_owner` / `bidforge_app` do not exist on the target server (new data volume or
managed database), create them first (`deploy/postgres-init/01-roles.sh`), then restore.

## Restore drill

Do the restore into a separate throwaway stack (different project name and port) on a schedule and record
the result:

```bash
BIDFORGE_HTTP_PORT=3999 docker compose -p bidforge-drill -f deploy/docker-compose.yml up -d
# ...restore steps above with: C="docker compose -p bidforge-drill -f deploy/docker-compose.yml"
docker compose -p bidforge-drill -f deploy/docker-compose.yml down -v
```

Check: login works, a bid opens, a previously uploaded file can be re-processed (proves files match the
database), and the audit verification passes.
