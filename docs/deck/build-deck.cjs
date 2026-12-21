// Builds BidForge_AI_Investor_Pitch.pptx in a light 'Riyadh daylight' design (white canvas, deep green and gold).
//   node docs/deck/make-backgrounds.cjs        (only when the background art changes)
//   node docs/deck/build-deck.cjs [shotsDir] [out.pptx]
// Needs pptxgenjs. The pptx skill's apply_theme.js writes the theme colours; set PPTX_SKILL to
// the skill folder if it is not at /skill. Set SHOW_HIDDEN=1 to render the owner-completed slides
// for review (never send a deck built that way).
// Every market figure comes from docs/deck/facts.json, which names its source.
const fs = require('fs');
const path = require('path');
const pptxgen = require('pptxgenjs');
const { applyTheme } = require(path.join(process.env.PPTX_SKILL || '/skill', 'scripts/apply_theme.js'));

const SHOTS = process.argv[2] || path.join(__dirname, 'shots');
const OUT = process.argv[3] || path.join(__dirname, '../../BidForge_AI_Investor_Pitch.pptx');
const ASSETS = path.join(__dirname, 'assets');
const FACTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'facts.json'), 'utf8'));
const MKT = FACTS.market;
const SHOW_HIDDEN = process.env.SHOW_HIDDEN === '1';

// Light theme: white canvas, navy text, deep green primary, gold accent. Standard mapping:
// dk1 is the text colour and lt1 the background, so new text boxes added in PowerPoint stay readable.
// Headings use Cambria and body text Calibri (both on Windows and Mac Office).
const THEME = {
  name: 'BidForge Daylight',
  headFontFace: 'Cambria',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '14243A', // text (navy)
    lt1: 'FFFFFF', // canvas
    dk2: '4A5A6E', // secondary text
    lt2: 'F3F5F7', // card
    accent1: '0E7C66', // deep green (primary)
    accent2: '9A6F12', // gold (labels, highlights)
    accent3: 'DCE1E7', // card edge and table lines
    accent4: '7A8899', // muted text
    accent5: 'D9480F', // orange: owner to fill in
    accent6: 'E8F3EF', // green tint
    hlink: '0E7C66',
    folHlink: '4A5A6E',
  },
};
const HEX = THEME.colors;

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = 'BidForge AI: investor discussion draft';
pres.author = 'BidForge AI';
const C = pres.SchemeColor;
const BG = C.background1;
const TXT = C.text1;
const CARD = C.background2;
const MUTED = C.text2;
const BLUE = C.accent1;
const CYAN = C.accent2;
const EDGE = C.accent3;
const DIM = C.accent4;
const AMBER = C.accent5;
const TINT = C.accent6;

const W = 13.33;
const M = 0.6;
const FOOT = 'BidForge AI  ·  Investor discussion draft  ·  ' + FACTS.deckDate;

pres.defineSlideMaster({
  title: 'COVER',
  background: { path: path.join(ASSETS, 'bg-cover.png') },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: M, y: 2.05, w: 8.1, h: 1.85, fontSize: 50, bold: true, color: TXT, fontFace: THEME.headFontFace, align: 'left', valign: 'top', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: M, y: 4.05, w: 7.9, h: 1.55, fontSize: 19, color: MUTED, align: 'left', valign: 'top', margin: 0 }, text: '' } },
  ],
});

pres.defineSlideMaster({
  title: 'CONTENT',
  background: { path: path.join(ASSETS, 'bg-content.png') },
  margin: [0.5, M, 0.8, M],
  objects: [
    { placeholder: { options: { name: 'kicker', type: 'body', x: M, y: 0.42, w: 9, h: 0.3, fontSize: 12, bold: true, color: CYAN, charSpacing: 3, margin: 0, valign: 'top' }, text: '' } },
    { placeholder: { options: { name: 'title', type: 'title', x: M, y: 0.74, w: W - 2 * M, h: 0.95, fontSize: 31, bold: true, color: TXT, fontFace: THEME.headFontFace, align: 'left', valign: 'top', margin: 0 }, text: '' } },
    { text: { text: FOOT, options: { x: M, y: 7.0, w: 7, h: 0.3, fontSize: 10, color: DIM, margin: 0 } } },
  ],
  slideNumber: { x: W - M - 0.6, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: HEX.accent4, align: 'right' },
});

let objCount = 0;
const name = (n) => `${n}-${++objCount}`;

function content(section, kicker, title, notes) {
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: section });
  s.addText(kicker.toUpperCase(), { placeholder: 'kicker' });
  s.addText(title, { placeholder: 'title' });
  if (notes) s.addNotes(notes);
  return s;
}

// Card: crisp panel with a hairline edge. A highlighted card (edge given) gets a solid bar on its left.
function card(s, x, y, w, h, fill = CARD, edge = EDGE) {
  s.addShape(pres.ShapeType.rect, { objectName: name('Card'), x, y, w, h, fill: { color: fill }, line: { color: EDGE, width: 0.75 } });
  if (edge !== EDGE) s.addShape(pres.ShapeType.rect, { objectName: name('CardBar'), x, y, w: 0.07, h, fill: { color: edge }, line: { color: edge, width: 0 } });
}

function text(s, t, o) {
  s.addText(t, { isTextBox: true, margin: 0, valign: 'top', color: TXT, fontSize: 15, ...o });
}

// Green numbered dot, the deck's repeated motif.
function numberDot(s, n, x, y, d = 0.5) {
  s.addImage({ objectName: name('Dot'), path: path.join(ASSETS, 'dot.png'), x, y, w: d, h: d, altText: '' });
  s.addText(String(n), { isTextBox: true, objectName: name('DotNumber'), x, y, w: d, h: d, align: 'center', valign: 'middle', fontSize: 15, bold: true, color: BG, margin: 0 });
}

function bullets(s, items, o) {
  s.addText(items.map((t, k) => ({ text: t, options: { bullet: true, breakLine: k < items.length - 1 } })), { isTextBox: true, margin: 0, valign: 'top', color: MUTED, fontSize: 14, paraSpaceAfter: 7, ...o });
}

function shot(s, file, x, y, w, h, alt) {
  const p = path.join(SHOTS, file);
  if (!fs.existsSync(p)) throw new Error(`Missing screenshot: ${p}`);
  s.addShape(pres.ShapeType.roundRect, { objectName: name('ShotFrame'), x: x - 0.07, y: y - 0.07, w: w + 0.14, h: h + 0.14, rectRadius: 0.04, fill: { color: BG }, line: { color: HEX.accent3, width: 1 }, shadow: { type: 'outer', color: '14243A', opacity: 0.18, blur: 14, offset: 3, angle: 90 } });
  s.addImage({ objectName: name('Screenshot'), path: p, x, y, w, h, altText: alt, sizing: { type: 'cover', w, h } });
}

function source(s, t, y = 6.55) {
  text(s, t, { x: M, y, w: W - 2 * M, h: 0.35, fontSize: 10, color: DIM, italic: true });
}

