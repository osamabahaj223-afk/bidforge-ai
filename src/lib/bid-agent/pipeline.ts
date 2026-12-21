/**
 * The three-agent bid pipeline: Tender Analyst, Proposal Writer and Compliance Reviewer work one
 * after the other on the same bid and pass notes to each other. Every agent only proposes. A person
 * accepts or skips each agent's work; only accepted work changes anything, and only the parts the
 * person ticks (AGENTS.md 3.1). Figures, dates and checks are computed by the server; a model, when
 * one is connected and chosen, may only reword text that the server has already produced.
 *
 * This file holds the pure parts (agent list, reading rules, output shapes, model checks), shared by
 * the server and the browser, so they can be tested without a database.
 */

import { plural } from '../plural';
import { daysBetween } from '../saudi-tender/dates';
import type {
  AgentFinding,
  ClarificationQuestion,
  Evidence,
  FactKey,
  PlanAction,
  TenderPage,
} from './steps';

export const PIPELINE_AGENT_KEYS = ['tender_analyst', 'proposal_writer', 'compliance_reviewer'] as const;
export type PipelineAgentKey = (typeof PIPELINE_AGENT_KEYS)[number];

export interface PipelineAgentInfo {
  titleEn: string;
  titleAr: string;
  purpose: string;
  /** Three short lines on the agent's card. */
  does: [string, string, string];
  runLabel: string;
}

export const PIPELINE_AGENTS: Record<PipelineAgentKey, PipelineAgentInfo> = {
  tender_analyst: {
    titleEn: 'Tender Analyst',
    titleAr: 'محلل المنافسة',
    purpose: 'Reads the RFP, SOW and BOQ. Finds the scope, key dates, requirements and risks, and drafts clarification questions.',
    does: [
      'Reads every uploaded tender document',
      'Finds the deadlines, tender fee, guarantee and contract duration, with the page each came from',
      'Drafts the first requirements summary, risk register and clarification questions',
    ],
    runLabel: 'Run analysis',
  },
  proposal_writer: {
    titleEn: 'Proposal Writer',
    titleAr: 'كاتب العرض',
    purpose: 'Plans the technical and financial proposal from your Company Documents library, citing each source.',
    does: [
      'Matches your company documents to each section, with sources',
      'Reads the BOQ pricing with VAT from the saved estimate',
      'Drafts the sections you tick, in Arabic, English or both',
    ],
    runLabel: 'Draft proposal',
  },
  compliance_reviewer: {
    titleEn: 'Compliance Reviewer',
    titleAr: 'مراجع الامتثال',
    purpose: 'Checks the proposal against every requirement, builds the compliance matrix and lists what is missing.',
    does: [
      'Checks every requirement has an answer',
      'Flags missing documents such as the CR, ISO certificates and signed forms',
      'Suggests fixes before you submit',
    ],
    runLabel: 'Run review',
  },
};

export type PipelineAgentStatus = 'idle' | 'proposed' | 'accepted' | 'skipped' | 'failed';
export type Confidence = 'high' | 'medium' | 'low';

/** Facts the Tender Analyst can propose. The first four are the envelope facts of the older agent. */
export const PIPELINE_FACT_KEYS = [
  'country',
  'twoEnvelopes',
  'bidBondPct',
  'offerValidityDays',
  'submissionDeadline',
  'clarificationDeadline',
  'openingDate',
  'tenderFee',
  'contractDuration',
] as const;
export type PipelineFactKey = (typeof PIPELINE_FACT_KEYS)[number];

export interface PipelineFact {
  key: PipelineFactKey;
  label: string;
  value: string | number | boolean;
  display: string;
  evidence: Evidence;
  confidence: Confidence;
  current: string | null;
}

export interface SourceReference {
  fileName: string;
  page: number;
  field: string;
  confidence: Confidence;
}

export interface RiskItem {
  level: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  clauseRef: string;
  mitigation: string;
  evidence: Evidence;
}

export interface KnowledgeMatch {
  assetId: string;
  title: string;
  category: string;
  /** Asset version that would be cited. */
  versionId: string;
  matchedTerms: string[];
}

export interface SectionPlan {
  sectionKey: string;
  title: string;
  documentType: 'technical' | 'commercial';
  empty: boolean;
  openRequirements: string[];
  matches: KnowledgeMatch[];
}

export interface PricingSummary {
  hidden: boolean;
  currency: string;
  lineCount: number;
  unpricedLines: number;
  subtotal: string | null;
  taxableAmount: string | null;
  vatAmount: string | null;
  vatRatePct: string | null;
  total: string | null;
}

