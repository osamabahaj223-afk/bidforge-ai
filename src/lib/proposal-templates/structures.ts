/**
 * The two offer formats BidForge writes, each in English and Arabic:
 *
 * - `government`: the tender forms of the Government Expenditure & Projects Efficiency Authority
 *   (EXPRO), document EPM-KD0-PR-000005 rev 003, "Preparation and Issuance of Tender Documents
 *   Procedure": Forms A to Y and the tender letter. Form letters and titles follow both language
 *   editions (the Arabic edition uses its own letters, for example Form S is النموذج ق).
 * - `aramco`: the sections of a bid in Saudi Aramco's e-bidding guide for suppliers (version 1.6).
 * - `private`: a private company's request for proposals. No law sets the forms, so the list is
 *   the usual content of a company RFP response; the buyer's own instructions decide.
 * - `oil_gas`: an oil and gas buyer other than Saudi Aramco (ADNOC, QatarEnergy, operators in Oman
 *   and others): registration and prequalification, compliance with the company's engineering
 *   standards, HSE and local value (ICV) on top of the usual technical and commercial content.
 *   Sources: docs/research/private-and-oil-gas-bids.md.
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
import type { BuyerChoice } from '@/lib/bid-sector/sectors';

export const STRUCTURE_KEYS = ['government', 'aramco', 'private', 'oil_gas'] as const;
export type StructureKey = (typeof STRUCTURE_KEYS)[number];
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
  ['local_content_plan', 'if_applicable', 'IKTVA Plan (In-Kingdom Total Value Add)', 'خطة اكتفاء (إجمالي القيمة المضافة داخل المملكة)', ['iktva', 'in-kingdom total value', 'اكتفاء']],
  ['vendor_prequalification', 'if_applicable', 'Supplier Registration and Prequalification', 'تسجيل المورد والتأهيل المسبق', ['vendor id', 'safety prequalification', 'bid slate', 'prequalification']],
  ['engineering_standards_compliance', 'if_applicable', 'Compliance with Saudi Aramco Engineering Standards', 'الالتزام بالمعايير الهندسية لأرامكو السعودية', ['saes', 'samss', 'saep', 'engineering standard']],
  ['cybersecurity_data_protection', 'if_applicable', 'Cybersecurity Compliance (CCC)', 'الالتزام بالأمن السيبراني (CCC)', ['cybersecurity compliance', 'sacs-210', 'sacs-002', 'ccc']],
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

/** A private company's RFP: the usual response content, with the buyer's terms answered in the exceptions sections. */
const PRIVATE_TECHNICAL: Raw[] = [
  ...GENERATED,
  ['technical_cover_letter', 'required', 'Covering Letter', 'خطاب التقديم'],
  ['executive_summary', 'required', 'Executive Summary', 'الملخص التنفيذي'],
  ['company_profile', 'required', 'Company Profile', 'نبذة عن الشركة'],
  ['understanding_requirements', 'required', 'Understanding of the Requirements', 'فهم المتطلبات'],
  ['delivery_methodology', 'required', 'Proposed Solution and Methodology', 'الحل المقترح والمنهجية'],
  ['project_schedule', 'required', 'Project Schedule', 'الجدول الزمني للمشروع'],
  ['team_cvs', 'required', 'Key Personnel and CVs', 'الفريق الرئيسي والسير الذاتية'],
  ['past_experience', 'required', 'Relevant Experience and References', 'الخبرات السابقة والمراجع'],
  ['deviations_register', 'required', 'Exceptions to the Technical Requirements', 'الاستثناءات على المتطلبات الفنية'],
  ['administrative_documents', 'if_applicable', 'Company Documents', 'مستندات الشركة', ['commercial registration', 'vendor registration', 'company documents', 'السجل التجاري']],
  ['technical_compliance', 'if_applicable', 'Technical Compliance Matrix', 'مصفوفة الالتزام الفني', ['compliance matrix', 'compliance statement', 'مصفوفة الالتزام']],
  ['requirement_responses', 'if_applicable', 'Responses to RFP Requirements', 'الردود على متطلبات طلب العروض'],
  ['project_management', 'if_applicable', 'Project Management and Governance', 'إدارة المشروع والحوكمة', ['project management', 'governance', 'إدارة المشروع']],
  ['quality_assurance', 'if_applicable', 'Quality Plan', 'خطة الجودة', ['quality plan', 'quality assurance', 'iso 9001']],
  ['hse_plan', 'if_applicable', 'Health, Safety and Environment', 'الصحة والسلامة والبيئة', ['hse', 'health and safety', 'iso 45001']],
  ['subcontractors', 'if_applicable', 'Subcontractors and Partners', 'المتعاقدون من الباطن والشركاء', ['subcontract', 'teaming partner']],
  ['cybersecurity_data_protection', 'if_applicable', 'Information Security and Data Protection', 'أمن المعلومات وحماية البيانات', ['information security', 'data protection', 'cybersecurity', 'iso 27001']],
  ['joint_venture', 'if_applicable', 'Joint Venture or Consortium', 'التضامن أو الائتلاف', ['joint venture', 'consortium', 'تضامن', 'ائتلاف']],
  ['appendices', 'if_applicable', 'Technical Appendices', 'الملاحق الفنية'],
];

