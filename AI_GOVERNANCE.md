# AI_GOVERNANCE.md — Bounded Agentic AI & Oversight Controls

## 1. Design Principle: Bounded Workflow Orchestrator
BidForge AI does **not** use an unrestricted autonomous agent. Every AI-assisted action runs as a discrete, user-initiated stage (`src/server/services/orchestrator.ts`) with Zod-validated inputs/outputs, token limits (`max_tokens_per_run`), timeouts (15s external HTTP abort), and a tenant-level kill switch (`provider_configs.kill_switch`).

## 2. Stage Permission Matrix

| Stage | Permitted Input | Permitted Output | Tool Boundary | Human Checkpoint |
|---|---|---|---|---|
| Intake Processor | Current bid's scanned file | Parsed pages (`page`, `text`) | Read-only local buffer; no network tools | Confirm OCR fallback pages |
| Requirement Analyst | Framed untrusted page text | Schema-validated requirements JSON | No DB writes to pricing/approvals; no URL fetch | Confirm status, mandatory flag, owner |
| Knowledge Retriever | Current bid terms | Approved, non-expired tenant asset IDs | Tenant-scoped SQL/ACL only; excludes disabled/retired | User toggles asset inclusion per bid |
| Drafting Assistant | Approved asset excerpts + reqs | Single-section grounded draft | No write/export/send/rate-card tools | User edits/accepts; resolves `[NEEDS CONFIRMATION]` |
| Compliance Checker | Bid state + `rule_versions` | Deterministic findings (`blocker`/`warning`) | Deterministic rules only; no legal conclusions | Authorized reviewer resolves blockers |
| Estimator Service | User-selected roles & quantities | Exact totals, VAT, margin, markup | Deterministic `decimal.js` (zero LLM math) | Finance/commercial reviewer sign-off |

## 3. Grounding, Prompt-Injection & Model Policy
- **Prompt Injection Defense:** All document and CRM text passes through `scanAndFrameUntrustedText`. Detected override/exfiltration directives are neutralized and logged as `security.prompt_injection_detected`.
- **Citation & Abstention:** Cited asset/source IDs are checked against accessible tenant records. Unsupported capability or compliance claims carry `[NEEDS CONFIRMATION]`.
- **Training Opt-Out & Fallback:** `training_opt_out` defaults to `true`; `allow_external_inference` defaults to `false`. When external inference is off or unavailable, the deterministic fallback runs and labels outputs `[DEMO MODE — Deterministic Non-AI Grounded Draft]`.
