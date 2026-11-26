# SLA & Status Page Plan (Placeholder — Commercial Sign-Off Required)

- **Target Availability (Draft):** `[99.9% monthly uptime target excluding scheduled maintenance]`
- **Health Endpoint:** `/api/health` monitored continuously with synthetic checks and alerting.
- **Status Page:** Public/customer status page `[TBD — e.g., status.bidforge.example]` publishing incident updates, maintenance windows, and post-incident summaries.
- **Recovery Targets (Draft):** RPO <= 4 hours, RTO <= 8 hours (validated via `RUNBOOKS/backup-restore.md`).
