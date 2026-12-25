/**
 * The two offer formats BidForge writes, each in English and Arabic:
 *
 * - `government`: the tender forms of the Government Expenditure & Projects Efficiency Authority
 *   (EXPRO), document EPM-KD0-PR-000005 rev 003, "Preparation and Issuance of Tender Documents
 *   Procedure": Forms A to Y and the tender letter. Form letters and titles follow both language
 *   editions (the Arabic edition uses its own letters, for example Form S is النموذج ق).
 * - `aramco`: the sections of a bid in Saudi Aramco's e-bidding guide for suppliers (version 1.6).
 *
 * Forms that carry prices, bank or security amounts sit in the commercial document, so the technical
 * envelope never shows them. Sections that are not in the source document are "if_applicable" extras,
 * except the two that Saudi procurement law asks for (administrative documents and tender security).
 *
 * The tender's own booklet always decides. Cover page, document control and contents are produced by
 * the document engine, so they are `generated` and never become editable sections.
 */
import type { CountryCode } from '@/lib/gulf-tender/countries';
import { gulfSectionByKey } from '@/lib/gulf-tender/proposal-sections';

export type StructureKey = 'government' | 'aramco';
export type DocumentKind = 'technical' | 'commercial';

export interface StructureEntry {
  key: string;
  titleEn: string;
  titleAr: string;
  /** required: in every offer of this kind; if_applicable: only when the tender calls for it. */
  level: 'required' | 'if_applicable' | 'generated';
  /** True when the key is a section of the Gulf catalogue. */
  catalogue: boolean;
  /** Words in a tender that call for an "if it applies" section. */
  keywords: readonly string[];
}

type Raw = [key: string, level: StructureEntry['level'], titleEn: string, titleAr: string, keywords?: string[]];

const GENERATED: Raw[] = [
  ['cover', 'generated', 'Cover Page', 'الغلاف'],
  ['document_control', 'generated', 'Document Control', 'ضبط المستند'],
  ['table_of_contents', 'generated', 'Table of Contents', 'جدول المحتويات'],
];
const COMMERCIAL_COVER: Raw = ['commercial_cover', 'generated', 'Commercial Cover Page', 'الغلاف المالي'];

/** Narrative sections some tenders ask for on top of the forms. */
const TECHNICAL_EXTRAS: Raw[] = [
  ['executive_summary', 'if_applicable', 'Executive Summary', 'الملخص التنفيذي', ['executive summary', 'ملخص تنفيذي']],
  ['understanding_requirements', 'if_applicable', 'Understanding of the Project', 'فهم المشروع', ['understanding of the']],
  ['delivery_methodology', 'if_applicable', 'Technical Approach and Methodology', 'المنهجية الفنية', ['methodology', 'منهجية']],
  ['technical_compliance', 'if_applicable', 'Technical Compliance Matrix', 'مصفوفة الالتزام الفني', ['compliance matrix', 'compliance statement', 'مصفوفة الالتزام']],
  ['requirement_responses', 'if_applicable', 'Responses to Tender Requirements', 'الردود على متطلبات المنافسة'],
  ['past_experience', 'if_applicable', 'Relevant Experience', 'الخبرات السابقة', ['previous experience', 'similar projects', 'خبرات سابقة', 'مشاريع مماثلة']],
  ['joint_venture', 'if_applicable', 'Joint Venture or Consortium', 'التضامن أو الائتلاف', ['joint venture', 'consortium', 'تضامن', 'ائتلاف']],
  ['appendices', 'if_applicable', 'Technical Appendices', 'الملاحق الفنية'],
];

