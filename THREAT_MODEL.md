# THREAT_MODEL.md — BidForge AI Threat Model

## 1. Assets to Protect
- Tenant tender documents, pricing/margin data, and proprietary knowledge assets.
- Session credentials, signing keys, and AI provider API keys.
- Integrity of approvals, immutable bid versions, export gates, and audit logs.

## 2. Threat Actors
- Unauthenticated internet attacker.
- Malicious or compromised user in Tenant B attempting cross-tenant access (IDOR).
- Untrusted external tender author embedding indirect prompt injection or malicious payloads inside uploaded RFPs.
- Compromised internal contributor attempting to bypass manager approval or margin floor gates.

## 3. Threats, Mitigations & Residual Risks

| ID | Threat | Attack Vector | Implemented Mitigation | Residual Risk / Next Step |
|---|---|---|---|---|
| TM-01 | Cross-Tenant Data Leak (IDOR) | Supplying Tenant B `bidId` or `assetId` in API/retrieval | Every query scopes by `session.tenantId`; PostgreSQL RLS policies; signed file tokens bound to `tenantId` | Verify RLS under non-superuser DB role in staging |
| TM-02 | Indirect Prompt Injection | Malicious directives inside RFP PDF or CRM notes | Delimiter framing, pattern neutralization (`scanAndFrameUntrustedText`), Zod output schema, zero write/export/egress tools on AI stages, audit logging | Semantic/paraphrased injection remains possible; mitigated by human review + citation verification |
| TM-03 | Malicious File / Archive Bomb | Disguised `.exe`, PDF `/JavaScript`, EICAR, macro `.docx`, or 100:1 ZIP bomb | `inspectUploadedFile` checks extension, magic bytes, binary headers, JS/macros, entry limits, uncompressed byte caps | Wire production ClamAV/ICAP daemon and container-sandboxed parsing |
| TM-04 | Export Gate / Margin Bypass | Calling `/api/bids/:id/exports` directly or editing estimate after approval | Server-side `evaluateExportGate` re-checks RBAC, exact `version_hash`, blockers, and exception signature; material edits invalidate approvals | Require step-up MFA for final export in enterprise SSO rollout |
| TM-05 | SSRF via Provider Config | Admin/attacker entering `http://169.254.169.254` or internal host | `validateOutboundEndpoint` restricts to HTTPS + allowlisted AI hosts + blocks private/link-local IPs | Enforce network-level egress firewall in production VPC |
| TM-06 | Audit Log Tampering | Modifying historical approval/export records | SHA-256 hash chain (`prev_hash` -> `event_hash`) + `verifyAuditChain` | Ship audit stream to WORM / external SIEM in production |