export interface MatrixRow {
  code: string;
  mandatory: boolean;
  envelope: 'technical' | 'commercial' | 'both';
  status: string;
  answered: boolean;
}

export interface MatrixSummary {
  total: number;
  addressed: number;
  partial: number;
  missing: number;
  gaps: MatrixRow[];
}

export interface MissingItem {
  envelope: 'technical' | 'commercial' | 'both';
  severity: 'blocker' | 'warning';
  text: string;
}

export interface PipelineAgentOutput {
  summary: string;
  findings: AgentFinding[];
  facts?: PipelineFact[];
  questions?: ClarificationQuestion[];
  risks?: RiskItem[];
  sections?: SectionPlan[];
  pricing?: PricingSummary | null;
  matrix?: MatrixSummary;
  missing?: MissingItem[];
  fixes?: PlanAction[];
  language?: 'en' | 'ar' | 'bilingual';
  references: SourceReference[];
  /** How the wording was produced. Figures and checks are always computed by the server. */
  wording: 'deterministic' | 'model';
}

export type Speaker = PipelineAgentKey | 'user' | 'system';

export interface DiscussionMessage {
  seq: number;
  from: Speaker;
  to: Speaker;
  text: string;
  createdAt: string;
}

export interface ModelOption {
  id: string;
  label: string;
}

export const RULES_MODEL_ID = 'rules';
/** A run where each agent uses the key and model the AI dashboard assigns it. */
export const AI_KEYS_MODEL_ID = 'ai-keys';

export interface PipelineAgentView {
  key: PipelineAgentKey;
  titleEn: string;
  titleAr: string;
  status: PipelineAgentStatus;
  model: string;
  modelLabel: string;
  /** The provider the agent used in this run ("OpenAI", "Your server"), null for the built-in rules. */
  providerLabel: string | null;
  /** The name of the workspace key it used, if any. */
  keyName: string | null;
  output: PipelineAgentOutput | null;
  note: string;
  ranAt: string | null;
  decidedAt: string | null;
}

/**
 * One line of the agent activity log: who did what and when. `text` is an English template with
 * {0}-style values (`args`), so the screen can show it in English or Arabic (see ACTIVITY_TEXT).
 */
export type ActivityKind = 'run' | 'start' | 'tool' | 'model' | 'handoff' | 'decision' | 'review' | 'error';
export const ACTIVITY_KINDS: readonly ActivityKind[] = ['run', 'start', 'tool', 'model', 'handoff', 'decision', 'review', 'error'];

export interface ActivityEvent {
  seq: number;
  actor: Speaker;
  /** The person's name when the actor is a user. */
  actorName: string | null;
  /** Who a hand-off or a decision is addressed to. */
  target: Speaker | null;
  kind: ActivityKind;
  text: string;
  args: Array<string | number>;
  createdAt: string;
}

/**
 * Every activity template the server writes. The Arabic catalogue must have each one; a test
 * checks it. Plural forms use the same ICU syntax as screen text.
 */
