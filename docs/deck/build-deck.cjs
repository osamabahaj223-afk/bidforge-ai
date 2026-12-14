// Builds BidForge_AI_Investor_Pitch.pptx. Run inside the bidforge-deck-tools container:
//   node build.js /shots /out/BidForge_AI_Investor_Pitch.pptx
const fs = require('fs');
const path = require('path');
const pptxgen = require('pptxgenjs');
const { applyTheme } = require('/skill/scripts/apply_theme.js');

const SHOTS = process.argv[2] || '/shots';
const OUT = process.argv[3] || '/out/deck.pptx';
const FACTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'facts.json'), 'utf8'));

const THEME = {
  name: 'BidForge',
  headFontFace: 'Cambria',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '14213A', // navy (text)
    lt1: 'FFFFFF',
    dk2: '0B1424', // deep navy (dark slides)
    lt2: 'F4F7FA', // mist (card fill)
    accent1: '0E9F8A', // teal
    accent2: 'F2B84B', // gold
    accent3: '56657B', // slate (secondary text)
    accent4: 'BDEFE3', // mint
    accent5: 'B7C3D4', // pale slate
    accent6: 'E8FFFA', // pale mint
    hlink: '0E9F8A',
    folHlink: '56657B',
  },
};

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = 'BidForge AI — Investor discussion draft';
pres.author = 'BidForge AI';
const C = pres.SchemeColor;
const HEX = THEME.colors;

const W = 13.33;
const M = 0.6; // side margin
const FOOT = 'BidForge AI  ·  Investor discussion draft';

pres.defineSlideMaster({
  title: 'DARK',
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: M, y: 2.2, w: 10.4, h: 1.6, fontSize: 44, bold: true, color: C.background1, align: 'left', valign: 'top', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: M, y: 4.25, w: 8.6, h: 1.6, fontSize: 20, color: C.accent4, align: 'left', valign: 'top', margin: 0 }, text: '' } },
  ],
});

pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: HEX.lt1 },
  margin: [0.5, M, 0.8, M],
  objects: [
    { placeholder: { options: { name: 'kicker', type: 'body', x: M, y: 0.42, w: 8, h: 0.3, fontSize: 12, bold: true, color: C.accent1, charSpacing: 2, margin: 0, valign: 'top' }, text: '' } },
    { placeholder: { options: { name: 'title', type: 'title', x: M, y: 0.74, w: W - 2 * M, h: 0.95, fontSize: 30, bold: true, color: C.text1, align: 'left', valign: 'top', margin: 0 }, text: '' } },
    { text: { text: FOOT, options: { x: M, y: 7.0, w: 6, h: 0.3, fontSize: 10, color: C.accent3, margin: 0 } } },
  ],
  slideNumber: { x: W - M - 0.6, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: HEX.accent3, align: 'right' },
});

function content(section, kicker, title, notes) {
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: section });
  s.addText(kicker.toUpperCase(), { placeholder: 'kicker' });
  s.addText(title, { placeholder: 'title' });
  if (notes) s.addNotes(notes);
  return s;
}

function card(s, x, y, w, h, fill = C.background2) {
  s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.12, fill: { color: fill }, line: { color: fill, width: 0 } });
}

function text(s, t, o) {
  s.addText(t, { isTextBox: true, margin: 0, valign: 'top', color: C.text1, fontSize: 15, ...o });
}

function numberDot(s, n, x, y, dark = false) {
  s.addShape(pres.ShapeType.ellipse, { x, y, w: 0.5, h: 0.5, fill: { color: dark ? C.accent2 : C.accent1 }, line: { color: dark ? C.accent2 : C.accent1, width: 0 } });
  s.addText(String(n), { isTextBox: true, x, y, w: 0.5, h: 0.5, align: 'center', valign: 'middle', fontSize: 15, bold: true, color: dark ? C.text2 : C.background1, margin: 0 });
}

function shot(s, file, x, y, w, h, alt) {
  const p = path.join(SHOTS, file);
  if (!fs.existsSync(p)) throw new Error(`Missing screenshot: ${p}`);
  s.addShape(pres.ShapeType.roundRect, { x: x - 0.06, y: y - 0.06, w: w + 0.12, h: h + 0.12, rectRadius: 0.08, fill: { color: C.background1 }, line: { color: HEX.accent5, width: 0.75 }, shadow: { type: 'outer', color: '14213A', opacity: 0.18, blur: 12, offset: 3, angle: 90 } });
  s.addImage({ path: p, x, y, w, h, altText: alt, sizing: { type: 'cover', w, h } });
}

