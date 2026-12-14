/**
 * The bid agent: a fixed sequence of steps that reads a tender and checks a bid, one step at a
 * time. Each step only proposes; a person accepts or skips it before the next one runs. No step
 * writes drafts, prices, exports or sends anything (AGENTS.md 3.1). The one step that can change
 * data, `tender_facts`, changes only the tender country and envelope facts the person ticks.
 *
 * This file holds the pure parts (step list, detection rules, output shapes) so they can be tested
 * without a database. Shared by the server and the browser.
 */

import { COUNTRIES, type CountryCode } from '../gulf-tender/countries';

export const AGENT_STEP_KEYS = [
  'tender_facts',
  'requirements_coverage',
  'technical_envelope',
  'commercial_envelope',
  'clarifications',
  'submission_plan',
] as const;
export type AgentStepKey = (typeof AGENT_STEP_KEYS)[number];

export const AGENT_STEPS: Record<AgentStepKey, { titleEn: string; titleAr: string; purpose: string }> = {
  tender_facts: {
    titleEn: 'Read the tender',
    titleAr: 'قراءة كراسة المنافسة',
    purpose: 'Finds the country, envelope rule, bid bond rate and offer validity in the tender pack, with the page each came from.',
  },
  requirements_coverage: {
    titleEn: 'Check requirement coverage',
    titleAr: 'التحقق من تغطية المتطلبات',
    purpose: 'Counts the requirements for each envelope and lists mandatory ones with no answer yet.',
  },
  technical_envelope: {
    titleEn: 'Check the technical envelope',
    titleAr: 'فحص المظروف الفني',
    purpose: 'Checks qualification documents, empty sections, unconfirmed statements and prices in the technical proposal.',
  },
  commercial_envelope: {
    titleEn: 'Check the commercial envelope',
    titleAr: 'فحص المظروف المالي',
    purpose: 'Checks the estimate, unpriced lines, currency, bid bond amount and dates.',
  },
  clarifications: {
    titleEn: 'Draft clarification questions',
    titleAr: 'صياغة أسئلة الاستيضاح',
    purpose: 'Drafts questions for the buyer on unclear requirements. Nothing is sent; you copy what you want to ask.',
  },
  submission_plan: {
    titleEn: 'Plan the submission',
    titleAr: 'خطة التقديم',
    purpose: 'Puts what is left in order, with the dates that matter.',
  },
};

export type FindingSeverity = 'blocker' | 'warning' | 'info' | 'ok';

export interface Evidence {
  fileName: string;
  page: number;
  excerpt: string;
}

export interface AgentFinding {
  severity: FindingSeverity;
  text: string;
  evidence?: Evidence;
}

export type FactKey = 'country' | 'bidBondPct' | 'offerValidityDays' | 'twoEnvelopes';

export interface ProposedFact {
  key: FactKey;
  label: string;
  /** Value to apply, as stored: a country code, a decimal string, a whole number or a boolean. */
  value: string | number | boolean;
  display: string;
  evidence: Evidence;
  /** The value already saved, shown so the person can compare. */
  current: string | null;
}

export interface ClarificationQuestion {
  requirementCode: string;
  reason: string;
  question: string;
  evidence?: Evidence;
}

export interface PlanAction {
  envelope: 'technical' | 'commercial' | 'both';
  text: string;
  due: string | null;
}

export interface AgentStepOutput {
  summary: string;
  findings: AgentFinding[];
  facts?: ProposedFact[];
  questions?: ClarificationQuestion[];
  plan?: PlanAction[];
  /** How the step's wording was produced. Figures and checks are always computed by the server. */
  wording: 'deterministic' | 'model';
}

export interface TenderPage {
  fileName: string;
  page: number;
  text: string;
}

function excerptAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 60);
  const end = Math.min(text.length, index + length + 60);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