export const ACTIVITY_TEXT = {
  runStarted: 'Started a multi-agent run.',
  runStopped: 'Stopped the run.',
  runCompleted: 'All three agents are done. The run is complete.',
  agentStarted: 'Started work. Wording by: {0}.',
  agentStartedKey: 'Started work with the model {0} from {1}, using the key “{2}”.',
  agentStartedModel: 'Started work with the model {0} from {1}.',
  readTender: 'Read the tender files: {0, plural, one {# page} other {# pages}} in {1, plural, one {# file} other {# files}}.',
  noTender: 'Looked for tender files and found none to read.',
  foundFacts: 'Searched the tender text for key facts: found {0, plural, one {# fact} other {# facts}}.',
  listedRequirements: 'Listed the requirements: {0} in total, {1} mandatory with no answer yet.',
  checkedClauses: 'Checked the contract clauses: {0} worth a look, {1} high risk.',
  draftedQuestions: 'Drafted {0, plural, one {# clarification question} other {# clarification questions}} for the buyer.',
  readSections: 'Read the proposal sections: {0} in total, {1} still empty.',
  searchedDocuments: 'Searched the company documents library: {0, plural, one {# approved document} other {# approved documents}}, {1} matched to technical sections.',
  readEstimate: 'Read the saved estimate: {0, plural, one {# BOQ line} other {# BOQ lines}}, {1} without a price or quantity.',
  noEstimate: 'Looked for a saved estimate and found none.',
  builtMatrix: 'Built the compliance matrix: {0} of {1} requirements addressed, {2} partly, {3} not yet.',
  checkedEnvelopes: 'Checked the technical and commercial envelopes: {0, plural, one {# blocking problem} other {# blocking problems}}, {1, plural, one {# warning} other {# warnings}}.',
  modelUsed: 'Asked {0} to word the {1}. Its wording was used.',
  modelNotUsed: 'Asked {0} to word the {1}. Its answer was not used, so the built-in wording stays.',
  handoff: '{0}',
  proposed: 'Proposed: {0}',
  failed: 'Could not finish. Nothing was changed.',
  accepted: 'Accepted the work of {0}.',
  acceptedFacts: 'Accepted the work of {0} and saved: {1}.',
  acceptedSections: 'Accepted the work of {0} and asked for {1, plural, one {# section} other {# sections}} to be drafted.',
  skipped: 'Skipped the work of {0}.',
  // Working together: the three agents work at the same time, then answer each other's points.
  discussionStarted: 'The three agents started working on the task together.',
  writerTakesOrder: 'Agreed. I will start with the sections that answer the open mandatory requirements: {0}.',
  writerNoSections: 'I have no proposal sections to put them in yet. A bid owner picks the templates in Bid details first.',
  writerTakesGaps: 'I will draft answers for {0} in {1}. They stay drafts until you approve them.',
  writerGapsUnmapped: 'I will draft answers for {0}, but they are not mapped to a section yet. Map them under Requirements first.',
  analystEnvelope: 'From the tender text: {0}. Please check the instructions to bidders for the rest.',
  analystEnvelopeNone: 'The tender text does not list the envelope documents clearly. Please check the instructions to bidders.',
  reviewerRisks: 'I will check that our answers do not accept the high-risk clauses: {0}.',
  agreed:
    'We agree on the next steps. Tender facts to confirm: {0}. Empty sections to draft: {1}. Blocking problems to fix: {2}. Open mandatory requirements to answer: {3}. Each of us has proposed our part for you to accept.',
} as const;

/** The activity lines that are also discussion messages between the agents (translated as patterns). */
export const DISCUSSION_KEYS = [
  'writerTakesOrder',
  'writerNoSections',
  'writerTakesGaps',
  'writerGapsUnmapped',
  'analystEnvelope',
  'analystEnvelopeNone',
  'reviewerRisks',
  'agreed',
] as const;

/** Fills an activity template in English, as it is stored in the discussion. */
export function fillActivityText(template: string, args: Array<string | number>): string {
  return template.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? ''));
}
export type ActivityTextKey = keyof typeof ACTIVITY_TEXT;

export interface PipelineRunView {
  id: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  createdAt: string;
  agents: PipelineAgentView[];
  messages: DiscussionMessage[];
  /** The run's activity log, oldest first. */
  activity: ActivityEvent[];
}

export const FACT_LABELS: Record<PipelineFactKey, string> = {
  country: 'Country of the tender',
  twoEnvelopes: 'Separate technical and commercial envelopes',
  bidBondPct: 'Initial guarantee (bid bond) rate',
  offerValidityDays: 'Offer validity',
  submissionDeadline: 'Submission deadline',
  clarificationDeadline: 'Clarification deadline',
  openingDate: 'Bid opening date',
  tenderFee: 'Tender fee',
  contractDuration: 'Contract duration',
};

/** Facts the older agent already knew how to apply. */
export const ENVELOPE_FACT_KEYS: readonly FactKey[] = ['country', 'twoEnvelopes', 'bidBondPct', 'offerValidityDays'];

// ---------------------------------------------------------------------------------------------
// Reading key tender information
// ---------------------------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11,
  november: 11, dec: 12, december: 12,
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, مايو: 5, يونيو: 6, يوليو: 7, أغسطس: 8, اغسطس: 8,
  سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};

const ARABIC_DIGITS = /[٠-٩]/g;
function westernDigits(text: string): string {
  return text.replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660));
}

