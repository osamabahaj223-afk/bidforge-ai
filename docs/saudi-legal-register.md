# Saudi laws and rules that touch BidForge AI

> **Requires Authorized Review.** This is an engineering register written on 2026-12-29 from law firm
> summaries and official pages that were readable that day. SDAIA's own PDF texts could not be read by the
> tool used, so article numbers come from the secondary sources listed. It is not legal advice. A Saudi
> lawyer must confirm what applies, the lawful bases, and the periods, before BidForge processes real
> personal data or is sold.

BidForge is a subscription web app for companies that prepare tenders. It stores user accounts, tender
files (which can contain names and CVs), company documents, prices and supplier quotes, and can send tender
text to an AI provider. Today it runs on the owner's Windows PC in Docker; production hosting is not chosen
(Q-001).

## 1. Personal Data Protection Law (PDPL), its Implementing Regulation and SDAIA rules

**Applies:** yes. Each customer company is a controller for the personal data in its workspace; BidForge's
operator is most likely its processor, and a controller for its own customer and billing records. Roles go
in the customer agreement (counsel to confirm).

| Duty (as summarised by the sources) | What BidForge does now | Left for the company or counsel |
|---|---|---|
| Tell people what is collected, why, who receives it, how long it is kept and their rights (Implementing Regulation Arts. 4 to 8) | Public notice page `/privacy`, linked from sign-in and the account page; contact from `PRIVACY_CONTROLLER_NAME` and `PRIVACY_CONTACT_EMAIL` | The legal privacy policy text and lawful basis |
| Rights to access, a copy, correction and destruction; reply within 30 days, extendable by 30 (Arts. 4 to 8, 37) | Account page: download my data, correct my name, ask for deletion. Admin register tracks the reply date and shows overdue requests. Erasure pseudonymises the account | Identity checks, the reply itself, data inside uploaded files (no per-person search) |
| Consent: free, specific, documented, can be withdrawn; explicit for sensitive data and solely automated decisions (Arts. 11 to 12) | No consent-based processing is built in. No decision about a person is made automatically; agents only propose and people approve (D-013) | Choosing the lawful basis (contract or legitimate interest are likely; counsel decides) |
| Security measures; follow NCA controls or recognised standards (Art. 23) | RBAC on the server, tenant isolation with RLS, MFA, hashed audit chain, upload checks with ClamAV, encrypted AI keys and MFA secrets (COMPLIANCE_CONTROL_MATRIX.md) | Encryption at rest, TLS, backups and monitoring at the host |
| Breach: tell SDAIA within 72 hours of becoming aware, where harm is possible; tell the people affected without delay where harm is likely (Art. 24) | Incident records take the time the company became aware, show the 72-hour deadline, and record when SDAIA and the people affected were told | The report to SDAIA (through its platform) and the judgment on harm |
| Records of processing: purposes, categories, retention, recipients, transfers, security (Art. 33) | Admin, Privacy tab: download a draft record built from the workspace settings, with placeholders for what the app cannot know | Completing and keeping the record |
| Data Protection Officer where core activities involve sensitive data, large-scale monitoring, or public entities (Art. 32 and SDAIA's DPO rules) | Fields for the DPO's name and email in Admin, Privacy | Deciding whether a DPO is needed and appointing one |
| Registration in SDAIA's National Register of Controllers for public entities, controllers whose core activity is processing personal data, and controllers of sensitive data; penalties up to SAR 5 million | Nothing to build | Whether the operator or customers must register (likely not for most customers; counsel to confirm) |
| Transfers outside the Kingdom need an adequate country or a safeguard (SDAIA standard contractual clauses, binding common rules or certification), with a risk assessment when relying on a safeguard or for continuous or wide transfers of sensitive data (Transfer Regulation, amended September 2024) | External AI is off until an admin ticks the box under a notice that says data leaves Saudi Arabia; the confirmation is recorded with the notice version. "Saudi Arabia only" turns external AI off and keeps it off | SCCs with OpenAI, Anthropic or Google, and the risk assessment, if external AI is used with personal data |

**Proposed changes, not in force:** SDAIA consulted from 6 October to 5 November 2026 on amendments that
would require storing personal data in the Kingdom (transfers still possible), report every breach to SDAIA
within 72 hours without a harm test, require registration for controllers that transfer data abroad, keep
records of processing for the processing period plus five years, widen impact assessments (including for
emerging technologies), and treat an unanswered request as refused. The "Saudi Arabia only" setting and the
72-hour tracking were built so that BidForge can follow these if they are adopted. **Check the final text.**

## 2. Data residency and cloud: CST Cloud Computing Regulatory Framework, NDMO

**Applies:** to the hosting choice, not the code. Government agency data must stay in the Kingdom with
narrow exceptions; financial institution data needs Saudi Central Bank approval to be hosted abroad; cloud
providers are registered with CST in classes that set which data they may hold. Data localisation for
government entities moved from NCA's ECC to SDAIA's NDMO.

**BidForge:** tenders for government buyers can carry government data. The "Saudi Arabia only" setting
keeps AI processing local. **Left:** choose a CST-registered host in a Saudi region before selling to
companies that bid for government or bank work (Q-001).

## 3. NCA Essential Cybersecurity Controls (ECC-2:2024) and Cloud Cybersecurity Controls (CCC-2:2024)

**Applies:** directly to government entities and operators of critical national infrastructure, not to a
private SaaS. Customers that are government-linked often pass these controls down by contract. ECC-2 also
asks that cybersecurity roles be filled by qualified Saudi staff.

**BidForge:** the control matrix maps what exists. **Left:** a gap assessment against ECC/CCC if a
government-linked customer asks, SSO, external log copy, backups, penetration test.

## 4. ZATCA VAT and e-invoicing (Fatoora)

**Applies:** to the operator's own subscription invoices once it is VAT registered (mandatory above
SAR 375,000 a year of taxable supplies). Phase 1 (generation) has applied since 4 December 2021. Phase 2
(integration) wave 25 covers taxpayers whose VAT revenue passed SAR 187,500 in any of 2022 to 2025, with
integration due by 1 February 2027; ZATCA notifies each taxpayer.

