# Service levels and status communication (placeholder)

> Nothing here is a commitment. The owner must set targets and tooling before offering the service.

- **Availability target:** `[OWNER TO PROVIDE: availability target]`
- **Recovery objectives (RPO / RTO):** `[OWNER TO PROVIDE: RPO and RTO]`. They depend on the backup
  schedule, which is not part of this repository.
- **Status page:** none exists. `[OWNER TO PROVIDE: status page or customer notification channel]`
- **Maintenance windows:** `[OWNER TO PROVIDE: maintenance window policy]`

What exists in the product today: a health endpoint, `GET /api/health`, returning `{"status":"ok"}` (200)
or `{"status":"unavailable"}` (503) depending on database reachability, and a container health check that
uses it. Uptime monitoring, alerting and error tracking are not included and must be added by the operator.
