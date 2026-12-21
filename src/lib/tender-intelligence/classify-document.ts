/**
 * Rule-based tender document classification (master prompt Part 4, item 3).
 *
 * Looks at the file name and the first pages of text and says which kind of tender document it
 * most likely is. The result is a suggestion with a confidence and the words that led to it; the
 * person confirms or changes it. Nothing is discarded because of a class.
 */

export type DocumentClass =
  | 'rfp'
  | 'boq'
  | 'technical_specification'
  | 'contract'
  | 'addendum'
  | 'clarification'
  | 'drawing'
  | 'forms'
  | 'company_document'
  | 'other';

export const DOCUMENT_CLASSES: readonly DocumentClass[] = [
  'rfp',
  'boq',
  'technical_specification',
  'contract',
  'addendum',
  'clarification',
  'drawing',
  'forms',
  'company_document',
  'other',
];

export interface DocumentClassification {
  docClass: DocumentClass;
  confidence: 'high' | 'medium' | 'low';
  /** The words or file traits that decided it, for the person to check. */
  signals: string[];
}

interface Rule {
  cls: DocumentClass;
  name?: RegExp;
  text: RegExp[];
}

const RULES: Rule[] = [
  {
    cls: 'addendum',
    name: /addend|amend|corrigend|ملحق|تعديل/i,
    text: [/\baddendum\b/i, /\bcorrigendum\b/i, /\bamendment no\.?/i, /ملحق رقم/, /تعديل رقم/, /\bsupersedes?\b/i],
  },
  {
    cls: 'clarification',
    name: /clarif|q\s*&\s*a|queries|استفسار|إيضاح/i,
    text: [/\bclarification(s)?\b/i, /\bquestions? and answers?\b/i, /\bbidder'?s? quer(y|ies)\b/i, /الاستفسارات/, /الرد على الاستفسار/],
  },
  {
    cls: 'boq',
    name: /(?<![a-z])boq(?![a-z])|bill.?of.?quant|price.?schedule|pricing|كميات|جدول.?الأسعار/i,
    text: [/bill of quantities/i, /\bboq\b/i, /\bunit rate\b/i, /\bqty\b|\bquantity\b/i, /جدول الكميات/, /سعر الوحدة/, /الكمية/],
  },
  {
    cls: 'contract',
    name: /contract|agreement|conditions|(?<![a-z])(gcc|scc|fidic)(?![a-z])|عقد|اتفاقية|الشروط العامة/i,
    text: [/general conditions of contract/i, /special conditions/i, /\bthe employer\b/i, /\bliquidated damages\b/i, /governing law/i, /الشروط العامة/, /العقد/, /الطرف الأول/],
  },
  {
    cls: 'drawing',
    name: /\.(dxf|dwg)$|drawing|layout|elevation|مخطط/i,
    text: [/\bscale\s*1\s*:\s*\d+/i, /\bdrawing no\.?/i, /\btitle block\b/i, /\brev(ision)?\.?\s*[A-Z0-9]\b/, /مقياس الرسم/],
  },
  {
    cls: 'technical_specification',
    name: /spec|(?<![a-z])(sow|tor)(?![a-z])|scope|technical|terms.?of.?reference|المواصفات|نطاق العمل/i,
    text: [/technical specification/i, /scope of work/i, /terms of reference/i, /functional requirements?/i, /المواصفات الفنية/, /نطاق العمل/],
  },
  {
    cls: 'forms',
    name: /form|template|annex|appendix|schedule|نموذج|نماذج/i,
    text: [/\bform of (bid|tender|guarantee)\b/i, /\bbid form\b/i, /\bletter of (bid|tender)\b/i, /\[insert\b/i, /نموذج/, /يملأ من قبل/],
  },
  {
    cls: 'company_document',
    name: /(?<![a-z])(cr|vat|gosi|iso)(?![a-z])|certificate|licen[cs]e|zakat|company.?profile|شهادة|سجل.?تجاري|ترخيص/i,
    text: [/commercial registration/i, /certificate of/i, /this is to certify/i, /السجل التجاري/, /شهادة/],
  },
  {
    cls: 'rfp',
    name: /(?<![a-z])(rfp|rfq|rft|itb)(?![a-z])|tender|bid|invitation|booklet|كراسة|منافسة|مناقصة/i,
    text: [/request for (proposal|quotation|tender)/i, /invitation to (bid|tender)/i, /instructions to (bidders|tenderers)/i, /كراسة الشروط/, /المنافسة/, /تعليمات للمتنافسين/],
  },
];

/**
 * Scores each class by name and text matches. A name match counts 2, each distinct text match
 * counts 1. Ties keep the rule order above (an addendum that also mentions a BOQ is an addendum).
 */
export function classifyTenderDocument(fileName: string, text: string): DocumentClassification {
  const sample = text.slice(0, 20_000);
  let best: { cls: DocumentClass; score: number; signals: string[] } = { cls: 'other', score: 0, signals: [] };

  for (const rule of RULES) {
    const signals: string[] = [];
    let score = 0;
    if (rule.name && rule.name.test(fileName)) {
      score += 2;
      signals.push(`file name: ${fileName}`);
    }
    for (const re of rule.text) {
      const m = re.exec(sample);
      if (m) {
        score += 1;
        signals.push(m[0].slice(0, 60));
      }
    }
    if (score > best.score) best = { cls: rule.cls, score, signals };
  }

  if (best.score === 0) return { docClass: 'other', confidence: 'low', signals: [] };
  const confidence = best.score >= 4 ? 'high' : best.score >= 2 ? 'medium' : 'low';
  return { docClass: best.cls, confidence, signals: best.signals.slice(0, 6) };
}
