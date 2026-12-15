# Gulf market research: technical and commercial envelopes, and the bid agent

Read on 2026-12-14 from the public sources listed below. Nobody signed in anywhere. The tender documents of each competition always take precedence, and nothing here is legal advice. Rules marked "requires authorized review" in `src/lib/gulf-tender/countries.ts` come from a secondary source or apply to one buyer only.

## 1. How the six Gulf states split a bid

| Country | Separate technical and commercial envelopes | Bid bond | Bid bond must run | Offer validity | Performance bond | Main sources |
|---|---|---|---|---|---|---|
| Saudi Arabia | Yes for government tenders (two files on Etimad; under the 1440H law above SAR 5 million) | 1% to 2% of the offer | 90 days after opening | 90 days (1440H) | 5% | MoF: Government Tenders and Procurement Law, Executive Regulations, local content regulations |
| UAE, federal | Technical and financial proposals on the Digital Procurement Platform | Bank guarantee if the tender asks (executive regulations) | As the tender says | As the tender says | As the tender says | Federal Decree-Law 11/2023 (MoF PDF), u.ae |
| Dubai government | Financial and technical offers assessed separately (Law 12/2020 Art. 33) | At most 2% of the estimated value (Art. 31a) | 30 days past offer validity (Art. 31c) | As the tender says, extendable up to 60 days (Art. 30) | 10% (Art. 40a) | Dubai Law 12/2020 (official PDF) |
| Qatar | As the tender says (Monaqasat; Ashghal uses separate envelopes) | Set by the tender; trade.gov says 5% is common (review) | 120 days after closing (Ashghal) | 90 days after closing (Ashghal) | 10% | Ashghal participation terms, QNA on Cabinet Decision 11/2022, trade.gov |
| Kuwait | Yes: two sealed envelopes (Law 49/2016 Art. 43) | 1% to 5% of the estimated value (Regulations Art. 30) | Same as the offer validity | At most 90 days after opening (Law Art. 35) | At least 10% (Regulations Art. 42) | Law 49/2016 and its regulations (Kuwait University copy), Al Tamimi on Law 94/2026 |
| Oman | One envelope unless the Tender Board decides two (RD 36/2008 Art. 26) | 1% of the offer (Art. 43, review) | As the tender says | At least 60, usually 90 days (Art. 20) | 5% within 10 working days (Art. 44) | Royal Decree 36/2008 (UN ESCWA copy), trade.gov |
| Bahrain | If the tender documents say so (LD 36/2002 Art. 24) | Set by the Tender Board (Art. 28) | As the tender says | At least 90 days (Art. 27) | As the tender says | Legislative Decree 36/2002 (LLOC) |

Local content rules that change the commercial envelope:
- Saudi Arabia: local content and SME preference regulations (already in the Saudi checklist from PR 4).
- UAE and Qatar: In-Country Value (ICV) certificates; Qatar exempts micro companies from guarantees below QR 1 million.
- Kuwait: 20% local product preference (Law 74/2019). Law 94/2026, reported by Al Tamimi to take effect around 27 December 2026, raises the local products share to 30% and requires 30% local subcontracting (10% for SMEs). Needs confirmation once the official gazette text is available (Q-022).
- Oman: national SME products may be priced up to 10% higher and still win (Art. 36); ICV plans are common.

