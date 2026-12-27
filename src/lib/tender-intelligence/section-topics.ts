/**
 * What each proposal section is about, in the words tenders use (English and Arabic).
 *
 * Requirement mapping reads a requirement's own wording, the tender heading it sits under and its quoted
 * clause, and looks for these words. A section title such as "Form O: Technical Data" says little on its
 * own; the topics let a requirement about equipment specifications land there, and one about a staffing
 * plan land on the staffing form, as the tender itself frames them.
 *
 * Keep entries short and specific: a word here moves requirements into the section.
 */
export const SECTION_TOPICS: Readonly<Record<string, readonly string[]>> = {
  executive_summary: ['executive summary', 'overview', 'ملخص تنفيذي', 'نبذة'],
  understanding_requirements: ['scope of work', 'scope of services', 'background', 'objective', 'project description', 'نطاق العمل', 'وصف المشروع', 'أهداف المشروع', 'خلفية'],
  delivery_methodology: ['methodology', 'approach', 'implementation', 'execution', 'method statement', 'منهجية', 'آلية التنفيذ', 'طريقة التنفيذ', 'أسلوب العمل'],
  technical_architecture: ['technical specification', 'specifications', 'technical data', 'architecture', 'design', 'system', 'equipment specification', 'المواصفات الفنية', 'البيانات الفنية', 'التصميم', 'المواصفات'],
  technical_compliance: ['compliance matrix', 'comply with', 'compliance statement', 'مصفوفة الالتزام', 'الالتزام'],
  project_schedule: ['schedule', 'timeline', 'duration', 'milestone', 'completion', 'weeks', 'months', 'days', 'الجدول الزمني', 'مدة التنفيذ', 'مدة العقد', 'المراحل', 'أسبوع', 'شهر'],
  work_plan_schedule: ['schedule', 'timeline', 'work plan', 'milestone', 'completion', 'الجدول الزمني', 'خطة العمل', 'المراحل'],
  project_management: ['project management', 'organization chart', 'organisation chart', 'work plan', 'reporting', 'progress report', 'governance', 'إدارة المشروع', 'الهيكل التنظيمي', 'التقارير'],
  resource_manpower_plan: ['staffing', 'manpower', 'personnel', 'workforce', 'headcount', 'labour', 'labor', 'العمالة', 'القوى العاملة', 'خطة التوظيف', 'الموظفين'],
  team_cvs: ['curriculum vitae', 'resume', 'key personnel', 'qualifications', 'years of experience', 'project manager', 'engineer', 'السيرة الذاتية', 'السير الذاتية', 'المؤهلات', 'سنوات الخبرة', 'مدير المشروع', 'مهندس'],
  saudization_plan: ['saudization', 'saudisation', 'nitaqat', 'saudi nationals', 'السعودة', 'نطاقات', 'توطين'],
  local_content_plan: ['local content', 'iktva', 'المحتوى المحلي'],
  hse_plan: ['safety', 'health', 'hse', 'hsse', 'environment', 'ppe', 'incident', 'السلامة', 'الصحة المهنية', 'البيئة'],
  environmental_compliance: ['environmental', 'waste', 'emission', 'iso 14001', 'البيئي', 'النفايات'],
  quality_assurance: ['quality', 'iso 9001', 'inspection', 'testing', 'qa/qc', 'qaqc', 'الجودة', 'الفحص', 'الاختبار'],
  subcontractors: ['subcontract', 'sub-contract', 'supplier', 'supply chain', 'vendor list', 'مقاول من الباطن', 'المتعاقدون من الباطن', 'الموردين', 'سلسلة التوريد'],
  equipment_list: ['equipment', 'machinery', 'plant', 'crane', 'vehicles', 'tools', 'المعدات', 'الآليات', 'رافعة'],
  equipment_resources: ['equipment', 'machinery', 'plant', 'vehicles', 'tools', 'المعدات', 'الآليات'],
  workers_welfare: ['welfare', 'accommodation', 'camp', 'housing', 'transport of workers', 'رعاية العمال', 'سكن العمال'],
  importation_materials_plan: ['importation', 'import', 'customs', 'materials management', 'الاستيراد', 'الجمارك', 'إدارة المواد'],
  alternative_materials: ['approved equal', 'alternative', 'equivalent', 'بديل', 'مكافئ'],
  design_execution_plan: ['design', 'drawings', 'shop drawing', 'التصميم', 'المخططات'],
  deviations_register: ['deviation', 'exception', 'clarification', 'انحراف', 'استثناء'],
  administrative_documents: ['commercial registration', 'zakat', 'gosi', 'chamber of commerce', 'certificate', 'license', 'licence', 'السجل التجاري', 'الزكاة', 'التأمينات', 'الغرفة التجارية', 'شهادة', 'ترخيص'],
  company_profile: ['company profile', 'company information', 'organization', 'establishment', 'معلومات الشركة', 'نبذة عن الشركة'],
  past_experience: ['experience', 'similar projects', 'previous projects', 'references', 'track record', 'الخبرات السابقة', 'مشاريع مماثلة', 'الخبرة'],
  cybersecurity_data_protection: ['security', 'cyber', 'data protection', 'privacy', 'nca', 'pdpl', 'الأمن السيبراني', 'حماية البيانات', 'الخصوصية'],
  training_knowledge_transfer: ['training', 'knowledge transfer', 'handover', 'التدريب', 'نقل المعرفة'],
  support_warranty: ['warranty', 'support', 'maintenance', 'defects liability', 'sla', 'الضمان', 'الدعم', 'الصيانة'],
  deliverables: ['deliverable', 'deliverables', 'المخرجات', 'التسليمات'],
  technical_assumptions_risks: ['assumption', 'risk', 'constraint', 'dependency', 'الافتراضات', 'المخاطر'],
  miscellaneous_requirements: ['computer usage', 'management agreement', 'متطلبات متفرقة'],
  joint_venture: ['joint venture', 'consortium', 'تضامن', 'ائتلاف'],
  // Commercial
  commercial_payment_milestones: ['payment', 'invoice', 'advance payment', 'retention', 'الدفعات', 'الدفع', 'دفعة مقدمة', 'الفواتير'],
  commercial_assumptions: ['assumption', 'exclusion', 'validity', 'terms and conditions', 'الافتراضات', 'الاستثناءات', 'صلاحية العرض', 'الشروط'],
  commercial_deviations: ['commercial deviation', 'commercial exception', 'انحراف تجاري'],
  bid_bond: ['bid bond', 'bid security', 'tender security', 'initial guarantee', 'bank guarantee', 'الضمان الابتدائي', 'خطاب ضمان', 'ضمان بنكي'],
  priced_boq: ['bill of quantities', 'boq', 'unit price', 'quantities', 'جدول الكميات', 'سعر الوحدة'],
  commercial_pricing_schedule: ['price', 'pricing', 'total price', 'lump sum', 'السعر', 'الأسعار', 'مبلغ مقطوع'],
  commercial_rate_breakdown: ['rate', 'rates', 'vat', 'tax', 'ضريبة', 'الأسعار'],
  change_rates: ['change order', 'variation', 'day rate', 'أوامر التغيير'],
  method_of_measurement: ['measurement', 'method of measurement', 'طريقة القياس'],
  incoterms_details: ['incoterms', 'delivery terms', 'ddp', 'fob', 'cif'],
  local_content_pricing: ['local content', 'iktva', 'المحتوى المحلي'],
  company_financials: ['financial statements', 'audited', 'balance sheet', 'القوائم المالية'],
  offer_letter: ['offer letter', 'form of tender', 'خطاب العرض'],
};

export function sectionTopics(sectionKey: string): readonly string[] {
  return SECTION_TOPICS[sectionKey] ?? [];
}
