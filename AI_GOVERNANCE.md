# AI_GOVERNANCE.md — Bounded Workflow Orchestrator & Truthful Model Scope

## 1. Exact Scope of Deterministic Logic vs. Model Calls
BidForge AI does **not** deploy unrestricted autonomous agents and never invokes a model for pricing, approvals, or export gating. Each workflow stage in `src/server/services/orchestrator.ts` runs only on explicit user action:

| Stage | Calls an AI Model? | Mechanism & Inputs | Output & Guardrails |
|---|---|---|---|
| Intake Processor (`parser.ts`) | **No (Deterministic)** | Local PDF (`unpdf`), OOXML (`docx`), XLSX (`exceljs`), UTF-8 text parsing + stubbed `OcrAdapter` | Bounded page/byte limits; OCR fallback clearly tagged |
| Requirement Analyst | **No (Deterministic Rules)** | Rule-based English/Arabic requirement regex extraction (`deterministic_parser` / `deterministic-rule-extractor-v1`) | Deduplicated per `source_file_id`; Zod schema validated; `ai_runs` logs `externalModelCalled: false` |
| Knowledge Retriever | **No (SQL Keyword/ACL)** | SQL query filtered strictly by `tenant_id`, `lifecycle_status = 'approved'`, `av.approved_by IS NOT NULL`, expiry, and bid disable flags | Excludes draft/edited-unapproved/expired/retired assets; surfaces conflict warnings |
| Drafting Assistant | **Opt-In Only** (`demo_deterministic` default) | When `allow_external_inference=true`, `training_opt_out=true`, endpoint passes SSRF check, sends ONLY scoped requirement snippets + approved asset excerpts to `openai_compatible` or `gemini` | Structured JSON citation verification; ungrounded/unconfirmed outputs tagged `[NEEDS CONFIRMATION]` |
| Compliance Checker & Estimator | **No (Deterministic)** | `decimal.js` arithmetic against server-side approved `rate_versions` costs + rule checks | Final export blocks open blockers, unresolved `[NEEDS CONFIRMATION]`, missing citations, and unapproved margin exceptions |

## 2. Grounding, Prompt-Injection & Zero-Training Policy
- **Prompt Injection Defense (English & Arabic):** `scanAndFrameUntrustedText` strips hidden bidirectional control characters, frames untrusted tender/CRM text in delimiters, neutralizes English & Arabic override/exfiltration/bypass directives, and logs `security.prompt_injection_detected`.
- **Mandatory Citations & Confirmation Gate:** External AI drafts and Technical sections require at least one accessible verified `source_file` or approved `knowledge_asset` citation (`citations_json`), and **any** unresolved `[NEEDS CONFIRMATION]` marker acts as a server-side final export blocker (`compliance.ts`).
- **Default No-Training Guarantee:** External inference is off by default (`allow_external_inference=false`) and blocked if `training_opt_out` is `false`. No customer tender or knowledge data is transmitted to external AI providers unless explicitly opted in by an administrator.