Sources (official unless marked):
- Saudi law: https://www.mof.gov.sa/en/Documents/Government_Tenders_and_Procurement_Law.pdf
- UAE federal law: https://www.mof.gov.ae/wp-content/uploads/2024/01/Federal-Law-No.-11-of-2023-on-Procurements-in-the-Federal-Government.pdf
- UAE tendering: https://u.ae/en/information-and-services/business/Managing-and-growing-your-business/ppp/government-tendering-and-awarding
- Dubai Law 12/2020: https://www.gdrfad.gov.ae/themes/gdrfad/content/pdf/law_no.(12)of2020_en.pdf
- Ashghal participation terms: https://www.ashghal.gov.qa/en/Tenders/Pages/ParticipationTerms.aspx
- Qatar amendments (QNA): https://www.qna.org.qa/en/News-Area/News/2022-08/09/0047-ministry-of-finance-highlights-prominent-amendments-to-law-regulating-tenders,-auctions
- Kuwait Law 49/2016 with regulations: Kuwait University copy linked in `countries.ts`
- Kuwait Law 94/2026 (law firm, secondary): https://www.tamimi.com/news/kuwait-amends-the-public-tenders-law/
- Oman RD 36/2008 (UN ESCWA copy, secondary): https://alp.unescwa.org/sites/default/files/2023-03/Public%20Procurement%20law%20no%2036%202008%20and%20amendments.pdf
- Bahrain LD 36/2002: https://www.lloc.gov.bh/FullEn/L3602.docx
- US trade.gov country guides for Qatar, Kuwait and Oman (secondary)

## 2. Bidding software compared

Products read from their own public pages: Inventive AI, Responsive (formerly RFPIO), XAIT, Loopio, AutogenAI, and the Saudi tender CRMs built on Odoo for Etimad (Odoo apps store) and dnetsoft. No product was signed in to or tried.

| Capability | Who has it | BidForge AI after this change |
|---|---|---|
| AI agents for go/no-go, compliance, win themes, executive summary, conflict checks, with people deciding | Inventive AI (six agents), Responsive (agents draft and analyse requirements), XAIT (XaitAnalyzer: extraction, compliance, risk) | Bid agent with six reviewed steps: tender facts, requirement coverage, technical envelope, commercial envelope, clarification questions, submission plan. Each step waits for a person to accept or skip it |
| Requirement extraction and compliance matrix | All of the above | Already present (REQ codes, mapping, review status) |
| Answer library and reuse | Loopio, Responsive, Inventive | Already present (approved knowledge assets with expiry) |
| Separate technical and commercial envelopes with their own documents, checks and readiness | Not shown by the global tools; Saudi Etimad CRMs show the two files | New: an envelope panel in the Technical and Commercial steps, rules for seven Gulf buyers, bid bond amount and dates, price leak checks |
| Gulf procurement rules (bonds, validity, ICV, local content, Arabic) | Saudi CRMs cover Etimad only | New: Saudi (full), UAE federal, Dubai, Qatar, Kuwait, Oman, Bahrain, every rule with its source |
| Price leak check in the technical envelope | Not advertised by the global tools | Extended to every Gulf currency in English and Arabic |
| Clarification questions for the buyer | Inventive and XAIT flag risks | New: the agent suggests questions for vague requirements, which the user copies; nothing is sent |
| Pricing and BOQ with approvals | Saudi CRMs, partly | Already present (decimal.js, rate cards, margin floor, approvals) |

What BidForge AI still lacks against them (proposed for V1, not built):
- Automatic tender intake from Etimad, Monaqasat, CAPT or eSupply (Q-020).
- Win and loss analytics across bids beyond the current dashboard KPIs, and a go/no-go score.
- Integrations with CRM and document tools (SharePoint, Salesforce, Teams).
- Team assignment and due dates per requirement, like Responsive.
- Live collaboration on the same section.

## 3. Flaws found in the audit, and what changed

| # | Flaw | Fix in this change |
|---|---|---|
| 1 | The Tender Assistant only used a model when external inference was on, so a private local model approved for the workspace was never used | A local model is used whenever the workspace's provider allows it; external providers still need consent |
| 2 | The Tender Assistant passed knowledge text to the model without the injection framing, and returned the model's answer without checking its citations or prices | Knowledge text is framed like tender text, and the answer must cite only evidence it was given and carry no price, or the plain evidence list is shown instead |
| 3 | The technical price leak check only knew SAR and a few symbols, so QAR, KWD, OMR, BHD, AED and Arabic currency names slipped through | All Gulf currencies by code, Arabic name and abbreviation, with Arabic digits |
| 4 | A workspace admin could deactivate, reset or unlock an account that also belongs to another workspace | Refused with a clear message; role changes in the admin's own workspace still work |
| 5 | "Today" was taken in UTC, so between midnight and 3 am Riyadh time documents could count as valid a day too long | Riyadh date used in the assistant and knowledge retrieval |
| 6 | The Saudi readiness screen showed the offer value and guarantee amounts to reviewers who may not see prices (decision D-007) | Hidden for those roles, and their saves keep the stored value |
| 7 | The assistant screen showed nothing when a question failed | Shows an error message and a plain label for how the answer was made |

