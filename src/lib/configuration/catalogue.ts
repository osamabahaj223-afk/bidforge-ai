/**
 * Project configuration catalogues (owner's additional master instructions, sections 2 to 4).
 *
 * Each dimension is its own list. A code from one list is never accepted in another, so a pricing
 * model can never be saved as a legal contract type. Every list is a starting set, not a closed one:
 * the configuration also takes custom entries. Arabic labels are machine-made and listed for a
 * native reviewer (docs/arabic-review.md).
 */

export interface CatalogueOption {
  code: string;
  en: string;
  ar: string;
  /** Grouping shown on screen (contract-type categories A to D and F). */
  group?: string;
}

const o = (code: string, en: string, ar: string, group?: string): CatalogueOption => ({ code, en, ar, group });

export const CONTRACT_TYPE_GROUPS: Record<string, { en: string; ar: string }> = {
  services: { en: 'Services and manpower', ar: 'الخدمات والقوى العاملة' },
  technology: { en: 'Technology and software', ar: 'التقنية والبرمجيات' },
  supply: { en: 'Supply and procurement', ar: 'التوريد والمشتريات' },
  construction: { en: 'Construction, engineering and EPC', ar: 'الإنشاءات والهندسة والتوريد والإنشاء' },
  other: { en: 'Other and custom arrangements', ar: 'ترتيبات أخرى ومخصصة' },
};