// ------------------------------------------------------------------ 1. Title
pres.addSection({ title: 'Opening' });
{
  const s = pres.addSlide({ masterName: 'COVER', sectionTitle: 'Opening' });
  text(s, 'INVESTOR DISCUSSION DRAFT  ·  SAUDI ARABIA AND THE GULF', { x: M, y: 1.6, w: 9, h: 0.3, fontSize: 12, bold: true, color: CYAN, charSpacing: 3 });
  s.addText('BidForge AI', { placeholder: 'title' });
  s.addText('The bid workspace for Gulf tenders. Tender files and approved company knowledge in; sourced technical and commercial envelopes out, checked against each buyer\'s rules and ready for human sign-off.', { placeholder: 'body' });
  [['EN + AR', 'Arabic, right to left, Hijri dates'], [String(FACTS.gulfBuyers), 'Gulf buyers with sourced bid rules'], [String(FACTS.agentSteps), 'AI agent steps, each reviewed by a person']].forEach(([n, l], i) => {
    const x = M + i * 2.75;
    text(s, n, { x, y: 5.75, w: 2.5, h: 0.5, fontSize: 26, bold: true, fontFace: THEME.headFontFace, color: i === 1 ? CYAN : BLUE });
    text(s, l, { x, y: 6.25, w: 2.5, h: 0.5, fontSize: 12, color: MUTED });
  });
  text(s, FACTS.deckDate, { x: 10.4, y: 6.6, w: 2.3, h: 0.3, fontSize: 12, color: BG, align: 'right' });
  s.addNotes('Open with what the product is in one sentence. This is a discussion draft: the product is built and running; customers, pricing and the raise are still to be established.');
}

