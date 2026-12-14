# Coding & Verification Rules

1. **Language & Validation:** Use strict TypeScript (`strict: true`). Validate all API request bodies, query parameters, and AI adapter outputs with `zod`.
2. **Monetary Arithmetic:** Use `decimal.js` for all prices, quantities, discounts, VAT, costs, gross margin, and markup calculations. Never use native JS floating-point arithmetic for financial totals.
3. **Approval Invalidation:** Any material update to requirement responses, draft sections, or estimates MUST compute a new `version_hash` on `bid_versions` and transition prior `approved` approvals for stale versions to `invalidated` with an audit event.
4. **RTL & Accessibility:** Use logical CSS spacing (`ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`), support `dir="ltr"` and `dir="rtl"`, include accessible labels, keyboard focus indicators, and semantic headings/tables.
5. **Testing Gate:** Maintain unit, integration, security (IDOR, prompt injection, malicious file/ZIP bomb, SSRF, XSS, CSRF, export gate), and end-to-end tests. Run all checks after edits and report exact observed outputs.
6. **Auto-Push Rule:** After completing any code or config change where `typecheck` and `lint` pass (and `git status` confirms no `.env`, API keys, or `*.db` files are staged), automatically run `git add .`, commit with a clear conventional commit message, and run `git push origin HEAD` without waiting for manual confirmation.
