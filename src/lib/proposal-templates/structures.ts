/**
 * Proposal structures from the master prompt (Parts 8 and 9): Saudi and international, technical and
 * commercial, each in English and Arabic. A structure is an ordered list of sections. Where the Gulf
 * section catalogue already has the section, the entry points at its key (no duplicate section); the
 * rest are defined here with their English and Arabic headings.
 *
 * The cover page, document control and table of contents are produced by the document engine, so
 * they are listed as `generated` and never become editable sections.
 *
 * A structure is offered, never forced: "if_applicable" sections are added only when a person picks
 * them, and the tender's own structure always wins (Part 9: configurable to the actual RFP).
 */
import { gulfSectionByKey } from '@/lib/gulf-tender/proposal-sections';

export type StructureKey = 'saudi' | 'international';
export type DocumentKind = 'technical' | 'commercial';

export interface StructureEntry {
  key: string;
  titleEn: string;
  titleAr: string;
  /** required: in every proposal of this kind; if_applicable: only when the tender calls for it. */
  level: 'required' | 'if_applicable' | 'generated';
  /** True when the key is a section of the Gulf catalogue. */
  catalogue: boolean;
}

type Raw = [key: string, level: StructureEntry['level'], titleEn?: string, titleAr?: string];

const GENERATED: Record<string, [string, string]> = {
  cover: ['Cover Page', 'الغلاف'],
  document_control: ['Document Control', 'ضبط المستند'],
  table_of_contents: ['Table of Contents', 'جدول المحتويات'],
  commercial_cover: ['Commercial Cover Page', 'الغلاف المالي'],
};

/** Sections that the Gulf catalogue does not have, with their headings. */
const NEW_SECTIONS: Record<string, [string, string]> = {
  project_schedule: ['Project Schedule', 'الجدول الزمني'],
  resource_manpower_plan: ['Resource and Manpower Plan', 'خطة الموارد والقوى العاملة'],
  risk_management: ['Risk Management', 'إدارة المخاطر'],
  sla_kpis: ['SLA and KPIs', 'اتفاقية مستوى الخدمة ومؤشرات الأداء'],
  business_continuity: ['Business Continuity', 'استمرارية الأعمال'],
  testing_acceptance: ['Testing and Acceptance', 'الاختبار والقبول'],
  contract_compliance: ['Contract Compliance', 'الالتزام بشروط العقد'],
  deviations_register: ['Deviations Register', 'سجل الانحرافات'],
  requirement_responses: ['Responses to Tender Requirements', 'الردود على متطلبات المنافسة'],
  scope_of_work: ['Scope of Work', 'نطاق العمل'],
  commercial_summary: ['Commercial Summary', 'ملخص الأسعار'],
  commercial_exclusions: ['Commercial Exclusions', 'الاستثناءات التجارية'],
  cost_breakdown: ['Cost Breakdown', 'تفصيل التكاليف'],
  payment_terms: ['Payment Terms', 'شروط الدفع'],
  offer_validity: ['Offer Validity', 'صلاحية العرض'],
  warranty_support: ['Warranty and Support', 'الضمان والصيانة والدعم'],
  vat_taxes: ['VAT and Applicable Taxes', 'الضرائب وضريبة القيمة المضافة'],
  pricing_appendices: ['Pricing Appendices', 'الملاحق المالية'],
  currency_exchange: ['Currency and Exchange Conditions', 'العملة وشروط سعر الصرف'],
  price_adjustment: ['Price Adjustment', 'تعديل الأسعار'],
  provisional_sums: ['Provisional Sums', 'المبالغ الاحتياطية'],
  optional_pricing: ['Optional Pricing', 'الأسعار الاختيارية'],
  commercial_deviations: ['Commercial Deviations', 'الانحرافات التجارية'],
  securities: ['Bid and Performance Securities', 'ضمانات العطاء وحسن التنفيذ'],
};