// ------------------------------------------------------------------ 2. Problem
pres.addSection({ title: 'Problem and solution' });
{
  const s = content('Problem and solution', 'The problem', 'Bidding is still a document-production job',
    'Frame the pain from the bid team\'s point of view. These are the three patterns the product is designed around; quantify them with design partners rather than quoting market statistics.');
  text(s, 'Every response starts with a deadline, a pile of files and two envelopes to get right.', { x: M, y: 1.75, w: 11, h: 0.4, fontSize: 18, color: MUTED });
  const items = [
    ['Scattered knowledge', 'Winning work, approved clauses, certificates and delivery evidence sit across old bids, folders and inboxes.'],
    ['Repeated manual work', 'Teams copy scope, timelines, staffing, security answers and pricing into each new response, in two languages.'],
    ['Risk at the finish line', 'Expired certificates, a price in the technical envelope or a missed requirement surface late, when review time is short.'],
  ];
  items.forEach(([h, b], i) => {
    const x = M + i * 4.1;
    card(s, x, 2.45, 3.85, 2.85);
    numberDot(s, i + 1, x + 0.3, 2.75);
    text(s, h, { x: x + 0.3, y: 3.45, w: 3.25, h: 0.4, fontSize: 18, bold: true });
    text(s, b, { x: x + 0.3, y: 3.9, w: 3.25, h: 1.3, fontSize: 14, color: MUTED });
  });
  card(s, M, 5.55, W - 2 * M, 1.05, TINT, HEX.accent1);
  text(s, 'THE OPPORTUNITY', { x: M + 0.35, y: 5.72, w: 3, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  text(s, 'Move proposal teams from document assembly to bid judgment.', { x: M + 0.35, y: 6.02, w: 11, h: 0.45, fontSize: 20, bold: true });
}

// ------------------------------------------------------------------ 3. Solution
{
  const s = content('Problem and solution', 'The solution', 'A governed workflow from tender to bid',
    'Walk the four stages left to right. Stress the last line: the software never submits a bid, issues a binding quote or exports a final document without the required human approvals.');
  const steps = [
    ['Ingest', 'Tender pack plus approved company knowledge. Files are checked before they are read.'],
    ['Map', 'Requirements, deadlines and source quotes go into one matrix shared by both envelopes.'],
    ['Draft', 'Technical narrative grounded in cited evidence. Commercial figures computed, never generated.'],
    ['Approve', 'Named reviewers sign the exact version. Any later change sends it back for sign-off.'],
  ];
  steps.forEach(([h, b], i) => {
    const x = M + i * 3.08;
    card(s, x, 2.0, 2.83, 3.0);
    numberDot(s, i + 1, x + 0.28, 2.28);
    text(s, h, { x: x + 0.28, y: 2.98, w: 2.3, h: 0.4, fontSize: 20, bold: true });
    text(s, b, { x: x + 0.28, y: 3.45, w: 2.3, h: 1.45, fontSize: 14, color: MUTED });
  });
  card(s, M, 5.35, W - 2 * M, 1.25, TINT, HEX.accent1);
  text(s, 'The software prepares. People decide.', { x: M + 0.35, y: 5.52, w: 11, h: 0.45, fontSize: 22, bold: true });
  text(s, 'No autonomous bid submission, binding quote, legal decision or final export before the required human approvals.', { x: M + 0.35, y: 6.0, w: 11.4, h: 0.5, fontSize: 15, color: MUTED });
}

// ------------------------------------------------------------------ 4. Product today
pres.addSection({ title: 'Product' });
{
  const s = content('Product', 'Product today', 'A working product, not a mock-up',
    `Screenshot of the running application with synthetic demo data. The figures on the right come from the project's own CI run on ${FACTS.verifiedOn} (commit ${FACTS.verifiedCommit}); they describe engineering status, not customer traction.`);
  shot(s, FACTS.shots.workspace, M, 1.95, 7.6, 4.75, 'BidForge AI bid workspace showing the workflow stages, readiness checks and approvals');
  const facts = [
    [String(FACTS.testsPassed), 'automated tests pass on SQLite and on a real PostgreSQL database with tenant isolation'],
    [String(FACTS.gulfBuyers), 'Gulf buyers covered: Saudi Arabia, UAE federal, Dubai, Qatar, Kuwait, Oman, Bahrain'],
    ['EN + AR', 'PDF and Word export with right-to-left Arabic and Hijri dates'],
  ];
  facts.forEach(([n, l], i) => {
    const y = 1.95 + i * 1.62;
    card(s, 8.6, y, 4.13, 1.45);
    text(s, n, { x: 8.85, y: y + 0.16, w: 3.7, h: 0.55, fontSize: 30, bold: true, color: i === 1 ? CYAN : BLUE });
    text(s, l, { x: 8.85, y: y + 0.74, w: 3.7, h: 0.64, fontSize: 12.5, color: MUTED });
  });
}

// ------------------------------------------------------------------ 5. Two envelopes
{
  const s = content('Product', 'Two envelopes', 'Technical and commercial, kept apart by design',
    'Gulf buyers assess the technical and financial offers separately, and many require two sealed envelopes. The product keeps them as separate documents with their own owners, checks, approvals and exports. The price leak check stops any price, in any Gulf currency, English or Arabic, from reaching the technical envelope.');
  shot(s, FACTS.shots.drafting, M, 1.95, 6.3, 3.95, 'Drafting screen with cited evidence and needs-confirmation markers');
  const cols = [
    ['Technical envelope', BLUE, ['Solution, architecture and scope', 'Delivery method, milestones and team', 'Requirement responses with sources', 'Price leak check in every Gulf currency, English and Arabic']],
    ['Commercial envelope', CYAN, ['Price and BOQ from the rate card', 'Bid bond amount and validity dates', 'VAT profile and payment milestones', 'Margin floor with an executive exception']],
  ];
  cols.forEach(([h, col, items], i) => {
    const x = 7.3 + i * 2.87;
    card(s, x, 1.95, 2.72, 3.95);
    s.addShape(pres.ShapeType.ellipse, { objectName: name('Marker'), x: x + 0.22, y: 2.24, w: 0.18, h: 0.18, fill: { color: col }, line: { color: col, width: 0 } });
    text(s, h, { x: x + 0.5, y: 2.13, w: 2.1, h: 0.65, fontSize: 16, bold: true });
    bullets(s, items, { x: x + 0.22, y: 2.9, w: 2.35, h: 2.9, fontSize: 12.5 });
  });
  text(s, 'Shared requirement matrix  ·  separate readiness checks  ·  approvals bound to the exact version  ·  prices hidden from reviewers who may not see them', { x: M, y: 6.25, w: W - 2 * M, h: 0.4, fontSize: 13.5, color: MUTED });
}

// ------------------------------------------------------------------ 6. Gulf coverage
{
  const s = content('Product', 'Built for the Gulf', 'Seven buyers, each rule linked to its source',
    'From docs/gulf-market-research.md, read from the official texts on 14 December 2026. Rules from a secondary source or one buyer only (Qatar and Oman bond rates, Kuwait Law 94/2026) are marked in the product as requiring authorised review. The tender documents always take precedence, and nothing here is legal advice.');
  const head = ['Buyer', 'Envelopes', 'Bid bond', 'Offer validity', 'Performance bond'];
  const rows = [
    ['Saudi Arabia', 'Two files on Etimad', '1% to 2%', '90 days', '5%'],
    ['UAE federal', 'Technical and financial proposals', 'If the tender asks', 'As the tender says', 'As the tender says'],
    ['Dubai government', 'Assessed separately', 'Up to 2%', 'Extendable up to 60 days', '10%'],
    ['Qatar', 'As the tender says (Ashghal: separate)', 'Set by the tender', '90 days (Ashghal)', '10%'],
    ['Kuwait', 'Two sealed envelopes', '1% to 5%', 'Up to 90 days', 'At least 10%'],
    ['Oman', 'One, unless the Tender Board decides two', '1%', 'At least 60, usually 90 days', '5%'],
    ['Bahrain', 'If the tender says so', 'Set by the Tender Board', 'At least 90 days', 'As the tender says'],
  ];
  const tbl = [head.map((h) => ({ text: h, options: { bold: true, color: HEX.lt1, fill: { color: HEX.accent1 }, fontSize: 13 } }))].concat(
    rows.map((r) => r.map((c, i) => ({ text: c, options: { bold: i === 0, color: i === 0 ? HEX.dk1 : HEX.dk2, fill: { color: HEX.lt2 }, fontSize: 12.5 } })))
  );
  s.addTable(tbl, { objectName: name('GulfRules'), x: M, y: 1.9, w: W - 2 * M, colW: [2.1, 3.35, 2.2, 2.6, 1.88], rowH: 0.5, border: { type: 'solid', color: HEX.accent3, pt: 0.75 }, margin: [0.04, 0.12, 0.04, 0.12], valign: 'middle', fontFace: THEME.bodyFontFace });
  text(s, 'Plus local content rules in the commercial envelope: Saudi local content and SME preference, UAE and Qatar In-Country Value, Kuwait local product preference, Oman SME price preference.', { x: M, y: 6.0, w: W - 2 * M, h: 0.5, fontSize: 13, color: MUTED });
  source(s, 'Sources: Saudi Government Tenders and Procurement Law; UAE Federal Decree-Law 11/2023; Dubai Law 12/2020; Ashghal participation terms; Kuwait Law 49/2016; Oman Royal Decree 36/2008; Bahrain Legislative Decree 36/2002.');
}

// ------------------------------------------------------------------ 7. Bid agent
{
  const s = content('Product', 'AI bid agent', 'Six steps the team reviews, one at a time',
    'The agent plans and checks; it does not submit, send or price on its own. Each step waits for a person to accept or skip it. Clarification questions are suggested for the user to copy; nothing is sent to the buyer.');
  const steps = [
    ['Tender facts', 'Buyer, deadlines, envelopes, bond and validity pulled from the tender.'],
    ['Requirement coverage', 'Every mandatory requirement mapped, gaps flagged.'],
    ['Technical envelope', 'Sections checked for evidence and price leaks.'],
    ['Commercial envelope', 'BOQ, bond, VAT and margin checked against the rules.'],
    ['Clarification questions', 'Questions suggested for vague requirements. Nothing is sent.'],
    ['Submission plan', 'Documents, sign-offs and dates in order, Gregorian and Hijri.'],
  ];
  steps.forEach(([h, b], i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = M + col * 4.1, y = 1.95 + row * 2.0;
    card(s, x, y, 3.85, 1.8);
    numberDot(s, i + 1, x + 0.28, y + 0.3, 0.46);
    text(s, h, { x: x + 0.9, y: y + 0.33, w: 2.8, h: 0.4, fontSize: 17, bold: true });
    text(s, b, { x: x + 0.9, y: y + 0.78, w: 2.75, h: 0.9, fontSize: 13, color: MUTED });
  });
  card(s, M, 6.0, W - 2 * M, 0.75, TINT, HEX.accent1);
  text(s, 'Accept or skip at every step. The person stays the decision maker.', { x: M + 0.35, y: 6.18, w: 11.5, h: 0.4, fontSize: 17, bold: true });
}

// ------------------------------------------------------------------ 8. How drafting works
{
  const s = content('Product', 'How it works', 'Three engines, each used where it fits',
    'Be precise here; technical diligence will check it. Requirement extraction is rule-based. Drafting uses deterministic templates by default; a language model can be switched on for technical narrative only, and its output is accepted only if every citation resolves to approved evidence. Pricing is arithmetic on the server and never touches a model. An approved local model can run inside the customer\'s environment.');
  const lanes = [
    ['Rules', 'Requirement extraction', 'Pattern-based reading of the tender: mandatory wording, deadlines, page and section, with the source quote kept beside every requirement.'],
    ['Templates or model', 'Technical narrative', 'Deterministic templates by default. A model can draft technical sections; its text is rejected unless every citation points to approved evidence.'],
    ['Deterministic maths', 'Pricing and margin', 'Totals, discounts, tax, bonds and margin are computed on the server from the approved rate card. A model never produces a number.'],
  ];
  lanes.forEach(([tag, h, b], i) => {
    const x = M + i * 4.1;
    card(s, x, 1.95, 3.85, 3.55);
    text(s, tag.toUpperCase(), { x: x + 0.3, y: 2.2, w: 3.3, h: 0.3, fontSize: 11, bold: true, color: i === 1 ? CYAN : BLUE, charSpacing: 3 });
    text(s, h, { x: x + 0.3, y: 2.55, w: 3.3, h: 0.45, fontSize: 18, bold: true });
    text(s, b, { x: x + 0.3, y: 3.15, w: 3.3, h: 2.25, fontSize: 14, color: MUTED });
  });
  card(s, M, 5.75, W - 2 * M, 0.95, TINT, HEX.accent1);
  text(s, 'Local option: an approved model can run inside the customer\'s environment, so tender content stays there.', { x: M + 0.35, y: 5.98, w: 11.4, h: 0.55, fontSize: 16, bold: true });
}

// ------------------------------------------------------------------ 9. Trust
{
  const s = content('Product', 'Why BidForge', 'Trust is built into the product',
    'Each item is implemented and covered by automated tests. The last line matters: these are engineering controls, not certifications. A Saudi PDPL and NCA review and an independent assessment come before external customers.');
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
    text(s, b, { x: x + 1.0, y: y + 0.72, w: 4.75, h: 1.05, fontSize: 13.5, color: MUTED });
  });
  text(s, 'Design goal: privacy-aware, security-led engineering. No compliance or certification claim is made without independent assessment.', { x: M, y: 6.2, w: W - 2 * M, h: 0.4, fontSize: 13, italic: true, color: MUTED });
}

