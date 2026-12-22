# Threat model

## 1. Assets

- Tender documents, pricing and margin data, and each tenant's knowledge library.
- Session secrets, file-token secret, database credentials, model provider key.
- Integrity of approvals, bid versions, the export gate and the audit log.

## 2. Actors

- Unauthenticated internet attacker.
- Authenticated user of another tenant.
- Tender author who plants instructions or malicious content in an uploaded document.
- Insider with a legitimate role who tries to skip review, hide a low margin or self-approve.
- A compromised or misbehaving model endpoint.

## 3. Threats and mitigations

"Tested" means an automated test exercises the control.

| ID | Threat | Mitigation in code | Tested | Residual risk |
|---|---|---|---|---|
| TM-01 | Cross-tenant read or write (IDOR, forgotten filter) | Tenant predicate in every query; parent/child checks; PostgreSQL RLS with `WITH CHECK` on all tenant tables; restricted DB role; tenant-bound download tokens | Yes, including RLS on PostgreSQL | Identity tables (`users`, `memberships`, `tenants`) are outside RLS and rely on explicit scoping. A bug in the migration/owner connection is not covered by RLS. |
| TM-02 | Indirect prompt injection in tenders, CRM notes or knowledge text | Text normalised, known directives neutralised, framed as data, flagged and audited; model has no tools or write access; grounding guardrail on output; human approvals | Yes | Rephrased or novel injections pass the filter. Worst case is misleading draft text that a reviewer must catch; the guardrail does not check that cited evidence supports the sentence. |
| TM-03 | Fabricated or unsupported claims in a draft | Unknown citations rejected; uncited lines marked `[NEEDS CONFIRMATION]`; markers block final export; edits to approved knowledge need re-approval | Yes | A claim with a real but irrelevant citation is not detected automatically. |
| TM-04 | Malicious upload or archive bomb | Byte cap before parsing; allowlist and magic bytes; executable, macro, PDF-JavaScript, EICAR rejection; streamed inflate limits; bounded PNG inflate | Yes | ClamAV scans uploads when `MALWARE_SCANNER=clamd` (production stack default); signature-based, so novel malware may pass. Parsers run in the app process, not a sandbox. |
| TM-05 | Stored XSS via SVG logo or document text | SVG filter on decoded text; logo served with sandbox CSP; escaped preview model; nonce-based page CSP | Yes (filter and escaping) | Inline styles are allowed by CSP. |
| TM-06 | Export or approval bypass | Server-side gate re-checks role, live content hash, blockers and margin rule; approvals invalidated on change; separation of duties | Yes | Collusion between different approvers is out of scope. |
| TM-07 | Hiding a low margin | Cost rates from the approved rate card; manual costs and below-floor margin require executive exception; deterministic arithmetic | Yes | An admin can publish a rate card with wrong costs; rate-card changes are audited. |
| TM-08 | Credential attacks | Per-account and per-address rate limits; 5-miss lockout; generic errors; equalised timing; scrypt | Yes | Limits are per instance. No MFA. Lockout can be used to lock a known user out for 15 minutes. |
| TM-09 | Stolen session cookie | `HttpOnly`, `Secure` over HTTPS, 8-hour expiry; revocation by `session_version` on logout, deactivation, role change, password reset | Yes | No device binding; a stolen cookie works until one of those events or expiry. |
| TM-10 | SSRF through provider settings | External endpoints: HTTPS and fixed host allowlist, no redirects. Local endpoint: server configuration only, must be private/loopback | Yes | No DNS pinning; relies on the allowlist. |
| TM-11 | Audit log tampering | SHA-256 chain over canonical JSON; per-tenant serialised appends; app role cannot update/delete; verification endpoint and script | Yes | The schema owner or a database administrator can rewrite the whole chain. Ship events to external write-once storage for stronger assurance (not built). |
| TM-12 | Leaving demo access open | Demo mode opt-in; demo tenants cannot sign in when off; strong-secret checks at startup | Yes | An operator who sets `ENABLE_DEMO_MODE=true` in production exposes published demo credentials unless `DEMO_USER_PASSWORD` is set. |
| TM-13 | Denial of service | Upload caps, page and archive limits, per-user rate limits, model timeout and response cap | Partly | Drafting and export run in the request; no queue or global concurrency limit. |
| TM-14 | Data sent to an external model unintentionally | Off by default; needs deployment flag, key, allowlisted host and tenant consent; kill switch; setting changes audited | Yes | Once enabled, the provider's handling is contractual: **Requires Authorized Review**. |
| TM-15 | Local stack shared on an office network | Off by default; HTTPS only (Caddy, local certificate), plain HTTP stays on 127.0.0.1; Secure cookies and same-origin checks follow the https address; switching demo off is refused until a real workspace exists; the start file warns while demo mode is on | Yes (configuration and origin checks) | Anyone on that network can reach the sign-in page; with demo mode on they can sign in to the synthetic demo workspaces. The certificate is trusted only after manual install, so users may learn to click through warnings |

## 4. Out of scope for this MVP

Host and network hardening, TLS termination, backup security, physical security, and the security of any
external model provider. These belong to the operator and are listed in [SECURITY.md](SECURITY.md) §4.
