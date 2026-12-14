# Open questions

Questions that block or shape the work. Never answer these by guessing. Ask, or defer until real data exists.
Write each open item on its own line starting with `- [ ]` (the session-start hook counts these), in the form
`Q-001 question | blocks: milestone or section | raised: date`. Mark resolved items `- [x]` and add the answer and where it was recorded.

## Open

- [ ] Q-001 Which cloud provider and KSA region host production, where do backups live, and which subprocessor DPA is signed? | blocks: production launch, security review #5, launch check #12 | raised: 2026-12-13
- [ ] Q-002 Which Arabic and English OCR engine (`OCR_ENDPOINT_URL`) is used for scanned PDFs and drawings? | blocks: scanned tender intake in production | raised: 2026-12-13
- [ ] Q-003 Which identity provider (Microsoft Entra ID or Okta, OIDC) comes first for enterprise SSO? | blocks: enterprise customers | raised: 2026-12-13
- [ ] Q-004 Where do the ClamAV ICAP scanner and the encrypted object storage run in the chosen deployment? | blocks: production uploads, security review #26, #29 | raised: 2026-12-13
- [ ] Q-005 Who gives the Saudi legal and privacy review (PDPL, NCA) before external customers are onboarded? | blocks: production launch, security review #7 | raised: 2026-12-13
- [ ] Q-006 Approve the project CLAUDE.md proposed in `docs/pipeline-and-competitor-review.md` (pipeline 4.2 kickoff Step 4.3)? | blocks: nothing; keeps sessions consistent | raised: 2026-12-14
- [ ] Q-007 `.agents/rules/coding-and-verification.md` rule 6 tells agents to commit and push without asking, which conflicts with the pipeline's sign-off rule and release gate. Keep it, limit it to feature branches, or remove it? | blocks: pipeline compliance | raised: 2026-12-14
- [ ] Q-008 Add a secret scan (for example gitleaks) to CI and run it once over the git history? It is a new tool, so it needs approval | blocks: security review #42 | raised: 2026-12-14
- [ ] Q-009 Who supplies the Terms and Conditions and Privacy Policy text, and the contacts left as `[OWNER TO PROVIDE]`? | blocks: production launch, security review #1, #2 | raised: 2026-12-13
- [ ] Q-010 Who signs off the tax profile (ZATCA VAT applicability), the margin floor policy and who may approve exceptions? (SOW section 3, item 4) | blocks: commercial export for real customers | raised: 2026-12-14
- [ ] Q-011 Who owns Arabic translation quality, and which legal and commercial proposal templates are approved? (SOW section 3, item 5) | blocks: Arabic exports for real customers | raised: 2026-12-14
- [ ] Q-012 Saudi submission readiness (PR 4) and key dates and bid results (PR 5) are not in the SOW scope table. Are they MVP or V1? The SOW also says "Phase 2", while the pipeline allows only MVP and V1 | blocks: SOW update | raised: 2026-12-14
- [ ] Q-013 SOW-11 names the demo workspace `Demo KSA IT & Consultancy`, but the seeded demo tenants are "Najd Systems & Advisory" and "Red Sea Engineering Group". Which name is right? | blocks: SOW-11 acceptance | raised: 2026-12-14
- [ ] Q-014 SOW-03 lists a malware scan adapter as MVP acceptance, but only a heuristic check runs today (`MALWARE_SCANNER=clamav_icap` is read and not wired). Change the SOW wording, or wire the scanner before MVP sign-off? | blocks: SOW-03 acceptance | raised: 2026-12-14
- [ ] Q-015 The SOW puts outbound email out of scope, but password reset by email needs an email service (security review #20). Email service, SSO, or admin reset only? | blocks: security review #20 | raised: 2026-12-13
- [ ] Q-016 Should every date shown to users carry the Hijri date too? The SOW does not say; the newer screens show both | blocks: SOW wording, export templates | raised: 2026-12-14
- [ ] Q-017 Add a glossary to the SOW for the terms it uses without defining them (GTPL, PDPL, NCA ECC, CCC, DPIA, ZATCA, CMK/BYOK, DSR, RLS)? | blocks: SOW review by customers | raised: 2026-12-14
- [ ] Q-018 Which OWASP ASVS level is the target (1, 2 or 3), and may scanners run as throwaway containers (gitleaks, semgrep, trivy, OWASP ZAP)? | blocks: full security review | raised: 2026-12-13
- [ ] Q-019 Upgrade the test runner (vitest 3 to 5, breaking) to clear the dev-only advisories now, or defer? | blocks: security review #45 | raised: 2026-12-13
- [ ] Q-020 Fetch tenders from Etimad automatically (Etimad API or a connector), as Saudi tender CRMs do? The SOW lists the Etimad API as Phase 2 | blocks: V1 planning | raised: 2026-12-14

## Resolved

- [x] Should the project become a git repository, and where is it hosted? Answer: GitHub, `osamabahaj223-afk/bidforge-ai`, with CI on GitHub Actions. Recorded in `.claude/kickoff.md`.