const TECHNICAL_SAUDI: Raw[] = [
  ['cover', 'generated'],
  ['document_control', 'generated'],
  ['table_of_contents', 'generated'],
  ['technical_cover_letter', 'required', 'Letter of Submission', 'خطاب تقديم العرض'],
  ['executive_summary', 'required', 'Executive Summary', 'الملخص التنفيذي'],
  ['understanding_requirements', 'required', 'Understanding of the Project', 'فهم المشروع'],
  ['scope_of_work', 'required'],
  // Not in the Part 8 list: the six-step responses (Part 10) go here when a person adds them.
  ['requirement_responses', 'if_applicable'],
  ['delivery_methodology', 'required', 'Technical Approach and Methodology', 'المنهجية الفنية'],
  ['technical_architecture', 'if_applicable', 'Solution Architecture', 'تصميم الحل'],
  ['work_plan_schedule', 'required', 'Implementation Plan', 'خطة التنفيذ'],
  ['project_schedule', 'required'],
  ['project_management', 'required', 'Organization and Governance', 'الهيكل التنظيمي'],
  ['resource_manpower_plan', 'required'],
  ['deliverables', 'required', 'Deliverables and Acceptance Criteria', 'المخرجات ومعايير القبول'],
  ['quality_assurance', 'required', 'Quality Assurance', 'ضمان الجودة'],
  ['risk_management', 'required'],
  ['hse_plan', 'if_applicable', 'HSE', 'الصحة والسلامة والبيئة'],
  ['cybersecurity_data_protection', 'if_applicable', 'Cybersecurity and Data Protection', 'الأمن السيبراني وحماية البيانات'],
  ['sla_kpis', 'if_applicable', 'SLA and KPIs', 'اتفاقية مستوى الخدمة'],
  ['business_continuity', 'if_applicable'],
  ['training_knowledge_transfer', 'if_applicable', 'Training and Knowledge Transfer', 'التدريب ونقل المعرفة'],
  ['past_experience', 'required', 'Relevant Experience', 'الخبرات السابقة'],
  ['company_profile', 'required', 'Company Profile', 'ملف الشركة'],
  ['technical_compliance', 'required', 'Technical Compliance Matrix', 'مصفوفة الالتزام الفني'],
  ['technical_assumptions_risks', 'required', 'Assumptions and Exclusions', 'الافتراضات والاستثناءات'],
  ['appendices', 'required', 'Technical Appendices', 'الملاحق الفنية'],
];

const TECHNICAL_INTERNATIONAL: Raw[] = [
  ['cover', 'generated'],
  ['document_control', 'generated'],
  ['table_of_contents', 'generated'],
  ['technical_cover_letter', 'required', 'Letter of Tender', 'خطاب العطاء'],
  ['executive_summary', 'required', 'Executive Summary', 'الملخص التنفيذي'],
  ['understanding_requirements', 'required', 'Understanding of Requirements', 'فهم المتطلبات'],
  ['technical_compliance', 'required', 'Technical Compliance', 'الالتزام الفني'],
  // Not in the Part 8 list: the six-step responses (Part 10) go here when a person adds them.
  ['requirement_responses', 'if_applicable'],
  ['delivery_methodology', 'required', 'Technical Solution', 'الحل الفني'],
  ['technical_architecture', 'if_applicable', 'Design and Architecture', 'التصميم والبنية'],
  ['work_plan_schedule', 'required', 'Delivery Methodology', 'منهجية التسليم'],
  ['project_management', 'required', 'Project Management', 'إدارة المشروع'],
  ['project_schedule', 'required', 'Implementation Schedule', 'الجدول الزمني للتنفيذ'],
  ['resource_manpower_plan', 'required', 'Resource Plan', 'خطة الموارد'],
  ['quality_assurance', 'required', 'Quality Management', 'إدارة الجودة'],
  ['risk_management', 'required'],
  ['hse_plan', 'if_applicable', 'HSE and ESG', 'الصحة والسلامة والبيئة والحوكمة البيئية والاجتماعية'],
  ['cybersecurity_data_protection', 'if_applicable', 'Cybersecurity', 'الأمن السيبراني'],
  ['sla_kpis', 'if_applicable', 'SLA and Performance', 'مستوى الخدمة والأداء'],
  ['testing_acceptance', 'if_applicable'],
  ['past_experience', 'required', 'Experience and References', 'الخبرات والمراجع'],
  ['company_profile', 'required', 'Company Qualifications', 'مؤهلات الشركة'],
  ['contract_compliance', 'if_applicable'],
  ['deviations_register', 'required'],
  ['appendices', 'required', 'Technical Appendices', 'الملاحق الفنية'],
];

