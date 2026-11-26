# Model & Data Processing Notice (Template — Counsel Review Required)

- **Default Processing (No External Model Calls):** By default, `allow_external_inference = false` and `training_opt_out = true`. Requirement extraction runs purely deterministic parser rules (`deterministic_parser`), pricing runs deterministic `decimal.js` math, and drafting uses local grounded templates (`demo_deterministic`). Zero customer data leaves the server.
- **Optional External Inference (Drafting Only):** If a tenant administrator explicitly enables an external AI provider (`openai_compatible` or `gemini`) with `training_opt_out = true`, only the bounded, prompt-injection-framed requirement snippets and approved knowledge asset excerpts for that section are sent over TLS to the allowlisted HTTPS endpoint.
- **Human Oversight:** All drafted outputs require source/knowledge citations, flag unsupported statements `[NEEDS CONFIRMATION]`, and require separation-of-duties human approvals before final export.