/** Legal contract types: categories A to D and F. Pricing structures (category E) are separate. */
export const CONTRACT_TYPES: readonly CatalogueOption[] = [
  o('staff_augmentation', 'Staff augmentation', 'توفير الكوادر المساندة', 'services'),
  o('manpower_supply', 'Manpower supply', 'توريد القوى العاملة', 'services'),
  o('labour_supply', 'Labour supply', 'توريد العمالة', 'services'),
  o('recruitment_services', 'Recruitment services', 'خدمات التوظيف', 'services'),
  o('payroll_outsourcing', 'Payroll outsourcing', 'إسناد إدارة الرواتب', 'services'),
  o('professional_services', 'Professional services', 'الخدمات المهنية', 'services'),
  o('consulting_services', 'Consulting services', 'الخدمات الاستشارية', 'services'),
  o('managed_services', 'Managed services', 'الخدمات المُدارة', 'services'),
  o('it_outsourcing', 'IT outsourcing', 'إسناد خدمات تقنية المعلومات', 'services'),
  o('bpo', 'Business process outsourcing (BPO)', 'إسناد العمليات التشغيلية', 'services'),
  o('o_and_m', 'Operations and maintenance (O&M)', 'التشغيل والصيانة', 'services'),
  o('facilities_management', 'Facilities management', 'إدارة المرافق', 'services'),
  o('amc', 'Annual maintenance contract (AMC)', 'عقد الصيانة السنوية', 'services'),
  o('support_maintenance', 'Support and maintenance agreement', 'اتفاقية الدعم والصيانة', 'services'),
  o('sla', 'Service level agreement (SLA)', 'اتفاقية مستوى الخدمة', 'services'),
  o('framework_agreement', 'Framework agreement', 'اتفاقية إطارية', 'services'),
  o('msa', 'Master service agreement (MSA)', 'اتفاقية الخدمات الرئيسية', 'services'),
  o('call_off', 'Call-off contract', 'عقد طلبات الاستدعاء', 'services'),
  o('rate_contract', 'Rate contract', 'عقد أسعار', 'services'),

  o('software_development', 'Software development agreement', 'اتفاقية تطوير البرمجيات', 'technology'),
  o('software_licensing', 'Software licensing agreement', 'اتفاقية ترخيص البرمجيات', 'technology'),
  o('saas_subscription', 'SaaS subscription agreement', 'اتفاقية اشتراك البرمجيات كخدمة', 'technology'),
  o('cloud_services', 'Cloud services agreement', 'اتفاقية الخدمات السحابية', 'technology'),
  o('it_infrastructure', 'IT infrastructure services', 'خدمات البنية التحتية التقنية', 'technology'),
  o('cybersecurity_services', 'Cybersecurity services agreement', 'اتفاقية خدمات الأمن السيبراني', 'technology'),
  o('system_integration', 'System integration agreement', 'اتفاقية تكامل الأنظمة', 'technology'),
  o('implementation', 'Implementation agreement', 'اتفاقية التنفيذ', 'technology'),
  o('application_support', 'Application support agreement', 'اتفاقية دعم التطبيقات', 'technology'),
  o('hardware_supply_installation', 'Hardware supply and installation', 'توريد الأجهزة وتركيبها', 'technology'),
  o('technology_managed_services', 'Technology managed services', 'الخدمات التقنية المُدارة', 'technology'),

  o('supply_agreement', 'Supply agreement', 'اتفاقية توريد', 'supply'),
  o('purchase_order', 'Purchase order', 'أمر شراء', 'supply'),
  o('supply_and_installation', 'Supply and installation contract', 'عقد توريد وتركيب', 'supply'),
  o('equipment_rental', 'Equipment rental agreement', 'اتفاقية تأجير معدات', 'supply'),
  o('leasing', 'Leasing agreement', 'اتفاقية إيجار تمويلي', 'supply'),
  o('distribution', 'Distribution agreement', 'اتفاقية توزيع', 'supply'),
  o('agency', 'Agency agreement', 'اتفاقية وكالة', 'supply'),
  o('logistics_transport', 'Logistics and transportation agreement', 'اتفاقية الخدمات اللوجستية والنقل', 'supply'),
  o('long_term_supply', 'Long-term supply agreement', 'اتفاقية توريد طويلة الأجل', 'supply'),

  o('epc', 'Engineering, procurement and construction (EPC)', 'الهندسة والتوريد والإنشاء', 'construction'),
  o('epcm', 'EPC management (EPCM)', 'إدارة الهندسة والتوريد والإنشاء', 'construction'),
  o('design_and_build', 'Design and build', 'التصميم والتنفيذ', 'construction'),
  o('construction_contract', 'Construction contract', 'عقد إنشاءات', 'construction'),
  o('civil_works', 'Civil works contract', 'عقد أعمال مدنية', 'construction'),
  o('turnkey', 'Turnkey contract', 'عقد تسليم مفتاح', 'construction'),
  o('dbo', 'Design-build-operate (DBO)', 'التصميم والبناء والتشغيل', 'construction'),
  o('bot', 'Build-operate-transfer (BOT)', 'البناء والتشغيل ونقل الملكية', 'construction'),
  o('ppp', 'Public-private partnership (PPP)', 'الشراكة بين القطاعين العام والخاص', 'construction'),
  o('subcontract', 'Subcontract agreement', 'عقد من الباطن', 'construction'),
  o('engineering_consultancy', 'Engineering consultancy', 'الاستشارات الهندسية', 'construction'),
  o('pmc', 'Project management consultancy', 'استشارات إدارة المشاريع', 'construction'),
  o('fidic_based', 'FIDIC-based contract (where the tender adopts it)', 'عقد قائم على نماذج فيديك (إذا اعتمدتها المنافسة)', 'construction'),

  o('joint_venture', 'Joint venture agreement', 'اتفاقية مشروع مشترك', 'other'),
  o('consortium', 'Consortium agreement', 'اتفاقية تحالف (ائتلاف)', 'other'),
  o('partnership', 'Partnership agreement', 'اتفاقية شراكة', 'other'),
  o('mou', 'Memorandum of understanding (MoU)', 'مذكرة تفاهم', 'other'),
  o('nda', 'NDA or confidentiality agreement', 'اتفاقية عدم إفصاح أو سرية', 'other'),
  o('subcontracting_arrangement', 'Subcontracting arrangement', 'ترتيب تعاقد من الباطن', 'other'),
  o('strategic_alliance', 'Strategic alliance', 'تحالف استراتيجي', 'other'),
];

