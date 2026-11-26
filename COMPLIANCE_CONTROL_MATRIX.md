# COMPLIANCE_CONTROL_MATRIX.md — PDPL / NCA / ISO Alignment Matrix

> **Disclaimer:** This matrix tracks engineering and governance readiness objectives. It is **not** a claim of PDPL compliance, NCA ECC/CCC attestation, or ISO/IEC 27001 certification. Applicability depends on customer sector, hosting, contracts, and formal audits.

| Control Domain | Reference | Engineering / Evidence Artifact | Owner (TBD Pre-Prod) | Implementation Status | Review Date |
|---|---|---|---|---|---|
| Tenant Isolation & Access Control | ISO 27001 A.5.15 / A.8.3; NCA ECC 2-2-1 | `src/server/auth/session.ts`, `migrations/postgres/0001_init.sql` RLS, IDOR tests | Engineering Lead | Implemented in MVP (SSO/OIDC pending prod) | 2026-11-26 |
| Cryptographic Hashing & Audit Chain | ISO 27001 A.8.15; NCA ECC 2-12 | `src/server/services/audit.ts` SHA-256 hash chain + `/api/audit` verifier | Security Lead | Implemented in MVP (WORM/SIEM export pre-prod) | 2026-11-26 |
| Secure File Handling & Malware Guard | ISO 27001 A.8.7; NCA ECC 2-5 | `src/server/security/file-guard.ts` + private UUID storage | Engineering Lead | Implemented in MVP (ClamAV ICAP adapter pre-prod) | 2026-11-26 |
| PDPL Data Inventory & DSR Workflow | SDAIA PDPL & Transfer Regs | `PRIVACY.md`, `DATA_RETENTION_AND_DELETION.md`, `/api/admin/dsr` | Legal / DPO | Template ready; **Requires Saudi Counsel Review** | 2026-11-26 |
| Cloud Residency & Subprocessors | NCA CCC; SDAIA Transfer Regs | `deploy/README.md`, `docs/customer/dpa-subprocessor-schedule.md` | Cloud Ops / Legal | **Pending Cloud Vendor & Region Contract Verification** | 2026-11-26 |
| Requirements Traceability | ISO/IEC/IEEE 29148:2018 | `extracted_requirements` stable IDs, source quotes, response matrix | Product Owner | Implemented in MVP | 2026-11-26 |
| Product Quality & Verification | ISO/IEC 25010:2023 | Unit, integration, security, E2E suites (`tests/`) | QA / Engineering | Automated Vitest suite implemented | 2026-11-26 |
| Project & Release Governance | ISO 21502:2020 | `SOW.md`, `RELEASE_CHECKLIST.md`, `ADR/` | Delivery Lead | Implemented for MVP baseline | 2026-11-26 |