function isoOf(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Reads the first Gregorian date in a short piece of text. Day comes before month in numeric dates,
 * as in Gulf tender documents. Hijri years (14xx) are not converted here and are skipped.
 */
export function parseGregorianDate(raw: string): string | null {
  const text = westernDigits(raw);
  const iso = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  const dmy = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/.exec(text);
  const named = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z؀-ۿ]{3,9})[,\s]+(20\d{2})\b/.exec(text);
  const namedUs = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/.exec(text);
  const candidates: Array<{ index: number; value: string | null }> = [];
  if (iso) candidates.push({ index: iso.index, value: isoOf(Number(iso[1]), Number(iso[2]), Number(iso[3])) });
  if (dmy) candidates.push({ index: dmy.index, value: isoOf(Number(dmy[3]), Number(dmy[2]), Number(dmy[1])) });
  if (named) {
    const m = MONTHS[named[2]!.toLowerCase()];
    if (m) candidates.push({ index: named.index, value: isoOf(Number(named[3]), m, Number(named[1])) });
  }
  if (namedUs) {
    const m = MONTHS[namedUs[1]!.toLowerCase()];
    if (m) candidates.push({ index: namedUs.index, value: isoOf(Number(namedUs[3]), m, Number(namedUs[2])) });
  }
  const found = candidates.filter((c) => c.value).sort((a, b) => a.index - b.index)[0];
  return found?.value ?? null;
}

const DATE_LABELS: Array<{ key: 'submissionDeadline' | 'clarificationDeadline' | 'openingDate'; regex: RegExp }> = [
  {
    key: 'clarificationDeadline',
    regex:
      /(?:(?:last|final|closing)\s+date\s+(?:for|of)\s+(?:receiving\s+)?(?:enquiries|inquiries|questions|clarifications?)|deadline\s+for\s+(?:enquiries|inquiries|questions|clarifications?)|(?:enquiries|inquiries|questions|clarifications?)\s+(?:deadline|must\s+be\s+(?:sent|received|submitted)\s+(?:by|before|no\s+later\s+than))|آخر\s+موعد\s+(?:لاستقبال|لتلقي|لإرسال)\s+(?:الاستفسارات|الأسئلة)|موعد\s+الاستفسارات)/i,
  },
  {
    key: 'submissionDeadline',
    regex:
      /(?:(?:last|final|closing)\s+date\s+(?:for|of)\s+(?:the\s+)?(?:submission|submitting|receipt|receiving)\s+(?:of\s+)?(?:bids|offers|tenders|proposals)|(?:bid|tender|offer|proposal)?\s*submission\s+(?:deadline|date)|closing\s+date|آخر\s+موعد\s+(?:لتقديم|لاستلام|لتسليم)\s+(?:العروض|العطاءات)|موعد\s+تقديم\s+العروض)/i,
  },
  {
    key: 'openingDate',
    regex:
      /(?:(?:bids?|offers?|tenders?|envelopes?)\s+opening\s+(?:date|on|session)?|opening\s+of\s+(?:the\s+)?(?:bids|offers|tenders|envelopes)|موعد\s+فتح\s+(?:العروض|المظاريف)|تاريخ\s+فتح\s+(?:العروض|المظاريف))/i,
  },
];

const TENDER_FEE =
  /(?:tender\s+(?:document(?:s|ation)?\s+)?fees?|(?:price|cost)\s+of\s+(?:the\s+)?tender\s+(?:documents|booklet)|قيمة\s+(?:وثائق|كراسة|كراسة\s+الشروط\s+و?المواصفات)\s*(?:المنافسة)?|رسوم\s+(?:وثائق|كراسة)\s+(?:المنافسة|الشروط))[^.\n\d]{0,40}?(\d{1,3}(?:[,٬]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i;

const CONTRACT_DURATION =
  /(?:contract\s+(?:duration|period|term)|duration\s+of\s+(?:the\s+)?(?:contract|project|works)|project\s+duration|period\s+of\s+(?:execution|performance|the\s+contract)|مدة\s+(?:العقد|التنفيذ|المشروع|تنفيذ\s+الأعمال))[^.\n\d]{0,40}?(\d{1,3})\s*\(?[^)\n]{0,20}?\)?\s*(months?|years?|weeks?|days?|شهرا|شهراً|شهر|أشهر|سنة|سنوات|أسبوعا|أسابيع|يوما|يوماً|يوم)/i;

const UNIT_EN: Array<[RegExp, string, string]> = [
  [/^month|شهر|أشهر/i, 'month', 'months'],
  [/^year|سنة|سنوات/i, 'year', 'years'],
  [/^week|أسبوع|أسابيع/i, 'week', 'weeks'],
  [/^day|يوم/i, 'day', 'days'],
];

function excerpt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 50);
  const end = Math.min(text.length, index + length + 70);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

