/**
 * The sub-headings that each standard offer section usually carries, in English and Arabic, in the
 * order they appear in submitted Saudi and Gulf technical and financial offers.
 *
 * Arabic wording follows the terms used in Saudi government tender booklets (كراسة الشروط
 * والمواصفات) and on Etimad, and is kept consistent with `docs/arabic-procurement-glossary.md`.
 * It was written for this app, not machine translated, but it has not yet been checked by a native
 * reviewer with procurement experience: see the glossary for the open points.
 *
 * The tender's own instructions to bidders always decide the final structure. A sub-heading that
 * does not apply to a tender is left out when the section is written.
 *
 * Shared by the server and the browser, so it must stay free of imports.
 */

export interface OutlineHeading {
  en: string;
  ar: string;
}

const h = (en: string, ar: string): OutlineHeading => ({ en, ar });

export const SECTION_OUTLINE: Readonly<Record<string, readonly OutlineHeading[]>> = {
  // ------------------------------------------------------------------ technical offer
  technical_cover_letter: [
    h('Tender name and number', 'اسم المنافسة ورقمها'),
    h('Contents of the technical offer', 'محتويات العرض الفني'),
    h('Bidder contact person and authorised signatory', 'مسؤول التواصل لدى المتنافس والمفوض بالتوقيع'),
  ],
  executive_summary: [
    h('Background and objectives of the project', 'خلفية المشروع وأهدافه'),
    h('Summary of the scope of work', 'ملخص نطاق العمل'),
    h('Summary of the proposed solution', 'ملخص الحل المقترح'),
    h('Why our offer meets the requirements', 'أسباب ملاءمة عرضنا للمتطلبات'),
  ],
  company_profile: [
    h('About the company', 'نبذة عن الشركة'),
    h('Legal status, ownership and management', 'الكيان النظامي والملكية والإدارة'),
    h('Organisation chart', 'الهيكل التنظيمي'),
    h('Main activities and years in business', 'الأنشطة الرئيسية وسنوات الخبرة'),
    h('Offices, branches and number of employees', 'المكاتب والفروع وعدد الموظفين'),
    h('Quality and professional certificates', 'شهادات الجودة والشهادات المهنية'),
  ],
  administrative_documents: [
    h('Commercial registration', 'السجل التجاري'),
    h('Zakat and tax certificate', 'شهادة الزكاة والضريبة'),
    h('Social insurance (GOSI) certificate', 'شهادة التأمينات الاجتماعية'),
    h('Chamber of Commerce membership certificate', 'شهادة الاشتراك في الغرفة التجارية'),
    h('Saudization certificate', 'شهادة السعودة'),
    h('VAT registration certificate', 'شهادة التسجيل في ضريبة القيمة المضافة'),
    h('Classification and professional memberships (where required)', 'شهادة التصنيف والعضويات المهنية (عند الطلب)'),
    h('Proof of purchase of the tender booklet', 'إيصال سداد قيمة كراسة الشروط والمواصفات'),
  ],
  past_experience: [
    h('Summary of similar projects', 'ملخص المشاريع المماثلة'),
    h('Details of each project: client, scope, value and period', 'بيانات كل مشروع: الجهة ونطاق العمل والقيمة والمدة'),
    h('Completion certificates and client references', 'شهادات الإنجاز وخطابات التزكية من العملاء'),
  ],
  understanding_requirements: [
    h('Our understanding of the objectives', 'فهمنا لأهداف المشروع'),
    h('Our understanding of the scope of work', 'فهمنا لنطاق العمل'),
    h('Comments and clarifications on the scope', 'الملاحظات والاستفسارات على نطاق العمل'),
  ],
  technical_architecture: [
    h('Overview of the proposed solution', 'نظرة عامة على الحل المقترح'),
    h('Solution architecture and components', 'البنية الفنية للحل ومكوناته'),
    h('Products, software and licences offered', 'المنتجات والبرمجيات والتراخيص المقدمة'),
    h('Integration with existing systems', 'التكامل مع الأنظمة القائمة'),
    h('Hosting and infrastructure', 'الاستضافة والبنية التحتية'),
  ],
  delivery_methodology: [
    h('Implementation approach and phases', 'أسلوب التنفيذ ومراحله'),
    h('Activities and outputs of each phase', 'أنشطة كل مرحلة ومخرجاتها'),
    h('Testing and acceptance', 'الاختبار والقبول'),
    h('Go-live, handover and closure', 'التشغيل والتسليم وإقفال المشروع'),
  ],
  work_plan_schedule: [
    h('Work plan', 'خطة العمل'),
    h('Project schedule and milestones', 'الجدول الزمني للتنفيذ والمراحل الرئيسية'),
    h('Dependencies on the government entity', 'الاعتماديات على الجهة الحكومية'),
  ],
  project_management: [
    h('Project governance and steering committee', 'حوكمة المشروع واللجنة الإشرافية'),
    h('Communication and progress reports', 'آلية التواصل وتقارير الإنجاز'),
    h('Change management', 'إدارة التغيير'),
    h('Risk and issue management', 'إدارة المخاطر والمشكلات'),
  ],
  team_cvs: [
    h('Project organisation chart', 'الهيكل التنظيمي لفريق المشروع'),
    h('Roles and responsibilities', 'الأدوار والمسؤوليات'),
    h('Key personnel and time on the project', 'الكوادر الرئيسية ونسبة تفرغها للمشروع'),
    h('Saudi staff in the team', 'الكوادر السعودية في فريق العمل'),
    h('Curricula vitae', 'السير الذاتية'),
  ],
  deliverables: [
    h('List of deliverables', 'قائمة المخرجات'),
    h('Format and delivery date of each deliverable', 'صيغة كل مُخرَج وموعد تسليمه'),
    h('Acceptance of deliverables', 'آلية قبول المخرجات'),
  ],
  quality_assurance: [
    h('Quality plan', 'خطة الجودة'),
    h('Reviews, inspections and testing', 'المراجعات والفحص والاختبار'),
    h('Quality certificates held', 'شهادات الجودة الحاصل عليها المتنافس'),
  ],
  hse_plan: [
    h('Health and safety policy', 'سياسة الصحة والسلامة'),
    h('Site safety measures', 'إجراءات السلامة في الموقع'),
    h('Environmental protection', 'حماية البيئة'),
    h('Incident reporting', 'الإبلاغ عن الحوادث'),
  ],
  cybersecurity_data_protection: [
    h('Cybersecurity controls the tender requires', 'ضوابط الأمن السيبراني المطلوبة في كراسة الشروط'),
    h('Protection of personal data', 'حماية البيانات الشخصية'),
    h('Data hosting location', 'موقع استضافة البيانات'),
    h('Access management and confidentiality', 'إدارة الصلاحيات والمحافظة على السرية'),
  ],
  training_knowledge_transfer: [
    h('Training plan and programmes', 'خطة التدريب وبرامجه'),
    h('Trainees and training hours', 'المتدربون وعدد الساعات التدريبية'),
    h('Knowledge transfer to the government entity', 'نقل المعرفة إلى الجهة الحكومية'),
  ],
  support_warranty: [
    h('Warranty period and coverage', 'مدة الضمان ونطاقه'),
    h('Technical support and service levels (SLA)', 'الدعم الفني واتفاقية مستوى الخدمة'),
    h('Preventive and corrective maintenance', 'الصيانة الوقائية والتصحيحية'),
    h('Spare parts and upgrades', 'قطع الغيار والتحديثات'),
  ],
  equipment_resources: [
    h('Equipment and tools', 'المعدات والأدوات'),
    h('Facilities and premises', 'المرافق والمقرات'),
    h('Owned and hired equipment', 'المعدات المملوكة والمستأجرة'),
  ],
  subcontractors: [
    h('Proposed subcontractors and their scope', 'مقاولو الباطن المقترحون ونطاق أعمالهم'),
    h('Registrations and experience of subcontractors', 'سجلات مقاولي الباطن وخبراتهم'),
  ],
  local_content_plan: [
    h('Targeted local content percentage', 'نسبة المحتوى المحلي المستهدفة'),
    h('Local content baseline', 'خط الأساس للمحتوى المحلي'),
    h('National products and local suppliers', 'المنتجات الوطنية والموردون المحليون'),
    h('Local content development plan', 'خطة تنمية المحتوى المحلي'),
  ],
  // Oil and gas buyers (docs/research/private-and-oil-gas-bids.md). The Arabic of these two is
  // machine-made and waits for the same native review as the rest.
  vendor_prequalification: [
    h('Supplier registration status and vendor number', 'حالة تسجيل المورد ورقم المورد'),
    h('Safety prequalification status', 'حالة التأهيل المسبق للسلامة'),
    h('Technical and quality approvals held', 'الاعتمادات الفنية واعتمادات الجودة الحاصل عليها'),
    h('Certificates the buyer asks for, with expiry dates', 'الشهادات التي يطلبها المشتري وتواريخ انتهائها'),
  ],
  engineering_standards_compliance: [
    h('Standards and specifications cited in the bid pack', 'المعايير والمواصفات المذكورة في حزمة المناقصة'),
    h('How each one is met', 'كيفية الالتزام بكل منها'),
    h('Exceptions and proposed alternatives', 'الاستثناءات والبدائل المقترحة'),
  ],
  joint_venture: [
    h('Members of the consortium and the lead member', 'أعضاء التحالف والعضو القائد'),
    h('Share of work of each member', 'نصيب كل عضو من الأعمال'),
    h('Joint and several liability undertaking', 'التعهد بالمسؤولية التضامنية'),
  ],
  technical_compliance: [
    h('Compliance with the technical specifications', 'المطابقة للمواصفات الفنية'),
    h('Technical compliance table', 'جدول المطابقة الفنية'),
    h('Datasheets, catalogues and country of origin', 'النشرات الفنية والكتالوجات وبلد المنشأ'),
  ],
  technical_assumptions_risks: [
    h('Assumptions', 'الافتراضات'),
    h('Risks and how we will handle them', 'المخاطر وإجراءات معالجتها'),
    h('Deviations from the specifications, clause by clause', 'الانحرافات عن المواصفات بنداً بنداً'),
  ],
  appendices: [
    h('Company documents', 'مستندات المنشأة'),
    h('Completion certificates', 'شهادات الإنجاز'),
    h('Curricula vitae', 'السير الذاتية'),
    h('Datasheets and catalogues', 'النشرات الفنية والكتالوجات'),
    h('Forms the tender booklet asks for', 'النماذج المطلوبة في كراسة الشروط'),
  ],
  arabic_summary: [
    h('Summary of the technical offer', 'ملخص العرض الفني'),
    h('Summary of the scope of work', 'ملخص نطاق العمل'),
  ],

  // ------------------------------------------------------------------ financial offer
  offer_letter: [
    h('Total offer price in figures and words', 'إجمالي قيمة العرض رقماً وكتابةً'),
    h('Offer validity period', 'مدة سريان العرض'),
    h('Discounts, if any', 'التخفيضات إن وجدت'),
    h('Signature and stamp of the authorised signatory', 'توقيع المفوض بالتوقيع وختم المنشأة'),
  ],
  commercial_pricing_schedule: [
    h('Summary of prices', 'ملخص الأسعار'),
    h('Prices by lot or phase', 'الأسعار حسب البند أو المرحلة'),
    h('Basis of pricing', 'أساس التسعير'),
  ],
  priced_boq: [
    h('Priced bill of quantities', 'جدول الكميات والأسعار'),
    h('Unit prices and totals in figures and words', 'أسعار الوحدات والإجمالي رقماً وكتابةً'),
    h('National product share and country of origin', 'نسبة المنتج الوطني وبلد المنشأ'),
  ],
  commercial_rate_breakdown: [
    h('Price breakdown', 'تحليل الأسعار'),
    h('Value added tax', 'ضريبة القيمة المضافة'),
    h('Fees and other charges', 'الرسوم والتكاليف الأخرى'),
  ],
  bid_bond: [
    h('Initial guarantee amount and percentage', 'قيمة الضمان الابتدائي ونسبته'),
    h('Issuing bank', 'البنك المصدر'),
    h('Validity of the guarantee', 'مدة سريان الضمان'),
  ],
  commercial_payment_milestones: [
    h('Payment schedule', 'جدول الدفعات'),
    h('Invoicing', 'آلية إصدار الفواتير'),
    h('Offer validity', 'مدة سريان العرض'),
  ],
  local_content_pricing: [
    h('Items that qualify for the national product preference', 'البنود المستحقة لأفضلية المنتج الوطني'),
    h('Supporting evidence', 'المستندات المؤيدة'),
  ],
  alternative_offer: [
    h('Description of the alternative', 'وصف العرض البديل'),
    h('Price of the alternative', 'سعر العرض البديل'),
  ],
  commercial_assumptions: [
    h('Commercial assumptions', 'الافتراضات التجارية'),
    h('Exclusions', 'الاستثناءات'),
    h('Commercial deviations', 'الانحرافات التجارية'),
  ],
  arabic_commercial_summary: [
    h('Total offer price', 'إجمالي قيمة العرض'),
    h('Main commercial terms', 'أهم الشروط التجارية'),
  ],
};

export function outlineFor(key: string): readonly OutlineHeading[] {
  return SECTION_OUTLINE[key] ?? [];
}
