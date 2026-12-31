# Changelog

## [Unreleased]

### Added
- Section headings in the estimate's BOQ lines: "Add section" adds a heading row with a line under
  it; each heading can be renamed, moved up or down with its lines, given another line, or removed
  (its lines stay and join the section above). Each line can be moved to another section. A heading
  shows its line count and, after "Calculate and save", its subtotal. Load BOQ from docs and supplier
  quotation import keep the headings they find in the tender's or supplier's table. The commercial
  proposal's pricing table and summary list the sections with their totals. Grand total, VAT and
  margin are unchanged (D-047).

### Changed
- "Suggest with AI" on a needs-confirmation statement always fills the box. When nothing in the tender
  or approved knowledge backs the statement, it writes a draft for the section (from the AI model when
  one is connected, otherwise from built-in section templates) with every name, number, date, licence
  or certificate left as a visible `[ADD: …]` placeholder. A statement cannot be confirmed while a
  placeholder is left (checked on the server). The note under the box says why no AI model was used
  and what to do (D-046).
- "Suggest with AI" for Assumptions and Exclusions offers common starting conditions, marked as not
  taken from the tender, when the tender states none.
- The Sections panel shows the bid type (government, private company, Aramco / oil and gas) as
  buttons. Changing it can switch both proposals to that buyer's format in one step; written sections
  are kept.

### Security
- An authenticator code now works once: using the same code again within its 90-second window, or an
  older one, is refused at sign-in (migration 0031, `users.mfa_last_totp_step`).
- A workspace admin can no longer create an account with an address listed in `PLATFORM_OWNER_EMAILS`,
  which would have made that account the platform owner over every company.
- Each install now has its own secrets (D-044). The local Docker stack no longer uses the fixed
  session and file-token secrets that were written in `compose.yaml`, which anyone reading the
  repository could use to sign in as any user without a password or MFA. `START-BIDFORGE` (or
  `deploy/make-local-secrets.sh`) writes random `SESSION_SECRET`, `FILE_TOKEN_SECRET` and
  `AI_KEY_ENCRYPTION_SECRET` into `.env` once; production refuses any value that was ever published in
  the repository. Saved AI keys and authenticator apps keep working: the migration job seals them again
  under the new keys. Everyone signs in again once.
- Outside OCR now follows the workspace's privacy settings (D-045). Scanned pages go to Google Gemini or
  an OCR service on another host only when the workspace allows text to leave Saudi Arabia, as for
  outside AI; otherwise they are read on this server or marked for manual review.
- Demo mode, with its published password, is now off on a new local install (D-045). A PC that already
  used BidForge keeps it on until `DEMO-MODE-OFF`.

### Added
- Buyer type on every bid (D-043): government, private company, or Aramco / oil and gas (Saudi Aramco,
  ADNOC, QatarEnergy, an operator in Oman, or another buyer). The new bid form suggests oil and gas when
  the customer name points to it, and the bid's Tender details card can change it. New bids start from
  the sections of their buyer type: a private RFP response (executive summary, solution, schedule,
  exceptions to the buyer's terms, payment terms) or the oil and gas format (supplier registration and
  prequalification, compliance with the company's engineering standards, HSE, quality, ICV), while
  Aramco keeps its e-bidding format with IKTVA, CCC and engineering standards as "if it applies"
  sections. A "What the buyer usually asks for" panel lists the buyer's own requirements with sources,
  marks the ones that need authorised review, and shows where the tender mentions each one. The bid
  agent and the compliance reviewer check them, and the AI writer is told the buyer's rules. Private and
  oil and gas bids are no longer checked against Etimad or the government guarantee rates. Government
  bids work as before. Arabic is machine-made and needs native review.
- `windows/BACKUP-BIDFORGE.bat` saves the database, the uploaded files and `.env` in one file encrypted
  with a password you choose (AES-256-GCM, `scripts/backup-crypto.mjs`), checks that the password opens
  it and removes the unencrypted copies. `RUNBOOKS/backup-restore.md` has the restore steps.

### Changed
- Launch prices (D-040): plans now charge about half the deck's prices, SAR 9,000 a year (or SAR 900 a
  month) for Starter, SAR 24,000 for Professional and from SAR 60,000 for Enterprise, excluding VAT. The
  deck's prices stay as standard prices, shown struck through beside them in the app and on the
  website. Launch pricing replaces the 40% founding discount; the free pilot stays.

### Added
- Subscriptions (D-039, docs/billing.md). Each company has a plan (Starter, Professional or
  Enterprise, priced as in the deck), a status, trial and renewal dates, and a billing history. The new
  Subscription page shows usage against the plan's limits (users, new bids a month, AI runs a month,
  file storage) with warnings, and lets the company admin pick a plan in the trial, start paying,
  upgrade now or downgrade at renewal, and cancel or keep at renewal. The server refuses new users,
  bids, AI runs and uploads beyond the plan, and pauses new work (never reading or exporting) when a
  trial or subscription ends. The platform owner (`PLATFORM_OWNER_EMAILS`) gets "All companies" to
  manage every company's plan, contract price and limits, renewals and invoices. Payments are manual
  (test mode) until a payment provider is connected. English and Arabic.
