/**
 * Typed requirement codes and tracing fields (master prompt Part 4).
 *
 * Every extracted requirement gets a trace code by type, the clause number it came from (when the
 * tender numbers its clauses) and the agent that owns its answer. These are rules, not a model:
 * the person can change any of them on the requirement.
 */

export type RequirementType = 'technical' | 'commercial' | 'legal' | 'administrative';
export type ResponsibleAgent = 'technical' | 'commercial' | 'compliance';

export const REQUIREMENT_TYPES: readonly RequirementType[] = ['technical', 'commercial', 'legal', 'administrative'];
export const RESPONSIBLE_AGENTS: readonly ResponsibleAgent[] = ['technical', 'commercial', 'compliance'];

export const TRACE_PREFIX: Record<RequirementType, string> = {
  technical: 'TR',
  commercial: 'CR',
  legal: 'LG',
  administrative: 'AD',
};

/** Legal and contractual wording: guarantees, liability, law, registrations, penalties. */
const LEGAL_SIGNAL =
  /\b(guarantee|bond|liabilit|indemnit|governing law|jurisdiction|arbitration|dispute|penalt|liquidated damages|terminat|insurance|warrant(y|ies)|intellectual property|confidentialit|registration|licen[cs]e|commercial register|zakat|gosi|saudization|nitaqat|local content|sanction)\w*/i;
const ARABIC_LEGAL_SIGNAL =
  /(?:ضمان|كفالة|غرامة|غرامات|المسؤولية|التعويض|النظام الواجب|التحكيم|النزاع|فسخ|إنهاء العقد|التأمين|الملكية الفكرية|السرية|السجل التجاري|الزكاة|التأمينات الاجتماعية|السعودة|نطاقات|المحتوى المحلي|ترخيص|رخصة)/;

/** Submission mechanics: forms, deadlines, envelopes, copies, language of the offer, portal steps. */
const ADMIN_SIGNAL =
  /\b(submission|submit(ted)? (via|through|on|before)|envelope|copies|hard copy|soft copy|bid form|tender form|letter of (bid|tender)|cover letter|signed and stamped|stamp|etimad|portal|deadline|closing date|opening date|clarification (request|deadline)|language of (the )?(bid|offer|tender)|offer validity|bid validity)\b/i;
const ARABIC_ADMIN_SIGNAL =
  /(?:تقديم العروض|موعد التقديم|آخر موعد|فتح المظاريف|المظروف|الظرف|نسخة|نسخ|خطاب التقديم|نموذج العرض|مختوم|الختم|منصة اعتماد|اعتماد|الاستفسارات|لغة العرض|مدة سريان العرض|صلاحية العرض)/;

/**
 * The type decides the trace prefix and the owning agent. The existing six categories come from
 * `classifyCategory` in the orchestrator; legal and administrative wording is read on top of them.
 */
export function requirementTypeFor(category: string, text: string): RequirementType {
  if (LEGAL_SIGNAL.test(text) || ARABIC_LEGAL_SIGNAL.test(text)) return 'legal';
  if (ADMIN_SIGNAL.test(text) || ARABIC_ADMIN_SIGNAL.test(text)) return 'administrative';
  if (category === 'Commercial') return 'commercial';
  if (category === 'Compliance') return 'legal';
  return 'technical';
}

export function responsibleAgentFor(type: RequirementType): ResponsibleAgent {
  if (type === 'commercial') return 'commercial';
  if (type === 'legal' || type === 'administrative') return 'compliance';
  return 'technical';
}

export function formatTraceCode(type: RequirementType, seq: number): string {
  return `${TRACE_PREFIX[type]}-${String(seq).padStart(3, '0')}`;
}

/** Highest number already used per prefix, so new codes continue and never reuse a deleted one. */
export function nextTraceSequences(existing: Array<string | null | undefined>): Record<RequirementType, number> {
  const seq: Record<RequirementType, number> = { technical: 0, commercial: 0, legal: 0, administrative: 0 };
  const byPrefix = Object.fromEntries(
    (Object.entries(TRACE_PREFIX) as Array<[RequirementType, string]>).map(([t, p]) => [p, t])
  ) as Record<string, RequirementType>;
  for (const code of existing) {
    const m = code ? /^([A-Z]{2})-(\d+)$/.exec(code) : null;
    if (!m) continue;
    const type = byPrefix[m[1]!];
    if (!type) continue;
    const n = Number(m[2]);
    if (n > seq[type]) seq[type] = n;
  }
  return seq;
}

const WESTERN_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};
function toWesternDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => WESTERN_DIGITS[d] ?? d);
}

/**
 * The clause number, read from the requirement line itself first ("3.2.1 The contractor shall"),
 * then from the section heading it sits under ("Section 4.2 Support", "البند (5)"). Returns null
 * when the tender does not number the clause; nothing is made up.
 */
export function extractClauseRef(line: string, section: string | null | undefined): string | null {
  const fromText = (s: string): string | null => {
    const t = toWesternDigits(s.trim());
    const numbered = /^(\d{1,3}(?:\.\d{1,3}){0,4})[.)]?\s+\S/.exec(t);
    if (numbered && numbered[1]!.length <= 15) return numbered[1]!;
    const named = /\b(?:clause|section|article|item|paragraph|para\.?)\s*(?:no\.?\s*)?\(?(\d{1,3}(?:\.\d{1,3}){0,4})\)?/i.exec(t);
    if (named) return named[1]!;
    const arabic = /(?:البند|المادة|الفقرة|القسم|البند رقم|المادة رقم)\s*\(?\s*(\d{1,3}(?:\.\d{1,3}){0,4})\s*\)?/.exec(t);
    if (arabic) return arabic[1]!;
    return null;
  };
  return fromText(line) ?? (section ? fromText(section) : null);
}
