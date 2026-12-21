/**
 * Tender Intelligence Report (master prompt Part 4).
 *
 * Built only from what the uploaded tender files say, plus fields the person already saved on the
 * bid. Each field says where it came from (file and page, with the words read) or that it was not
 * found. A field that was not found is listed under missing information; nothing is guessed.
 * Deterministic: no model is involved.
 */

import { detectKeyTenderInfo } from '@/lib/bid-agent/pipeline';
import { detectTenderFacts, type Evidence, type TenderPage } from '@/lib/bid-agent/steps';
import type { DocumentClass } from './classify-document';
import type { RequirementType } from './requirement-trace';

export const REPORT_VERSION = 'tender-intelligence-v1';

export type FieldStatus = 'found' | 'from_bid' | 'not_found';
export type FieldConfidence = 'high' | 'medium' | 'low';

export interface ReportSource extends Evidence {
  fileId?: string;
}

export interface ReportField {
  status: FieldStatus;
  /** Machine value (date, code, number as text) or the words read. Null when not found. */
  value: string | null;
  sources: ReportSource[];
  confidence: FieldConfidence | null;
}

export interface ReportListItem {
  text: string;
  source: ReportSource;
}

export type ReportFieldKey =
  | 'tenderTitle'
  | 'tenderReference'
  | 'client'
  | 'jurisdiction'
  | 'industry'
  | 'procurementType'
  | 'contractDuration'
  | 'scopeOfWork'
  | 'submissionDeadline'
  | 'clarificationDeadline'
  | 'openingDate'
  | 'submissionPlatform'
  | 'language'
  | 'currency'
  | 'evaluationMethodology'
  | 'bidBond'
  | 'performanceBond'
  | 'offerValidity'
  | 'submissionStructure';

export const REPORT_FIELD_ORDER: readonly ReportFieldKey[] = [
  'tenderTitle',
  'tenderReference',
  'client',
  'jurisdiction',
  'industry',
  'procurementType',
  'contractDuration',
  'scopeOfWork',
  'submissionDeadline',
  'clarificationDeadline',
  'openingDate',
  'submissionPlatform',
  'language',
  'currency',
  'evaluationMethodology',
  'submissionStructure',
  'bidBond',
  'performanceBond',
  'offerValidity',
];

export type DetectedFramework = 'saudi' | 'international' | 'unknown';

export interface JurisdictionFinding {
  framework: DetectedFramework;
  /** Gulf country code from the existing country reader (SA, AE, AE-DU, QA, KW, OM, BH) or null. */
  country: string | null;
  confidence: FieldConfidence;
  /** True when the person should confirm the framework before it is used. */
  needsConfirmation: boolean;
  /** Development-bank or model-law signals found (World Bank, UNCITRAL, FIDIC, and so on). */
  internationalSignals: string[];
  sources: ReportSource[];
}

export interface ReportDocument {
  fileId: string;
  fileName: string;
  docClass: DocumentClass | null;
  docClassConfidence: string | null;
  duplicateOf: string | null;
  version: number;
  superseded: boolean;
  pages: number;
  ocrPages: number;
  lowQualityPages: number[];
  unreadablePages: number[];
}

export interface ContractConditionInput {
  category: string;
  clauseRef: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  excerpt: string;
  fileName: string;
  page: number;
}

export interface RequirementSummaryInput {
  traceCode: string | null;
  type: RequirementType | null;
  mandatory: boolean;
  reviewStatus: string;
  stale: boolean;
}

export interface BidFieldsInput {
  title: string | null;
  clientName: string | null;
  tenderNumber: string | null;
  referenceNumber: string | null;
  submissionDeadline: string | null;
  currency: string | null;
  jurisdiction: string | null;
}

export interface TenderIntelligenceReport {
  version: typeof REPORT_VERSION;
  generatedAt: string;
  fields: Record<ReportFieldKey, ReportField>;
  jurisdiction: JurisdictionFinding;
  eligibility: ReportListItem[];
  mandatoryDocuments: ReportListItem[];
  contractualConditions: ReportListItem[];
  technicalHighlights: ReportListItem[];
  commercialHighlights: ReportListItem[];
  risks: Array<{ text: string; level: 'medium' | 'high' | 'critical'; source: ReportSource | null }>;
  requirements: {
    total: number;
    mandatory: number;
    byType: Record<RequirementType | 'untyped', number>;
    unreviewedMandatory: number;
    stale: number;
  };
  documents: ReportDocument[];
  /** Report fields that the tender files did not answer and the bid has no saved value for. */
  missingInformation: ReportFieldKey[];
}