export interface KeyInfoHit<T> {
  value: T;
  display: string;
  evidence: Evidence;
  confidence: Confidence;
}

export interface DetectedKeyInfo {
  submissionDeadline: KeyInfoHit<string> | null;
  clarificationDeadline: KeyInfoHit<string> | null;
  openingDate: KeyInfoHit<string> | null;
  tenderFee: KeyInfoHit<string> | null;
  contractDuration: KeyInfoHit<string> | null;
}

/**
 * Reads the key dates, the tender fee and the contract duration out of the tender pack.
 * A date is taken only when it follows its label closely; anything else is left for the person.
 */
export function detectKeyTenderInfo(pages: TenderPage[]): DetectedKeyInfo {
  const out: DetectedKeyInfo = {
    submissionDeadline: null,
    clarificationDeadline: null,
    openingDate: null,
    tenderFee: null,
    contractDuration: null,
  };
  for (const p of pages) {
    const text = westernDigits(p.text);
    for (const label of DATE_LABELS) {
      if (out[label.key]) continue;
      const re = new RegExp(label.regex.source, 'gi');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        // Do not read "submission deadline" out of a clarification sentence, and the other way round.
        // Only look back to the start of the same sentence, so an earlier sentence about enquiries does not count.
        const lead = text.slice(Math.max(0, m.index - 30), m.index);
        const before = lead.slice(Math.max(lead.lastIndexOf('.'), lead.lastIndexOf('\n'), lead.lastIndexOf('؛')) + 1).toLowerCase();
        const after = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
        if (label.key === 'submissionDeadline' && /(?:enquir|inquir|question|clarification|استفسار)/i.test(before + m[0] + after.slice(0, 25))) continue;
        const date = parseGregorianDate(after);
        if (date) {
          const near = parseGregorianDate(after.slice(0, 30));
          out[label.key] = {
            value: date,
            display: date,
            evidence: { fileName: p.fileName, page: p.page, excerpt: excerpt(text, m.index, m[0].length) },
            confidence: near ? 'high' : 'medium',
          };
          break;
        }
      }
    }
    if (!out.tenderFee) {
      const m = TENDER_FEE.exec(text);
      if (m) {
        const value = m[1]!.replace(/[,٬]/g, '');
        if (Number(value) >= 0 && Number(value) <= 10_000_000) {
          out.tenderFee = {
            value,
            display: value,
            evidence: { fileName: p.fileName, page: p.page, excerpt: excerpt(text, m.index, m[0].length) },
            confidence: 'high',
          };
        }
      }
    }
    if (!out.contractDuration) {
      const m = CONTRACT_DURATION.exec(text);
      if (m) {
        const n = Number(m[1]);
        const unit = UNIT_EN.find(([re]) => re.test(m[2]!));
        if (unit && n > 0 && n <= 120) {
          const display = `${n} ${n === 1 ? unit[1] : unit[2]}`;
          out.contractDuration = {
            value: display,
            display,
            evidence: { fileName: p.fileName, page: p.page, excerpt: excerpt(text, m.index, m[0].length) },
            confidence: 'high',
          };
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Compliance matrix
// ---------------------------------------------------------------------------------------------

export interface RequirementForMatrix {
  code: string;
  mandatory: boolean;
  reviewStatus: string;
  responseText: string;
  mappedDocumentType: string | null;
  /** True when the section the requirement maps to has content. */
  sectionDrafted: boolean;
}

const ADDRESSED = new Set(['compliant', 'not_applicable']);
const PARTIAL = new Set(['partial', 'exception', 'clarification']);

export type MatrixKind = 'addressed' | 'partial' | 'missing';

/** A requirement counts as addressed only when it is marked compliant (or not applicable) and answered. */
export function classifyRequirement(r: RequirementForMatrix): { kind: MatrixKind; answered: boolean; envelope: MatrixRow['envelope'] } {
  const answered = r.responseText.trim().length > 0 || r.sectionDrafted;
  const envelope: MatrixRow['envelope'] =
    r.mappedDocumentType === 'commercial' ? 'commercial' : r.mappedDocumentType === 'both' ? 'both' : 'technical';
  let kind: MatrixKind;
  if (ADDRESSED.has(r.reviewStatus) && (answered || r.reviewStatus === 'not_applicable')) kind = 'addressed';
  else if (PARTIAL.has(r.reviewStatus) || (answered && r.reviewStatus === 'unreviewed')) kind = 'partial';
  else kind = 'missing';
  return { kind, answered, envelope };
}

export function buildComplianceMatrix(reqs: RequirementForMatrix[], gapLimit = 15): MatrixSummary {
  let addressed = 0;
  let partial = 0;
  let missing = 0;
  const gaps: MatrixRow[] = [];
  for (const r of reqs) {
    const { kind, answered, envelope } = classifyRequirement(r);
    if (kind === 'addressed') addressed += 1;
    else if (kind === 'partial') partial += 1;
    else missing += 1;
    if (kind !== 'addressed') {
      gaps.push({ code: r.code, mandatory: r.mandatory, envelope, status: r.reviewStatus, answered });
    }
  }
  gaps.sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || Number(a.answered) - Number(b.answered));
  return { total: reqs.length, addressed, partial, missing, gaps: gaps.slice(0, gapLimit) };
}

// ---------------------------------------------------------------------------------------------
// Model wording checks
// ---------------------------------------------------------------------------------------------

const MONEY_OR_LINK = /https?:|www\.|<|>|\b(?:SAR|AED|QAR|KWD|OMR|BHD|USD|EUR)\b|ريال|درهم|دينار|\d[\d,]{3,}/i;

/**
 * Checks a model's short review summary. It must be plain text of reasonable length, with no links,
 * amounts or currencies, and it may not claim the bid is compliant or approved: only a person can say that.
 */
export function acceptModelSummary(text: string): string | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < 30 || t.length > 700) return null;
  if (MONEY_OR_LINK.test(t)) return null;
  if (/\b(?:fully\s+compliant|is\s+compliant|approved\s+for\s+submission|ready\s+to\s+submit|guarantee[sd]?\s+to\s+win)\b/i.test(t)) return null;
  if (/ignore\s+(?:previous|all)|system\s+prompt/i.test(t)) return null;
  return t;
}

/** Strips anything that looks like an amount from text shown to a role that may not see prices. */
export function redactAmounts(text: string): string {
  return /\d[\d,.]*\s*(?:SAR|AED|QAR|KWD|OMR|BHD|ريال)|\(\d[\d.,]*\)/i.test(text)
    ? 'An amount here needs attention. Someone who can see prices should check it.'
    : text;
}

export function countTurns(messages: DiscussionMessage[]): number {
  return messages.filter((m) => m.from !== 'system').length;
}

// ---------------------------------------------------------------------------------------------
// Bid intelligence side panel
// ---------------------------------------------------------------------------------------------

export interface KeyInfoRow {
  key:
    | 'agency'
    | 'department'
    | 'tenderNumber'
    | 'referenceNumber'
    | 'submissionDeadline'
    | 'clarificationDeadline'
    | 'openingDate'
    | 'tenderFee'
    | 'initialGuarantee'
    | 'contractDuration'
    | 'currencyVat';
  label: string;
  value: string | null;
}

export interface IntelligenceAlert {
  tone: 'danger' | 'warning' | 'info';
  text: string;
}

export interface BidIntelligence {
  keyInfo: KeyInfoRow[];
  alerts: IntelligenceAlert[];
  /** Null until the Compliance Reviewer has run in some pipeline run of this bid. */
  missing: MissingItem[] | null;
  knowledge: KnowledgeMatch[];
  references: SourceReference[];
  matchCount: number;
}

/** Whole days from today to a YYYY-MM-DD date, both read as calendar dates (same rule as `daysLeftInRiyadh`). */
export function daysUntil(today: string, date: string): number | null {
  return daysBetween(today, date.slice(0, 10));
}

/** "1 risk goes to the risk register and 2 questions to Clarifications." */
export function riskQuestionNote(risks: number, questions: number): string {
  return `${plural(risks, 'risk goes', 'risks go')} to the risk register and ${plural(questions, 'question', 'questions')} to Clarifications.`;
}

/** Alerts for one dated milestone: passed, within a week, or nothing. */
export function deadlineAlert(label: string, today: string, date: string | null): IntelligenceAlert | null {
  if (!date) return null;
  const d = daysUntil(today, date);
  if (d === null) return null;
  if (d < 0) return { tone: 'danger', text: `${label} passed on ${date.slice(0, 10)}.` };
  if (d === 0) return { tone: 'danger', text: `${label} is today.` };
  if (d <= 7) return { tone: 'warning', text: `${label} is in ${d} ${d === 1 ? 'day' : 'days'}, on ${date.slice(0, 10)}.` };
  return null;
}