const COUNTRY_SIGNALS: Array<{ code: CountryCode; regex: RegExp; weight: number }> = [
  { code: 'SA', regex: /\betimad\b|منصة\s+اعتماد|\bSAR\b|ريال\s+سعودي|Saudi\s+Arabia|المملكة\s+العربية\s+السعودية|هيئة\s+(?:المحتوى|كفاءة)/gi, weight: 1 },
  { code: 'QA', regex: /\bmonaqasat\b|\bashghal\b|\bQAR\b|ريال\s+قطري|\bQatar\b|دولة\s+قطر/gi, weight: 1 },
  { code: 'KW', regex: /\bCAPT\b|Central\s+Agency\s+for\s+Public\s+Tenders|\bKWD\b|دينار\s+كويتي|\bKuwait\b|دولة\s+الكويت|الجهاز\s+المركزي\s+للمناقصات/gi, weight: 1 },
  { code: 'OM', regex: /\bOMR\b|ريال\s+عماني|Sultanate\s+of\s+Oman|سلطنة\s+عُ?مان|Oman\s+Tender\s+Board|مجلس\s+المناقصات\s+العماني/gi, weight: 1 },
  { code: 'BH', regex: /\bBHD\b|دينار\s+بحريني|Kingdom\s+of\s+Bahrain|مملكة\s+البحرين|Bahrain\s+Tender\s+Board/gi, weight: 1 },
  { code: 'AE-DU', regex: /\beSupply\b|Government\s+of\s+Dubai|حكومة\s+دبي|Dubai\s+Municipality|بلدية\s+دبي/gi, weight: 2 },
  { code: 'AE', regex: /\bAED\b|درهم\s+إماراتي|United\s+Arab\s+Emirates|الإمارات\s+العربية\s+المتحدة|Digital\s+Procurement\s+Platform/gi, weight: 1 },
];

const BOND_BEFORE = /(?:bid\s+bond|tender\s+bond|bid\s+security|tender\s+(?:guarantee|security)|initial\s+guarantee|provisional\s+(?:guarantee|security)|الضمان\s+الابتدائي|التأمين\s+الأولي|التأمين\s+المؤقت|كفالة\s+(?:العطاء|دخول\s+المناقصة))[^.\n%]{0,80}?(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|٪|percent|في\s+المائة)/i;
const BOND_AFTER = /(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|٪)\s*(?:of\s+the\s+(?:bid|tender|offer)\s+(?:value|price|amount)\s+)?(?:as\s+(?:a\s+)?)?(?:bid\s+bond|tender\s+bond|bid\s+security|initial\s+guarantee)/i;
const VALIDITY = /(?:(?:offer|bid|tender|proposal)s?\s+(?:shall\s+)?(?:remain\s+)?valid(?:ity)?(?:\s+period)?|validity\s+of\s+(?:the\s+)?(?:offer|bid|tender|proposal)|صلاحية\s+العرض|مدة\s+سريان\s+العطاء|يظل\s+العرض\s+ساري)[^.\n]{0,60}?(\d{2,3})\s*(?:calendar\s+|working\s+)?(?:days|يوم|يوماً|يوما)/i;
const TWO_ENVELOPES = /two[\s-]envelope|separate\s+(?:sealed\s+)?envelopes|(?:technical|financial|commercial)\s+(?:and|&)\s+(?:financial|commercial|technical)\s+(?:offers?|proposals?|bids?)\s+(?:shall|must)\s+be\s+(?:submitted|sealed)\s+(?:in\s+)?separate|مظروفين\s+منفصلين|مظروف\s+فني\s+و\s*مظروف\s+مالي|العرض\s+الفني\s+والعرض\s+المالي\s+(?:في|بشكل)\s+منفصل/i;
const ONE_ENVELOPE = /single[\s-]envelope|one\s+envelope|مظروف\s+واحد/i;

function firstMatch(pages: TenderPage[], regex: RegExp): { match: RegExpExecArray; page: TenderPage } | null {
  for (const p of pages) {
    const m = regex.exec(p.text);
    if (m) return { match: m, page: p };
  }
  return null;
}