const GOVERNMENT_TECHNICAL: Raw[] = [
  ...GENERATED,
  ['technical_cover_letter', 'required', 'Letter of Submission', 'خطاب تقديم العرض الفني'],
  ['administrative_documents', 'required', 'Administrative Documents', 'المستندات النظامية'],
  ['company_profile', 'required', 'Form S: Tendering Company Information', 'النموذج ق: معلومات الشركة مقدمة العطاء'],
  ['design_execution_plan', 'if_applicable', 'Form D: Design Execution Plan', 'النموذج د: خطة تنفيذ التصميم', ['detailed design', 'design services', 'design and build', 'خدمات التصميم', 'التصميم التفصيلي']],
  ['subcontractors', 'required', 'Forms F and F-1: Subcontractors and Supply Chain', 'النموذج و والنموذج و-1: المتعاقدون من الباطن وسلسلة التوريد'],
  ['project_schedule', 'required', 'Form G: Contract Schedule', 'النموذج ز: الجدول الزمني للعقد'],
  ['resource_manpower_plan', 'required', 'Form H: Staffing Plan', 'النموذج ح: خطة التوظيف'],
  ['saudization_plan', 'required', 'Form J: Saudization Plan', 'النموذج ي: خطة السعودة'],
  ['project_management', 'required', 'Form K: Project Organization and Work Plan', 'النموذج ك: الهيكل التنظيمي للمشروع وخطة العمل'],
  ['hse_plan', 'required', 'Forms L and L-1: Safety Program and Questionnaire', 'النموذج ل والنموذج ل-1: برنامج السلامة واستبيان السلامة والصحة'],
  ['team_cvs', 'required', 'Form M: Resumes of Key Personnel', 'النموذج م: السير الذاتية للموظفين الرئيسيين'],
  ['quality_assurance', 'required', 'Form N: Quality Program', 'النموذج ن: برنامج الجودة'],
  ['technical_architecture', 'required', 'Form O: Technical Data', 'النموذج س: البيانات الفنية'],
  ['miscellaneous_requirements', 'if_applicable', 'Form Q: Miscellaneous Requirements', 'النموذج ف: متطلبات متفرقة', ['computer usage plan', 'management agreement']],
  ['workers_welfare', 'if_applicable', 'Form R: Workers Welfare', 'النموذج ص: رعاية العمال', ['worker welfare', 'workers welfare', 'accommodation camp', 'رعاية العمال']],
  ['environmental_compliance', 'if_applicable', 'Form U: Environmental Compliance', 'النموذج ش: الامتثال البيئي', ['environmental permit', 'environmental management', 'iso 14001', 'الامتثال البيئي']],
  ['importation_materials_plan', 'if_applicable', 'Form W: Importation and Materials Management Plan', 'النموذج ث: خطة الاستيراد وإدارة المواد', ['importation', 'customs clearance', 'imported material', 'الاستيراد', 'التخليص الجمركي']],
  ['alternative_materials', 'if_applicable', 'Form X: Alternative Materials and Equipment', 'النموذج خ: المواد والمعدات البديلة', ['or approved equal', 'alternative material', 'مواد بديلة']],
  ['deviations_register', 'required', 'Form Y: Exceptions and Deviations (Technical)', 'النموذج ذ: حالات الاستثناء والانحراف (الفنية)'],
  ...TECHNICAL_EXTRAS,
];

