# Control matrix

> **This is not a compliance claim.** The "Relevant to" column names framework areas a control may
> *support*. It does not state that any clause is met. Whether PDPL, NCA ECC/CCC, ISO/IEC 27001 or any
> other framework applies, and whether its requirements are satisfied, depends on the customer, the
> hosting, the contracts and an independent assessment: **Requires Authorized Review**. No certification
> or attestation exists for this product.

Status values: **Implemented** = code and an automated test exist. **Partial** = some of it exists; the
gap is stated. **Not implemented** = no code. **Owner decision** = needs a value or contract from the owner.

| Control | Evidence | Status | Gap / note | Relevant to (supports, does not satisfy) |
|---|---|---|---|---|
| Role-based access control, server-enforced | `src/server/auth/session.ts`; security tests | Implemented | No SSO or MFA | Access control topics in ISO/IEC 27001 Annex A and NCA ECC identity and access management |
| Tenant isolation | Query scoping; RLS in `migrations/postgres/0005_security_hardening.sql`; RLS test on PostgreSQL | Implemented | Identity tables exempt by design | Same as above; data segregation |
| Session management and revocation | `session_version`, lockout, rate limits; `tests/security/hardening.test.ts` | Implemented | Rate limits in memory per instance | Authentication topics |
| Audit trail integrity | `src/server/services/audit.ts`; append-only grant; `npm run audit:verify` | Implemented | No external write-once copy; DB admin can rewrite | Logging and monitoring topics |
| Secure file intake | `src/server/security/file-guard.ts`, `upload.ts`, `logo-guard.ts` | Partial | Built-in checks plus ClamAV when `MALWARE_SCANNER=clamd`; no sandboxed parsing | Malware protection topics |
| Deterministic commercial calculation | `src/server/services/estimator.ts`; unit tests | Implemented | Tax profile values need finance sign-off | Not a security framework item; financial control |
| Approval workflow and separation of duties | `approvals` route; export gate; tests | Implemented | Stages are fixed at four | Change approval / segregation of duties topics |
| Grounded drafting | `src/server/services/grounding.ts`; tests | Implemented | Does not verify that evidence supports the claim | AI governance (internal policy) |
| Requirements traceability | Stable codes, source quotes, mapping; tests | Implemented | Rule-based extraction can miss requirements | Requirements engineering practice (ISO/IEC/IEEE 29148 as a reference) |
| Data-subject requests | `/api/admin/dsr`, `/api/account/my-data`, `src/server/services/privacy.ts`; `tests/privacy-controls.test.ts` | Partial | Self-service copy, name correction and deletion request; 30-day reply date tracked. Account holders only; no per-person search in documents; identity checks and replies are outside the product | Personal-data rights topics (PDPL), subject to counsel |
| Breach register and 72-hour clock | `/api/admin/dsr` incidents; `src/lib/privacy/deadlines.ts`; tests | Partial | Tracks awareness time, the 72-hour notice and who was told; the report to SDAIA is made outside the app | PDPL breach notification, subject to counsel |
| Transfers outside the Kingdom | Workspace opt-in under a recorded notice; Saudi Arabia only setting; `src/server/services/data-protection.ts`, `llm.ts`; tests | Partial | No SCCs or risk assessment in the product; external OCR is an operator switch (`OCR_ALLOW_EXTERNAL`) | PDPL transfer regulation, subject to counsel |
| Privacy notice and record of processing | `/privacy`; Admin, Privacy (draft record download) | Partial | Describes the software; legal policy text and lawful basis come from counsel | PDPL transparency and records, subject to counsel |
| Retention enforcement | `npm run retention:purge`; test | Partial | Exports and superseded source versions only; `derived_days` not enforced; not scheduled by the app | Data retention topics, subject to counsel |
| Encryption in transit | HSTS header; `Secure` cookie over HTTPS | Partial | TLS is terminated by the operator's proxy, not by the app | Cryptography topics |
| Encryption at rest | None in the application | Not implemented | Operator must use encrypted volumes / managed database | Cryptography topics |
| Secrets management | Startup validation of secrets; `.env.example` placeholders | Partial | No integration with a secret manager; rotation is manual | Key management topics |
| Vulnerability management | `npm audit` in CI; lockfile | Partial | No SAST/DAST; no penetration test | Vulnerability management topics |
| Backup and restore | `windows/BACKUP-BIDFORGE.bat`, `scripts/backup-crypto.mjs`; `tests/security/backup-crypto.test.ts`; runbook | Partial | Encrypted backup on demand on the Windows stack; no schedule, no off-site copy by the app, restore is manual | Business continuity topics |
| Monitoring and alerting | `/api/health`; structured stdout logs | Partial | No metrics, alerting or error tracking | Monitoring topics |
| Hosting region and subprocessors | None | Owner decision | `[OWNER TO PROVIDE: hosting provider, region, subprocessors]` | Data residency / cloud topics (NCA CCC, PDPL transfer rules), subject to counsel |
| Privacy notice, terms, DPA | Templates in `docs/customer/` | Owner decision | Legal text must come from counsel | PDPL, subject to counsel |

Review owner and date for each row: `[OWNER TO PROVIDE: control owners and review cadence]`.
