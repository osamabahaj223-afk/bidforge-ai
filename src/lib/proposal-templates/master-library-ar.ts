/**
 * Arabic headings for the master section library, in the wording of Saudi government tender
 * booklets and Etimad. Kept consistent with `docs/arabic-procurement-glossary.md`.
 *
 * Written for this app, not machine translated, but not yet checked by a native reviewer with
 * procurement experience. Shared by the server and the browser.
 */

export const MASTER_GROUPS_AR: Readonly<Record<string, string>> = {
  'A. Front Matter': 'أ. الصفحات التمهيدية',
  'B. Company Qualifications': 'ب. مؤهلات المنشأة',
  'C. Technical Understanding and Compliance': 'ج. فهم المتطلبات والمطابقة الفنية',
  'D. Technical Execution and Delivery': 'د. التنفيذ والتسليم',
  'E. Technical Appendices': 'هـ. الملاحق الفنية',
  'B. Financial Offer': 'ب. العرض المالي',
  'C. Commercial Terms and Conditions': 'ج. الشروط التجارية',
  'D. Commercial Appendices': 'د. الملاحق المالية',
};

export const MASTER_TITLES_AR: Readonly<Record<string, string>> = {
  // Technical: A. Front Matter
  tech_cover_page: 'صفحة الغلاف',
  tech_confidentiality: 'إقرار السرية',
  tech_submission_letter: 'خطاب تقديم العرض الفني',
  tech_toc: 'فهرس المحتويات',
  tech_list_tables_figures: 'قائمة الجداول والأشكال',
  tech_abbreviations: 'الاختصارات والتعريفات',
  executive_summary: 'الملخص التنفيذي',
  bidder_profile: 'بيانات المتنافس ونبذة عن المنشأة',

  // Technical: B. Company Qualifications
  company_overview: 'نبذة عامة عن المنشأة',
  saudi_presence: 'الكيان النظامي والوجود في المملكة',
  licenses_certifications: 'التراخيص والتسجيلات والشهادات',
  saudization_nitaqat: 'بيانات السعودة (نطاقات)',
  local_content: 'المحتوى المحلي والالتزامات المتعلقة به',
  qms_system: 'نظام إدارة الجودة',
  hse_system: 'نظام إدارة الصحة والسلامة والبيئة',
  infosec_cybersecurity: 'أمن المعلومات والأمن السيبراني',
  relevant_experience: 'الخبرات السابقة ذات الصلة',
  case_studies: 'دراسات حالة لمشاريع مماثلة',
  client_references: 'الجهات المرجعية وشهادات الإنجاز',
  key_personnel_cvs: 'الكوادر الرئيسية ومؤهلاتها وسيرها الذاتية',
  partners_oem: 'الشركاء ومقاولو الباطن وتفويضات المصنّعين',

  // Technical: C. Technical Understanding and Compliance
  objectives_understanding: 'فهم أهداف المشروع',
  sow_understanding: 'فهم نطاق العمل',
  compliance_matrix: 'جدول المطابقة للمتطلبات الفنية',
  deliverables_matrix: 'جدول المخرجات وتغطية نطاق العمل',
  technical_deviations: 'الانحرافات والاستثناءات الفنية',
  clarifications_responses: 'الاستفسارات والردود عليها',
  technical_assumptions_risks: 'الافتراضات والاعتماديات',
  technical_risks: 'المخاطر الفنية وإجراءات الحد منها',

  // Technical: D. Technical Execution and Delivery
  technical_architecture: 'الحل الفني المقترح',
  delivery_methodology: 'منهجية تنفيذ المشروع',
  wbs: 'هيكل تجزئة العمل',
  mobilization_plan: 'خطة التجهيز والتنفيذ',
  project_schedule: 'الجدول الزمني للمشروع والمراحل الرئيسية',
  org_chart: 'الهيكل التنظيمي للمشروع',
  manpower_plan: 'خطة القوى العاملة وتوزيع الموارد',
  equipment_materials: 'المعدات والأدوات والمواد',
  procurement_supply_chain: 'خطة المشتريات وسلسلة الإمداد',
  qa_qc_plan: 'ضمان الجودة ومراقبتها',
  hse_execution_plan: 'خطة الصحة والسلامة والبيئة للتنفيذ',
  testing_commissioning: 'الاختبار والفحص والتشغيل التجريبي',
  training_transfer: 'التدريب ونقل المعرفة',
  handover_documentation: 'التسليم والوثائق',
  warranty_maintenance: 'الضمان والصيانة',
  sla_governance: 'اتفاقية مستوى الخدمة',
  kpis_performance: 'مؤشرات الأداء',

  // Technical: E. Technical Appendices
  app_datasheets: 'النشرات الفنية',
  app_product_specs: 'مواصفات المنتجات',
  app_method_statements: 'بيانات طريقة التنفيذ',
  app_drawings_diagrams: 'المخططات والرسومات الفنية',
  app_certificates: 'الشهادات الفنية',
  app_personnel_docs: 'مستندات الكوادر الداعمة',
  app_other_attachments: 'مرفقات أخرى تطلبها كراسة الشروط',

  // Commercial: A. Front Matter
  comm_cover_page: 'صفحة غلاف العرض المالي',
  comm_submission_letter: 'خطاب تقديم العرض المالي',
  comm_toc: 'فهرس المحتويات',
  commercial_pricing_schedule: 'الملخص التنفيذي للعرض المالي',
  comm_bidder_ref: 'بيانات المتنافس والمنافسة',

  // Commercial: B. Financial Offer
  comm_offer_summary: 'ملخص العرض المالي',
  comm_price_schedule: 'جدول الأسعار التفصيلي',
  comm_priced_boq: 'جدول الكميات والأسعار',
  commercial_rate_breakdown: 'أسعار الوحدات والأسعار الإجمالية',
  comm_materials_equipment: 'أسعار المواد والمعدات',
  comm_manpower_pricing: 'أسعار القوى العاملة',
  comm_mobilization: 'تكاليف التجهيز والإخلاء',
  comm_optional_items: 'البنود الاختيارية والعروض البديلة',
  comm_provisional_sums: 'المبالغ الاحتياطية والمخصصات',
  comm_subcontractor_costs: 'تكاليف مقاولي الباطن والأطراف الأخرى',

  // Commercial: C. Commercial Terms and Conditions
  comm_currency_basis: 'العملة وأساس التسعير',
  comm_vat_taxes: 'ضريبة القيمة المضافة والضرائب الأخرى',
  commercial_payment_milestones: 'شروط الدفع ومراحل السداد',
  comm_validity_period: 'مدة سريان العرض',
  comm_delivery_period: 'مدة التوريد والتنفيذ',
  comm_advance_payment: 'شروط الدفعة المقدمة',
  comm_bonds_guarantees: 'الضمان الابتدائي والضمان النهائي',
  comm_warranty_terms: 'الشروط التجارية للضمان والصيانة',
  comm_retention_deductions: 'المحتجزات والاستقطاعات التعاقدية',
  comm_liquidated_damages: 'غرامات التأخير والجزاءات',
  comm_price_escalation: 'شروط تعديل الأسعار',
  commercial_assumptions: 'الافتراضات التجارية',
  comm_exclusions: 'الاستثناءات التجارية',
  comm_deviations: 'الانحرافات والتحفظات التجارية',
  comm_authorized_signature: 'الإقرار النهائي بالعرض وتوقيع المفوض',

  // Commercial: D. Commercial Appendices
  comm_app_detailed_boq: 'جدول الكميات التفصيلي',
  comm_app_breakdown: 'جداول تحليل الأسعار',
  comm_app_supplier_quotes: 'عروض أسعار الموردين',
  comm_app_payment_schedule: 'جدول التسليم والدفعات',
  comm_app_tax_docs: 'مستندات ضريبة القيمة المضافة',
  comm_app_other: 'مرفقات مالية أخرى',
};

export function masterTitleAr(key: string): string {
  return MASTER_TITLES_AR[key] ?? '';
}

export function masterGroupAr(group: string): string {
  return MASTER_GROUPS_AR[group] ?? group;
}