- Upload supplier quote (D-041). On the bid's Estimate step, upload a supplier's quotation (PDF, Excel,
  CSV, Word, text, or a photo read with OCR). BidForge reads its lines (item, quantity, unit, unit price,
  line total), the supplier, the quotation reference, the currency and whether prices include VAT, and
  flags lines whose quantity × price does not match the printed total. You check and correct the lines,
  enter the exchange rate for a foreign currency, and set your margin as a percentage on cost, a gross
  margin %, or a fixed amount, for the whole quote or per line. Each line either prices an existing
  estimate line (keeping the tender's quantity) or is added as a new one, and the estimate is saved and
  recalculated straight away. Costs are kept before VAT; the estimate adds VAT from your tax profile. The
  lines are kept as supplier quotes for the bid, and their cost is taken from the stored quote, not
  counted as a manual cost. English and Arabic (Arabic machine-made, needs native review).

### Changed
- New look and layout across the whole app (D-038). The main menu is now always in view: a side menu on
  large screens (Work, Library, Workspace) that folds down to icons and remembers your choice, and on
  phones a tab bar along the bottom (Dashboard, Tenders, AI agents, Knowledge, More) with a drawer for the
  rest. Compliance & Standards is in the menu for the first time. The top bar shows where you are and
  keeps the theme, language and account controls. The dashboard opens with four figures (active tenders,
  due in 14 days, mandatory requirements to review, average completion), the next deadlines as one list
  beside the AI Tender Assistant, then the workspace tiles. Every page has the same title block; Suppliers
  and Compliance get a page title. The bid page folds the side menu to icons to leave room for its own
  step rail, and its header sits in one card with the deadline seal and the approval chips. Tabs, switches,
  badges, cards and empty states share one softer style, in the night and light themes and in Arabic.
  Nothing was removed: every screen, step, field and panel that was there before is still there.

### Changed
- External AI is allowed on the server by default: a saved OpenAI, Anthropic or Gemini key now works
  with no `.env` edit, and "Test connection" tries it. `AI_ALLOW_EXTERNAL_INFERENCE=false` still switches
  every outside AI call off. Each workspace still needs its admin to allow external AI, and tender text
  then goes to the provider whose key is saved. The AI dashboard no longer tells you to ask an operator
  (D-037).

### Added
- AI keys: the provider is found from a pasted key (OpenAI "sk-", Anthropic "sk-ant-", Google "AIza"),
  and the Model field becomes a list of the models that key can really use, read live from the provider's
  own model list. A new key gets a working model picked for it; a saved key whose model is not in its list
  gets a warning with a one-click switch. A key with no known prefix is never sent to a provider to guess:
  the admin picks the provider. After saving, the key is tested straight away. Google's default model is
  now gemini-3.8-flash, because the 2.5 models are served only to accounts that used them before.
- "Suggest with AI" on every requirement row suggests the interpretation, the evidence, the response note and
  a compliance position with its reason, from the tender, the bid record and approved knowledge only. Each
  suggestion sits under its field with Use, Edit first and Dismiss; nothing is saved until you use or edit it.
  Evidence only ever names approved knowledge: where none proves the requirement, the row says what is
  missing instead of naming a certificate. "Suggest for all" fills only the empty fields of the rows in the
  current list, and "Use all suggested text" saves those in one go; compliance positions are chosen row by
  row (D-036).
- "Suggest for all empty boxes" in each section's confirmations, and "Suggest with AI" for the estimate's
  Assumptions and Exclusions, which lists the conditions the tender states with their requirement codes.
- Every "needs confirmation" statement in a proposal section has a clear details box. What you type is saved
  per section and statement, goes into the section text with a citation to the saved details, and is used
  when the section is drafted again (D-035, migration 0026). The box is readable in the night and light
  themes and in Arabic.
- "Suggest with AI" on each confirmation writes a draft for the details box from the tender, its requirements,
  approved knowledge and the bid record only, and lists what is still needed from you. A model's sentences
  without a source are dropped; with no model connected, the suggestion is assembled from the same sources.
  Nothing is saved until you press Save details or Confirm.
- The English/Arabic switch shows at the top of every screen, sign-in included, on phones too. Build with
  `NEXT_PUBLIC_ENABLE_ARABIC=false` to hide it.

### Security
- The commercial Word file no longer prints the margin and earlier totals in its revision history. Version
  notes carry no figures, notes saved by earlier versions are cleaned when printed, and the last check
  before a final commercial export also catches a bare "Margin 25%".
- Prices, costs, margins and cost rates are hidden from contributors, technical reviewers and auditors in
  the bid page and API, BOQ, rate cards, BOQ workbook, commercial preview and export, dashboard totals and
  audit log (D-007). They still see that an estimate exists and whether it passes the margin rule.
- The latest decision at each approval stage counts. A rejection or change request withdraws an earlier
  approval or margin exception of the same version and puts the bid back in review.
- A final export is checked again just before the file is released. If the bid was edited or an approval
  was withdrawn while the file was being prepared, no file is released (409) and the export is run again.
- Pages follow the same rule as the API: with a temporary password or a missing required authenticator,
  every workspace page leads to the account page and loads no workspace data.
- Setting up an authenticator app needs the current password, and replacing one also needs a current code
  or a recovery code. The old authenticator stays active until the new one is confirmed (migration 0025).
- Each approval stage of a document version needs a different person, admins included (D-033). The
  "Out-of-Office / Leave Delegate" override is removed, and the export check counts one signature per person.
- An erasure request no longer erases an account that also belongs to another workspace. Erasure also
  clears the account's authenticator secret and recovery codes.

### Fixed
- A note merged across several Excel columns was read once per column, so requirements from that row repeated
  it ("DISCLAIMER: … | DISCLAIMER: …"). Merged cells are now read once, and requirements extracted before the
  fix show the text once without uploading the file again.

### Changed
- "Other documents the tender booklet asks for" in the Saudi document checklist is optional. It no longer
  shows as Required or blocks readiness, and marking it not applicable raises no warning. A tender pack that
  mentions documents to submit still gets a gentle note until the item is ready or marked not applicable.
- "Confirm all" now confirms only statements that have details. Statements with an empty box stay open
  until you add details or confirm them one by one.
- Section drafts reason from the bid: the model gets the tender reference, deadline and duration, and the
  details your team entered, and must cite each fact or mark it as needing confirmation. A section with no
  linked requirement shows the requirements that fit it by wording, or says why there are none, instead of
  "No technical requirements are currently mapped". The opening line uses the section's own title.
- Requirements linked to a section that a format change removed are linked again to the current sections
  when sections change and before a section is drafted. Links to existing sections are kept.
- Requirements are matched to sections by the tender's own wording: the heading each requirement sits
  under in the tender and its quoted clause, against topic words for every section in English and Arabic
  (for example staffing, key personnel, safety, technical data). Letter and appendix sections no longer
  collect requirements by accident.
- Drafts quote the requirement in the tender's own words in the traceability table, and the model gets the
  verbatim clause and its tender heading with an instruction to keep the tender's terms. The agents use the
  same matching for requirements whose section was replaced, without saving anything.
- Investor pitch deck: the team slide now names the founder, Osama Bahamam, Founder & CEO, with an
  approved one-line background in place of the placeholder.
- The bid page loads each step's screen when it is needed, and fetches the rest in the background. Opening a
  link to a step goes straight to that step, and changing step starts at the top of the new one.
- On phones the bid header is about half as tall, the step list stays in reach while scrolling, and the
  compliance list is readable without sideways scrolling. The step list and side panel no longer slide under
  the top bar on desktop.
- The submission deadline can be changed on the Bid details step, for example after an addendum. The change is
  recorded, and approvals of the old date are withdrawn.
- `scripts/prepare-demo.ts` gets the demo workspace ready for a presentation through the app's own API: three
  fictional tenders at three stages, one of them approved and ready to export. It can be run again safely.
- The local Docker stack shows the English/Arabic switch. Arabic screens keep the notice that the wording has not
  been checked by a native speaker.
- The agent steps say "Loading…" until the latest run has loaded, instead of "Not run yet".
- Saudi bids follow one of two formats, in English and Arabic: government (EXPRO forms A to Y with the tender
  letter) or Saudi Aramco (its technical and commercial envelopes). They replace the earlier Saudi and
  international section lists (D-034). The customer decides which one a new bid starts from; "Use this format"
  switches an existing document. It removes only empty sections and never written text.
- Each form section is written with that form's own fields and table columns. What the app knows is filled in,
  and every other field waits for an answer. Confirming a field that is still blank is refused.
- The submission checklist of an Aramco bid follows Aramco: its e-bidding portal and two envelopes, without
  Etimad, the tender booklet purchase or government-law rules. A buyer type already saved on a bid is kept.
- An offer letter with firm-offer validity, addenda, commitments and a signature block, and the total in
  words in English and Arabic.

### Fixed
- Notes for the bid team (draft notices, filling instructions, version fingerprint, approval status and
  internal change history) appear only in drafts. An approved export has none of them.
- Commercial sections no longer repeat the same price summary, and the price schedule lists every item.
- Arabic exports are Arabic throughout: cover, contents, headers, footers, page numbers and price pages, with
  tables running right to left and the deadline in both calendars.
- A final commercial export is refused when a section shows a different total from the saved estimate.
- "See approvals below" on the review step scrolls to the approvals; it stopped at the readiness checks.
- Windows: `SHARE-ON-NETWORK-ON` stopped with a red NativeCommandError while saving the network certificate.
  Windows PowerShell 5.1 treated docker's normal "Copying ..." message as an error. Every docker call in
  `windows/bidforge.ps1` now runs through `Invoke-Native` and is judged by its exit code.

### Added
- Install on phones. BidForge can be added to a phone's home screen and opens full screen like an app
  (web app manifest, app icons, theme-coloured status bar, iPhone home screen tags). Android Chrome offers
  "Install app" in the account menu; on iPhone the same item explains Share → Add to Home Screen. A service
  worker shows a bilingual offline page when the server can't be reached and caches only public build files,
  never pages, API responses or bid data. The container image now includes the `public/` folder.
- Demo mode switch and network sharing on the local stack. `ENABLE_DEMO_MODE` in `.env` now turns the demo
  workspaces off and on (default on locally). An optional `lan` profile serves BidForge over HTTPS on port
  8443 to other computers on the same network through Caddy with a locally issued certificate; the
  plain-HTTP port stays on `127.0.0.1`. New `windows/` folder with double-click files for Docker Desktop:
  start, stop, status, demo mode on/off (refuses to turn demo off before a real workspace exists, and
  offers to create one), create a workspace, and network sharing on/off.
- ClamAV on the local stack: `compose.yaml` has an optional `antivirus` profile. With
  `COMPOSE_PROFILES=antivirus` and `MALWARE_SCANNER=clamd` in `.env`, `docker compose up -d --build` starts
  ClamAV with the app and every upload is scanned.
- Virus scanning with ClamAV. With `MALWARE_SCANNER=clamd`, every upload (tender files, templates, logos)
  is scanned by ClamAV's clamd daemon after the built-in checks; an infected file is quarantined and a file
  ClamAV cannot scan is refused. Archives are scanned once as a whole (ClamAV looks inside). The production
  stack runs the official ClamAV container with signature updates and uses it by default. Admin → System
  health shows the ClamAV version and signature date, and an error while ClamAV does not answer.
- Production hardening (phase 8). The web process refuses to start on a database connection that
  Row-Level Security would not apply to (a superuser, a role with BYPASSRLS, a table owner, or a tenant
  table without RLS), with the reason in the log. Login, MFA and API rate limits are kept in the database
  (migration 0024) as a keyed hash of each bucket, so every instance shares them and a restart does not
  clear them. Unhandled request errors are logged as structured JSON without bodies, headers, query
  strings or email addresses. Admin → System health shows the database, schema, runtime role, storage,
  audit chain, file scanning (built-in rules only; ClamAV is not connected) and AI status.
- Proposal readiness dashboard (phase 7, Part 15) at the top of the Review step. Ten checks and the final
  human approval, each worked out from the bid as it is now: requirement coverage, evidence traceability,
  mandatory compliance, BOQ reconciliation (exact decimals), pricing validation, technical-commercial
  consistency (the agents' review on current content and open critical topics), legal risk (open contract
  risks and legal sources still to confirm), document quality (empty sections, confirmation markers, prices
  in the technical proposal), Arabic-English consistency and submission completeness. Not-applicable
  requirements are never counted as covered; a failed critical check keeps the bid "Not ready". Each check
  links to the step where it is fixed. Shows counts only, never amounts.
- Proposal structures (phase 6b). The technical and commercial documents can follow the Saudi or the
  international structure of the master prompt (Parts 8 and 9), with English and Arabic headings. The
  structure is suggested from the project setup's jurisdiction and a person picks the sections to add;
  sections already there keep their names, order and text, and "if it applies" sections are added only when
  picked. New sections take the document's output language. Cover, document control and table of contents
  are made by the document engine.
- Six-step requirement responses (Part 10). One click writes a "Responses to Tender Requirements" section
  with a block per technical requirement: requirement (quoted, with file, page and clause), understanding,
  proposed solution, implementation, evidence and acceptance. It uses only what the bid records; each gap is
  a confirmation or evidence marker, so final export stays held until a person fills it.
- Proposal documents (phase 6a). Word exports open with a document control table (document, client,
  reference, version, content fingerprint, deadline, classification, status) and the revision history of
  that document; the table of contents is now a Word field over the section headings with links, which
  Word fills with page numbers when it opens the file; every page has a header with the classification and
  a "Page X of Y" footer. Right-to-left text marks each run and table as right-to-left, not only the
  paragraph. Commercial documents (Word and PDF) include the client-facing manpower rates and payment
  schedule from the commercial model. Each document uses its own output language from the project setup.

### Fixed
- Phone layouts: the header subtitle no longer runs under the header buttons, the language button shows its
  icon only on phones, the smallest phones show the logo mark alone, and the dashboard deadline list, tender
  picker, AI page and documents step no longer spill past the screen edge at 320 to 390 pixels wide.
- The commercial PDF printed the internal gross margin ("Internal Gross Margin Snapshot") in a client
  document. It no longer does.

### Changed
- Final export now needs the agents' review (owner's decision, 2026-12-21). Each review stores the content
  hash of both proposals (migration 0023); the export gate refuses a document the agents have not reviewed,
  or one that changed after their last review, and the collaboration workspace says which proposal needs
  another review. Resource detection no longer treats "storage" or "switch" as items to price, and
  requirements a person marked compliant, an exception or not applicable no longer count as unanswered.
