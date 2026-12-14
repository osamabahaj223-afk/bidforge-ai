# Runbook: deployment and rollback

```bash
C="docker compose -f deploy/docker-compose.yml"
```

## Before deploying

1. CI is green for the commit (`.github/workflows/ci.yml`), or locally:
   `docker compose run --rm tools npm run verify`.
2. The release gates in [RELEASE_CHECKLIST.md](../RELEASE_CHECKLIST.md) are met.
3. Take a backup ([backup-restore.md](backup-restore.md)). Migrations are forward-only; a backup is the
   only way back across a schema change.
4. Read the new files in `migrations/postgres/` for this release. Note whether any is destructive.

## Deploy

Tag images with the release so the previous one stays available:

```bash
export BIDFORGE_IMAGE_TAG=<new-version>      # e.g. the git tag or short SHA

$C build                                     # builds bidforge-ai:<tag> and bidforge-ai-migrator:<tag>
$C up -d                                     # runs `migrate` first, then replaces `app`
$C ps                                        # app must be "healthy"; migrate "exited (0)"
curl -fsS http://127.0.0.1:3000/api/health   # {"status":"ok"}
```

Smoke test: sign in, open a bid, generate a draft preview export.

If `migrate` exits non-zero, `app` is not started and the old container keeps running. Read
`$C logs migrate`. Each migration file is applied in its own transaction, so a failed file leaves no
partial changes.

## Roll back

**Application only (no migration in the release, or the migration is backward compatible):**

```bash
export BIDFORGE_IMAGE_TAG=<previous-version>
$C up -d --no-build app
curl -fsS http://127.0.0.1:3000/api/health
```

An older image runs against a newer schema as long as the change was additive: its start-up check only
requires that the migrations it ships with have been applied.

**Across a schema change that the old version cannot run on:** there are no down-migrations. Stop the app,
restore the pre-deploy backup ([backup-restore.md](backup-restore.md)), then start the previous image tag.
Data written since the backup is lost; say so in the incident record.

Do not edit production data or schema by hand to "fix" a failed release.

## Not available

Release signing, image scanning, blue/green or canary deployment, and automatic rollback are not set up.
