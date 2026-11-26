# Model & Data Processing Notice (Template — Counsel Review Required)

- **Default Processing:** By default, BidForge AI operates with `allow_external_inference = false` and `training_opt_out = true`. Customer tender documents and knowledge assets are **never** used to train general foundation models by default.
- **Optional External Inference:** If a tenant administrator explicitly enables an external AI provider (`openai_compatible` or `gemini`), only the minimum scoped excerpt required for the selected section is transmitted over TLS to the allowlisted HTTPS endpoint.
- **Human Oversight:** All generated outputs carry source citations or `[NEEDS CONFIRMATION]` markers and require human expert review and approval before final export.