export interface IntelligencePage extends TenderPage {
  fileId: string;
  language?: string;
}

const ARABIC_DIGITS = /[٠-٩]/g;
function western(text: string): string {
  return text.replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660));
}

function excerptAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 60);
  const end = Math.min(text.length, index + length + 90);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

function sourceOf(p: IntelligencePage, index: number, length: number): ReportSource {
  return { fileId: p.fileId, fileName: p.fileName, page: p.page, excerpt: excerptAround(p.text, index, length) };
}

const notFound = (): ReportField => ({ status: 'not_found', value: null, sources: [], confidence: null });

function found(value: string, source: ReportSource | ReportSource[], confidence: FieldConfidence): ReportField {
  return { status: 'found', value, sources: Array.isArray(source) ? source : [source], confidence };
}

function fromBid(value: string): ReportField {
  return { status: 'from_bid', value, sources: [], confidence: null };
}

/** First match of `regex` across the pages; group 1 (when present) is the value. */
function firstCapture(
  pages: IntelligencePage[],
  regex: RegExp,
  clean: (raw: string) => string | null = (s) => s.trim() || null
): { value: string; source: ReportSource } | null {
  for (const p of pages) {
    const text = western(p.text);
    const m = regex.exec(text);
    if (!m) continue;
    const group = m.slice(1).find((g) => g !== undefined);
    const value = clean(group ?? m[0]);
    if (value) return { value, source: sourceOf({ ...p, text }, m.index, m[0].length) };
  }
  return null;
}

function cutValue(raw: string, max = 160): string | null {
  const v = raw.replace(/\s+/g, ' ').replace(/^[\s:：\-–—.]+/, '').trim();
  if (v.length < 2) return null;
  return v.length > max ? `${v.slice(0, max - 1)}…` : v;
}

const TITLE =
  /(?:^|\n)\s*(?:tender|rfp|rfq|request for (?:proposal|quotation)|invitation to (?:bid|tender))\s*(?:title|name|for)?\s*[:：\-–]\s*([^\n]{6,160})|(?:^|\n)\s*(?:اسم|عنوان)\s+(?:المنافسة|المناقصة)\s*[:：\-–]?\s*([^\n]{4,160})/i;
