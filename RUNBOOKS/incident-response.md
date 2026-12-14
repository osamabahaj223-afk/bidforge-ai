# Runbook: security or privacy incident

Who to call, notification duties and deadlines are not defined in this repository:
`[OWNER TO PROVIDE: incident lead, privacy contact and notification procedure]`. Regulatory and customer
notification is **Requires Authorized Review** with counsel.

```bash
C="docker compose -f deploy/docker-compose.yml"
```

## 1. Recognise

Signals that exist today (there is no alerting; someone has to look):

| Signal | Where |
|---|---|
| Audit chain does not verify | Admin → Audit, `GET /api/audit` (`integrity.valid: false`), or `$C run --rm migrate npx tsx scripts/verify-audit.ts` (non-zero exit) |
| `auth.account_locked`, many `auth.login_failed` | Audit log, filter by event type |
| `security.prompt_injection_detected` | Audit log |
| Repeated `export.denied` | Audit log |
| `draft.model_fallback` in bulk | Audit log: model endpoint failing or returning bad output |
| App unhealthy | `$C ps`, `curl http://127.0.0.1:3000/api/health` |

Filter the audit log by type: `GET /api/audit?eventType=auth.account_locked` (roles with `audit:read`).

## 2. Contain

Pick what matches. All of these are reversible.

**A user account is compromised or must be cut off.** Admin → Users → deactivate. Or:

```http
PATCH /api/admin/users
{ "userId": "<id>", "isActive": false }
```

This also ends every session the user has. Use `{"userId": "...", "resetPassword": true}` to issue a new
temporary password, `{"userId": "...", "unlock": true}` to clear a lockout.

**Model provider suspected (bad output, data concern).** Admin → provider settings → kill switch on. This
stops extraction and drafting for that workspace immediately. To stop it for the whole deployment, set
`AI_PROVIDER=demo_deterministic` and restart the app: `$C up -d app`.

**Session secret or all sessions suspected.** Rotate `SESSION_SECRET` ([key-rotation.md](key-rotation.md)):
everyone is signed out.

**Database credential suspected.** Rotate the role password ([key-rotation.md](key-rotation.md)).

**Stop the service entirely.** `$C stop app` (data is untouched).

**Preserve evidence.** Admin → retention → legal hold on for the affected workspace (stops purging and
erasure). Take a backup now ([backup-restore.md](backup-restore.md)) and save the app logs:

```bash
$C logs --no-color app > incident-app-$(date -u +%Y%m%dT%H%M%SZ).log
```

## 3. Investigate

- Export the audit log for the period (`GET /api/audit`, latest 200 events per call; for more, query
  `audit_events` as the schema owner).
- Check whether the audit chain verifies. If it does not, the database was modified outside the
  application; the first broken event ID is reported.
- Cross-workspace exposure: the application role cannot read another tenant's rows (Row-Level Security).
  If exposure is suspected anyway, check which database role the app is using
  (`$C exec app printenv DATABASE_URL | sed 's/:[^:@]*@/:***@/'`): it must be `bidforge_app`.

## 4. Recover

- Fix the cause, redeploy ([deployment-rollback.md](deployment-rollback.md)).
- If data integrity is in doubt, restore the last good backup and verify the audit chain before reopening.
- Re-enable what was switched off; lift legal hold only when counsel agrees.

## 5. Record

Log the incident in Admin → requests register (type "incident"), update it as it progresses, close it
with a resolution note. Then update [THREAT_MODEL.md](../THREAT_MODEL.md) and add a regression test for
the cause.
