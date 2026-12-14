# ADR 0004: Model providers behind a grounding guardrail; commercial content never from a model

## Status
Accepted (2026-11-26). Extends ADR 0002.

## Context
The original drafting path called an external chat endpoint with a prompt that contained no tender
content, accepted any output of twenty characters or more, silently dropped citations it could not
resolve, and treated a text search for asset IDs as "citation checking". The grounding rule in AGENTS.md
(every factual claim cited or marked) was therefore not enforced whenever a model was used. There was
also no way to use a model without sending tender content to a third party.

## Decision
1. **Three provider settings** (`src/server/services/llm.ts`): `demo_deterministic` (no model, default),
   `local_openai_compatible` (operator-run endpoint that must be loopback/private; configured only in
   server environment), `openai_compatible` (external HTTPS host on a fixed allowlist; needs the
   deployment flag, an API key and the tenant's consent). All use the OpenAI-compatible chat-completions
   wire format. The legacy `gemini` label is mapped to `openai_compatible`.
2. **One bounded capability.** One prompt in, one text out. No tools, no streaming, timeout, token ceiling,
   response size cap, redirects refused. Failures never throw into the request; they return a reason.
3. **Technical sections only.** Commercial sections are always produced by the deterministic template
   from server-computed figures, so no monetary value passes through a model.
4. **Untrusted input is framed.** Requirement text, reviewer responses, bid title, customer name and
   knowledge content are screened and wrapped in data frames before entering the prompt.
5. **Output is validated before storage** (`src/server/services/grounding.ts`): unknown citation IDs or
   pricing reject the draft; lines without a valid citation, requirement code or marker get
   `[NEEDS CONFIRMATION]` appended. On rejection or failure the template draft is used and the reason is
   audited (`draft.model_fallback`).
6. **Markers block final export.** `[NEEDS CONFIRMATION]` is a compliance blocker, not a warning.
7. **Human edits are held to the same citation rule.**
8. **Requirement extraction stays rule-based** and is labelled as such (`rule_based`).

## Consequences
- The product can be described accurately: template-based by default, model-assisted for technical
  sections when configured.
- A local model gives model drafting with no data leaving the deployment.
- The guardrail proves a citation is real and permitted, not that it supports the sentence; human
  approval remains mandatory.
- Line-level marking is conservative and will mark some harmless sentences; reviewers remove them.
- No Anthropic-native or other provider-specific API is implemented; only OpenAI-compatible endpoints.
- No evaluation set exists yet for model output quality.