- Investor pitch deck: the hiring plan now shows each hire's full employer cost, with medical insurance,
  family insurance (spouse SAR 5,000 and SAR 2,500 a child a year), iqama renewal and work permit fees for
  expat hires (SAR 10,350 a year), GOSI by nationality and end-of-service pay, in place of a flat 20%. An HR
  and people operations officer joins the plan (team of nine), and company fees (visas for expat hires,
  CR, Qiwa, Muqeem, Balady, audit) are counted. The raise is now USD 1.2M (about USD 1.19M before
  rounding); use of funds updated. Possible savings (small-firm levy waiver, Monsha'at Estrdad refunds,
  HRDF wage support) are listed but not counted.
- Investor pitch deck: the pricing slide now shows a founding customer offer for the first 10 customers
  (free 30 to 60 day pilot, about 40% off the first year, Starter payable monthly at SAR 1,500).
- Investor pitch deck redesigned in a light style: white slides, navy text, deep green and gold
  accents, Cambria headings, a cover panel with a gold star lattice, and square cards with a coloured
  side bar for highlights. Content is unchanged. `docs/deck/make-backgrounds.cjs` draws the new art.
- Investor pitch deck: a new pricing slide proposes a yearly subscription in three tiers (Starter
  SAR 18,000, Professional SAR 45,000, Enterprise from SAR 120,000 a year), set against what buyers pay
  for global RFP tools. The business model and investment case slides now say the product is sold yearly.
  Prices are proposals to test with design partners.