/** Commercial pricing structures (category E), kept apart from the legal contract type. */
export const PRICING_MODELS: readonly CatalogueOption[] = [
  o('fixed_price', 'Fixed price or lump sum', 'سعر ثابت أو مبلغ مقطوع'),
  o('time_and_materials', 'Time and materials (T&M)', 'الوقت والمواد'),
  o('cost_plus', 'Cost plus', 'التكلفة مضافاً إليها هامش'),
  o('unit_rate', 'Unit rate or schedule of rates', 'سعر الوحدة أو جدول الأسعار'),
  o('milestone_based', 'Milestone-based payment', 'الدفع حسب المراحل'),
  o('output_based', 'Output-based contract', 'عقد قائم على المخرجات'),
  o('performance_based', 'Performance-based contract', 'عقد قائم على الأداء'),
  o('retainer', 'Retainer', 'أتعاب شهرية ثابتة'),
  o('recurring_subscription', 'Recurring subscription', 'اشتراك دوري'),
  o('hybrid_pricing', 'Hybrid pricing model', 'نموذج تسعير مختلط'),
  o('reimbursable_expenses', 'Reimbursable expenses', 'مصاريف مستردة'),
  o('provisional_sums', 'Provisional sums', 'مبالغ احتياطية'),
];

export const PROCUREMENT_METHODS: readonly CatalogueOption[] = [
  o('open_tender', 'Open tender', 'منافسة عامة'),
  o('limited_tender', 'Limited tender', 'منافسة محدودة'),
  o('invited_bid', 'Invited bid', 'دعوة مباشرة للتقديم'),
  o('rfq', 'Request for quotation (RFQ)', 'طلب عروض أسعار'),
  o('rfp', 'Request for proposal (RFP)', 'طلب عروض'),
  o('rfi', 'Request for information (RFI)', 'طلب معلومات'),
  o('itt', 'Invitation to tender (ITT)', 'دعوة لتقديم العطاءات'),
  o('two_envelope', 'Two-envelope submission', 'تقديم بمظروفين'),
  o('single_envelope', 'Single-envelope submission', 'تقديم بمظروف واحد'),
  o('two_stage', 'Two-stage tender', 'منافسة على مرحلتين'),
  o('negotiated', 'Negotiated procurement', 'شراء بالتفاوض'),
  o('framework_procurement', 'Framework procurement', 'شراء عبر اتفاقية إطارية'),
  o('direct_award', 'Direct award', 'ترسية مباشرة'),
  o('reverse_auction', 'Reverse auction', 'مزايدة عكسية'),
];

export const DELIVERY_MODELS: readonly CatalogueOption[] = [
  o('in_house', 'In-house delivery', 'تنفيذ ذاتي'),
  o('outsourced', 'Outsourced delivery', 'تنفيذ بالإسناد'),
  o('subcontracted', 'Subcontracted delivery', 'تنفيذ عبر مقاولي الباطن'),
  o('jv_consortium', 'JV or consortium delivery', 'تنفيذ عبر مشروع مشترك أو تحالف'),
  o('hybrid_delivery', 'Hybrid delivery', 'تنفيذ مختلط'),
];

export const PAYMENT_STRUCTURES: readonly CatalogueOption[] = [
  o('advance_payment', 'Advance payment', 'دفعة مقدمة'),
  o('monthly_in_arrears', 'Monthly in arrears', 'دفعات شهرية بعد التنفيذ'),
  o('milestone_payments', 'Milestone payments', 'دفعات حسب المراحل'),
  o('on_delivery', 'On delivery or acceptance', 'عند التسليم أو القبول'),
  o('retention', 'Retention held back', 'مبالغ محتجزة'),
  o('subscription_billing', 'Recurring billing', 'فوترة دورية'),
];

export const JURISDICTIONS: readonly CatalogueOption[] = [
  o('saudi', 'Saudi Arabia', 'المملكة العربية السعودية'),
  o('international', 'International', 'دولي'),
  o('multiple', 'Multiple jurisdictions', 'أكثر من إطار نظامي'),
  o('comparison', 'Saudi and international comparison', 'مقارنة بين الإطار السعودي والدولي'),
];

