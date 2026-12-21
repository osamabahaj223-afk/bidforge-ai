/**
 * Arabic screen text for the platform build-out (tender intelligence, configuration, agents).
 *
 * Kept apart from ar-catalogue.ts so parallel work on the main catalogue does not collide; it is
 * merged into AR_CATALOGUE at load time. Same status as the main catalogue: MACHINE-MADE, NOT YET
 * REVIEWED by a native Arabic speaker (docs/arabic-review.md). Procurement terms follow the usage of
 * the Saudi Government Tenders and Procurement Law where one exists.
 */
export const AR_PLATFORM: Record<string, string> = {
  // Requirement tracing
  'Clause {0}': 'البند {0}',
  'Technical agent': 'الوكيل الفني',
  'Commercial agent': 'الوكيل التجاري',
  'Compliance agent': 'وكيل الالتزام',
  'Interpretation': 'التفسير',
  'What the client is asking for, in plain words': 'ما تطلبه الجهة بعبارة واضحة',
  'Certificate, reference project or document that proves it': 'شهادة أو مشروع مرجعي أو مستند يثبت ذلك',

  // Uploads and document classes
  '“{0}” is not a supported type. Upload a PDF, DOCX, XLSX, PPTX, CSV, TXT, ZIP, PNG, JPG or WEBP file, or an AutoCAD DXF or DWG drawing.':
    '«{0}» من نوع غير مدعوم. ارفع ملف PDF أو DOCX أو XLSX أو PPTX أو CSV أو TXT أو ZIP أو PNG أو JPG أو WEBP، أو مخطط أوتوكاد DXF أو DWG.',
  '“{0}” is identical to a file already uploaded under the same name, so nothing changed.':
    '«{0}» مطابق لملف مرفوع سابقاً بالاسم نفسه، لذلك لم يتغير شيء.',
  'A PDF inside “{0}” has built-in scripts. Upload that PDF on its own so it can be cleaned.':
    'يحتوي ملف PDF داخل «{0}» على نصوص برمجية مدمجة. ارفع ملف PDF هذا منفرداً ليتم تنظيفه.',
  '“{0}” has the same content as “{1}”. It was kept, but its requirements were not added again.':
    '«{0}» له محتوى «{1}» نفسه. حُفظ الملف، لكن لم تُضف متطلباته مرة أخرى.',
  'Suggested from the file name and first pages ({0} confidence)': 'مقترح من اسم الملف وصفحاته الأولى (درجة الثقة: {0})',
  'Same content as another file': 'محتوى مطابق لملف آخر',
  'Tender booklet': 'كراسة الشروط والمواصفات',
  'Bill of quantities': 'جدول الكميات',
  'Technical specification': 'المواصفات الفنية',
  'Contract conditions': 'شروط العقد',
  'Addendum': 'ملحق',
  'Drawing': 'مخطط',
  'Forms': 'نماذج',
  'Company document': 'مستند الشركة',
  'high': 'عالية',
  'medium': 'متوسطة',
  'low': 'منخفضة',
  'critical': 'حرجة',

  // Tender intelligence report
  'Tender intelligence report': 'تقرير تحليل المنافسة',
  'Read from the current tender files only. Each value shows the file and page it came from; nothing is guessed.':
    'مستخرج من ملفات المنافسة الحالية فقط. تظهر مع كل قيمة الصفحة والملف المأخوذة منهما، ولا يُفترض شيء.',
  'Read the files again': 'إعادة قراءة الملفات',
  'Build the report': 'إعداد التقرير',
  'No report yet': 'لا يوجد تقرير بعد',
  'Upload the tender files, then build the report.': 'ارفع ملفات المنافسة، ثم أعدّ التقرير.',
  'We couldn’t build the tender intelligence report.': 'تعذّر إعداد تقرير تحليل المنافسة.',
  'Version {0}': 'الإصدار {0}',
  'The files do not say clearly which country’s rules apply. Choose the jurisdiction on the bid before any rules are used.':
    'لا توضح الملفات أنظمة أي دولة تنطبق. اختر الإطار النظامي للعرض قبل تطبيق أي قواعد.',
  'The files point to {0}, but not clearly. Confirm the jurisdiction on the bid before any rules are used.':
    'تشير الملفات إلى {0}، لكن ليس بوضوح. أكّد الإطار النظامي للعرض قبل تطبيق أي قواعد.',
  'International signals found: {0}.': 'إشارات دولية وُجدت: {0}.',
  'Not found in the files': 'غير موجود في الملفات',
  'Saved on the bid': 'محفوظ في بيانات العرض',
  'Check this': 'يحتاج إلى تحقق',
  'Tender title': 'اسم المنافسة',
  'Tender reference': 'رقم المنافسة',
  'Client': 'الجهة',
  'Procurement type': 'أسلوب الطرح',
  'Scope of work': 'نطاق العمل',
  'Submission platform': 'منصة التقديم',
  'Evaluation method': 'أسلوب التقييم',
  'Submission structure': 'طريقة التقديم',
  'International': 'دولي',
  'Two envelopes (technical and financial)': 'مظروفان (فني ومالي)',
  'One envelope': 'مظروف واحد',
  'Arabic and English': 'العربية والإنجليزية',
  'IT and technology': 'تقنية المعلومات',
  'Cybersecurity': 'الأمن السيبراني',
  'Manpower and staff augmentation': 'توفير القوى العاملة والكوادر',
  'EPC and construction': 'الهندسة والتوريد والإنشاء',
  'Managed services': 'الخدمات المُدارة',
  'Software': 'البرمجيات',
  'Consulting': 'الخدمات الاستشارية',
  'Engineering': 'الخدمات الهندسية',
  'Framework agreement': 'اتفاقية إطارية',
  'Two-stage tender': 'منافسة على مرحلتين',
  'Limited tender': 'منافسة محدودة',
  'Direct purchase': 'الشراء المباشر',
  'Reverse auction': 'المزايدة العكسية',
  'Request for quotation': 'طلب عروض أسعار',
  'Open tender': 'منافسة عامة',
  '{0} in total, {1} mandatory: {2} technical, {3} commercial, {4} legal, {5} administrative.':
    'الإجمالي {0}، منها {1} إلزامية: {2} فنية، و{3} تجارية، و{4} نظامية، و{5} إدارية.',
  '{0} mandatory requirements are not reviewed yet.': 'لم تُراجع بعد {0} من المتطلبات الإلزامية.',
  'Mandatory documents mentioned': 'المستندات الإلزامية المذكورة',
  'Eligibility and qualification': 'الأهلية والتأهيل',
  'Technical points to price and staff': 'نقاط فنية تؤثر في التسعير والكوادر',
  'Commercial terms': 'الشروط التجارية',
  'Risks': 'المخاطر',
  'Missing information': 'معلومات ناقصة',
  'Ask the client in a clarification, or enter the value on the bid if you know it.':
    'اطلبها من الجهة في استفسار، أو أدخل القيمة في بيانات العرض إن كانت معروفة لديك.',
  'Only the first lines found are shown.': 'تظهر الأسطر الأولى فقط مما وُجد.',
};