const GOVERNMENT_COMMERCIAL: Raw[] = [
  COMMERCIAL_COVER,
  ['offer_letter', 'required', 'Tender Letter', 'خطاب العطاء'],
  ['priced_boq', 'required', 'Form A: Schedule of Prices', 'النموذج أ: جدول الأسعار'],
  ['method_of_measurement', 'required', 'Form B: Method of Measurement', 'النموذج ب: طريقة القياس'],
  ['change_rates', 'required', 'Form C: Unit Rates for Changes', 'النموذج ج: أسعار الوحدات في حالة وجود تغيير'],
  ['equipment_list', 'if_applicable', 'Form E: Construction Plant and Equipment List', 'النموذج هـ: قائمة آلات ومعدات البناء', ['construction plant', 'heavy equipment', 'equipment list', 'معدات البناء']],
  ['company_financials', 'required', 'Form T: Tendering Company Financials', 'النموذج ر: البيانات المالية للشركة مقدمة العطاء'],
  ['bid_bond', 'required', 'Tender Security', 'الضمان الابتدائي'],
  ['commercial_payment_milestones', 'required', 'Form V: Estimated Payment Schedule', 'النموذج ت: جدول المدفوعات المقدرة'],
  ['commercial_deviations', 'required', 'Form Y: Exceptions and Deviations (Commercial)', 'النموذج ذ: حالات الاستثناء والانحراف (التجارية)'],
  ['commercial_assumptions', 'if_applicable', 'Commercial Assumptions and Exclusions', 'الافتراضات والاستثناءات التجارية', ['commercial assumptions', 'الافتراضات التجارية']],
  ['alternative_offer', 'if_applicable', 'Alternative Offer', 'العرض البديل', ['alternative offer', 'alternative bid', 'عرض بديل']],
  ['pricing_appendices', 'if_applicable', 'Pricing Appendices', 'الملاحق المالية'],
];

const ARAMCO_TECHNICAL: Raw[] = [
  ...GENERATED,
  ['technical_cover_letter', 'required', 'Introduction', 'مقدمة'],
  ['bidding_instructions', 'required', 'Bidding Instructions and Conditions', 'تعليمات وشروط تقديم العطاءات'],
  ['general_requirements', 'required', 'General Requirements', 'اشتراطات عامة'],
  ['technical_documents', 'required', 'Technical Envelope: Technical Documents', 'الملف الفني: الوثائق الفنية'],
  ['part_number_revision', 'if_applicable', 'Technical Envelope: Part Number Revision', 'الملف الفني: مراجعة أرقام القطع', ['part number', 'part no', 'mpn', 'رقم القطعة']],
  ['company_profile', 'if_applicable', 'Company Information', 'معلومات الشركة', ['company profile', 'company information']],
  ['technical_architecture', 'if_applicable', 'Technical Data', 'البيانات الفنية', ['technical data', 'data sheet', 'architecture']],
  ['project_schedule', 'if_applicable', 'Contract Schedule', 'الجدول الزمني للعقد', ['project schedule', 'milestone']],
  ['project_management', 'if_applicable', 'Project Organization and Work Plan', 'الهيكل التنظيمي للمشروع وخطة العمل', ['organization chart', 'work plan', 'execution plan']],
  ['resource_manpower_plan', 'if_applicable', 'Staffing Plan', 'خطة التوظيف', ['manpower', 'staffing']],
  ['team_cvs', 'if_applicable', 'Resumes of Key Personnel', 'السير الذاتية للموظفين الرئيسيين', ['resume', 'cv of', ' cvs', 'cv required']],
  ['quality_assurance', 'if_applicable', 'Quality Program', 'برنامج الجودة', ['quality assurance', 'quality plan', 'iso 9001']],
  ['hse_plan', 'if_applicable', 'Safety Program and Questionnaire', 'برنامج السلامة واستبيان السلامة والصحة', ['hse', 'safety program', 'iso 45001']],
  ['saudization_plan', 'if_applicable', 'Saudization Plan', 'خطة السعودة', ['saudization', 'nitaqat', 'iktva']],
  ['subcontractors', 'if_applicable', 'Subcontractors and Supply Chain', 'المتعاقدون من الباطن وسلسلة التوريد', ['subcontract']],
  ['deviations_register', 'if_applicable', 'Exceptions and Deviations (Technical)', 'حالات الاستثناء والانحراف (الفنية)', ['exception', 'deviation']],
  ...TECHNICAL_EXTRAS,
];