export interface DetectedFacts {
  country: { code: CountryCode; score: number; evidence: Evidence } | null;
  bidBondPct: { value: string; evidence: Evidence } | null;
  offerValidityDays: { value: number; evidence: Evidence } | null;
  twoEnvelopes: { value: boolean; evidence: Evidence } | null;
}

/** Reads the facts that decide the envelope checks out of the tender pack. Deterministic. */
export function detectTenderFacts(pages: TenderPage[]): DetectedFacts {
  const scores = new Map<CountryCode, { score: number; evidence: Evidence }>();
  for (const p of pages) {
    for (const sig of COUNTRY_SIGNALS) {
      sig.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      let hits = 0;
      let first: RegExpExecArray | null = null;
      while ((m = sig.regex.exec(p.text)) && hits < 20) {
        hits += 1;
        first ??= m;
      }
      if (hits === 0 || !first) continue;
      const prev = scores.get(sig.code);
      const evidence = prev?.evidence ?? { fileName: p.fileName, page: p.page, excerpt: excerptAround(p.text, first.index, first[0].length) };
      scores.set(sig.code, { score: (prev?.score ?? 0) + hits * sig.weight, evidence });
    }
  }
  // A Dubai government tender is also a UAE tender: Dubai wins when it has any signal.
  let country: DetectedFacts['country'] = null;
  for (const [code, v] of scores) {
    const adjusted = code === 'AE-DU' ? v.score + (scores.get('AE')?.score ?? 0) : v.score;
    if (!country || adjusted > country.score) country = { code, score: adjusted, evidence: v.evidence };
  }

  const bond = firstMatch(pages, BOND_BEFORE) ?? firstMatch(pages, BOND_AFTER);
  const bidBondPct =
    bond && Number(bond.match[1]) > 0 && Number(bond.match[1]) <= 10
      ? {
          value: bond.match[1]!,
          evidence: { fileName: bond.page.fileName, page: bond.page.page, excerpt: excerptAround(bond.page.text, bond.match.index, bond.match[0].length) },
        }
      : null;

  const validity = firstMatch(pages, VALIDITY);
  const days = validity ? Number(validity.match[1]) : NaN;
  const offerValidityDays =
    validity && days >= 30 && days <= 365
      ? {
          value: days,
          evidence: {
            fileName: validity.page.fileName,
            page: validity.page.page,
            excerpt: excerptAround(validity.page.text, validity.match.index, validity.match[0].length),
          },
        }
      : null;

  const two = firstMatch(pages, TWO_ENVELOPES);
  const one = two ? null : firstMatch(pages, ONE_ENVELOPE);
  const hit = two ?? one;
  const twoEnvelopes = hit
    ? {
        value: Boolean(two),
        evidence: { fileName: hit.page.fileName, page: hit.page.page, excerpt: excerptAround(hit.page.text, hit.match.index, hit.match[0].length) },
      }
    : null;

  return { country, bidBondPct, offerValidityDays, twoEnvelopes };
}

export function countryLabel(code: string | null): string | null {
  if (!code) return null;
  const c = (COUNTRIES as Record<string, { nameEn: string } | undefined>)[code];
  return c ? c.nameEn : code;
}