const REFERENCE =
  /(?:tender|rfp|rfq|rft|bid|reference|ref\.?)\s*(?:no\.?|number|#|ref(?:erence)?)\s*[:：\-–]?\s*([A-Z0-9][A-Z0-9/_\-.]{2,40})|رقم\s+(?:المنافسة|المناقصة|الكراسة)\s*[:：\-–]?\s*([0-9A-Z][0-9A-Z/_\-.]{2,40})/i;
const CLIENT =
  /(?:the\s+(?:employer|purchaser|client|procuring entity|contracting authority|owner)\s+(?:is|shall be)|issued\s+by|procuring\s+entity\s*[:：]|client\s*[:：]|employer\s*[:：])\s*([^\n.;]{4,120})|(?:الجهة\s+(?:الحكومية|المالكة|صاحبة\s+المنافسة|الطارحة)|اسم\s+الجهة)\s*[:：\-–]?\s*([^\n.؛]{3,120})/i;
const SCOPE =
  /(?:scope\s+of\s+(?:work|services|supply)|project\s+description|نطاق\s+(?:العمل|الأعمال)|وصف\s+المشروع)\s*[:：\-–]?\s*\n?\s*([^\n]{20,400})/i;
const EVALUATION =
  /(?:evaluation\s+(?:criteria|method(?:ology)?|basis)|basis\s+of\s+(?:award|evaluation)|award\s+criteria|technical\s+(?:score|weight)|quality[-\s]and[-\s]cost|\bQCBS\b|lowest\s+(?:evaluated\s+)?(?:price|cost)|معايير\s+(?:التقييم|الترسية)|أسس\s+(?:التقييم|الترسية)|الوزن\s+الفني|أقل\s+(?:الأسعار|سعر))[^\n]{0,240}/i;
const PERFORMANCE_BOND =
  /(?:performance\s+(?:bond|security|guarantee)|final\s+guarantee|الضمان\s+النهائي|ضمان\s+حسن\s+التنفيذ)[^.\n%]{0,80}?(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|٪|percent)/i;
const LANGUAGE_RULE =
  /(?:(?:the\s+)?language\s+of\s+(?:the\s+)?(?:bid|offer|tender|proposal|contract)\s+(?:shall\s+be|is)\s+([A-Za-z]+(?:\s+(?:and|or)\s+[A-Za-z]+)?)|(?:لغة|اللغة)\s+(?:العرض|العطاء|العقد)\s+(?:هي\s+)?(?:اللغة\s+)?(العربية|الإنجليزية)[^\n.]{0,30})/i;

const PLATFORMS: Array<{ value: string; regex: RegExp }> = [
  { value: 'Etimad', regex: /\betimad\b|منصة\s+اعتماد|بوابة\s+اعتماد/i },
  { value: 'Dubai eSupply', regex: /\besupply\b/i },
  { value: 'UAE Digital Procurement Platform', regex: /digital\s+procurement\s+platform/i },
  { value: 'Qatar Monaqasat', regex: /\bmonaqasat\b/i },
  { value: 'Kuwait CAPT', regex: /central\s+agency\s+for\s+public\s+tenders|الجهاز\s+المركزي\s+للمناقصات/i },
  { value: 'Oman Tender Board', regex: /oman\s+tender\s+board|مجلس\s+المناقصات/i },
  { value: 'Bahrain Tender Board', regex: /bahrain\s+tender\s+board/i },
  { value: 'Saudi Aramco SAP Ariba', regex: /\bariba\b/i },
  { value: 'World Bank STEP', regex: /\bSTEP\s+system\b|systematic\s+tracking\s+of\s+exchanges\s+in\s+procurement/i },
  { value: 'Email', regex: /submitted\s+(?:by|via)\s+e-?mail|send\s+(?:the\s+)?(?:bid|offer|proposal)s?\s+(?:by|via|to)\s+e-?mail|عبر\s+البريد\s+الإلكتروني/i },
  { value: 'Hand delivery', regex: /hand[-\s]deliver|sealed\s+envelopes?\s+(?:to|at)\s+the\s+(?:address|office)|تسلم\s+باليد|صندوق\s+العطاءات/i },
];

const CURRENCIES: Array<{ value: string; regex: RegExp }> = [
  { value: 'SAR', regex: /\bSAR\b|\bS\.R\.?\b|ريال\s+سعودي|ريال(?:ات)?(?!\s+(?:قطري|عماني))/g },
  { value: 'USD', regex: /\bUSD\b|US\$|U\.S\.\s+dollars?|دولار\s+أمريكي/g },
  { value: 'EUR', regex: /\bEUR\b|€|\beuros?\b|يورو/gi },
  { value: 'AED', regex: /\bAED\b|درهم\s+إماراتي|دراهم/g },
  { value: 'QAR', regex: /\bQAR\b|ريال\s+قطري/g },
  { value: 'KWD', regex: /\bKWD\b|دينار\s+كويتي/g },
  { value: 'OMR', regex: /\bOMR\b|ريال\s+عماني/g },
  { value: 'BHD', regex: /\bBHD\b|دينار\s+بحريني/g },
  { value: 'GBP', regex: /\bGBP\b|£|pounds?\s+sterling/gi },
];

const INDUSTRIES: Array<{ value: string; regex: RegExp }> = [
  { value: 'cybersecurity', regex: /cyber\s*security|\bSOC\b|penetration\s+test|\bSIEM\b|\bNCA\s+ECC\b|الأمن\s+السيبراني/gi },
  { value: 'manpower', regex: /manpower|staff\s+augmentation|outsourced\s+(?:staff|personnel)|headcount|secondment|توفير\s+(?:الكوادر|القوى\s+العاملة)|القوى\s+العاملة|إسناد\s+(?:الموظفين|العمالة)/gi },
  { value: 'epc_construction', regex: /\bEPC\b|construction\s+works?|civil\s+works?|building\s+works?|contractor'?s?\s+all\s+risks|أعمال\s+(?:إنشائية|مدنية|البناء)|المقاول/gi },
  { value: 'managed_services', regex: /managed\s+services?|service\s+desk|operation\s+and\s+maintenance|\bO&M\b|الخدمات\s+المدارة|التشغيل\s+والصيانة/gi },
  { value: 'software', regex: /software\s+(?:development|implementation)|\bERP\b|\bCRM\b|application\s+development|تطوير\s+(?:البرمجيات|التطبيقات|نظام)/gi },
  { value: 'it', regex: /\bIT\s+(?:services|infrastructure|support)|data\s+cent(?:er|re)|network\s+infrastructure|cloud|تقنية\s+المعلومات|البنية\s+التحتية\s+التقنية/gi },
  { value: 'consulting', regex: /consult(?:ing|ancy)\s+services|advisory\s+services|feasibility\s+study|terms\s+of\s+reference|الخدمات\s+الاستشارية|دراسة\s+جدوى/gi },
  { value: 'engineering', regex: /engineering\s+(?:services|design)|detailed\s+design|supervision\s+(?:services|consultant)|الخدمات\s+الهندسية|الإشراف\s+الهندسي|التصميم\s+التفصيلي/gi },
];

const PROCUREMENT_TYPES: Array<{ value: string; regex: RegExp }> = [
  { value: 'framework_agreement', regex: /framework\s+agreement|اتفاقية\s+إطارية/i },
  { value: 'two_stage', regex: /two[-\s]stage\s+(?:tender|bidding|competition)|منافسة\s+على\s+مرحلتين/i },
  { value: 'limited', regex: /limited\s+(?:tender|competition|bidding)|restricted\s+tender|منافسة\s+محدودة/i },
  { value: 'direct_purchase', regex: /direct\s+(?:purchase|procurement|award)|الشراء\s+المباشر/i },
  { value: 'reverse_auction', regex: /reverse\s+auction|المزايدة\s+العكسية/i },
  { value: 'rfq', regex: /request\s+for\s+quotation|\bRFQ\b|طلب\s+(?:عروض\s+)?أسعار/i },
  { value: 'open', regex: /open\s+(?:tender|competition|competitive\s+bidding)|international\s+competitive\s+bidding|national\s+competitive\s+bidding|منافسة\s+عامة/i },
];

const INTERNATIONAL_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'World Bank', regex: /world\s+bank|\bIBRD\b|\bIDA\b(?:\s+credit)?|procurement\s+regulations\s+for\s+IPF/i },
  { label: 'Standard Procurement Document', regex: /standard\s+procurement\s+document|bid\s+data\s+sheet|instructions\s+to\s+bidders\s*\(ITB\)/i },
  { label: 'UNCITRAL', regex: /UNCITRAL/i },
  { label: 'FIDIC', regex: /\bFIDIC\b/i },
  { label: 'Regional development bank', regex: /asian\s+development\s+bank|african\s+development\s+bank|\bEBRD\b|islamic\s+development\s+bank|\bIsDB\b|caribbean\s+development\s+bank/i },
  { label: 'UN agency', regex: /\bUNDP\b|\bUNOPS\b|\bUNICEF\b|united\s+nations/i },
];