## 4. Proposal sections in Gulf tenders (Dec 2026)

What the narrative and priced parts of each offer contain, as the sources show. The catalogue with levels
per country is `src/lib/gulf-tender/proposal-sections.ts`; the envelope documents stay in `countries.ts`.

Levels: **required by law** (a law or regulation says the offer must contain it), **standard** (an official
model booklet or regulation lists it), **if it applies** (joint venture, local content mechanism, alternative
allowed), **common practice** (international forms or usual practice; no Gulf rule found).

Technical offer
- Executive summary, understanding of requirements, scope as proposed, deliverables: Saudi MoJ tender
  booklet (official, older booklet). Elsewhere common practice (MDB forms TECH-1 to TECH-6, secondary).
- Company profile: Saudi MoJ booklet (official); Qatar 2016 regulations Art. 28 (newspaper summary, secondary).
- Administrative and qualification documents: Saudi Implementing Regulations Arts. 13(1) and 61(5), and
  Kuwait Executive Regulation Art. 15 (official). Registration rules of the other states in `countries.ts`.
- Previous experience, methodology, work plan and schedule, team and CVs: MoF model booklet cl. 35
  (official), Kuwait Executive Regulation Art. 35 (official); Qatar Art. 28(5) (secondary).
- Technical compliance and product data: Kuwait Executive Regulation Art. 28 (official); Qatar Art. 28(2)
  and 28(6) (secondary).
- Equipment: Kuwait Art. 35 (official); Qatar Art. 28(3) (secondary). Subcontractors: Saudi MoJ Annex (d),
  Kuwait Art. 28 (official). Joint venture: Saudi Implementing Regulations Art. 31(1) (official).
- Local content / ICV: Saudi Local Content Preference Regulations Arts. 15(2), 16(1) and 25(1) and booklet
  cl. 35 (official; target and baseline are mandatory only when the tender applies the mechanism); UAE MoF
  ICV statement (official); Qatar and Oman ICV from trade.gov (secondary).
- QA/QC and HSE: common practice only; no official Gulf source found.

Commercial offer
- Bid submission letter with total in figures and words, and any discount: Saudi GTPL Art. 40(1),
  Implementing Regulations Art. 61(3), booklet Annex 1; Kuwait Executive Regulation Art. 28 (official);
  Qatar Art. 28(1) (secondary).
- Priced BOQ, every item priced, no reservations: Saudi Implementing Regulations Art. 69; national product
  share per item, Local Content Regulations Art. 11(3); Kuwait Art. 28; Ashghal BOQ as scan and Excel (official).
- Cost breakdown and taxes: booklet cl. 39 (official); MDB FIN-2 to FIN-4 (secondary).
- Bid bond: all seven buyers; figures and placement in `countries.ts`. Kuwait puts it in the technical envelope.
- Payment schedule: booklet cl. 36 and 38 (official). Alternative offer only if allowed: Saudi Implementing
  Regulations Art. 63 (official). Local product price preference: Saudi Art. 11(3), UAE Decree-Law 11/2023
  Art. 22(2), Kuwait Law 49/2016 Art. 62 (official), Oman RD 36/2008 Art. 36 (secondary copy).

Not verified
- The 2024 MoF model booklets for services, IT, engineering and O&M did not open; the general construction
  booklet was read instead, so clause numbers may differ.
- Qatar regulations were read in a 2016 newspaper summary; newer regulations (2019) may renumber them.
- Bahrain article numbers come from a poorly converted copy; Oman may have a newer law. See Q-024.