const COMMERCIAL_SAUDI: Raw[] = [
  ['commercial_cover', 'generated'],
  ['offer_letter', 'required', 'Commercial Submission Letter', 'خطاب تقديم العرض المالي'],
  ['commercial_summary', 'required'],
  ['commercial_pricing_schedule', 'required', 'Detailed Pricing Schedule', 'جدول الأسعار التفصيلي'],
  ['priced_boq', 'required', 'BOQ', 'جدول الكميات والأسعار'],
  ['cost_breakdown', 'required'],
  ['payment_terms', 'required'],
  ['commercial_payment_milestones', 'required', 'Milestone Payment Schedule', 'جدول الدفعات'],
  ['commercial_assumptions', 'required', 'Commercial Assumptions', 'الافتراضات التجارية'],
  ['commercial_exclusions', 'required'],
  ['offer_validity', 'required'],
  ['warranty_support', 'if_applicable'],
  ['vat_taxes', 'required'],
  ['pricing_appendices', 'if_applicable'],
];

const COMMERCIAL_INTERNATIONAL: Raw[] = [
  ['commercial_cover', 'generated'],
  ['offer_letter', 'required', 'Financial Offer Letter', 'خطاب العرض المالي'],
  ['commercial_pricing_schedule', 'required', 'Price Summary', 'ملخص الأسعار'],
  ['priced_boq', 'required', 'BOQ and Price Schedule', 'جدول الكميات والأسعار'],
  ['cost_breakdown', 'required'],
  ['currency_exchange', 'required'],
  ['vat_taxes', 'required', 'Taxes and Duties', 'الضرائب والرسوم'],
  ['commercial_payment_milestones', 'required', 'Payment Schedule', 'جدول الدفعات'],
  ['price_adjustment', 'if_applicable'],
  ['provisional_sums', 'if_applicable'],
  ['optional_pricing', 'if_applicable'],
  ['warranty_support', 'if_applicable', 'Warranty', 'الضمان'],
  ['commercial_deviations', 'required'],
  ['offer_validity', 'required', 'Bid Validity', 'صلاحية العطاء'],
  ['securities', 'if_applicable'],
  ['pricing_appendices', 'if_applicable'],
];

const RAW: Record<StructureKey, Record<DocumentKind, Raw[]>> = {
  saudi: { technical: TECHNICAL_SAUDI, commercial: COMMERCIAL_SAUDI },
  international: { technical: TECHNICAL_INTERNATIONAL, commercial: COMMERCIAL_INTERNATIONAL },
};

export function proposalStructure(structure: StructureKey, kind: DocumentKind): StructureEntry[] {
  return RAW[structure][kind].map(([key, level, en, ar]) => {
    const generated = GENERATED[key];
    const fresh = NEW_SECTIONS[key];
    const gulf = gulfSectionByKey(key);
    const titleEn = en ?? generated?.[0] ?? fresh?.[0] ?? gulf?.titleEn ?? key;
    const titleAr = ar ?? generated?.[1] ?? fresh?.[1] ?? gulf?.titleAr ?? key;
    return { key, titleEn, titleAr, level, catalogue: Boolean(gulf) };
  });
}

/** Every structure entry's key is either generated, a catalogue section or defined here. */
export function unknownStructureKeys(): string[] {
  const out: string[] = [];
  for (const s of Object.values(RAW)) {
    for (const list of Object.values(s)) {
      for (const [key] of list) if (!GENERATED[key] && !NEW_SECTIONS[key] && !gulfSectionByKey(key)) out.push(key);
    }
  }
  return out;
}

export function structureForJurisdictions(jurisdictions: string[]): StructureKey | null {
  if (jurisdictions.includes('saudi') && !jurisdictions.includes('international')) return 'saudi';
  if (jurisdictions.includes('international') && !jurisdictions.includes('saudi')) return 'international';
  return null;
}