// ------------------------------------------------------------------ 1. Title
pres.addSection({ title: 'Opening' });
{
  const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Opening' });
  text(s, 'INVESTOR DISCUSSION DRAFT  ·  KSA', { x: M, y: 1.7, w: 8, h: 0.3, fontSize: 12, bold: true, color: C.accent2, charSpacing: 2 });
  s.addText('BidForge AI', { placeholder: 'title' });
  s.addText('Governed proposal software for teams that bid. Tender documents and approved company knowledge in; sourced technical and commercial proposals out, ready for human review.', { placeholder: 'body' });
  text(s, 'November 2026', { x: M, y: 6.6, w: 4, h: 0.3, fontSize: 12, color: C.accent5 });
  s.addNotes('Open with what the product is in one sentence. This is a discussion draft: the product is built and running; customers, pricing and the raise are still to be established.');
}

// ------------------------------------------------------------------ 2. Problem
pres.addSection({ title: 'Problem and solution' });
{
  const s = content('Problem and solution', 'The problem', 'Bidding is still a document-production job',
    'Frame the pain from the bid team\'s point of view. These are the three patterns the product is designed around; quantify them with design partners rather than quoting market statistics.');
  text(s, 'Every response starts with a deadline and a pile of files.', { x: M, y: 1.75, w: 9, h: 0.4, fontSize: 18, color: C.accent3 });
  const items = [
    ['Scattered knowledge', 'Winning work, approved clauses and delivery evidence sit across old bids, folders and inboxes.'],
    ['Repeated manual work', 'Teams copy scope, timelines, staffing, security answers and pricing into each new response.'],
    ['Risk at the finish line', 'Unsupported claims, missed requirements and margin mistakes surface late, when review time is short.'],
  ];
  items.forEach(([h, b], i) => {
    const x = M + i * 4.1;
    card(s, x, 2.5, 3.85, 2.75);
    numberDot(s, i + 1, x + 0.3, 2.8);
    text(s, h, { x: x + 0.3, y: 3.5, w: 3.25, h: 0.4, fontSize: 17, bold: true });
    text(s, b, { x: x + 0.3, y: 3.95, w: 3.25, h: 1.2, fontSize: 15, color: C.accent3 });
  });
  card(s, M, 5.55, W - 2 * M, 1.05, C.text2);
  text(s, 'The opportunity', { x: M + 0.35, y: 5.72, w: 3, h: 0.3, fontSize: 12, bold: true, color: C.accent2, charSpacing: 2 });
  text(s, 'Move proposal teams from document assembly to bid judgment.', { x: M + 0.35, y: 6.02, w: 11, h: 0.45, fontSize: 20, bold: true, color: C.background1 });
}

// ------------------------------------------------------------------ 3. Solution
{
  const s = content('Problem and solution', 'The solution', 'A governed workflow from tender to bid',
    'Walk the four stages left to right. Stress the last line: the software never submits a bid, issues a binding quote or exports a final document without the required human approvals.');
  const steps = [
    ['Ingest', 'Tender pack plus approved company knowledge. Files are checked before they are read.'],
    ['Map', 'Requirements, deadlines and source quotes go into one matrix shared by both documents.'],
    ['Draft', 'Technical narrative grounded in cited evidence. Commercial figures computed, never generated.'],
    ['Approve', 'Named reviewers sign the exact version. Any later change sends it back for sign-off.'],
  ];
  steps.forEach(([h, b], i) => {
    const x = M + i * 3.08;
    card(s, x, 2.0, 2.83, 3.0);
    numberDot(s, i + 1, x + 0.28, 2.28);
    text(s, h, { x: x + 0.28, y: 2.98, w: 2.3, h: 0.4, fontSize: 20, bold: true });
    text(s, b, { x: x + 0.28, y: 3.45, w: 2.3, h: 1.45, fontSize: 14, color: C.accent3 });
  });
  card(s, M, 5.35, W - 2 * M, 1.25, C.accent6);
  text(s, 'The software prepares. People decide.', { x: M + 0.35, y: 5.52, w: 11, h: 0.45, fontSize: 22, bold: true });
  text(s, 'No autonomous bid submission, binding quote, legal decision or final export before the required human approvals.', { x: M + 0.35, y: 6.0, w: 11.4, h: 0.5, fontSize: 15, color: C.accent3 });
}