**BidForge:** invoices in the app are billing records, not ZATCA e-invoices (docs/billing.md). **Left:**
issue tax invoices from a ZATCA-compliant accounting system, or integrate BidForge with Fatoora (needs the
operator's CR, VAT number and onboarding). No code change in this PR.

## 5. SDAIA AI Ethics Principles and Generative AI guidelines

**Applies:** as guidance (not binding on their own). They ask for transparency, accountability, privacy,
human oversight and care with hallucinations.

**BidForge:** grounded drafting with citations and `[NEEDS CONFIRMATION]` markers, agents that only
propose, four named approvals before final export, and the external AI notice. AI_GOVERNANCE.md has more.

## 6. E-Commerce Law (2019) and its Implementing Regulation

**Applies:** to selling the subscription online, at least to the extent it reaches consumers; whether it
covers B2B sales is not settled by the source read. It asks for the seller's details, the full price with
taxes, and terms given as an electronic contract.

**BidForge:** prices are shown excluding 15% VAT with the VAT added on invoices. **Left:** a public page
with the operator's legal name, CR number and contact, and subscription terms reviewed by counsel.

## 7. Anti-Cyber Crime Law

**Applies:** generally (unauthorised access, data interference). No specific duty for the app beyond good
security; listed for completeness.

## Sources (read 2026-12-28 to 2026-12-29)

- Akin Gump, SDAIA proposed amendments to the PDPL Implementing Regulation (consultation 6 Oct to 5 Nov 2026): https://www.akingump.com/en/insights/alerts/saudi-data-and-ai-authority-proposes-amendments-to-implementing-regulations-of-the-pdpl-10-key-proposed-changes
- PwC, KSA PDPL series part 2 (Implementing Regulation articles): https://pwc.com/m1/en/blogs/pdf/ksa-personal-data-protection-law-series-part-2-.pdf
- Mayer Brown, Saudi data transfer regulation and SCCs (Oct 2024): https://www.mayerbrown.com/en/insights/publications/2024/10/updates-to-saudi-arabias-personal-data-protection-regulations-sccs-guidelines-and-more
- Clyde & Co, SDAIA controller registration (8 Oct 2026): https://www.clydeco.com/en/insights/2026/10/sdaia-opens-controller-registration-for-overseas-o
- SDAIA official texts (not readable by the tool on 2026-12-29): https://sdaia.gov.sa/en/SDAIA/about/Documents/ImplementingRegulation.pdf and https://sdaia.gov.sa/en/SDAIA/about/Documents/PersonalDataProtectionLaw.pdf
- Morgan Lewis, Saudi cloud compliance part 1 (27 Mar 2026): https://www.morganlewis.com/ru/blogs/sourcingatmorganlewis/2026/03/saudi-arabia-cloud-compliance-part-1-data-residency-and-contractual-expectations
- Clyde & Co, ECC-2:2024 (Jan 2025): https://www.clydeco.com/en/insights/2025/01/saudi-arabia-essential-cybersecurity-controls
- KPMG, ZATCA wave 25 (24 Jul 2026): https://kpmg.com/us/en/taxnewsflash/news/2026/07/saudi-arabia-e-invoicing-mandatory-for-taxpayers-with-revenue-above-sar-187500.html
- CMS, AI regulation in Saudi Arabia: https://cms.law/en/int/expert-guides/ai-regulation-scanner/kingdom-of-saudi-arabia
- CMS, Saudi E-Commerce Law (2019): https://cms.law/en/sau/legal-updates/Saudi-Arabia-implements-its-new-E-Commerce-Law