const PRIVATE_COMMERCIAL: Raw[] = [
  COMMERCIAL_COVER,
  ['offer_letter', 'required', 'Commercial Offer Letter', 'خطاب العرض التجاري'],
  ['priced_boq', 'required', 'Price Schedule', 'جدول الأسعار'],
  ['commercial_payment_milestones', 'required', 'Payment Terms and Milestones', 'شروط الدفع ومراحله'],
  ['commercial_assumptions', 'required', 'Commercial Assumptions and Exclusions', 'الافتراضات والاستثناءات التجارية'],
  ['commercial_deviations', 'required', 'Exceptions to Commercial Terms', 'الاستثناءات على الشروط التجارية'],
  ['bid_bond', 'if_applicable', 'Bid Bond', 'ضمان العطاء', ['bid bond', 'bid security', 'bank guarantee', 'ضمان']],
  ['change_rates', 'if_applicable', 'Rates for Changes and Additional Work', 'أسعار التغييرات والأعمال الإضافية', ['hourly rate', 'day rate', 'change order', 'additional work']],
  ['alternative_offer', 'if_applicable', 'Alternative Offer', 'العرض البديل', ['alternative offer', 'alternative bid', 'عرض بديل']],
  ['pricing_appendices', 'if_applicable', 'Pricing Appendices', 'الملاحق المالية'],
];

/** An oil and gas buyer other than Saudi Aramco: its bid pack, standards and local value rules decide. */
const OIL_GAS_TECHNICAL: Raw[] = [
  ...GENERATED,
  ['technical_cover_letter', 'required', 'Technical Covering Letter', 'خطاب تقديم العرض الفني'],
  ['vendor_prequalification', 'required', 'Supplier Registration and Prequalification', 'تسجيل المورد والتأهيل المسبق'],
  ['company_profile', 'required', 'Company Information', 'معلومات الشركة'],
  ['delivery_methodology', 'required', 'Technical Proposal and Execution Methodology', 'العرض الفني ومنهجية التنفيذ'],
  ['engineering_standards_compliance', 'required', 'Compliance with Company Engineering Standards', 'الالتزام بالمعايير الهندسية للشركة'],
  ['project_schedule', 'required', 'Execution Schedule', 'الجدول الزمني للتنفيذ'],
  ['project_management', 'required', 'Project Organization and Execution Plan', 'الهيكل التنظيمي للمشروع وخطة التنفيذ'],
  ['resource_manpower_plan', 'required', 'Manpower Plan', 'خطة القوى العاملة'],
  ['team_cvs', 'required', 'Resumes of Key Personnel', 'السير الذاتية للموظفين الرئيسيين'],
  ['hse_plan', 'required', 'HSE Plan and Safety Performance', 'خطة الصحة والسلامة والبيئة وأداء السلامة'],
  ['quality_assurance', 'required', 'Quality Plan', 'خطة الجودة'],
  ['past_experience', 'required', 'Relevant Experience', 'الخبرات السابقة'],
  ['deviations_register', 'required', 'Technical Exceptions and Deviations', 'الاستثناءات والانحرافات الفنية'],
  ['local_content_plan', 'if_applicable', 'In-Country Value (ICV) Plan', 'خطة القيمة المحلية المضافة', ['icv', 'in-country value', 'local content', 'tawteen', 'jsrs', 'القيمة المحلية']],
  ['cybersecurity_data_protection', 'if_applicable', 'Cybersecurity Compliance', 'الالتزام بالأمن السيبراني', ['cybersecurity', 'cyber security', 'information security']],
  ['subcontractors', 'if_applicable', 'Subcontractors and Supply Chain', 'المتعاقدون من الباطن وسلسلة التوريد', ['subcontract', 'vendor list']],
  ['environmental_compliance', 'if_applicable', 'Environmental Management', 'الإدارة البيئية', ['environmental management', 'iso 14001', 'environmental permit']],
  ['executive_summary', 'if_applicable', 'Executive Summary', 'الملخص التنفيذي', ['executive summary', 'ملخص تنفيذي']],
  ['technical_compliance', 'if_applicable', 'Technical Compliance Matrix', 'مصفوفة الالتزام الفني', ['compliance matrix', 'compliance statement', 'مصفوفة الالتزام']],
  ['requirement_responses', 'if_applicable', 'Responses to Tender Requirements', 'الردود على متطلبات المناقصة'],
  ['joint_venture', 'if_applicable', 'Joint Venture or Consortium', 'التضامن أو الائتلاف', ['joint venture', 'consortium', 'تضامن', 'ائتلاف']],
  ['appendices', 'if_applicable', 'Technical Appendices', 'الملاحق الفنية'],
];