// ------------------------------------------------------------------ 4. Product today
pres.addSection({ title: 'Product' });
{
  const s = content('Product', 'Product today', 'A working product, not a mock-up',
    `This is a screenshot of the running application with synthetic demo data. The figures on the right are from the project's own verification run on ${FACTS.verifiedOn}; they describe engineering status, not customer traction.`);
  shot(s, FACTS.shots.workspace, M, 1.95, 7.6, 4.75, 'BidForge AI bid workspace showing the workflow stages and export blockers');
  const facts = [
    [String(FACTS.testsPostgres), 'automated tests pass, including tenant isolation checked on a real PostgreSQL database'],
    ['2', 'separate governed documents per bid: technical and commercial, each with its own approvals and export'],
    ['EN + AR', 'PDF and Word export with right-to-left Arabic layout'],
  ];
  facts.forEach(([n, l], i) => {
    const y = 1.95 + i * 1.62;
    card(s, 8.6, y, 4.13, 1.45);
    text(s, n, { x: 8.85, y: y + 0.18, w: 3.7, h: 0.55, fontSize: 30, bold: true, color: C.accent1, fontFace: THEME.headFontFace });
    text(s, l, { x: 8.85, y: y + 0.76, w: 3.7, h: 0.62, fontSize: 12.5, color: C.accent3 });
  });
}

// ------------------------------------------------------------------ 5. Two documents
{
  const s = content('Product', 'Product', 'Two documents, one traceable bid workspace',
    'Technical and commercial proposals are deliberately separate: different owners, different approvals, different exports. Pricing never leaks into the technical document. Both draw on the same requirement matrix.');
  shot(s, FACTS.shots.drafting, M, 1.95, 6.3, 3.95, 'Drafting screen with cited evidence and needs-confirmation markers');
  const cols = [
    ['Technical proposal', ['Solution, architecture and scope', 'Delivery method, milestones and team', 'Assumptions, risks and exclusions', 'Security and requirement responses']],
    ['Commercial proposal', ['Price and rate breakdown from the rate card', 'Tax profile and payment milestones', 'Validity, options and commercial terms', 'Margin floor with executive exception']],
  ];
  cols.forEach(([h, items], i) => {
    const x = 7.3 + i * 2.87;
    card(s, x, 1.95, 2.72, 3.95);
    text(s, h, { x: x + 0.22, y: 2.15, w: 2.3, h: 0.6, fontSize: 17, bold: true });
    s.addText(items.map((t, k) => ({ text: t, options: { bullet: true, breakLine: k < items.length - 1 } })), { isTextBox: true, x: x + 0.22, y: 2.85, w: 2.35, h: 2.9, fontSize: 13, color: C.accent3, margin: 0, valign: 'top', paraSpaceAfter: 8 });
  });
  text(s, 'Shared requirement matrix  ·  reusable templates  ·  company profile and logo  ·  approvals bound to the exact version', { x: M, y: 6.25, w: W - 2 * M, h: 0.4, fontSize: 14, color: C.accent3 });
}

