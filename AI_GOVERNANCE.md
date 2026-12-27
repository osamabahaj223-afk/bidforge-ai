# AI Governance

## 1. What is and is not AI in this product

Stated exactly, because it matters to customers and reviewers:

| Function | How it works | Model involved? |
|---|---|---|
| Requirement extraction | Rule-based: lines containing words such as "shall", "must", "required" are captured with page, section and a source quote; category by keyword. Recorded as provider `rule_based`. | No |
| Knowledge retrieval | Keyword overlap scoring over the tenant's approved, unexpired, non-disabled assets. | No |
| Drafting, default | Deterministic templates assembled from the bid record, the requirement matrix, approved knowledge assets and the saved estimate. Recorded as `demo_deterministic`. | No |
| Drafting, technical sections, when configured | One chat-completion call to the configured model, then the grounding guardrail. | Yes |
| Drafting, commercial sections | Always the deterministic template, from server-computed estimate figures. | Never |
| Pricing, tax, margin | `decimal.js` on the server. | Never |
| Compliance findings | Deterministic rules. | No |

A deployment with no model configured (the default) uses no AI model at all.

## 2. Bounded design

There is no autonomous agent. A model, when used, has exactly one capability: receive one prompt, return
one block of text (`src/server/services/llm.ts`). It has no tools, cannot read or write the database,
cannot reach the network, cannot export, cannot change rate cards or approvals. Each call has a timeout
(`AI_TIMEOUT_MS`, default 60 s), a token ceiling (`max_tokens_per_run`) and a response size cap, and
redirects are not followed. Every run is recorded in `ai_runs`; a run can never be left in `running`.

## 3. Providers

| Provider setting | Where content goes | Requirements |
|---|---|---|
| `demo_deterministic` (default) | Nowhere | None |
| `local_openai_compatible` | A model server inside the deployment | `AI_PROVIDER`, `AI_ENDPOINT_URL` (must be loopback, private or a service name; taken from server configuration only), `AI_MODEL`; tenant admin selects it |
| `openai_compatible` | An external HTTPS provider | `AI_PROVIDER`, `AI_ALLOW_EXTERNAL_INFERENCE` not `false` (on by default), `AI_API_KEY`, endpoint host on the allowlist in `src/server/security/ssrf.ts`, **and** the tenant setting `allow_external_inference` |

A tenant can only select a provider the operator has enabled for the deployment. The tenant kill switch
(`provider_configs.kill_switch`) stops extraction and drafting immediately.

Data region, retention and no-training terms of an external provider are contractual matters between the
customer and that provider: **Requires Authorized Review**. The product stores a `data_region` label and
a `training_opt_out` flag as records of intent; it cannot enforce them on a third party.

## 4. Grounding guardrail

Rule: every factual statement in a draft links to an accessible citation or is visibly marked
`[NEEDS CONFIRMATION]`. `src/server/services/grounding.ts` enforces it on model output:

- A citation to an asset or source file the bid cannot use → the whole draft is **rejected**.
- Pricing figures in a technical section → **rejected**.
- Any substantive line with no valid citation, requirement code or marker → the marker is **appended**.
- On rejection or any model failure the deterministic template is used instead, the reason is stored on
  the run, and a `draft.model_fallback` audit event is written.

Human edits go through the same citation check: text that cites evidence the bid cannot use is refused.

Unresolved `[NEEDS CONFIRMATION]` markers are a **blocker for final export**. A reviewer has to confirm
and cite, rewrite or remove each one. Draft previews remain available.

Limits of this guardrail: it verifies that a citation points to real, permitted evidence. It does not
verify that the evidence actually supports the sentence. That judgment belongs to the human reviewers,
which is why approvals are mandatory.

## 5. Untrusted input and prompt injection

Tender files, CRM notes and knowledge-library text are untrusted. Before any of it is used,
`scanAndFrameUntrustedText` normalises it (removes zero-width and bidirectional control characters),
neutralises known instruction-override phrasings in English and Arabic, prevents the text from closing
its data frame, wraps it in a labelled data block, and reports flags. A hit writes a
`security.prompt_injection_detected` audit event.

This screening is a **heuristic tripwire, not a guarantee**: a rephrased instruction can get past it.
Containment is structural: the model has no tools or write access, its output must pass the grounding
guardrail, money never comes from a model, and nothing is exported without human approval.

## 6. Human oversight

| Step | Who decides |
|---|---|
| Requirement status, owner, response | Bid team (`draft:edit`) |
| Knowledge asset approval, and re-approval after any content edit | Roles with `knowledge:approve` |
| Resolving `[NEEDS CONFIRMATION]` markers | Bid team |
| Tax profile and rate card approval | Admin, with finance sign-off (**Requires Authorized Review**) |
| Four approval stages per document, each by a different person | Bid owner, technical reviewer, commercial reviewer, executive approver |
| Margin or cost-basis exception | Executive approver |
| Submission to the customer | Always done by people, outside the product |

## 7. Not implemented

Model evaluation sets, per-user token/cost budgets, automatic model fallback chains, semantic retrieval
(embeddings), model-assisted requirement extraction, output moderation beyond the grounding checks.
