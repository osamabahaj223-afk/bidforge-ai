# Pre-launch register

Everything production needs that is not required to keep building. Collected from day one so it can be shared with management and closed before launch.
The launch-check skill reads this file.

| ID | Item | Area (security, infra, legal, ops, content, store) | Needed for (UAT, production) | Owner | Status |
|---|---|---|---|---|---|
| P-001 | Hosting: provider, KSA region, domain, HTTPS, staging separate from production (Q-001) | infra | UAT | Founder | open |
| P-002 | Terms and Conditions and Privacy Policy pages, with real contacts (Q-009) | legal | production | Founder, legal | open |
| P-003 | Saudi legal and privacy review (PDPL, NCA) and data residency sign-off (Q-005) | legal | production | Legal | open |
| P-004 | Real malware scanner (ClamAV) wired for uploads (Q-004) | security | production | Engineering, ops | built (clamd over TCP, deploy stack); verify on the production server |
| P-005 | Encrypted object storage for uploads and exports, secrets in a vault | security | production | Ops | open |
| P-006 | Shared store (for example Redis) for rate limits and lockout counters before running more than one instance | security | production | Engineering | open |
| P-007 | Automated, encrypted backups and a rehearsed restore | ops | production | Ops | open |
| P-008 | Uptime monitoring, error tracking and alerting | ops | production | Ops | open |
| P-009 | Deploy step in CI and a rehearsed rollback on staging | ops | UAT | Engineering | open |
| P-010 | Branch protection on `master` with required CI checks | security | UAT | Founder | open |
| P-011 | Secret scan over the git history and in CI (Q-008) | security | production | Engineering | closed: gitleaks found no leaks in any commit on 2026-12-14; CI scans every commit |
| P-012 | Arabic PDF output checked inside the Linux container | content | UAT | Engineering | open |
| P-013 | OCR provider for scanned tenders (Q-002) | infra | production | Engineering | open |
| P-014 | Password reset path: email service, SSO or admin-only (Q-015) | security | production | Founder | open |
| P-015 | Browser tests for login, approval and export; accessibility check (axe) | ops | UAT | Engineering | open |
| P-016 | Licence scan and SBOM generated at release | legal | production | Engineering | open |
| P-017 | Tax profile, margin floor and exception authority signed off (Q-010) | content | production | Finance | open |
| P-018 | PostgreSQL with Row-Level Security tested in CI | security | UAT | Engineering | closed: CI runs the full suite on PostgreSQL 16 (passed on `1deadf4`) |
| P-019 | Legal review of the Gulf country rules (bonds, validity, envelopes, local content) for each country sold to (Q-021, Q-022) | legal | production | Legal | open |