### Added
- Legal frameworks (phase 3b). A versioned registry of Saudi and international procurement sources
  (`src/lib/regulatory/registry.ts`): each record keeps its version, reference, publication and effective
  dates, how the date was obtained, the official link and how far it was checked (official text, issuer's
  site, secondary source only, or not checked). The 1440H and 1448H procurement laws are separate versions
  of one law; the 1448H start date follows its Art. 111 (120 days after publication, our count: 2 January
  2027). Standards, client rules, World Bank, UNCITRAL, FIDIC and ISO entries carry no dates unless checked
  and apply only when the tender cites them. `GET /api/bids/{id}/frameworks` and a "Rules that apply" card
  on the overview pick the framework from the project setup and the law version from the tender dates,
  keep Saudi and international lists apart, and warn when a tender falls across the law change.
- Project setup (phase 3a of the platform plan) on the bid's overview step. Each section can be set,
  left "not known yet" or skipped, takes several values and your own entries, and keeps the file and page
  when a value is taken from the tender intelligence report: jurisdiction, industries, client category,
  legal contract types (59 in five groups), pricing models, procurement methods, delivery models, payment
  structure, proposal requirements, detail, strategy, duration and renewal, and instructions. Contract
  type, pricing model, procurement method, delivery model, duration and payment structure are separate
  fields; a code from one list is refused in another. Every save is a version with who, when and a note.
  Separate language settings for agent discussion, technical proposal, commercial proposal and reports;
  changing the language of an approved document asks first and then withdraws its approvals. A new
  "Company and business relationship" list records each company taking part, its roles in this bid and
  its relationship to the bidder; a related party stays unconfirmed until a person confirms it. Open
  questions (contract type, contracting entity, bidding company, JV members, FIDIC, manpower duration,
  unconfirmed related parties) are listed instead of guessed. The new-bid form now sends the jurisdiction
  and currency you choose instead of always Saudi Arabia and SAR. Migration 0020.