// ------------------------------------------------------------------ 6. How drafting works (honest AI slide)
{
  const s = content('Product', 'How it works', 'Three engines, each used where it fits',
    'Be precise here; technical diligence will check it. Requirement extraction is rule-based. Drafting uses deterministic templates by default; a language model can be switched on for technical narrative only, and its output is accepted only if every citation resolves to approved evidence. Pricing is arithmetic on the server and never touches a model. The model can run locally, so tender content need not leave the customer\'s environment.');
  const lanes = [
    ['Rules', 'Requirement extraction', 'Pattern-based reading of the tender: mandatory wording, deadlines, page and section, with the source quote kept beside every requirement.'],
    ['Templates or model', 'Technical narrative', 'Deterministic templates by default. A language model can be enabled for technical sections; its text is rejected unless every citation points to approved evidence, and unsupported lines are marked for confirmation.'],
    ['Deterministic maths', 'Pricing and margin', 'Totals, discounts, tax and margin are computed on the server from the approved rate card. A model never produces a number.'],
  ];
  lanes.forEach(([tag, h, b], i) => {
    const x = M + i * 4.1;
    card(s, x, 1.95, 3.85, 3.55);
    text(s, tag.toUpperCase(), { x: x + 0.3, y: 2.2, w: 3.3, h: 0.3, fontSize: 11, bold: true, color: C.accent1, charSpacing: 2 });
    text(s, h, { x: x + 0.3, y: 2.55, w: 3.3, h: 0.45, fontSize: 18, bold: true });
    text(s, b, { x: x + 0.3, y: 3.15, w: 3.3, h: 2.25, fontSize: 14, color: C.accent3 });
  });
  card(s, M, 5.75, W - 2 * M, 0.95, C.accent6);
  text(s, 'Local option: the model can run inside the customer\'s own environment, so tender content does not have to leave it.', { x: M + 0.35, y: 5.98, w: 11.4, h: 0.55, fontSize: 16, bold: true });
}

// ------------------------------------------------------------------ 7. Trust
{
  const s = content('Product', 'Why BidForge', 'Trust is built into the product',
    'Each item is implemented and covered by automated tests. The last line matters: these are engineering controls, not certifications. Independent assessment comes with the first enterprise pilot.');
  const items = [
    ['Evidence attached', 'Claims link to source files and approved knowledge. Anything unsupported is marked and blocks final export until a reviewer resolves it.'],
    ['Tenant isolation', 'Every query is scoped to the customer, and the database enforces it again with row-level security under a restricted role.'],
    ['Accountable approval', 'Reviewers sign a specific version. One person cannot sign two stages, and any change to content invalidates the sign-off.'],
    ['Tamper-evident record', 'Uploads, edits, approvals, exceptions and exports are written to a hash-chained audit log the application cannot rewrite.'],
  ];
  items.forEach(([h, b], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + col * 6.14, y = 1.95 + row * 2.05;
    card(s, x, y, 5.99, 1.85);
    numberDot(s, i + 1, x + 0.3, y + 0.3);
    text(s, h, { x: x + 1.0, y: y + 0.28, w: 4.7, h: 0.4, fontSize: 19, bold: true });
    text(s, b, { x: x + 1.0, y: y + 0.72, w: 4.75, h: 1.05, fontSize: 13.5, color: C.accent3 });
  });
  text(s, 'Design goal: privacy-aware, security-led engineering. No compliance or certification claim is made without independent assessment.', { x: M, y: 6.25, w: W - 2 * M, h: 0.4, fontSize: 13, italic: true, color: C.accent3 });
}

// ------------------------------------------------------------------ 8. Beachhead
pres.addSection({ title: 'Market and model' });
{
  const s = content('Market and model', 'Beachhead', 'Start with teams that repeat complex answers',
    'The initial customer profile is a hypothesis from the product brief. No customer counts or adoption data exist yet; the design-partner programme is how we test it.');
  card(s, M, 1.95, 6.2, 4.3, C.text2);
  text(s, 'INITIAL CUSTOMER PROFILE', { x: M + 0.4, y: 2.25, w: 5.4, h: 0.3, fontSize: 11, bold: true, color: C.accent2, charSpacing: 2 });
  text(s, 'KSA-based IT services firms, systems integrators and engineering consultancies with recurring tenders and reusable delivery knowledge.', { x: M + 0.4, y: 2.65, w: 5.4, h: 1.9, fontSize: 21, bold: true, color: C.background1 });
  text(s, 'Wedge: requirement mapping, approved evidence and human approval gates, in English and Arabic.', { x: M + 0.4, y: 4.75, w: 5.4, h: 1.2, fontSize: 15, color: C.accent4 });
  text(s, 'Expand after proof', { x: 7.3, y: 1.95, w: 5.4, h: 0.4, fontSize: 19, bold: true });
  ['Professional and B2B services', 'Logistics and supply tenders', 'Enterprise bid offices and partner ecosystems'].forEach((t, i) => {
    const y = 2.55 + i * 1.05;
    card(s, 7.3, y, 5.43, 0.9);
    text(s, t, { x: 7.6, y: y + 0.27, w: 4.9, h: 0.4, fontSize: 16 });
  });
  text(s, 'Expansion only after pilots validate the workflow.', { x: 7.3, y: 5.85, w: 5.4, h: 0.4, fontSize: 13, italic: true, color: C.accent3 });
}

