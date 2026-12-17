# Security & AI Safety Rules

1. **Tenant Isolation:** Every query, mutation, vector lookup, file read, and export MUST filter by the authenticated session's `tenantId`. Never accept `tenantId`, `userId`, `role`, `margin`, or `approvalState` as trusted values from client payloads.
2. **Upload Defense:** Enforce extension allowlist (`.pdf`, `.docx`, `.xlsx`, `.txt`, `.png`, `.jpg`, `.jpeg`), max byte size, max page count, max image pixels, magic-byte inspection, ZIP-bomb decompression ratio/entry limits, and malware scan adapter before storing with a random UUID outside webroot.
3. **Indirect Prompt Injection Defense:** Wrap all untrusted document text in strict delimiters, strip/flag injection directives (e.g., instructions to ignore policy, reveal secrets, or change pricing), validate AI outputs with Zod, and verify every returned citation ID against the current tenant's accessible records.
4. **No SSRF / Arbitrary Egress:** Never fetch URLs extracted from uploaded tenders or knowledge assets. External AI provider calls may only target explicitly allowlisted HTTPS endpoints configured by an admin when `allow_external_inference` is enabled.
5. **Tamper-Evident Audit Logging:** Record security-relevant and workflow events in `audit_events` with SHA-256 hash chaining (`prev_hash` -> `event_hash`). Redact secrets and sensitive payloads from application logs.