const VAGUE: Array<{ regex: RegExp; reason: string; question: (code: string) => string }> = [
  {
    regex: /\b(?:TBD|TBC|to\s+be\s+(?:confirmed|determined|advised|agreed))\b|يحدد\s+لاحقا|غير\s+محدد/i,
    reason: 'Left to be decided later',
    question: (c) => `Requirement ${c} says this is to be decided later. Please confirm the value or scope bidders should price.`,
  },
  {
    regex: /\bor\s+(?:approved\s+)?equivalent\b|أو\s+ما\s+يعادله|أو\s+المماثل/i,
    reason: 'Allows an equivalent',
    question: (c) => `Requirement ${c} allows an equivalent. Please confirm how equivalence will be judged and what evidence you need.`,
  },
  {
    regex: /\bapprox(?:imately|\.)?\b|\babout\s+\d|\bestimated\s+quantit|تقريبا|تقريباً/i,
    reason: 'Quantity is approximate',
    question: (c) => `Requirement ${c} gives an approximate quantity. Please confirm the quantity to price, or whether it is paid on actual measured quantities.`,
  },
  {
    regex: /\bas\s+(?:directed|required|necessary|instructed)\b|\bwhere\s+applicable\b|\bif\s+(?:any|required)\b|حسب\s+الحاجة|عند\s+الطلب|حسب\s+توجيهات/i,
    reason: 'Scope depends on later instructions',
    question: (c) => `Requirement ${c} depends on later instructions. Please confirm the scope included in the price.`,
  },
  {
    regex: /\blump[\s-]?sum\b.*\b(?:unit\s+rate|schedule\s+of\s+rates)\b|\b(?:unit\s+rate|schedule\s+of\s+rates)\b.*\blump[\s-]?sum\b/i,
    reason: 'Mixes lump sum and unit rates',
    question: (c) => `Requirement ${c} mentions both a lump sum and unit rates. Please confirm which pricing basis applies.`,
  },
];

export interface RequirementForClarification {
  code: string;
  text: string;
  fileName: string;
  page: number;
  mandatory: boolean;
  mandatoryConfidence: string;
}

/** Finds requirements worth asking the buyer about. At most `limit`, mandatory ones first. */
export function findClarificationCandidates(reqs: RequirementForClarification[], limit = 12): ClarificationQuestion[] {
  const out: ClarificationQuestion[] = [];
  const sorted = [...reqs].sort((a, b) => Number(b.mandatory) - Number(a.mandatory));
  for (const r of sorted) {
    if (out.length >= limit) break;
    const rule = VAGUE.find((v) => v.regex.test(r.text));
    if (rule) {
      const m = rule.regex.exec(r.text);
      out.push({
        requirementCode: r.code,
        reason: rule.reason,
        question: rule.question(r.code),
        evidence: { fileName: r.fileName, page: r.page, excerpt: excerptAround(r.text, m?.index ?? 0, m?.[0].length ?? 0) },
      });
      continue;
    }
    if (r.mandatoryConfidence === 'low') {
      out.push({
        requirementCode: r.code,
        reason: 'Unclear whether it is mandatory',
        question: `Please confirm whether requirement ${r.code} is mandatory or optional.`,
        evidence: { fileName: r.fileName, page: r.page, excerpt: excerptAround(r.text, 0, 0) },
      });
    }
  }
  return out;
}

/**
 * Checks model wording for the clarification questions. The model may only reword the questions it
 * was given: the same number, each naming its requirement code, no links, no amounts, within length.
 * Anything else is rejected and the deterministic wording is kept.
 */
export function acceptModelQuestions(
  modelText: string,
  original: ClarificationQuestion[]
): ClarificationQuestion[] | null {
  const lines = modelText
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  if (lines.length !== original.length) return null;
  const result: ClarificationQuestion[] = [];
  for (let i = 0; i < original.length; i++) {
    const line = lines[i]!;
    const q = original[i]!;
    if (line.length > 400 || line.length < 15) return null;
    if (!line.includes(q.requirementCode)) return null;
    const withoutCode = line.split(q.requirementCode).join('');
    if (/https?:|www\.|<|>|\b(?:SAR|AED|QAR|KWD|OMR|BHD|USD)\b|\d{4,}/i.test(withoutCode)) return null;
    result.push({ ...q, question: line });
  }
  return result;
}

export interface AgentStepView {
  key: AgentStepKey;
  index: number;
  titleEn: string;
  titleAr: string;
  purpose: string;
  status: 'proposed' | 'accepted' | 'skipped';
  output: AgentStepOutput;
  note: string;
  decidedAt: string | null;
}

export interface AgentRunView {
  id: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  currentStep: number;
  createdAt: string;
  steps: AgentStepView[];
  /** Steps not reached yet, so the person sees the whole path. */
  upcoming: Array<{ key: AgentStepKey; titleEn: string; titleAr: string; purpose: string }>;
}