// ------------------------------------------------------------------ 9. Positioning
{
  const s = content('Market and model', 'Positioning', 'Where we expect to be different',
    'Buyers will compare us with general-purpose AI chat and with established RFP response software such as Loopio, Responsive and AutogenAI. We have not run a verified feature comparison; the right-hand column is what the product does today, and the differences are hypotheses to test in customer interviews.');
  const rows = [
    ['Starting point', 'A prompt', 'A library of past answers', 'The tender itself, mapped requirement by requirement'],
    ['Evidence', 'Pasted in by the user', 'Depends on library upkeep', 'Retrieved from approved assets, cited, checked before export'],
    ['Pricing', 'Outside the tool', 'Usually outside the tool', 'Separate commercial document with margin controls'],
    ['Sign-off', 'The team\'s own process', 'Workflow features vary', 'Approvals bound to the exact version, enforced on the server'],
    ['Arabic and KSA', 'General purpose', 'To verify per vendor', 'Right-to-left output, SAR profiles, local-model option'],
  ];
  const header = ['', 'Generic AI chat', 'RFP response software', 'BidForge AI'];
  const tbl = [header.map((h, i) => ({ text: h, options: { bold: true, color: i === 3 ? HEX.lt1 : HEX.dk1, fill: { color: i === 3 ? HEX.accent1 : HEX.lt2 }, fontSize: 14 } }))].concat(
    rows.map((r) => r.map((c, i) => ({ text: c, options: { bold: i === 0, color: i === 0 ? HEX.dk1 : i === 3 ? HEX.dk1 : HEX.accent3, fill: { color: i === 3 ? HEX.accent6 : HEX.lt1 }, fontSize: 13 } })))
  );
  s.addTable(tbl, { x: M, y: 1.95, w: W - 2 * M, colW: [2.0, 2.9, 3.1, 4.13], rowH: 0.68, border: { type: 'solid', color: HEX.accent5, pt: 0.5 }, margin: [0.06, 0.14, 0.06, 0.14], valign: 'middle', fontFace: THEME.bodyFontFace });
  text(s, 'Middle columns describe the category in general, not a verified comparison of any named vendor. To validate in customer interviews.', { x: M, y: 6.3, w: W - 2 * M, h: 0.4, fontSize: 12.5, italic: true, color: C.accent3 });
}

// ------------------------------------------------------------------ 10. Business model
{
  const s = content('Market and model', 'Business model', 'Recurring revenue with room to expand',
    'This is a model to validate, not an established price list. Pricing, packaging and gross margin come out of customer discovery and the paid pilots.');
  const items = [
    ['Subscription', 'Per workspace or annual organisation licence'],
    ['Usage tiers', 'Bid volume, document pages and processing bands'],
    ['Enterprise', 'Single sign-on, private or on-premise deployment, retention controls, support'],
    ['Expansion', 'More teams, templates, integrations and governed knowledge packs'],
  ];
  items.forEach(([h, b], i) => {
    const x = M + i * 3.08;
    card(s, x, 1.95, 2.83, 3.2);
    numberDot(s, i + 1, x + 0.28, 2.23);
    text(s, h, { x: x + 0.28, y: 2.95, w: 2.3, h: 0.7, fontSize: 17, bold: true });
    text(s, b, { x: x + 0.28, y: 3.7, w: 2.3, h: 1.3, fontSize: 14, color: C.accent3 });
  });
  text(s, 'Illustrative. Pricing, packaging, gross margin and willingness to pay are still to be established with customers.', { x: M, y: 5.5, w: W - 2 * M, h: 0.4, fontSize: 13, italic: true, color: C.accent3 });
}