// ------------------------------------------------------------------ 10. Market size
pres.addSection({ title: 'Market and model' });
{
  const s = content('Market and model', 'Market', 'Tendering at scale, starting in Saudi Arabia',
    `Every figure is from a public source named on the slide (links in docs/deck/facts.json). The Saudi and Gulf numbers measure tender activity, not spend on bid software. The category figure is an analyst estimate. The serviceable market is left open on purpose: it needs a tested price, which comes from the pilots. Etimad: ${MKT.etimad2024.source}. ICT: ${MKT.ictSpend2025.source}. UAE: ${MKT.uaeSuppliers.source}. Oman: ${MKT.omanEsnad.source}. Category: ${MKT.category.source}.`);
  const big = [
    [MKT.etimad2024.tenders, 'tenders launched on Etimad in 2024', `worth ${MKT.etimad2024.valueSar}; about ${MKT.etimad2024.awarded} awarded`, 'Saudi Arabia', BLUE],
    [MKT.ictSpend2025.contracts, 'government ICT contracts in 2025', `worth ${MKT.ictSpend2025.valueSar}, the core market for IT bidders`, 'Saudi Arabia', CYAN],
    [MKT.category.size2025, 'AI RFP response software, 2025', `forecast ${MKT.category.size2029} by 2029 (analyst estimate)`, 'Global category', BLUE],
  ];
  big.forEach(([n, l, sub, tag, col], i) => {
    const x = M + i * 4.1;
    card(s, x, 1.9, 3.85, 2.75);
    text(s, tag.toUpperCase(), { x: x + 0.3, y: 2.12, w: 3.3, h: 0.3, fontSize: 11, bold: true, color: DIM, charSpacing: 3 });
    text(s, n, { x: x + 0.3, y: 2.45, w: 3.3, h: 0.8, fontSize: 40, bold: true, color: col });
    text(s, l, { x: x + 0.3, y: 3.3, w: 3.3, h: 0.4, fontSize: 15, bold: true });
    text(s, sub, { x: x + 0.3, y: 3.72, w: 3.3, h: 0.8, fontSize: 13, color: MUTED });
  });
  card(s, M, 4.85, 6.05, 1.55);
  text(s, 'GULF NEXT', { x: M + 0.3, y: 5.02, w: 5.4, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  text(s, `${MKT.uaeSuppliers.suppliers} suppliers on the UAE federal register (Q1 2024). ${MKT.omanEsnad.awarded} tenders awarded on Oman's Esnad since launch.`, { x: M + 0.3, y: 5.35, w: 5.5, h: 0.95, fontSize: 14 });
  card(s, 6.8, 4.85, 5.93, 1.55, TINT, HEX.accent5);
  text(s, 'SERVICEABLE MARKET: AFTER PILOTS', { x: 7.1, y: 5.02, w: 5.4, h: 0.3, fontSize: 11, bold: true, color: AMBER, charSpacing: 3 });
  text(s, 'Bid teams in KSA IT, engineering and consulting firms x tested annual price. Both numbers come from design-partner interviews and pilots.', { x: 7.1, y: 5.35, w: 5.4, h: 0.95, fontSize: 14 });
  source(s, 'Sources: LCGPA via Argaam (Jul 2025); Digital Government Authority via Saudi Gazette (Jun 2026); UAE Ministry of Finance (Apr 2024); Oman Tender Board via Times of Oman (Apr 2025); Research and Markets (Jan 2026, estimate).');
}

// ------------------------------------------------------------------ 11. Beachhead
{
  const s = content('Market and model', 'Beachhead', 'Start with teams that repeat complex answers',
    'The initial customer profile is a hypothesis from the product brief. No customer counts or adoption data exist yet; the design-partner programme is how we test it. Which Gulf countries come after Saudi Arabia is still open (Q-021).');
  card(s, M, 1.95, 6.2, 4.3, TINT, HEX.accent1);
  text(s, 'INITIAL CUSTOMER PROFILE', { x: M + 0.4, y: 2.25, w: 5.4, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  text(s, 'KSA-based IT services firms, systems integrators and engineering consultancies with recurring government tenders and reusable delivery knowledge.', { x: M + 0.4, y: 2.65, w: 5.4, h: 1.9, fontSize: 21, bold: true });
  text(s, 'Wedge: two-envelope bids on Etimad with requirement mapping, approved evidence and human sign-off, in Arabic and English.', { x: M + 0.4, y: 4.75, w: 5.4, h: 1.2, fontSize: 15, color: MUTED });
  text(s, 'Expand after proof', { x: 7.3, y: 1.95, w: 5.4, h: 0.4, fontSize: 19, bold: true });
  ['Gulf bidders: UAE, Qatar, Kuwait, Oman, Bahrain', 'Professional, logistics and supply tenders', 'Enterprise bid offices and partner ecosystems'].forEach((t, i) => {
    const y = 2.55 + i * 1.05;
    card(s, 7.3, y, 5.43, 0.9);
    numberDot(s, i + 1, 7.5, y + 0.22, 0.46);
    text(s, t, { x: 8.15, y: y + 0.27, w: 4.45, h: 0.4, fontSize: 15 });
  });
  text(s, 'Expansion only after pilots validate the workflow.', { x: 7.3, y: 5.85, w: 5.4, h: 0.4, fontSize: 13, italic: true, color: MUTED });
}

// ------------------------------------------------------------------ 12. Positioning
{
  const s = content('Market and model', 'Positioning', 'Global AI on one side, Etimad CRMs on the other',
    'Compared from each vendor\'s own public pages in December 2026 (Inventive AI, Responsive, XAIT, Loopio, AutogenAI, and Odoo-based Etimad CRMs). No product was signed in to or tried, so treat the middle columns as what they advertise, not a verified test. The last row is honest: automatic Etimad intake is on our roadmap, not built.');
  const header = ['', 'Global RFP AI tools', 'Saudi Etimad CRMs', 'BidForge AI'];
  const rows = [
    ['AI agents with people deciding', 'Yes, several agents', 'Not shown', 'Six steps, each accepted or skipped'],
    ['Technical and commercial envelopes', 'Not shown', 'Two Etimad files', 'Separate documents, checks and sign-off'],
    ['Gulf procurement rules', 'Not shown', 'Etimad only', 'Seven buyers, each rule sourced'],
    ['Price leak check, Arabic', 'Not advertised', 'Not shown', 'Every Gulf currency, English and Arabic'],
    ['Pricing, BOQ and approvals', 'Usually outside', 'Partly', 'Rate cards, margin floor, approvals'],
    ['Automatic Etimad intake', 'No', 'Yes', 'Next on the roadmap'],
  ];
  const tbl = [header.map((h, i) => ({ text: h, options: { bold: true, color: i === 3 ? HEX.lt1 : HEX.dk1, fill: { color: i === 3 ? HEX.accent2 : HEX.lt2 }, fontSize: 13.5 } }))].concat(
    rows.map((r) => r.map((c, i) => ({ text: c, options: { bold: i === 0 || i === 3, color: i === 0 || i === 3 ? HEX.dk1 : HEX.dk2, fill: { color: i === 3 ? HEX.accent6 : HEX.lt2 }, fontSize: 13 } })))
  );
  s.addTable(tbl, { objectName: name('Positioning'), x: M, y: 1.9, w: W - 2 * M, colW: [3.2, 2.7, 2.6, 3.63], rowH: 0.58, border: { type: 'solid', color: HEX.accent3, pt: 0.75 }, margin: [0.05, 0.14, 0.05, 0.14], valign: 'middle', fontFace: THEME.bodyFontFace });
  source(s, 'From each vendor\'s public pages, December 2026. Not a hands-on comparison; to validate in customer interviews.', 6.3);
}

// ------------------------------------------------------------------ 13. Hard to copy
{
  const s = content('Market and model', 'Defensibility', 'What a newcomer would have to rebuild',
    'These are the parts that take local knowledge and time, not just a model. The knowledge library also gets better with every bid a customer runs, which raises switching costs. None of this is a patent or an exclusive right.');
  const items = [
    ['Gulf tender rules', 'Bonds, validity, envelopes and local content for seven buyers, each with its source and review status.'],
    ['Arabic first', 'Right-to-left documents, Arabic currency names and digits, Hijri and Gregorian dates on every key date.'],
    ['Two-envelope discipline', 'Separate technical and commercial documents with price leak checks and role-based price hiding.'],
    ['Customer knowledge library', 'Approved answers, certificates with expiry, past bids and win and loss records that grow with each bid.'],
  ];
  items.forEach(([h, b], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + col * 6.14, y = 1.95 + row * 2.1;
    card(s, x, y, 5.99, 1.9);
    numberDot(s, i + 1, x + 0.3, y + 0.3);
    text(s, h, { x: x + 1.0, y: y + 0.28, w: 4.7, h: 0.4, fontSize: 19, bold: true });
    text(s, b, { x: x + 1.0, y: y + 0.75, w: 4.75, h: 1.05, fontSize: 14, color: MUTED });
  });
  text(s, 'Each bid a customer runs adds evidence, outcomes and win rate to their own library.', { x: M, y: 6.2, w: W - 2 * M, h: 0.4, fontSize: 14, color: MUTED });
}

// ------------------------------------------------------------------ 14. Business model
{
  const s = content('Market and model', 'Business model', 'Recurring revenue with room to expand',
    'Yearly subscription is the model. The proposed tiers on the next slide are to be validated with design partners; gross margin comes out of the paid pilots.');
  const items = [
    ['Yearly subscription', 'Annual licence per organisation, paid up front'],
    ['Usage tiers', 'Bid volume, document pages and processing bands'],
    ['Enterprise', 'Single sign-on, Saudi-hosted or private deployment, retention controls, support'],
    ['Expansion', 'More teams, Gulf countries, templates, integrations and knowledge packs'],
  ];
  items.forEach(([h, b], i) => {
    const x = M + i * 3.08;
    card(s, x, 1.95, 2.83, 3.3);
    numberDot(s, i + 1, x + 0.28, 2.23);
    text(s, h, { x: x + 0.28, y: 2.95, w: 2.3, h: 0.7, fontSize: 18, bold: true });
    text(s, b, { x: x + 0.28, y: 3.55, w: 2.3, h: 1.6, fontSize: 14, color: MUTED });
  });
  text(s, 'Sold as a yearly subscription. Proposed prices are on the next slide; gross margin and willingness to pay are still to be proven with design partners.', { x: M, y: 5.6, w: W - 2 * M, h: 0.4, fontSize: 13, italic: true, color: MUTED });
}

// ------------------------------------------------------------------ 14b. Pricing (proposed yearly subscription)
{
  const s = content('Market and model', 'Pricing', 'Yearly subscription, priced below global tools',
    'Proposed prices (20 December 2026), not yet tested with customers. Benchmarks are what buyers pay for global RFP tools: Vendr buyer data for Loopio (median $22,786 a year, 231 purchases) and Responsive (median $14,750 a year, 133 purchases, updated February 2026); published plans for AutoRFP.ai ($899 to $1,299 a month) and Inventive AI (from $830 a month, billed yearly), as reported by Inventive AI. BidForge is priced under them to win Saudi mid-market teams, with Arabic, Etimad and Gulf rules as the difference. About 56 Professional customers would cover the planned monthly spend of about $56,000. Prices exclude 15% VAT. Founding customer offer for the first 10 customers: a free 30 to 60 day pilot, then about 40% off the first year, and Starter can be paid monthly at SAR 1,500. It lowers the risk of buying from a new company and produces the case studies investors will ask for.');
  const tiers = [
    ['Starter', 'SAR 18,000', 'USD 4,800 a year, or SAR 1,500 a month', 'Small contractors and SMEs', ['3 users', 'Up to 5 bids a month', 'Saudi rules and pre-submission checklist', 'Arabic and English exports']],
    ['Professional', 'SAR 45,000', 'USD 12,000 a year', 'Mid-size IT and engineering firms', ['10 users, unlimited bids', 'Six-step AI bid agent', 'All 7 Gulf buyers', 'Knowledge library and approvals']],
    ['Enterprise', 'From SAR 120,000', 'From USD 32,000 a year', 'Large bid teams and groups', ['Unlimited users', 'Single sign-on and audit exports', 'Saudi-hosted or private deployment', 'Dedicated support']],
  ];
  tiers.forEach(([name_, sar, usd, who, inc], i) => {
    const x = M + i * 4.1, hi = i === 1;
    card(s, x, 1.75, 3.9, 3.2, hi ? TINT : CARD, hi ? HEX.accent1 : EDGE);
    text(s, name_.toUpperCase(), { x: x + 0.3, y: 1.92, w: 3.3, h: 0.3, fontSize: 11, bold: true, color: hi ? CYAN : BLUE, charSpacing: 3 });
    text(s, sar, { x: x + 0.3, y: 2.22, w: 3.4, h: 0.5, fontSize: 25, bold: true });
    text(s, usd, { x: x + 0.3, y: 2.74, w: 3.5, h: 0.3, fontSize: 12.5, color: MUTED });
    text(s, who, { x: x + 0.3, y: 3.08, w: 3.4, h: 0.3, fontSize: 13, bold: true, color: hi ? CYAN : TXT });
    bullets(s, inc, { x: x + 0.3, y: 3.48, w: 3.4, h: 1.4, fontSize: 12.5, color: TXT, paraSpaceAfter: 3 });
  });
  card(s, M, 5.08, W - 2 * M, 0.6, TINT, HEX.accent2);
  text(s, 'FOUNDING CUSTOMER OFFER', { x: M + 0.3, y: 5.16, w: 2.9, h: 0.25, fontSize: 10.5, bold: true, color: CYAN, charSpacing: 2 });
  text(s, 'First 10 customers', { x: M + 0.3, y: 5.39, w: 2.9, h: 0.25, fontSize: 11, color: MUTED });
  [['Free pilot', '30 to 60 days'], ['40% off', 'the first year'], ['Pay monthly', 'Starter at SAR 1,500']].forEach(([h, b], i) => {
    const x = 4.0 + i * 3.0;
    text(s, h, { x, y: 5.15, w: 2.9, h: 0.28, fontSize: 14, bold: true, color: BLUE });
    text(s, b, { x, y: 5.4, w: 2.9, h: 0.25, fontSize: 11.5, color: TXT });
  });
  card(s, M, 5.82, W - 2 * M, 0.55);
  text(s, 'WHAT BUYERS PAY TODAY', { x: M + 0.3, y: 5.97, w: 2.6, h: 0.3, fontSize: 10.5, bold: true, color: CYAN, charSpacing: 2 });
  text(s, 'Loopio about $22,800  ·  Responsive about $14,800  ·  AutoRFP.ai from about $10,800  ·  Inventive AI from about $10,000 (a year)', { x: 3.25, y: 5.97, w: 9.45, h: 0.3, fontSize: 12, color: TXT });
  source(s, 'Proposed prices excluding 15% VAT, to test with design partners. Benchmarks: Vendr buyer medians (Loopio, Responsive, 2026); AutoRFP.ai and Inventive AI plans via Inventive AI.', 6.5);
}

// ------------------------------------------------------------------ 15. Go to market
pres.addSection({ title: 'Plan' });
{
  const s = content('Plan', 'Go-to-market', 'Earn the right to scale through focused pilots',
    'Three to five design partners is a target, not a signed pipeline. Each stage has a measurable exit: baseline first, then paid pilot metrics, then a repeatable onboarding package.');
  const steps = [
    ['Live demo', 'Hosted demo with synthetic data for prospects and investors.'],
    ['Design partners', 'Select 3 to 5 Saudi bid teams. Shadow live tenders. Baseline time and quality.'],
    ['Paid pilot', 'One template and knowledge library. Measure hours saved, coverage and review time.'],
    ['Repeatable sale', 'Onboarding playbook, templates and a security pack for procurement.'],
  ];
  steps.forEach(([h, b], i) => {
    const y = 1.95 + i * 0.98;
    card(s, M, y, 7.4, 0.85);
    numberDot(s, i + 1, M + 0.2, y + 0.175);
    text(s, h, { x: M + 0.95, y: y + 0.12, w: 2.2, h: 0.6, fontSize: 16, bold: true, valign: 'middle' });
    text(s, b, { x: M + 3.2, y: y + 0.12, w: 4.05, h: 0.62, fontSize: 13, color: MUTED, valign: 'middle' });
  });
  card(s, 8.3, 1.95, 4.43, 3.79, TINT, HEX.accent1);
  text(s, 'PILOT PROOF POINTS', { x: 8.6, y: 2.2, w: 3.9, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  bullets(s, ['Hours saved per bid', 'Requirement coverage', 'Citation accuracy', 'Review effort', 'Letters of intent and willingness to pay'], { x: 8.6, y: 2.65, w: 3.9, h: 2.9, fontSize: 16, color: TXT, paraSpaceAfter: 10 });
}

// ------------------------------------------------------------------ 16. Roadmap
{
  const s = content('Plan', 'Roadmap', 'Built, next, later',
    'The first column is done and running. The second is what an enterprise pilot will ask for and is not built yet; say so plainly. The hosting provider and Saudi region are not chosen yet (Q-001). Dates depend on funding, staffing and design partners.');
  const cols = [
    ['Built', BLUE, ['Requirement matrix with source quotes', 'Knowledge library with approval and expiry', 'Technical and commercial envelopes for 7 Gulf buyers', 'Saudi pre-submission checklist', 'Six-step AI bid agent', 'Pipeline, key dates in Hijri, win rate', 'Rate-card pricing, approvals and audit log']],
    ['Next', CYAN, ['Hosting in a Saudi region', 'PDPL and NCA review', 'Automatic tender intake from Etimad', 'Single sign-on (Entra ID or Okta)', 'OCR for scanned Arabic tenders', 'Dedicated malware scanning']],
    ['Later', DIM, ['CRM, SharePoint and Teams connectors', 'Team assignment per requirement', 'Go or no-go score', 'Live co-editing of sections', 'Intake from other Gulf portals']],
  ];
  cols.forEach(([h, col, items], i) => {
    const x = M + i * 4.1;
    card(s, x, 1.95, 3.85, 4.75);
    s.addShape(pres.ShapeType.ellipse, { objectName: name('Marker'), x: x + 0.3, y: 2.27, w: 0.22, h: 0.22, fill: { color: col }, line: { color: col, width: 0 } });
    text(s, h, { x: x + 0.65, y: 2.17, w: 3.0, h: 0.42, fontSize: 19, bold: true });
    bullets(s, items, { x: x + 0.3, y: 2.8, w: 3.3, h: 3.75, fontSize: 13.5 });
  });
}

// ------------------------------------------------------------------ 17. Investment case
{
  const s = content('Plan', 'Investment case', 'The next milestone is evidence',
    'Be direct: the product exists; customers, pricing and unit economics do not yet. Funding buys the answers to these four questions.');
  const qs = [
    ['Demand', 'Will Saudi bid teams pay to cut repetitive proposal work?'],
    ['Quality', 'Can extraction and citations reach a standard reviewers accept?'],
    ['Economics', 'Do onboarding and model costs leave attractive margins?'],
    ['Trust', 'Can a Saudi-hosted deployment meet PDPL and NCA needs?'],
  ];
  qs.forEach(([h, b], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + col * 3.72, y = 1.95 + row * 2.2;
    card(s, x, y, 3.55, 2.0);
    text(s, h.toUpperCase(), { x: x + 0.28, y: y + 0.25, w: 3.0, h: 0.3, fontSize: 11, bold: true, color: i % 2 ? CYAN : BLUE, charSpacing: 3 });
    text(s, b, { x: x + 0.28, y: y + 0.62, w: 3.0, h: 1.3, fontSize: 17, bold: true });
  });
  card(s, 8.3, 1.95, 4.43, 4.2, TINT, HEX.accent1);
  text(s, 'WHERE WE ARE', { x: 8.6, y: 2.2, w: 3.9, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  bullets(s, ['Product built and running end to end', `${FACTS.testsPassed} automated tests pass`, 'No paying customers or signed pilots yet', 'Yearly pricing proposed; hosting not yet decided', 'Founder-led; first hires funded by the pre-seed', 'Design partners being sought'], { x: 8.6, y: 2.65, w: 3.9, h: 3.3, fontSize: 16, color: TXT, paraSpaceAfter: 10 });
}

// ------------------------------------------------------------------ 18. The ask, 19. Team, 20. Hiring plan
// Figures are the owner's chosen pre-seed estimate (20 December 2026): salaries from Levels.fyi and Payscale
// Saudi medians; employer costs worked out per hire below. Kept in one place so the three slides agree.
const RAISE = {
  amount: 'USD 1.2M', instrument: 'Pre-seed', runway: '18 months',
  split: [
    ['31%', 'Product and upgrades', 'Developers, designer, user testing, tools', '$369k'],
    ['21%', 'Sales and pilots', 'Sales lead, bid specialist, travel, demos', '$252k'],
    ['14%', 'Marketing', 'Marketing manager, ads, content, events', '$168k'],
    ['10%', 'Saudi hosting and security', 'KSA hosting, PDPL review, advisor', '$117k'],
    ['15%', 'Founder, HR and fees', 'Founder, HR officer, visas, licences, audit', '$179k'],
    ['9%', 'Buffer', 'For delays and surprises', '$108k'],
  ],
};
// Employer costs (estimates, 20 December 2026). Package = basic + housing (25% of basic) + transport (10%).
// GOSI on basic + housing: Saudi new joiners 12.75% from July 2026, expats 2%. End of service: half a month a year.
// Medical insurance per employee a year; spouse SAR 5,000 (owner's figure) and SAR 2,500 a child a year. Expats: iqama
// SAR 650 a year, work permit licence SAR 100 a year and levy SAR 800 a month, SAR 10,350 a year in all
// (dependents' levy not included).
const COST = { housing: 0.25, transport: 0.10, gosiSaudi: 0.1275, gosiExpat: 0.02, gosiCap: 45000, medical: 3000, spouse: 5000, child: 2500, iqama: 650, permitLicence: 100, levy: 800 };
// [role, focus, monthly package SAR, nationality (assumed), [spouse covered 1/0, children], full-time]
const HIRES = [
  ['Senior full-stack engineer', 'Etimad intake, SSO, OCR, the AI agent', 25000, 'Expat', [1, 2], true],
  ['Full-stack developer', 'Upgrades, Arabic screens, integrations', 17000, 'Expat', [1, 2], true],
  ['UX/UI designer', 'An easier, Arabic-first bid workspace', 12000, 'Expat', [1, 2], true],
  ['Marketing manager', 'Brand, content, events, leads', 13000, 'Saudi', [1, 2], true],
  ['Sales and partnerships lead', 'Design partners, pilots to paid plans', 20000, 'Saudi', [1, 2], true],
  ['Saudi bid and procurement specialist', 'Gulf rules, onboarding pilot users', 18000, 'Saudi', [1, 2], true],
  ['HR and people operations officer', 'Hiring, GOSI, Qiwa, payroll, onboarding', 11000, 'Saudi', [1, 2], true],
  ['Security and PDPL advisor (part-time)', 'PDPL and NCA review', 8000, 'Contract', [0, 0], false],
];
const FOUNDER = ['Founder', 'Product, raise and design partners', 15000, 'Not set', [1, 2], true];
const SAR_PER_USD = 3.75;
const MONTHS = 18;
const fmt = (n) => Math.round(n).toLocaleString('en-US');
// Monthly employer cost in SAR, split into its parts.
function costSAR(h) {
  const [, , pkg, nat, [spouse, kids], ft] = h;
  if (!ft) return { pkg, gosi: 0, eos: 0, insurance: 0, iqama: 0, total: pkg };
  const basic = pkg / (1 + COST.housing + COST.transport);
  const wage = Math.min(basic * (1 + COST.housing), COST.gosiCap);
  const gosi = wage * (nat === 'Saudi' ? COST.gosiSaudi : nat === 'Expat' ? COST.gosiExpat : 0);
  const eos = pkg / 24;
  const insurance = (COST.medical + spouse * COST.spouse + kids * COST.child) / 12;
  const iqama = nat === 'Expat' ? (COST.iqama + COST.permitLicence) / 12 + COST.levy : 0;
  return { pkg, gosi, eos, insurance, iqama, total: pkg + gosi + eos + insurance + iqama };
}
const usdMonth = (h) => costSAR(h).total / SAR_PER_USD;
// Other costs over the runway in USD (estimates): hosting 54k, PDPL and NCA review 25k, upgrades 30k, tools 36k,
// marketing spend 90k, pilots 30k, company formation and legal 16k; plus fees: visas and recruitment for the 3 expat
// hires (SAR 8,000 each, 6.4k), government fees such as CR confirmation, Qiwa, Muqeem and Balady (SAR 6,000 a year,
// 2.4k) and audit, bookkeeping and Zakat filing (SAR 18,000 a year, 7.2k). Plus a 10% buffer on everything.
const OTHER_USD = 297000;
const BUFFER = 0.10;

pres.addSection({ title: 'The ask' });
{
  const s = content('The ask', 'The ask', `${RAISE.instrument}: ${RAISE.amount} for ${RAISE.runway}`,
    'Pre-seed estimate built on 20 December 2026 from Saudi salary medians (Levels.fyi, Payscale) plus each hire\'s full employer cost: GOSI, end-of-service pay, medical and family insurance, and iqama and work permit fees for expat hires. Company fees (visas, CR, Qiwa, Muqeem, Balady, audit), hosting, marketing spend, legal and upgrade budgets are estimates. Before rounding the total is about USD 1.19M. Possible savings from the levy waiver, Estrdad refunds and HRDF wage support are not counted. Recent Saudi pre-seed rounds were mostly about USD 1M to 1.4M. Tie each amount to the milestones on the right; these are targets, not commitments.');
  card(s, M, 1.95, 4.0, 4.5, TINT, HEX.accent1);
  text(s, 'RAISING', { x: M + 0.3, y: 2.2, w: 3.4, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  text(s, RAISE.amount, { x: M + 0.3, y: 2.55, w: 3.5, h: 0.8, fontSize: 40, bold: true });
  text(s, 'Round', { x: M + 0.3, y: 3.6, w: 3.4, h: 0.3, fontSize: 13, color: MUTED });
  text(s, RAISE.instrument, { x: M + 0.3, y: 3.9, w: 3.4, h: 0.4, fontSize: 18, bold: true });
  text(s, 'Runway', { x: M + 0.3, y: 4.45, w: 3.4, h: 0.3, fontSize: 13, color: MUTED });
  text(s, RAISE.runway, { x: M + 0.3, y: 4.75, w: 3.4, h: 0.4, fontSize: 18, bold: true });
  text(s, 'Team', { x: M + 0.3, y: 5.3, w: 3.4, h: 0.3, fontSize: 13, color: MUTED });
  text(s, `${HIRES.length} hires, ${HIRES.length + 1} people with the founder`, { x: M + 0.3, y: 5.6, w: 3.5, h: 0.4, fontSize: 16, bold: true });
  text(s, 'USE OF FUNDS', { x: 4.95, y: 1.95, w: 3.9, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  RAISE.split.forEach(([pct, h, b, amt], i) => {
    const y = 2.33 + i * 0.69;
    card(s, 4.95, y, 3.95, 0.6);
    text(s, pct, { x: 5.08, y: y + 0.13, w: 0.75, h: 0.35, fontSize: 16, bold: true, color: CYAN });
    text(s, h, { x: 5.85, y: y + 0.05, w: 2.2, h: 0.28, fontSize: 13, bold: true });
    text(s, b, { x: 5.85, y: y + 0.32, w: 2.3, h: 0.25, fontSize: 10, color: MUTED });
    text(s, amt, { x: 8.0, y: y + 0.15, w: 0.8, h: 0.3, fontSize: 13, bold: true, align: 'right' });
  });
  text(s, 'WHAT IT BUYS (TARGETS)', { x: 9.2, y: 1.95, w: 3.6, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  ['Live demo on Saudi hosting', '3 to 5 design partners with letters of intent', 'Paid pilots with measured hours saved', 'PDPL and NCA review completed', 'Etimad tender intake shipped'].forEach((t, i) => {
    const y = 2.33 + i * 0.8;
    numberDot(s, i + 1, 9.2, y, 0.42);
    text(s, t, { x: 9.75, y: y + 0.04, w: 3.0, h: 0.7, fontSize: 13.5 });
  });
}
{
  const s = content('The ask', 'Team', 'Founder-led, building a team of nine',
    'The founder built the product. The pre-seed funds eight planned hires; they are plans, not people on payroll. Founder line approved by the owner on 21 December 2026.');
  card(s, M, 1.95, 3.6, 4.65, TINT, HEX.accent1);
  text(s, 'TODAY', { x: M + 0.3, y: 2.2, w: 3.0, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  text(s, 'Osama Bahamam', { x: M + 0.3, y: 2.55, w: 3.1, h: 0.45, fontSize: 22, bold: true, fontFace: THEME.headFontFace });
  text(s, 'Founder & CEO', { x: M + 0.3, y: 3.02, w: 3.1, h: 0.3, fontSize: 14, bold: true, color: BLUE });
  text(s, '8+ years in talent acquisition in Saudi Arabia, hiring technical and senior teams for banks including BSF and Bank Albilad.', { x: M + 0.3, y: 3.42, w: 3.1, h: 1.1, fontSize: 13, color: MUTED });
  bullets(s, ['Built the product end to end', `${FACTS.testsPassed} automated tests pass`, 'Leads design partners and the raise'], { x: M + 0.3, y: 4.65, w: 3.1, h: 1.8, fontSize: 14, color: TXT, paraSpaceAfter: 6 });
  text(s, 'HIRES THE PRE-SEED FUNDS (PLANNED)', { x: 4.55, y: 1.95, w: 8.2, h: 0.3, fontSize: 11, bold: true, color: CYAN, charSpacing: 3 });
  HIRES.forEach(([h, b], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 4.55 + col * 4.15, y = 2.33 + row * 1.08;
    card(s, x, y, 4.0, 0.95);
    numberDot(s, i + 1, x + 0.2, y + 0.24, 0.45);
    text(s, h, { x: x + 0.8, y: y + 0.14, w: 3.1, h: 0.35, fontSize: 14, bold: true });
    text(s, b, { x: x + 0.8, y: y + 0.52, w: 3.1, h: 0.3, fontSize: 11.5, color: MUTED });
  });
}
{
  const s = content('The ask', 'Hiring plan', 'Packages and full cost over 18 months',
    'Package is the full monthly Saudi package (basic, housing and transport). Insurance is medical cover for the employee (SAR 3,000 a year, Category B estimate) plus family cover for a spouse (SAR 5,000 a year) and two children (SAR 2,500 each). Iqama is for expat hires: iqama SAR 650 a year, work permit licence SAR 100 a year and work permit levy SAR 800 a month, SAR 10,350 a year in all; the SAR 400 a month dependents levy is left to the employee and not included. Cost also adds GOSI (Saudi new joiners 12.75%, expats 2%, on basic plus housing) and end-of-service pay (half a month a year). Nationalities are planning assumptions; the founder line has no GOSI or iqama until set. USD at the fixed rate of 3.75 SAR. Estimates read on 20 December 2026; adjust to real offers and insurer quotes. Possible savings not counted: the HRSD expat levy waiver for firms of 9 or fewer with a Saudi owner working in the business (2 to 4 expats, extended in February 2024 for 3 years), Monsha\'at Estrdad refunds of government fees and up to 80% of expat levies for firms started in 2024 to 2026 (register by the end of 2026), and HRDF support of about 30% of a Saudi hire\'s wage between SAR 4,000 and 15,000 for up to 24 months.');
  const head = ['Role', 'Hire', 'Package (SAR)', 'Insurance + family (SAR)', 'Iqama + permit (SAR)', 'Cost / month (USD)', `${MONTHS} months (USD)`];
  const all = [...HIRES, FOUNDER];
  const rows = all.map((h) => { const c = costSAR(h); return [h[0], h[3], fmt(c.pkg), c.insurance ? fmt(c.insurance) : '-', c.iqama ? fmt(c.iqama) : '-', fmt(usdMonth(h)), fmt(usdMonth(h) * MONTHS)]; });
  const sum = (f) => all.reduce((a, h) => a + f(costSAR(h)), 0);
  const totM = all.reduce((a, h) => a + usdMonth(h), 0);
  rows.push(['Total team', `${all.length} people`, fmt(sum((c) => c.pkg)), fmt(sum((c) => c.insurance)), fmt(sum((c) => c.iqama)), fmt(totM), fmt(totM * MONTHS)]);
  const last = rows.length - 1;
  const tbl = [head.map((h, i) => ({ text: h, options: { bold: true, color: HEX.lt1, fill: { color: HEX.accent1 }, fontSize: 11.5, align: i > 1 ? 'right' : 'left' } }))].concat(
    rows.map((r, k) => r.map((c, i) => ({ text: c, options: { bold: i === 0 || k === last, color: i === 0 || k === last ? HEX.dk1 : HEX.dk2, fill: { color: k === last ? HEX.accent6 : HEX.lt2 }, fontSize: 11.5, align: i > 1 ? 'right' : 'left' } })))
  );
  s.addTable(tbl, { objectName: name('HiringPlan'), x: M, y: 1.8, w: W - 2 * M, colW: [3.35, 0.95, 1.45, 1.75, 1.6, 1.5, 1.53], rowH: 0.35, border: { type: 'solid', color: HEX.accent3, pt: 0.75 }, margin: [0.02, 0.1, 0.03, 0.1], valign: 'middle', fontFace: THEME.bodyFontFace });
  text(s, `Cost also adds GOSI and end-of-service pay. Insurance covers each hire, a spouse and two children; iqama (SAR 10,350 a year) applies to expat hires. The other USD ${(((totM * MONTHS + OTHER_USD) * (1 + BUFFER) - totM * MONTHS) / 1e6).toFixed(2)}M covers hosting, marketing, pilots, tools, visas, company fees, legal and a buffer. Possible savings not counted: small-firm levy waiver, Monsha\'at Estrdad refunds, HRDF wage support.`, { x: M, y: 5.92, w: W - 2 * M, h: 0.55, fontSize: 11.5, color: MUTED });
  source(s, 'Estimates, 20 December 2026. Salaries: Levels.fyi, Payscale. GOSI: Social Insurance Law rates per PaySpace and AAP Tax Law. Insurance: market ranges for Category B cover. Iqama and levy: published 2026 fee guides.', 6.55);
}

// ------------------------------------------------------------------ 21. Close
pres.addSection({ title: 'Close' });
{
  const s = pres.addSlide({ masterName: 'COVER', sectionTitle: 'Close' });
  text(s, 'NEXT STEP', { x: M, y: 1.6, w: 8, h: 0.3, fontSize: 12, bold: true, color: CYAN, charSpacing: 3 });
  s.addText('Better preparation, better bids', { placeholder: 'title' });
  s.addText('We are looking for design partners and investors to prove the first governed bid workspace for Saudi and Gulf tenders. Next: agree a pilot scope, a baseline and measurable success criteria.', { placeholder: 'body' });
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