- Platform audit and build plan (`docs/audit/2026-12-21-platform-audit.md`): architecture report, feature gap
  matrix, target architecture, data model plan, three-agent design, regulatory knowledge design, template and
  commercial engine plans, milestones and a prioritised backlog, with the new procurement law's dates checked
  against Umm Al-Qura.
- Tender intelligence (phase 2 of the platform plan). Requirements now get a typed trace code (TR technical,
  CR commercial, LG legal, AD administrative), the clause number the tender gives, the agent that owns the
  answer, and fields for the interpretation and the bidder's evidence. Uploaded files get a suggested
  document class (tender booklet, BOQ, specification, contract, addendum, clarification, drawing, forms,
  company document) with its confidence. A new Tender intelligence report on the Documents step reads the
  current files and shows 19 fields (title, reference, client, jurisdiction, industry, procurement type,
  duration, scope, dates, platform, language, currency, evaluation method, envelopes, bonds, validity),
  each with the file and page it came from, plus mandatory documents, eligibility, contract conditions,
  risks and what is missing. Reports are kept as numbered versions. PowerPoint, CSV and tender ZIP files
  can now be uploaded; every file inside a ZIP passes the same checks as a single upload. An identical file
  re-uploaded under the same name is refused; a copy under another name is kept but its requirements are
  not added twice. Tables read from Word, Excel, PowerPoint and CSV files are now kept with the file.
  Migration 0019.