export const INDUSTRIES: readonly CatalogueOption[] = [
  o('it', 'IT and technology', 'تقنية المعلومات'),
  o('cybersecurity', 'Cybersecurity', 'الأمن السيبراني'),
  o('manpower', 'Manpower and staff augmentation', 'توفير القوى العاملة والكوادر'),
  o('engineering_epc', 'Engineering and EPC', 'الهندسة والتوريد والإنشاء'),
  o('construction', 'Construction', 'الإنشاءات'),
  o('consulting', 'Consulting', 'الاستشارات'),
  o('professional_services', 'Professional services', 'الخدمات المهنية'),
  o('healthcare', 'Healthcare', 'الرعاية الصحية'),
  o('education', 'Education', 'التعليم'),
  o('banking_finance', 'Banking and finance', 'البنوك والتمويل'),
  o('telecommunications', 'Telecommunications', 'الاتصالات'),
  o('oil_gas', 'Oil and gas', 'النفط والغاز'),
  o('energy_utilities', 'Energy and utilities', 'الطاقة والمرافق'),
  o('manufacturing', 'Manufacturing', 'التصنيع'),
  o('logistics', 'Logistics', 'الخدمات اللوجستية'),
  o('facilities_management', 'Facilities management', 'إدارة المرافق'),
  o('general', 'General or multi-industry', 'عام أو متعدد القطاعات'),
];

export const CLIENT_CATEGORIES: readonly CatalogueOption[] = [
  o('government', 'Government', 'جهة حكومية'),
  o('semi_government', 'Semi-government', 'جهة شبه حكومية'),
  o('private', 'Private sector', 'القطاع الخاص'),
  o('corporate', 'Corporate', 'شركة'),
  o('international_org', 'International organisation', 'منظمة دولية'),
  o('mdb', 'Multilateral development bank', 'بنك تنمية متعدد الأطراف'),
  o('ppp', 'Public-private partnership', 'شراكة بين القطاعين العام والخاص'),
];

export const PROPOSAL_REQUIREMENTS: readonly CatalogueOption[] = [
  o('technical_only', 'Technical only', 'عرض فني فقط'),
  o('commercial_only', 'Commercial only', 'عرض مالي فقط'),
  o('technical_and_commercial', 'Technical and commercial', 'عرض فني ومالي'),
  o('prequalification', 'Prequalification', 'تأهيل مسبق'),
  o('expression_of_interest', 'Expression of interest', 'إبداء رغبة'),
  o('full_tender', 'Full tender submission', 'تقديم كامل للمنافسة'),
];

export const DETAIL_LEVELS: readonly CatalogueOption[] = [
  o('concise', 'Concise', 'موجز'),
  o('standard', 'Standard', 'قياسي'),
  o('comprehensive', 'Comprehensive', 'شامل'),
  o('highly_detailed', 'Highly detailed', 'مفصل جداً'),
];

export const BID_STRATEGIES: readonly CatalogueOption[] = [
  o('compliance_focused', 'Compliance-focused', 'التركيز على الالتزام'),
  o('competitive', 'Competitive', 'تنافسي'),
  o('value_engineered', 'Value-engineered', 'هندسة القيمة'),
  o('technical_differentiation', 'Technical differentiation', 'التميز الفني'),
  o('cost_optimised', 'Cost-optimised', 'تحسين التكلفة'),
  o('strategic_partnership', 'Strategic partnership', 'شراكة استراتيجية'),
];

/** Output and discussion languages. The interface language is a user setting, not part of a bid. */
export const DOCUMENT_LANGUAGES: readonly CatalogueOption[] = [
  o('en', 'English', 'الإنجليزية'),
  o('ar', 'Arabic', 'العربية'),
  o('bilingual', 'English and Arabic', 'العربية والإنجليزية'),
];