const ARAMCO_COMMERCIAL: Raw[] = [
  COMMERCIAL_COVER,
  ['offer_letter', 'required', 'Introduction and Quotation Letter', 'مقدمة وخطاب عرض الأسعار'],
  ['incoterms_details', 'required', 'Incoterms Details', 'تفاصيل المصطلحات التجارية الدولية'],
  ['priced_boq', 'required', 'Commercial Envelope: Price per Line Item', 'الملف التجاري: السعر لكل بند'],
  ['line_item_details', 'required', 'Commercial Envelope: Lead Time and Manufacturer Details', 'الملف التجاري: مدة الإنجاز وبيانات الصانع'],
  ['alternative_offer', 'if_applicable', 'Price Alternative', 'السعر البديل', ['alternative bid', 'alternative price', 'alternative offer']],
  ['change_rates', 'if_applicable', 'Unit Rates for Changes', 'أسعار الوحدات في حالة وجود تغيير', ['hourly rate', 'change order', 'day work']],
  ['commercial_payment_milestones', 'if_applicable', 'Payment Schedule', 'جدول المدفوعات', ['payment schedule', 'milestone payment']],
  ['bid_bond', 'if_applicable', 'Bid Security', 'ضمان العطاء', ['bid bond', 'bid security', 'bank guarantee']],
  ['commercial_deviations', 'if_applicable', 'Exceptions and Deviations (Commercial)', 'حالات الاستثناء والانحراف (التجارية)', ['exception', 'deviation']],
  ['commercial_assumptions', 'if_applicable', 'Commercial Assumptions and Exclusions', 'الافتراضات والاستثناءات التجارية', ['commercial assumptions']],
  ['pricing_appendices', 'if_applicable', 'Pricing Appendices', 'الملاحق المالية'],
];

const RAW: Record<StructureKey, Record<DocumentKind, Raw[]>> = {
  government: { technical: GOVERNMENT_TECHNICAL, commercial: GOVERNMENT_COMMERCIAL },
  aramco: { technical: ARAMCO_TECHNICAL, commercial: ARAMCO_COMMERCIAL },
};

export function proposalStructure(structure: StructureKey, kind: DocumentKind): StructureEntry[] {
  return RAW[structure][kind].map(([key, level, titleEn, titleAr, keywords]) => ({
    key,
    titleEn,
    titleAr,
    level,
    catalogue: Boolean(gulfSectionByKey(key)),
    keywords: keywords ?? [],
  }));
}

/** Aramco's sections when the customer is Saudi Aramco, the government forms for everyone else. */
export function structureForCustomer(customerName: string | null | undefined): StructureKey {
  return /\baramco\b|أرامكو|ارامكو/i.test(customerName ?? '') ? 'aramco' : 'government';
}

/** The format a bid is written in: Aramco's when its own sections are there, else by the customer. */
export function structureOfBid(customerName: string | null | undefined, sectionKeys: readonly string[]): StructureKey {
  if (sectionKeys.includes('bidding_instructions') || sectionKeys.includes('line_item_details')) return 'aramco';
  if (sectionKeys.includes('saudization_plan') || sectionKeys.includes('method_of_measurement')) return 'government';
  return structureForCustomer(customerName);
}

export interface StructureSectionRow {
  key: string;
  title: string;
  titleAr: string;
  num: string;
  order: number;
  dir: 'ltr' | 'rtl';
  opt: 0 | 1;
}

/** The sections a new Saudi bid starts with when no template is chosen. */
export function structureSectionRows(structure: StructureKey, kind: DocumentKind, language: string): StructureSectionRow[] {
  return proposalStructure(structure, kind)
    .filter((e) => e.level === 'required')
    .map((e, i) => ({
      key: e.key,
      title: language === 'ar' ? e.titleAr : e.titleEn,
      titleAr: e.titleAr,
      num: `${i + 1}.`,
      order: i + 1,
      dir: language === 'ar' ? 'rtl' : 'ltr',
      opt: 0,
    }));
}

export function usesSaudiFormats(country: CountryCode): boolean {
  return country === 'SA';
}