// ------------------------------------------------------------------ 11. Go to market
{
  const s = content('Market and model', 'Go-to-market', 'Earn the right to scale through focused pilots',
    'Three to five design partners is a target, not a signed pipeline. Each stage has a measurable exit: baseline first, then paid pilot metrics, then a repeatable onboarding package.');
  const steps = [
    ['Design partners', 'Select 3 to 5 bid teams. Shadow live proposals. Baseline time and quality.'],
    ['Paid pilot', 'Deploy one template and knowledge library. Measure use, citation accuracy and review time.'],
    ['Repeatable sale', 'Turn the best workflow into onboarding playbooks, templates and a security pack.'],
    ['Expand', 'Add CRM and content connectors, more sectors and enterprise deployment options.'],
  ];
  steps.forEach(([h, b], i) => {
    const y = 1.95 + i * 0.98;
    card(s, M, y, 7.4, 0.85);
    numberDot(s, i + 1, M + 0.2, y + 0.175);
    text(s, h, { x: M + 0.95, y: y + 0.12, w: 2.2, h: 0.6, fontSize: 16, bold: true, valign: 'middle' });
    text(s, b, { x: M + 3.2, y: y + 0.12, w: 4.05, h: 0.62, fontSize: 12.5, color: C.accent3, valign: 'middle' });
  });
  card(s, 8.3, 1.95, 4.43, 3.79, C.text2);
  text(s, 'PILOT PROOF POINTS', { x: 8.6, y: 2.2, w: 3.9, h: 0.3, fontSize: 11, bold: true, color: C.accent2, charSpacing: 2 });
  const proof = ['Time to first draft', 'Requirement coverage', 'Citation accuracy', 'Review effort', 'Willingness to pay'];
  s.addText(proof.map((t, k) => ({ text: t, options: { bullet: true, breakLine: k < proof.length - 1 } })), { isTextBox: true, x: 8.6, y: 2.65, w: 3.9, h: 2.9, fontSize: 17, color: C.background1, margin: 0, valign: 'top', paraSpaceAfter: 10 });
}

// ------------------------------------------------------------------ 12. Roadmap
pres.addSection({ title: 'Plan' });
{
  const s = content('Plan', 'Roadmap', 'Built, next, later',
    'The first column is done and running. The second is what an enterprise pilot will ask for and is not built yet; say so plainly. Dates depend on staffing and design partners.');
  const cols = [
    ['Built', C.accent1, ['Tender intake with file checks', 'Requirement matrix with source quotes', 'Knowledge library with approval lifecycle', 'Technical and commercial drafting', 'Rate-card estimator and margin floor', 'Version-bound approvals and audit log', 'PDF and Word export, English and Arabic']],
    ['Next', C.accent2, ['Single sign-on and multi-factor login', 'OCR for scanned tenders', 'Dedicated malware scanning service', 'Model-assisted requirement extraction', 'Arabic user interface', 'Independent security assessment']],
    ['Later', C.accent3, ['CRM and document repository connectors', 'Vertical templates and richer localisation', 'Bill-of-quantities assistance', 'Engineering drawing support, with domain validation']],
  ];
  cols.forEach(([h, col, items], i) => {
    const x = M + i * 4.1;
    card(s, x, 1.95, 3.85, 4.75);
    s.addShape(pres.ShapeType.ellipse, { x: x + 0.3, y: 2.27, w: 0.22, h: 0.22, fill: { color: col }, line: { color: col, width: 0 } });
    text(s, h, { x: x + 0.65, y: 2.17, w: 3.0, h: 0.42, fontSize: 19, bold: true });
    s.addText(items.map((t, k) => ({ text: t, options: { bullet: true, breakLine: k < items.length - 1 } })), { isTextBox: true, x: x + 0.3, y: 2.8, w: 3.3, h: 3.75, fontSize: 13.5, color: C.accent3, margin: 0, valign: 'top', paraSpaceAfter: 7 });
  });
}