const OIL_GAS_COMMERCIAL: Raw[] = [
  COMMERCIAL_COVER,
  ['offer_letter', 'required', 'Form of Tender and Commercial Offer Letter', 'نموذج العطاء وخطاب العرض التجاري'],
  ['priced_boq', 'required', 'Price Schedule', 'جدول الأسعار'],
  ['commercial_payment_milestones', 'required', 'Payment Schedule', 'جدول المدفوعات'],
  ['commercial_deviations', 'required', 'Commercial Exceptions and Deviations', 'الاستثناءات والانحرافات التجارية'],
  ['commercial_assumptions', 'required', 'Commercial Assumptions and Exclusions', 'الافتراضات والاستثناءات التجارية'],
  ['bid_bond', 'if_applicable', 'Tender Bond', 'ضمان المناقصة', ['tender bond', 'bid bond', 'bid security', 'provisional guarantee', 'ضمان']],
  ['local_content_pricing', 'if_applicable', 'In-Country Value Documents', 'مستندات القيمة المحلية المضافة', ['icv', 'in-country value', 'local content', 'tawteen']],
  ['change_rates', 'if_applicable', 'Unit Rates for Changes', 'أسعار الوحدات في حالة وجود تغيير', ['hourly rate', 'change order', 'day work', 'call-off']],
  ['alternative_offer', 'if_applicable', 'Price Alternative', 'السعر البديل', ['alternative bid', 'alternative price', 'alternative offer']],
  ['pricing_appendices', 'if_applicable', 'Pricing Appendices', 'الملاحق المالية'],
];

const RAW: Record<StructureKey, Record<DocumentKind, Raw[]>> = {
  government: { technical: GOVERNMENT_TECHNICAL, commercial: GOVERNMENT_COMMERCIAL },
  aramco: { technical: ARAMCO_TECHNICAL, commercial: ARAMCO_COMMERCIAL },
  private: { technical: PRIVATE_TECHNICAL, commercial: PRIVATE_COMMERCIAL },
  oil_gas: { technical: OIL_GAS_TECHNICAL, commercial: OIL_GAS_COMMERCIAL },
};

export function isStructureKey(v: unknown): v is StructureKey {
  return typeof v === 'string' && (STRUCTURE_KEYS as readonly string[]).includes(v);
}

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

/** The format for a buyer type: Saudi Aramco keeps its e-bidding format, other oil and gas buyers share one. */
export function structureForBuyer(choice: BuyerChoice): StructureKey {
  if (choice.sector === 'private') return 'private';
  if (choice.sector === 'oil_gas') return choice.oilGasBuyer === 'saudi_aramco' ? 'aramco' : 'oil_gas';
  return 'government';
}

/**
 * The format a bid is written in. Sections that only one format has decide first, since a person may
 * have applied a format by hand; then the buyer type; then, for bids without one, the customer name.
 */
export function structureOfBid(customerName: string | null | undefined, sectionKeys: readonly string[], buyer?: BuyerChoice | null): StructureKey {
  if (sectionKeys.includes('bidding_instructions') || sectionKeys.includes('line_item_details')) return 'aramco';
  if (sectionKeys.includes('saudization_plan') || sectionKeys.includes('method_of_measurement')) return 'government';
  if (buyer) return structureForBuyer(buyer);
  if (sectionKeys.includes('vendor_prequalification') || sectionKeys.includes('engineering_standards_compliance')) {
    return structureForCustomer(customerName) === 'aramco' ? 'aramco' : 'oil_gas';
  }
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