- Several AI keys per workspace (up to 10), each with its own name, provider and model, on the AI dashboard.
  An admin chooses one key for all three agents, or a different key for each agent (or the built-in rules for
  one of them). The main key is also used for tender reading, drafting and the assistant. The dashboard shows
  which key each agent uses and, under "Model each agent uses now", the provider and model each agent will
  use, or why it uses the built-in rules. The agent cards, the bid's agent step and the activity box show the
  model, provider and key name each agent used in a run. Keys stay encrypted and show only their last four
  characters. The AI dashboard icon now also shows in the header on phones. Migration 0017 moves an existing
  key over as the main key; `/api/ai/key` is replaced by `/api/ai/keys` and `/api/ai/agent-keys`.

### Fixed
- The BOQ reader no longer turns a negative value (credit or deduction) into a positive one; the cell is
  left blank for a person to check. Arabic-Indic digits are read.

### Changed
- Multi-agent mode: the three agents now work on the task at the same time and discuss it instead of taking
  turns. Each first says what it found and what it needs from the others, then answers the points addressed
  to it (for example the Compliance Reviewer takes up the high-risk clauses the Tender Analyst found, and the
  Proposal Writer says which sections will answer the open mandatory requirements), and they finish with the
  next steps they agree on. Each then proposes its part for a person to accept or skip, as before. With a
  model connected, the model may reword each reply; its wording is kept only if it passes the usual checks
  and names no requirement the server's reply did not. The discussion shows live in the activity box
  ("Discussion" filter) and in the Agent discussion tab. The bid's "Run pipeline" button uses the same mode.

### Added
- AI dashboard (`/ai`, linked from the header): an admin can save the workspace's own OpenAI, Anthropic
  Claude or Google Gemini API key. The key is encrypted at rest (AES-256-GCM, bound to the workspace),
  never returned to the browser, logged or audited; screens show only its last four characters. A test
  button tries it with one fixed prompt, and the key can be replaced or removed. It is used only when the
  server allows external AI (`AI_ALLOW_EXTERNAL_INFERENCE=true`) and the workspace admin ticks the consent
  box. Demo mode and the built-in rules need no key. Migration 0015.
- Multi-agent mode on the AI dashboard: pick a bid and a model and run the Tender Analyst, Proposal Writer
  and Compliance Reviewer in turn. They still only propose; a person accepts or skips each one in the bid.
