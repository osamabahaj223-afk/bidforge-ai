# Data retention and deletion

What the code does today. Retention periods themselves are a legal decision: **Requires Authorized Review**.

## 1. Settings

Per tenant, in `retention_policies` (Admin → retention, or `PATCH /api/admin/settings`):

| Setting | Meaning | Enforced by the purge job? |
|---|---|---|
| `export_days` | Age after which generated PDF/DOCX exports are removed | **Yes** |
| `source_days` | Age after which **superseded** versions of uploaded files are removed | **Yes** (superseded versions only) |
| `derived_days` | Intended age limit for requirements, drafts and run records | **No**, stored only |
| `legal_hold` | Freezes all purging and blocks erasure requests | **Yes** |

## 2. The purge job

```bash
npm run retention:purge              # dry run: prints what would be removed, changes nothing
npm run retention:purge -- --apply   # removes it
```

It is not scheduled by the application. Run it from a scheduler (for example a daily cron job or a
scheduled container) with the same environment as the app. In the local stack:

```bash
docker compose run --rm migrate npx tsx scripts/retention.ts            # dry run
docker compose run --rm migrate npx tsx scripts/retention.ts --apply
```

For each tenant without legal hold it:

1. Deletes export files older than `export_days` from storage and removes their `export_artifacts` rows.
2. For source-file versions that have been **replaced by a newer upload** and are older than
   `source_days`: deletes the stored file, clears the extracted text and marks the row `purged`.
3. Writes one `retention.purged` audit event with the counts and cut-off dates.

It never removes: the current version of a source file, requirements, drafts, estimates, knowledge
assets, approvals or audit events. A tenant under legal hold is skipped entirely.

## 3. Deleting a bid or a tenant

There is no API for deleting a bid or a tenant. Removing a tenant is a database operation by the schema
owner (rows cascade from `tenants`), followed by deleting the tenant's folder in the storage volume.
`[OWNER TO PROVIDE: off-boarding procedure and timescale]`

## 4. Erasure of a person

Covered in [PRIVACY.md](PRIVACY.md) §4: account holders are pseudonymised on request unless a legal hold
is active.

## 5. Backups

The application does not create or expire backups. Deleted data remains in backups until they age out.
`[OWNER TO PROVIDE: backup schedule, retention and location]`. See [RUNBOOKS/backup-restore.md](RUNBOOKS/backup-restore.md).

## 6. Not implemented

Enforcement of `derived_days`, per-bid deletion, scheduled purging inside the app, purge of data inside
backups, per-person search inside documents. No vector index or embeddings exist.
