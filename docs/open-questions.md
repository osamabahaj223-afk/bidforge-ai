# Open questions

Questions that block or shape the work. Never answer these by guessing. Ask, or defer until real data exists.
Write each open item on its own line starting with `- [ ]` (the session-start hook counts these), in the form
`Q-001 question | blocks: milestone or section | raised: date`. Mark resolved items `- [x]` and add the answer and where it was recorded.

## Open

- [ ] Q-001 Which cloud provider and KSA region host production, where do backups live, and which subprocessor DPA is signed? | blocks: production launch, security review #5, launch check #12 | raised: 2026-12-13
- [ ] Q-002 Which Arabic and English OCR engine (`OCR_ENDPOINT_URL`) is used for scanned PDFs and drawings? | blocks: scanned tender intake in production | raised: 2026-12-13
- [ ] Q-003 Which identity provider (Microsoft Entra ID or Okta, OIDC) comes first for enterprise SSO? | blocks: enterprise customers | raised: 2026-12-13
- [ ] Q-004 (scanner part answered 2026-12-21: clamd container in the deploy stack, D-030; object storage still open) Where do the ClamAV ICAP scanner and the encrypted object storage run in the chosen deployment? | blocks: production uploads, security review #26, #29 | raised: 2026-12-13
- [ ] Q-005 Who gives the Saudi legal and privacy review (PDPL, NCA) before external customers are onboarded? | blocks: production launch, security review #7 | raised: 2026-12-13
- [ ] Q-009 Who supplies the Terms and Conditions and Privacy Policy text, and the contacts left as `[OWNER TO PROVIDE]`? | blocks: production launch, security review #1, #2 | raised: 2026-12-13
- [ ] Q-010 Who signs off the tax profile (ZATCA VAT applicability), the margin floor policy and who may approve exceptions? (SOW section 3, item 4) | blocks: commercial export for real customers | raised: 2026-12-14
- [ ] Q-011 Who owns Arabic translation quality, and which legal and commercial proposal templates are approved? (SOW section 3, item 5) | blocks: Arabic exports for real customers | raised: 2026-12-14
- [ ] Q-012 Saudi submission readiness (PR 4) and key dates and bid results (PR 5) are not in the SOW scope table. Are they MVP or V1? The SOW also says "Phase 2", while the pipeline allows only MVP and V1 | blocks: SOW update | raised: 2026-12-14
- [ ] Q-013 SOW-11 names the demo workspace `Demo KSA IT & Consultancy`, but the seeded demo tenants are "Najd Systems & Advisory" and "Red Sea Engineering Group". Which name is right? | blocks: SOW-11 acceptance | raised: 2026-12-14
- [x] Q-014 (answered 2026-12-21: ClamAV wired, `MALWARE_SCANNER=clamd`, D-030) SOW-03 lists a malware scan adapter as MVP acceptance, but only a heuristic check runs today (`MALWARE_SCANNER=clamav_icap` is read and not wired). Change the SOW wording, or wire the scanner before MVP sign-off? | blocks: SOW-03 acceptance | raised: 2026-12-14
- [ ] Q-015 The SOW puts outbound email out of scope, but password reset by email needs an email service (security review #20). Email service, SSO, or admin reset only? | blocks: security review #20 | raised: 2026-12-13
- [ ] Q-016 Should every date shown to users carry the Hijri date too? The SOW does not say; the newer screens show both | blocks: SOW wording, export templates | raised: 2026-12-14
- [ ] Q-017 Add a glossary to the SOW for the terms it uses without defining them (GTPL, PDPL, NCA ECC, CCC, DPIA, ZATCA, CMK/BYOK, DSR, RLS)? | blocks: SOW review by customers | raised: 2026-12-14
- [ ] Q-018 Which OWASP ASVS level is the target (1, 2 or 3), and may scanners run as throwaway containers (gitleaks, semgrep, trivy, OWASP ZAP)? | blocks: full security review | raised: 2026-12-13
- [ ] Q-019 Upgrade the test runner (vitest 3 to 5, breaking) to clear the dev-only advisories now, or defer? | blocks: security review #45 | raised: 2026-12-13
- [ ] Q-020 Fetch tenders from Etimad automatically (Etimad API or a connector), as Saudi tender CRMs do? The SOW lists the Etimad API as Phase 2 | blocks: V1 planning | raised: 2026-12-14
- [ ] Q-021 Which Gulf countries are in scope for MVP, and who reviews the rules marked "requires authorized review" (Qatar bid bond rate, Oman bond rate, Kuwait Law 94/2026)? | blocks: selling outside Saudi Arabia | raised: 2026-12-14
- [ ] Q-022 Kuwait Law 94/2026 (local products 30%, local subcontracting 30%) is known only from a law firm summary. When the official text is available, should the Kuwait rules switch to it? | blocks: Kuwait tenders after 2026-12-27 | raised: 2026-12-14
- [ ] Q-023 Should the bid agent later draft proposal sections itself (each draft still reviewed), or stay a reviewer and planner as built? AGENTS.md 3.1 allows only bounded, schema-checked stages | blocks: V1 planning | raised: 2026-12-14
- [ ] Q-026 What are the real AI run and storage limits per plan, and are the deck's prices confirmed with design partners? (`src/lib/subscriptions/plans.ts` marks the example values) | blocks: selling subscriptions | raised: 2026-12-28
- [ ] Q-027 Which payment provider, payment methods and ZATCA e-invoicing route are used for real subscription payments? Needs a registered company first. See docs/billing.md | blocks: taking payments in the app | raised: 2026-12-28
- [ ] Q-028 Who checks the oil and gas buyer checklist before customers rely on it: the IKTVA weighting and certificate rules (only a 2018 law firm note was found), the SAES/SAMSS/SAEP references, QatarEnergy Tawteen and Oman JSRS use in tenders, and bid bond amounts for Aramco? See docs/research/private-and-oil-gas-bids.md | blocks: selling to oil and gas contractors | raised: 2026-12-29
- [ ] Q-029 Which oil and gas buyers come next (Kuwait KOC and KNPC, Bahrain Bapco, SABIC, Ma'aden, SEC), and should the private company format be split by industry? | blocks: wider Gulf oil and gas coverage | raised: 2026-12-29
- [ ] Q-025 Confirm with a lawyer that running LibreDWG (GPL-3.0) as a separate converter container leaves BidForge AI's own code outside the GPL, and what is owed if the converter image is given to customers who self-host. See docs/cad-uploads.md | blocks: selling self-hosted installs with DWG reading | raised: 2026-12-21

## Resolved

- [x] Q-024 Read AutoCAD DWG files directly by installing LibreDWG (GPL-3.0, run as a separate program) on the server, or keep asking users for a DXF or PDF export? See docs/cad-uploads.md | blocks: direct DWG uploads | raised: 2026-12-21 | answered 2026-12-21: owner chose to turn on LibreDWG, run isolated in the dwg-converter container (docs/cad-uploads.md)
- [x] Should the project become a git repository, and where is it hosted? Answer: GitHub, `osamabahaj223-afk/bidforge-ai`, with CI on GitHub Actions. Recorded in `.claude/kickoff.md`.
- [x] Q-006 Approve the proposed project CLAUDE.md? Answer: approved by the owner on 2026-12-14; added at the repo root. Recorded as D-009.
- [x] Q-007 Keep, limit or remove the auto-push rule in `.agents/rules/coding-and-verification.md`? Answer: feature branches only (owner, 2026-12-14). Recorded as D-010.
- [x] Q-008 Add a secret scan to CI and run it over the git history? Answer: approved by the owner on 2026-12-14. gitleaks v8.30.1 found no leaks in any commit; CI now scans every commit. Recorded as D-011.