/** Roles a party can hold in one bid. Roles belong to the bid, not to the company. */
export const PARTY_ROLES: readonly CatalogueOption[] = [
  o('bidding_company', 'Bidding company', 'الشركة المتقدمة'),
  o('contracting_entity', 'Contracting entity', 'الجهة المتعاقدة'),
  o('end_client', 'End client', 'العميل النهائي'),
  o('project_owner', 'Project owner', 'مالك المشروع'),
  o('beneficiary', 'Beneficiary', 'الجهة المستفيدة'),
  o('main_contractor', 'Main contractor', 'المقاول الرئيسي'),
  o('subcontractor', 'Subcontractor', 'مقاول من الباطن'),
  o('jv_member', 'JV member', 'عضو في المشروع المشترك'),
  o('consortium_member', 'Consortium member', 'عضو في التحالف'),
  o('technology_partner', 'Technology partner', 'شريك تقني'),
  o('delivery_partner', 'Delivery partner', 'شريك تنفيذ'),
  o('supplier', 'Supplier', 'مورد'),
  o('related_company', 'Related company', 'شركة ذات علاقة'),
  o('authorised_signatory', 'Authorised signatory', 'المفوض بالتوقيع'),
];

/** How a party relates to the bidding company. */
export const RELATIONSHIPS: readonly CatalogueOption[] = [
  o('self', 'This is the bidding company', 'هذه هي الشركة المتقدمة'),
  o('independent', 'Independent, no relationship', 'مستقلة، لا علاقة'),
  o('parent', 'Parent company', 'الشركة الأم'),
  o('subsidiary', 'Subsidiary', 'شركة تابعة'),
  o('group_company', 'Group company', 'شركة ضمن المجموعة'),
  o('related_party', 'Related party', 'طرف ذو علاقة'),
  o('sister_company', 'Sister company', 'شركة شقيقة'),
  o('affiliate', 'Affiliate', 'شركة منتسبة'),
  o('jv_partner', 'Joint venture partner', 'شريك في مشروع مشترك'),
  o('consortium_partner', 'Consortium partner', 'شريك في تحالف'),
  o('strategic_partner', 'Strategic partner', 'شريك استراتيجي'),
  o('main_contractor_of_bidder', 'Main contractor (we are its subcontractor)', 'مقاول رئيسي (نحن مقاول الباطن لديه)'),
  o('subcontractor_of_bidder', 'Our subcontractor', 'مقاول الباطن لدينا'),
  o('employer', 'Employer (we provide the service)', 'صاحب العمل (نحن مقدم الخدمة)'),
  o('client', 'Client (we supply it)', 'العميل (نحن المورد)'),
  o('local_partner', 'Local partner', 'شريك محلي'),
  o('international_partner', 'International partner', 'شريك دولي'),
  o('manufacturer', 'Manufacturer (we are its authorised distributor)', 'المصنّع (نحن الموزع المعتمد)'),
  o('distributor', 'Our authorised distributor', 'الموزع المعتمد لدينا'),
  o('reseller', 'Reseller', 'موزع بالتجزئة'),
  o('end_customer', 'End customer', 'المستخدم النهائي'),
];

/** Relationships that make a party related to the bidder and so may need disclosure. */
export const RELATED_PARTY_RELATIONSHIPS = new Set([
  'parent',
  'subsidiary',
  'group_company',
  'related_party',
  'sister_company',
  'affiliate',
]);

export const CONFIG_DIMENSIONS = {
  jurisdictions: JURISDICTIONS,
  industries: INDUSTRIES,
  clientCategories: CLIENT_CATEGORIES,
  contractTypes: CONTRACT_TYPES,
  pricingModels: PRICING_MODELS,
  procurementMethods: PROCUREMENT_METHODS,
  deliveryModels: DELIVERY_MODELS,
  paymentStructures: PAYMENT_STRUCTURES,
  proposalRequirements: PROPOSAL_REQUIREMENTS,
  detailLevel: DETAIL_LEVELS,
  strategies: BID_STRATEGIES,
} as const;

export type ConfigDimension = keyof typeof CONFIG_DIMENSIONS;

export function codesOf(list: readonly CatalogueOption[]): Set<string> {
  return new Set(list.map((x) => x.code));
}

export function labelOf(list: readonly CatalogueOption[], code: string, lang: 'en' | 'ar'): string {
  const hit = list.find((x) => x.code === code);
  return hit ? hit[lang] : code;
}