// ------------------------------------------------------------------ 13. What we are validating
{
  const s = content('Plan', 'Investment case', 'The next milestone is evidence',
    'This slide replaces the caveats that used to sit on every page. Be direct: the product exists; customers, pricing and unit economics do not yet. Funding buys the answers to these four questions.');
  const qs = [
    ['Demand', 'Will bid teams pay to cut repetitive proposal work?'],
    ['Quality', 'Can extraction and citations reach a standard reviewers accept?'],
    ['Economics', 'Do onboarding and model costs leave attractive margins?'],
    ['Trust', 'Can deployment meet enterprise privacy and security needs?'],
  ];
  qs.forEach(([h, b], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + col * 3.72, y = 1.95 + row * 2.2;
    card(s, x, y, 3.55, 2.0);
    text(s, h.toUpperCase(), { x: x + 0.28, y: y + 0.25, w: 3.0, h: 0.3, fontSize: 11, bold: true, color: C.accent1, charSpacing: 2 });
    text(s, b, { x: x + 0.28, y: y + 0.62, w: 3.0, h: 1.3, fontSize: 17, bold: true });
  });
  card(s, 8.3, 1.95, 4.43, 4.2, C.text2);
  text(s, 'WHERE WE ARE', { x: 8.6, y: 2.2, w: 3.9, h: 0.3, fontSize: 11, bold: true, color: C.accent2, charSpacing: 2 });
  const status = ['Product built and running end to end', 'No paying customers yet', 'Pricing and market size not yet validated', 'Design partners being sought'];
  s.addText(status.map((t, k) => ({ text: t, options: { bullet: true, breakLine: k < status.length - 1 } })), { isTextBox: true, x: 8.6, y: 2.65, w: 3.9, h: 3.3, fontSize: 16, color: C.background1, margin: 0, valign: 'top', paraSpaceAfter: 12 });
}

// ------------------------------------------------------------------ 14-16. Owner-completed slides (hidden until filled)
pres.addSection({ title: 'To complete before sending' });
function fillIn(kicker, title, intro, fields, notes) {
  const s = content('To complete before sending', kicker, title, notes);
  s.hidden = true;
  card(s, M, 1.9, W - 2 * M, 0.75, C.accent2);
  text(s, 'Hidden slide. Fill in, then unhide (right-click the slide, Hide Slide). Do not send with empty fields.', { x: M + 0.3, y: 2.08, w: 11.4, h: 0.4, fontSize: 15, bold: true, color: C.text2 });
  text(s, intro, { x: M, y: 2.9, w: W - 2 * M, h: 0.5, fontSize: 15, color: C.accent3 });
  fields.forEach(([label, hint], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + col * 6.14, y = 3.55 + row * 1.5;
    card(s, x, y, 5.99, 1.32);
    text(s, label, { x: x + 0.3, y: y + 0.18, w: 5.4, h: 0.35, fontSize: 16, bold: true });
    text(s, hint, { x: x + 0.3, y: y + 0.58, w: 5.4, h: 0.65, fontSize: 12.5, color: C.accent3 });
  });
  return s;
}
fillIn('Team', 'The team', 'Investors back people first. One line each: role, relevant experience, why this problem.',
  [['Founder / CEO', 'Name, background in bidding, IT services or the KSA market'], ['Technical lead', 'Name, what they have built and shipped before'], ['Commercial lead or advisor', 'Name, relevant customer or sector relationships'], ['Gaps and planned hires', 'Roles the raise will fund']],
  'Owner to complete: real names, roles and backgrounds only.');
fillIn('Market', 'Market size', 'Use sourced figures only and cite each one on the slide.',
  [['Target firms in KSA', 'Number of IT services, SI and engineering consultancies; source'], ['Tenders per firm per year', 'From design-partner interviews; note the sample size'], ['Value per bid team', 'Expected annual contract value, once pricing is tested'], ['Serviceable market', 'Firms x price, with every assumption stated']],
  'Owner to complete with sourced numbers. Public procurement portals and official statistics are suitable sources; do not present estimates as facts.');
fillIn('The ask', 'Funding the proof points', 'State the round and tie every amount to a milestone on the previous slide.',
  [['Raise', 'Amount and instrument'], ['Runway', 'Months, and the milestone it reaches'], ['Use of funds', 'Split across product, pilots and security assessment'], ['Milestones', 'Signed design partners, paid pilots, measured outcomes']],
  'Owner to complete. Do not present placeholders as commitments.');

// ------------------------------------------------------------------ 17. Close
pres.addSection({ title: 'Close' });
{
  const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Close' });
  text(s, 'NEXT STEP', { x: M, y: 1.7, w: 8, h: 0.3, fontSize: 12, bold: true, color: C.accent2, charSpacing: 2 });
  s.addText('Better bid decisions start with better bid preparation', { placeholder: 'title' });
  s.addText('We are looking for design partners and investors to validate the first governed proposal workflow for KSA service firms. Next: agree a pilot scope, a baseline and measurable success criteria.', { placeholder: 'body' });
  s.addNotes('Close on the concrete next step: a pilot scope with a baseline and success criteria. No financing or customers are committed.');
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log('Wrote', OUT);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