const ELIGIBILITY =
  /(?:eligib(?:le|ility)|qualification\s+(?:criteria|requirements)|pre-?qualif|minimum\s+(?:experience|requirements)|classification\s+(?:certificate|grade|category)|must\s+be\s+(?:registered|classified)|التأهيل|شروط\s+(?:الأهلية|المشاركة)|التصنيف|الحد\s+الأدنى\s+من\s+الخبرة)/i;
const MANDATORY_DOC =
  /(?:commercial\s+regist(?:ration|er)|\bCR\b\s+(?:copy|certificate)|VAT\s+(?:certificate|registration)|zakat|GOSI|social\s+insurance\s+certificate|saudi[sz]ation\s+certificate|nitaqat|chamber\s+of\s+commerce|ISO\s*\/?\s*(?:IEC\s*)?\d{4,5}|classification\s+certificate|local\s+content\s+certificate|bank\s+guarantee|power\s+of\s+attorney|audited\s+financial\s+statements|السجل\s+التجاري|شهادة\s+(?:الزكاة|التأمينات|السعودة|الغرفة|التصنيف|ضريبة\s+القيمة\s+المضافة)|الغرفة\s+التجارية|القوائم\s+المالية)/i;
const TECH_HIGHLIGHT =
  /(?:\b24\s*[x×\/]\s*7\b|on[-\s]site|response\s+time|resolution\s+time|uptime|availability\s+of\s+\d|\bSLA\b|\d+\s+(?:engineers?|technicians?|consultants?|staff|personnel|resources)|working\s+hours|مستوى\s+الخدمة|زمن\s+الاستجابة|على\s+مدار\s+الساعة|\d+\s+(?:مهندس|فني|موظف))/i;
