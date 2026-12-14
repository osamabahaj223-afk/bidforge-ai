# Release checklist

A release is a push to the main branch, a tag, a published image or a production deployment.

## Gates (all must be true)

- [ ] `docker compose run --rm tools npm run verify` passes after the last change
      (typecheck, lint, tests on SQLite, tests on PostgreSQL, build).
- [ ] `docker compose run --rm --no-deps tools npm audit --omit=dev --audit-level=high` reports nothing.
- [ ] `.claude/security-review.md` says `result: PASS` for the release commit (pipeline security review, full mode).
- [ ] `.claude/launch-review.md` says `result: PASS` for the release commit (pipeline launch check).
- [ ] `docker build -f deploy/Dockerfile --target runner .` succeeds and the container reports healthy.
- [ ] [CHANGELOG.md](CHANGELOG.md) updated; version bumped in `package.json`.

## Configuration of the target environment

- [ ] `ENABLE_DEMO_MODE` is not set. No demo tenants exist in the database.
- [ ] `SESSION_SECRET` and `FILE_TOKEN_SECRET` are random, different, 32+ characters, held in a secret store.
- [ ] `APP_BASE_URL` is the HTTPS origin; TLS is terminated in front of the app; `TRUSTED_PROXY_HOPS` matches the proxy chain.
- [ ] The app uses the `bidforge_app` database role; migrations ran as `bidforge_owner`; `DB_AUTO_MIGRATE=false`.
- [ ] Database is not reachable from the internet and requires TLS.
- [ ] Storage volume and database are on encrypted, backed-up media; a restore was tested
      ([RUNBOOKS/backup-restore.md](RUNBOOKS/backup-restore.md)) and `npm run audit:verify` passed afterwards.
- [ ] The retention purge is scheduled, or the decision not to schedule it is recorded.
- [ ] If a model provider is enabled: provider, region and terms approved (**Requires Authorized Review**).

## Owner sign-offs (cannot be done by engineering)

- [ ] Legal/privacy review of [PRIVACY.md](PRIVACY.md), customer terms, privacy notice and DPA.
- [ ] Finance sign-off of tax profiles, rate cards and margin floor.
- [ ] Hosting region, subprocessors and backup location confirmed.
- [ ] Independent security assessment completed, findings resolved or accepted by a named owner.
- [ ] Support, incident and on-call contacts filled in ([docs/customer/support-escalation-policy.md](docs/customer/support-escalation-policy.md)).