- Agent activity box, on the AI dashboard and under the agents in the bid: every step of a run in order,
  with who did it and when (run started, agent started, tools used, model calls, hand-offs between agents,
  each proposal and each person's decision). It updates while an agent works, can be filtered, and is in
  English and Arabic.

### Changed
- Investor pitch deck: the ask slide now shows a USD 1.1M pre-seed for 18 months with its use of funds,
  the team slide lists the seven planned hires, and a new hiring plan slide shows each role's monthly
  package and cost. Figures are estimates from Saudi salary medians (20 December 2026), kept in one place
  in `docs/deck/build-deck.cjs`. Test counts updated to the 20 December CI run (219 tests).

### Fixed
- New bid form: the optional Reference number and Client or department fields are back (the 17 Dec merge
  had dropped them from the form, though the API still saved them). Drafting: the Gulf "Standard sections"
  panel under the section list is back, so an existing bid can add the standard technical or commercial
  sections it is missing. A test now fails if either is dropped again.
- Bid workspace: Tender analysis, Compliance matrix, Clarifications and the AI agent pipeline opened blank
  pages. The 17 Dec merge had dropped their screens (and the bid intelligence panel and bid details card)
  while the step list still showed them. All are back, and a test now fails if a step has no screen.
- The warning sign on Tender analysis showed whenever a file was uploaded, with nothing behind it. Steps
  now warn only when their screen holds something to act on: agent work waiting for a decision, an agent
  that failed, or compliance gaps (counted the way the compliance matrix shows them).
- Dashboard: "My Tenders 0" next to an existing tender. Each tile now says what its figure counts (all
  tenders, with how many are in progress), BOQ counts priced tenders, and money shows with separators.

### Added
- Demo servers give the synthetic demo bid one finished three-agent run in built-in rules mode (accepted
  without saving facts or drafting sections), so every step of the demo bid has content. The demo tender
  text names its key dates, fee, duration, envelopes, bid bond and validity. Runs once; tests skip it.

### Changed
- Redesign ("Najd night", D-017): ink blue night theme and a refreshed light theme, sand gold actions,
  palm green, ember orange and rose red reserved for status, one bundled typeface for Latin and Arabic
  (IBM Plex Sans Arabic), an eight-point star mark, a framed deadline seal with the Hijri date on the bid
  page, a numbered step rail on large screens and step chips on phones, a dashboard that leads with the
  next deadlines, and a quieter sign-in page. Tracked capital labels, numbered tiles, gradient headings,
  the background grid and entrance motion are gone.
- Investor pitch deck (`BidForge_AI_Investor_Pitch.pptx`, built by `docs/deck/build-deck.cjs`) moved to the
  night theme and updated: Gulf rules for seven buyers, the six-step bid agent, a defensibility slide, a
  sourced market slide (figures and links in `docs/deck/facts.json`), competitor positioning from public
  pages, a seed-round ask slide that stays hidden until the owner fills in the amount, runway and split,
  and a visible founder-led team slide listing the first hires the seed would fund (marked as planned).
  No traction, customers, revenue or team members are claimed.
- New look across the app: a night theme by default (near-black background, faint grid, electric blue to
  cyan accent), lit card edges, numbered home tiles, small mono labels above page titles and calm
  entrance motion that switches off for people who ask for reduced motion. The sun and moon button keeps
  a light theme, remembered per browser. Proposal content (previews, framed sections) always shows on
  white paper. Every screen uses the same colour tokens, so the home page and header no longer differ
  from the bid workspace.

### Added
- Technical and commercial envelopes for Gulf tenders: pick the tender country (Saudi Arabia, UAE federal,
  Dubai, Qatar, Kuwait, Oman or Bahrain) and each of the Technical and Commercial steps shows its own
  documents, checks and readiness. Bid bond amount (rounded up in the local currency), how long it must run,
  offer validity, price leaks, unpriced lines and expiring documents are checked. Every rule names its source
  (`docs/gulf-market-research.md`). Migration `0012`.
- Bid agent: six steps (tender facts, requirement coverage, technical envelope, commercial envelope,
  clarification questions, submission plan). Each step waits for a person to accept or skip it, every
  decision is audited, and it only changes the tender facts the person ticks.

### Fixed
- The technical price leak check now finds QAR, KWD, OMR, BHD, AED and Arabic currency names and digits.
- The Tender Assistant uses an approved local model, frames knowledge text, and keeps a model answer only
  when it cites real evidence and carries no price.
- A workspace admin can no longer deactivate, reset or unlock an account that belongs to another workspace.
- Document expiry in the assistant and knowledge retrieval uses the Riyadh date, not UTC.
- The Saudi submission screen hides the offer value and guarantee amounts from roles that may not see prices.
- The Tender Assistant shows an error when a question fails.

### Security
- CI scans every commit for passwords, keys and tokens with gitleaks (pinned, redacted output). A scan of
  the full history found none. AI agents may now push without asking only to feature branches.
- PostgreSQL Row-Level Security now covers every tenant-owned table, with `WITH CHECK`, and is actually
  enforced: the application connects as a restricted role and sets the tenant context on every statement
  (migration `0005_security_hardening`). Previously RLS covered only some tables and was bypassed.
- Demo mode is opt-in (`ENABLE_DEMO_MODE=true`). It used to be on unless explicitly disabled. Demo tenants
  cannot sign in when it is off.
- Login: per-account and per-address rate limits, lockout after 5 failures for 15 minutes, generic errors,
  equalised timing, failed logins audited. `X-Forwarded-For` is honoured only for `TRUSTED_PROXY_HOPS`.
- Sessions can be revoked on the server (`users.session_version`): logout, deactivation, role change and
  password reset end existing sessions.
- Production start-up rejects weak, placeholder or identical secrets and a non-HTTPS `APP_BASE_URL`.
- Approvals: one person can no longer sign more than one stage of the same document version.
- Export gate recomputes the content hash from live data; the hash now includes requirement text, stale
  flags, the estimate row, bid header fields and the template version. Remapping requirements and
  processing a file now re-snapshot and invalidate approvals.
- Editing the content of an approved knowledge asset moves it back to `review`.
- Estimates: cost rates come from the approved rate card on the server; manually entered costs require an
  executive exception; rate-card version is validated.
- Uploads are read with a hard byte cap before parsing (413); archive entries are inflated as a bounded
  stream; PNG inflate is bounded.
- SVG logos are checked after decoding character references and served with a sandbox CSP.
- Page CSP uses per-request nonces; `unsafe-inline` and `unsafe-eval` removed for scripts. Added HSTS,
  COOP and CORP headers. API responses get `default-src 'none'`.
- Audit log: canonical JSON hashing, per-tenant serialised appends, append-only database grant.
- Prompt-injection screening normalises text, covers more phrasings including Arabic, prevents frame
  escape, and is applied to knowledge-library text as well.
- `/api/health` no longer reveals configuration.
- Dependencies: `zod` upgraded to 4.x; `postcss` and `uuid` pinned to patched versions.

### Fixed
- The dashboard's "Deadlines (14d)" count included deadlines that had already passed. Overdue deadlines
  are now counted separately.
- **The PostgreSQL path did not work.** Several statements compared boolean columns to `1`/`0`, which
  only SQLite accepts, and nothing was tested on PostgreSQL. The full test suite now runs on both
  databases (`npm run test:postgres`), with result types normalised so behaviour is identical.
- Audit-chain verification reported false tampering on PostgreSQL (JSONB key order) and could fork under
  concurrent writes on either database.
- Arabic text in PDFs was garbled wherever no Arabic system font existed, including the container image;
  a font covering Arabic and Latin is now bundled, and cover-page names render in it.
- Container image build failed (`npm ci --omit=dev` before `next build`); the image could not write its
  storage directory.
- One requirement line longer than 1,000 characters failed the whole file; only the first 100
  requirements were kept without warning; re-processing a file duplicated its requirements.
- Formatted, formula and hyperlink spreadsheet cells were read as `[object Object]`.
- Human edits to a section dropped its citations.
- A draft run that failed mid-way stayed in status `running`.
- Estimator: a fully discounted bid with cost reported 0% margin; printed lines could differ from the
  subtotal by cents; a margin displayed as equal to the floor could be flagged below it; VAT and
  withholding rates are validated. Estimator errors return 400 instead of 500.
- Reading approvals or a bid no longer writes compliance findings.

### Added
- Bid key dates and results (overview step, `/api/bids/{id}/tracking`, migration `0011`): each bid keeps
  the tender's key dates (last day for enquiries, site visit, pre-bid meeting, submission, envelope
  opening, expected award) with Hijri dates and overdue or due-soon flags, and records the result once the
  buyer decides: won, lost, cancelled, withdrawn or no bid, award date, our price, the winning bidder and
  price, loss reasons and lessons. Prices are hidden from roles that cannot see BOQ costs, kept out of the
  audit log, and a reviewer's save cannot clear them. The dashboard's tenders view adds win rate, bids
  awaiting a result, overdue deadlines and key dates due in the next 14 days.