const COMM_HIGHLIGHT =
  /(?:payment\s+(?:terms|schedule|shall\s+be)|advance\s+payment|retention|price\s+adjustment|escalation|provisional\s+sum|VAT|value\s+added\s+tax|invoice|الدفعة\s+المقدمة|شروط\s+الدفع|الدفعات|المحتجزات|ضريبة\s+القيمة\s+المضافة|تعديل\s+الأسعار)/i;

function collectLines(pages: IntelligencePage[], regex: RegExp, limit: number): ReportListItem[] {
  const out: ReportListItem[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    const lines = p.text.split('\n');
    let offset = 0;
    for (const raw of lines) {
      const line = raw.trim();
      const idx = offset;
      offset += raw.length + 1;
      if (line.length < 12 || !regex.test(line)) continue;
      const key = line.slice(0, 80).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        text: line.length > 300 ? `${line.slice(0, 299)}…` : line,
        source: { fileId: p.fileId, fileName: p.fileName, page: p.page, excerpt: excerptAround(p.text, idx, raw.length) },
      });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

function countAll(pages: IntelligencePage[], regex: RegExp): { count: number; first: ReportSource | null } {
  let count = 0;
  let first: ReportSource | null = null;
  for (const p of pages) {
    const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
    let m: RegExpExecArray | null;
    while ((m = re.exec(p.text)) && count < 500) {
      count += 1;
      first ??= sourceOf(p, m.index, m[0].length);
    }
  }
  return { count, first };
}

const SAUDI_TEXT =
  /\betimad\b|منصة\s+اعتماد|نظام\s+المنافسات\s+والمشتريات\s+الحكومية|government\s+tenders\s+and\s+procurement\s+law|Kingdom\s+of\s+Saudi\s+Arabia|المملكة\s+العربية\s+السعودية|\bZATCA\b|هيئة\s+الزكاة|وزارة\s+المالية/gi;

export function detectJurisdiction(pages: IntelligencePage[]): JurisdictionFinding {
  const facts = detectTenderFacts(pages);
  const saudi = countAll(pages, SAUDI_TEXT);
  const intl: string[] = [];
  const intlSources: ReportSource[] = [];
  for (const sig of INTERNATIONAL_SIGNALS) {
    const hit = firstCapture(pages, sig.regex, (s) => s);
    if (hit) {
      intl.push(sig.label);
      intlSources.push(hit.source);
    }
  }
  const country = facts.country?.code ?? null;
  const saudiScore = saudi.count + (country === 'SA' ? facts.country!.score : 0);
  const intlScore = intl.length * 3 + (country && country !== 'SA' ? facts.country!.score : 0);

  const sources: ReportSource[] = [];
  if (facts.country) sources.push(facts.country.evidence);
  if (saudi.first) sources.push(saudi.first);
  sources.push(...intlSources);

  if (saudiScore === 0 && intlScore === 0) {
    return { framework: 'unknown', country: null, confidence: 'low', needsConfirmation: true, internationalSignals: [], sources: [] };
  }
  const framework: DetectedFramework = saudiScore >= intlScore ? 'saudi' : 'international';
  const lead = Math.max(saudiScore, intlScore);
  const other = Math.min(saudiScore, intlScore);
  const confidence: FieldConfidence = other === 0 && lead >= 3 ? 'high' : lead >= other * 2 && lead >= 2 ? 'medium' : 'low';
  return {
    framework,
    country,
    confidence,
    // A Saudi buyer can run a World Bank-financed tender, and the other way round: any mix asks.
    needsConfirmation: confidence !== 'high' || (saudiScore > 0 && intl.length > 0),
    internationalSignals: intl,
    sources: sources.slice(0, 4),
  };
}

function pickByScore(
  pages: IntelligencePage[],
  options: Array<{ value: string; regex: RegExp }>
): { value: string; source: ReportSource; confidence: FieldConfidence } | null {
  let best: { value: string; count: number; first: ReportSource } | null = null;
  let second = 0;
  for (const opt of options) {
    const { count, first } = countAll(pages, opt.regex);
    if (count === 0 || !first) continue;
    if (!best || count > best.count) {
      second = best?.count ?? 0;
      best = { value: opt.value, count, first };
    } else if (count > second) {
      second = count;
    }
  }
  if (!best) return null;
  const confidence: FieldConfidence = best.count >= 3 && best.count >= second * 2 ? 'high' : best.count > second ? 'medium' : 'low';
  return { value: best.value, source: best.first, confidence };
}

function pageLanguage(pages: IntelligencePage[]): { value: string; confidence: FieldConfidence } | null {
  let arabic = 0;
  let latin = 0;
  for (const p of pages) {
    arabic += (p.text.match(/[\u0600-\u06FF]/g) ?? []).length;
    latin += (p.text.match(/[A-Za-z]/g) ?? []).length;
  }
  const total = arabic + latin;
  if (total < 50) return null;
  const share = arabic / total;
  if (share > 0.8) return { value: 'arabic', confidence: 'high' };
  if (share < 0.2) return { value: 'english', confidence: 'high' };
  return { value: 'bilingual', confidence: 'medium' };
}

export interface BuildReportInput {
  pages: IntelligencePage[];
  documents: ReportDocument[];
  requirements: RequirementSummaryInput[];
  contractConditions: ContractConditionInput[];
  bid: BidFieldsInput;
  now?: Date;
}

export function buildTenderIntelligenceReport(input: BuildReportInput): TenderIntelligenceReport {
  const { pages, bid } = input;
  const keyInfo = detectKeyTenderInfo(pages);
  const facts = detectTenderFacts(pages);
  const jurisdiction = detectJurisdiction(pages);

  const fields = {} as Record<ReportFieldKey, ReportField>;

  const title = firstCapture(pages, TITLE, (s) => cutValue(s));
  fields.tenderTitle = title ? found(title.value, title.source, 'medium') : bid.title ? fromBid(bid.title) : notFound();

  const ref = firstCapture(pages, REFERENCE, (s) => cutValue(s, 40));
  const bidRef = bid.tenderNumber || bid.referenceNumber;
  fields.tenderReference = ref ? found(ref.value, ref.source, 'medium') : bidRef ? fromBid(bidRef) : notFound();

  const client = firstCapture(pages, CLIENT, (s) => cutValue(s, 120));
  fields.client = client ? found(client.value, client.source, 'medium') : bid.clientName ? fromBid(bid.clientName) : notFound();

  fields.jurisdiction =
    jurisdiction.framework !== 'unknown'
      ? {
          status: 'found',
          value: jurisdiction.country ? `${jurisdiction.framework}:${jurisdiction.country}` : jurisdiction.framework,
          sources: jurisdiction.sources,
          confidence: jurisdiction.confidence,
        }
      : bid.jurisdiction
        ? fromBid(bid.jurisdiction)
        : notFound();

  const industry = pickByScore(pages, INDUSTRIES);
  fields.industry = industry ? found(industry.value, industry.source, industry.confidence) : notFound();

  const ptype = pickByScore(pages, PROCUREMENT_TYPES);
  fields.procurementType = ptype ? found(ptype.value, ptype.source, ptype.confidence) : notFound();

  const asField = (hit: { value: string; evidence: Evidence; confidence: 'high' | 'medium' | 'low' } | null): ReportField | null =>
    hit ? found(hit.value, hit.evidence, hit.confidence) : null;
  fields.contractDuration = asField(keyInfo.contractDuration) ?? notFound();
  fields.submissionDeadline =
    asField(keyInfo.submissionDeadline) ?? (bid.submissionDeadline ? fromBid(bid.submissionDeadline) : notFound());
  fields.clarificationDeadline = asField(keyInfo.clarificationDeadline) ?? notFound();
  fields.openingDate = asField(keyInfo.openingDate) ?? notFound();

  const scope = firstCapture(pages, SCOPE, (s) => cutValue(s, 300));
  fields.scopeOfWork = scope ? found(scope.value, scope.source, 'medium') : notFound();

  const platform = pickByScore(pages, PLATFORMS);
  fields.submissionPlatform = platform ? found(platform.value, platform.source, platform.confidence) : notFound();

  const langRule = firstCapture(pages, LANGUAGE_RULE, (s) => cutValue(s, 40));
  const langStats = pageLanguage(pages);
  fields.language = langRule
    ? found(langRule.value, langRule.source, 'high')
    : langStats
      ? { status: 'found', value: langStats.value, sources: [], confidence: langStats.confidence }
      : notFound();

  const currency = pickByScore(pages, CURRENCIES);
  fields.currency = currency
    ? found(currency.value, currency.source, currency.confidence)
    : bid.currency
      ? fromBid(bid.currency)
      : notFound();

  const evaluation = collectLines(pages, EVALUATION, 4);
  fields.evaluationMethodology =
    evaluation.length > 0
      ? found(evaluation.map((e) => e.text).join(' / ').slice(0, 400), evaluation.map((e) => e.source), 'medium')
      : notFound();

  fields.submissionStructure = facts.twoEnvelopes
    ? found(facts.twoEnvelopes.value ? 'two_envelope' : 'single', facts.twoEnvelopes.evidence, 'high')
    : notFound();
  fields.bidBond = facts.bidBondPct ? found(`${facts.bidBondPct.value}%`, facts.bidBondPct.evidence, 'high') : notFound();
  const perf = firstCapture(pages, PERFORMANCE_BOND, (s) => s);
  fields.performanceBond = perf ? found(`${perf.value}%`, perf.source, 'high') : notFound();
  fields.offerValidity = facts.offerValidityDays
    ? found(`${facts.offerValidityDays.value} days`, facts.offerValidityDays.evidence, 'high')
    : notFound();

  const contractualConditions: ReportListItem[] = input.contractConditions.slice(0, 20).map((c) => ({
    text: `${c.category.replace(/_/g, ' ')} (${c.clauseRef}): ${c.excerpt}`.slice(0, 300),
    source: { fileName: c.fileName, page: c.page, excerpt: c.excerpt.slice(0, 200) },
  }));

  const risks: TenderIntelligenceReport['risks'] = input.contractConditions
    .filter((c) => c.riskLevel === 'high' || c.riskLevel === 'critical')
    .slice(0, 12)
    .map((c) => ({
      text: `${c.category.replace(/_/g, ' ')} (${c.clauseRef})`,
      level: c.riskLevel as 'high' | 'critical',
      source: { fileName: c.fileName, page: c.page, excerpt: c.excerpt.slice(0, 200) },
    }));
  for (const d of input.documents) {
    if (d.unreadablePages.length > 0) {
      risks.push({
        text: `${d.fileName}: ${d.unreadablePages.length} page(s) could not be read; check them by hand`,
        level: 'high',
        source: null,
      });
    }
  }
  if (jurisdiction.needsConfirmation) {
    risks.push({ text: 'Jurisdiction is not certain from the documents; confirm it before applying any rules', level: 'medium', source: null });
  }

  const byType: TenderIntelligenceReport['requirements']['byType'] = {
    technical: 0,
    commercial: 0,
    legal: 0,
    administrative: 0,
    untyped: 0,
  };
  for (const r of input.requirements) byType[r.type ?? 'untyped'] += 1;

  const missingInformation = REPORT_FIELD_ORDER.filter((k) => fields[k].status === 'not_found');

  return {
    version: REPORT_VERSION,
    generatedAt: (input.now ?? new Date()).toISOString(),
    fields,
    jurisdiction,
    eligibility: collectLines(pages, ELIGIBILITY, 10),
    mandatoryDocuments: collectLines(pages, MANDATORY_DOC, 15),
    contractualConditions,
    technicalHighlights: collectLines(pages, TECH_HIGHLIGHT, 10),
    commercialHighlights: collectLines(pages, COMM_HIGHLIGHT, 10),
    risks,
    requirements: {
      total: input.requirements.length,
      mandatory: input.requirements.filter((r) => r.mandatory).length,
      byType,
      unreviewedMandatory: input.requirements.filter((r) => r.mandatory && r.reviewStatus === 'unreviewed' && !r.stale).length,
      stale: input.requirements.filter((r) => r.stale).length,
    },
    documents: input.documents,
    missingInformation,
  };
}
