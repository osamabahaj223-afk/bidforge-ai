# ADR 0002: Bounded AI Workflow Orchestrator & Deterministic Estimator

## Status
Accepted

## Context
Unconstrained autonomous agents with write, pricing, or submission tools introduce unacceptable financial, legal, and prompt-injection risks in B2B tender workflows.

## Decision
- Implement discrete, user-triggered workflow stages (`requirement_analyst`, `knowledge_retriever`, `drafting_assistant`) validated by Zod schemas (`src/server/services/orchestrator.ts`).
- Keep all monetary arithmetic (totals, discounts, VAT, delivery cost, gross margin, markup) inside a deterministic `decimal.js` service (`src/server/services/estimator.ts`) with zero LLM authority.
- Enforce final export gates (`evaluateExportGate`) and approval invalidation (`snapshotBidAndInvalidateApprovals`) deterministically on the server.

## Consequences
AI failures or disabled external providers degrade gracefully to a visibly labeled `demo_deterministic` grounded fallback without compromising pricing or governance integrity.