- Saudi submission readiness (review step, `/api/bids/{id}/submission-readiness`, migration `0010`): a
  pre-submission checklist of the company documents, guarantees, bid files and local content items Saudi
  buyers ask for, built from the Government Tenders and Procurement Law (M/128, 1440H), its Implementing
  Regulations (1441H) and the Local Content Preference Regulations. Checks each document's expiry against the
  bid opening date (Saudization certificate: 90 days from issue; initial guarantee: 90 days after opening),
  calculates initial and final guarantee amounts with `decimal.js`, shows Gregorian and Umm al-Qura Hijri
  dates, points to the pages of the tender pack that ask for each document, and lists the standard terms of
  the 1440H law and of the new 1448H law (M/76). Terms that could not be confirmed from an official source,
  and all 1448H terms, are marked "Requires authorized review". See `docs/saudi-tender-requirements.md`.
- `npm run tenant:create` (`scripts/create-tenant.ts`): creates a real workspace and its first admin when demo mode is off.
- Model-drafted technical sections through a local or external OpenAI-compatible endpoint, behind a
  grounding guardrail (`src/server/services/llm.ts`, `grounding.ts`). Commercial sections never use a model.
- `[NEEDS CONFIRMATION]` markers block final export.
- User management API (`/api/admin/users`): create, change role, deactivate, unlock, reset password.
- Data-subject requests: status changes, account-data export and erasure (`PATCH /api/admin/dsr`).
- Retention purge (`npm run retention:purge`) and audit verification (`npm run audit:verify`) commands.
- Docker-only local stack (`compose.yaml`) on PostgreSQL with a migration job and two database roles;
  production-reference compose; multi-stage non-root image with health check; `.dockerignore`.
- Company profiles with logo handling, document templates with reference-DOCX analysis, and separate
  Technical and Commercial proposal documents with independent sections, approvals, previews and exports
  (migrations `0002`–`0004`; present in 0.1.0 code but previously undocumented here).
- CI workflow; ADRs 0003–0005.

### Changed
- Requirement extraction is recorded and described as rule-based, not as an AI provider.
- Provider setting `gemini` removed; it sent the same request as `openai_compatible`. New setting
  `local_openai_compatible`.
- `[NEEDS CONFIRMATION]` finding raised from warning to blocker; readiness percentage recalculated.
- Scanned PDF pages are reported as unread instead of returning placeholder OCR text.
- Documentation rewritten to describe only what the code does.

## [0.1.0] - 2026-11-26
### Added
- Multi-tenant authentication, RBAC (7 roles), CSRF Origin checks, sliding-window rate limits, and security headers.
- Dual database layer: PostgreSQL schema and `node:sqlite` local demo/test adapter.
- Tender upload and multi-format parser (`.pdf`, `.docx`, `.xlsx`, `.txt`) with magic-byte checks, ZIP-bomb bounds and malware heuristics.
- Requirement extraction with page/section citations, response matrix, and stale tracking on re-upload.
- Versioned knowledge library (`draft`/`review`/`approved`/`retired`), conflict surfacing, per-bid disable toggle.
- Section drafting with `[NEEDS CONFIRMATION]` markers, scoped regeneration, and English LTR / Arabic RTL layout.
- Deterministic `decimal.js` estimator, configurable tax rulesets marked Requires Authorized Review, version-bound 4-stage approvals with automatic invalidation, and server-gated PDF/DOCX export.
- SHA-256 hash-chained audit trail, DSR register, and unit/integration/security/E2E tests.
- Versioned company profiles with PNG/JPEG/SVG logo checks, hidden-by-default registration/tax identifiers, branding preview, and frozen branding snapshots on approved exports.
