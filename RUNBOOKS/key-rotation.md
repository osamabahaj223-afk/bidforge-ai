# Runbook: rotating secrets

Keep secrets in a secret store and inject them as environment variables. Never commit them.
Rotation interval: `[OWNER TO PROVIDE: rotation policy]`. Rotate immediately on suspected exposure.

```bash
C="docker compose -f deploy/docker-compose.yml"
openssl rand -hex 32        # generates one new value
```

| Secret | Effect of rotating | Downtime |
|---|---|---|
| `SESSION_SECRET` | Every user is signed out and must sign in again | Restart only |
| `FILE_TOKEN_SECRET` | Download links issued in the last few minutes stop working | Restart only |
| `bidforge_app` password | None for users | Restart only |
| `bidforge_owner` password | None; used only by the migration job | None |
| `AI_API_KEY` | None | Restart only |

There is no dual-key grace period: the new value takes effect when the app restarts.
`SESSION_SECRET` and `FILE_TOKEN_SECRET` must be 32+ characters and different from each other, or the app
will not start.

## SESSION_SECRET or FILE_TOKEN_SECRET

```bash
export SESSION_SECRET=<new value>        # and/or FILE_TOKEN_SECRET
$C up -d app
curl -fsS http://127.0.0.1:3000/api/health
```

## Database role passwords

The passwords in `deploy/docker-compose.yml` are applied only when the data volume is first created, so
change the role in the database, then the environment.

```bash
# 1. Change the role password (you are prompted; nothing is written to shell history)
$C exec postgres psql -U postgres -d bidforge -c '\password bidforge_app'

# 2. Update the secret in your store / environment, then restart the app with it
export BIDFORGE_APP_PASSWORD=<new value>
$C up -d app
curl -fsS http://127.0.0.1:3000/api/health
```

Same steps with `bidforge_owner` / `BIDFORGE_OWNER_PASSWORD` (no restart needed; the next `migrate` run
uses it). Use URL-safe characters: the password is embedded in a connection URL.

## Model provider key

Revoke the old key at the provider, then:

```bash
export AI_API_KEY=<new value>
$C up -d app
```

## One user's password

Not a secret rotation: Admin → Users → reset password, or `PATCH /api/admin/users`
`{"userId":"<id>","resetPassword":true}`. The temporary password is shown once.

## Afterwards

Record who rotated what and when (not the values). Confirm the old value no longer works.
