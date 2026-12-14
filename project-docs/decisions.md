# Architectural & Product Decisions (`project-docs/decisions.md`)

| ID | Date | Decision | Status | Rationale |
|---|---|---|---|---|
| DEC-001 | 2026-12-13 | Retain Dual-Database Parity (PostgreSQL 16 + SQLite) | **Approved** | PostgreSQL 16 enforces production Row-Level Security (`tenant_isolation_*`); SQLite (`node:sqlite`) enables zero-dependency local demo and fast Vitest runs. Every schema migration (`0001`–`0009`) updates both dialects. |
| DEC-002 | 2026-12-13 | Separate Priced BOQ Items from Contractual Obligations | **Approved** | Mandatory/commercial requirements must never auto-populate priced BOQ lines (`fromMandatoryReqs = 0`). Users explicitly convert an obligation to a BOQ cost item only when justified. |
| DEC-003 | 2026-12-13 | Two-Envelope Technical vs. Commercial Isolation | **Approved** | Technical Proposal and Commercial Proposal maintain separate versions, templates, approvals, and export gates (`inspectTechnicalPriceLeakage` blocks currency/rate leakage on Technical export). |
| DEC-004 | 2026-12-13 | Deterministic Financial Math (`Decimal.js`) | **Approved** | All BOQ totals, EPC cost rollups, markup vs. gross margin scenarios, and 15% VAT calculations run server-side with `Decimal.js`—never by an LLM. |
| DEC-005 | 2026-12-13 | Unified 6-Item Global Nav + 8-Tab Tender Workspace | **Approved** | Aligns UI with complete tender lifecycle (`Dashboard`, `Tenders & Opportunities`, `Company Knowledge`, `Suppliers`, `Compliance & Standards`, `Settings & Admin`) and bilingual EN/AR RTL persistence. |
