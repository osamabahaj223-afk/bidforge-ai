/**
 * Arabic screen text for subscriptions and billing (the Subscription page, the platform owner's
 * company list, the plan banner and the server's limit messages).
 *
 * Same status as the main catalogue: MACHINE-MADE, NOT YET REVIEWED by a native Arabic speaker
 * (docs/arabic-review.md). Merged into AR_CATALOGUE and AR_PATTERNS at load time.
 */
const DAYS = '{0, plural, one {يوم واحد} two {يومين} few {# أيام} many {# يوماً} other {# يوم}}';

export const AR_BILLING: Record<string, string> = {
  // Navigation and page titles
  'Subscription': 'الاشتراك',
  'All companies': 'جميع الشركات',
  'Platform owner': 'مالك المنصة',
  'Your plan, what it allows, how much of it this company uses, and the billing history.':
    'باقتك وما تتيحه، ومقدار ما تستخدمه الشركة منها، وسجل الفوترة.',
  'Every company on BidForge AI with its plan, dates, usage and invoices. Changes here apply to that company at once.':
    'جميع الشركات على BidForge AI مع باقة كل منها وتواريخها واستخدامها وفواتيرها. تسري التغييرات هنا على الشركة فوراً.',

  // Plans
  'Plans': 'الباقات',
  'Plan': 'الباقة',
  'Starter': 'الأساسية',
  'Professional': 'الاحترافية',
  'Enterprise': 'المؤسسات',
  'Small contractors and SMEs': 'المقاولون الصغار والمنشآت الصغيرة والمتوسطة',
  'Mid-size IT and engineering firms': 'شركات تقنية المعلومات والهندسة المتوسطة',
  'Large bid teams and groups': 'فرق العطاءات الكبيرة والمجموعات',
  'Prices in Saudi riyals, excluding 15% VAT.': 'الأسعار بالريال السعودي، غير شاملة ضريبة القيمة المضافة ١٥٪.',
  'From': 'ابتداءً من',
  'a month': 'شهرياً',
  'a year': 'سنوياً',
  'Yearly': 'سنوي',
  'Monthly': 'شهري',
  'yearly': 'سنوي',
  'monthly': 'شهري',
  'Billing cycle': 'دورة الفوترة',
  'Paid yearly': 'يُدفع سنوياً',
  'Paid monthly': 'يُدفع شهرياً',
  'Paid yearly only': 'يُدفع سنوياً فقط',
  'Your plan': 'باقتك',
  'Current plan': 'الباقة الحالية',
  'No limit': 'بلا حد',
  'MB': 'ميغابايت',
  '{0} GB': '{0} غيغابايت',
  '{0} MB': '{0} ميغابايت',
  '{0}% off': 'خصم {0}٪',
  'contract price': 'سعر العقد',
  'Users': 'المستخدمون',
  'New bids this month': 'المنافسات الجديدة هذا الشهر',
  'AI runs this month': 'تشغيلات الذكاء الاصطناعي هذا الشهر',
  'File storage': 'مساحة تخزين الملفات',
  'Saudi rules and pre-submission checklist': 'الاشتراطات السعودية وقائمة التحقق قبل التقديم',
  'Arabic and English exports': 'التصدير بالعربية والإنجليزية',
  'Six-step AI bid agent': 'وكيل العطاءات الذكي بست خطوات',
  'All 7 Gulf buyers': 'جميع جهات الشراء الخليجية السبع',
  'Knowledge library and approvals': 'مكتبة المعرفة والاعتمادات',
  'Single sign-on and audit exports': 'الدخول الموحد وتصدير سجلات التدقيق',
  'Saudi-hosted or private deployment': 'استضافة في السعودية أو نشر خاص',
  'Dedicated support': 'دعم مخصص',
  'Launch price': 'سعر الإطلاق',
  'Launch prices: about half the standard price for companies that subscribe now, held for their first year. A free pilot of 30 to 60 days is available; ask BidForge AI.':
    'أسعار الإطلاق: نحو نصف السعر المعتاد للشركات التي تشترك الآن، وتبقى ثابتة في سنتها الأولى. تتوفر تجربة مجانية من ٣٠ إلى ٦٠ يوماً؛ اسأل BidForge AI.',
  'A free pilot of 30 to 60 days is available; ask BidForge AI.': 'تتوفر تجربة مجانية من ٣٠ إلى ٦٠ يوماً؛ اسأل BidForge AI.',
  '* Example value: not in the investor deck. Set the real limit in src/lib/subscriptions/plans.ts before launch.':
    '* قيمة مثال: غير موجودة في عرض المستثمرين. حدّد القيمة الفعلية في src/lib/subscriptions/plans.ts قبل الإطلاق.',

  // Status
  'No plan set': 'لم تُحدَّد باقة',
  'Free trial': 'تجربة مجانية',
  'Trial ended': 'انتهت التجربة',
  'Active': 'نشط',
  'Ends at renewal': 'ينتهي عند التجديد',
  'Renewal due': 'التجديد مستحق',
  'Payment overdue': 'الدفع متأخر',
  'Cancelled': 'ملغى',
  'Expired': 'منتهٍ',

  // Current plan card
  'Trial ends': 'تنتهي التجربة',
  'Period started': 'بدأت الفترة',
  'Renews on': 'يتجدد في',
  'Ends on': 'ينتهي في',
  'Days left': 'الأيام المتبقية',
  'Open invoices': 'الفواتير المفتوحة',
  'Usage': 'الاستخدام',
  'Monthly counts start again on the 1st of each month, Riyadh time.': 'تبدأ العدّادات الشهرية من جديد في اليوم الأول من كل شهر بتوقيت الرياض.',
  '{0} of {1}': '{0} من {1}',
  '{0} used, no limit': 'مُستخدَم {0}، بلا حد',
  'Nearly at the plan’s limit.': 'اقترب من حد الباقة.',
  'The plan’s limit is reached. Upgrade to add more.': 'بلغت حد الباقة. رقِّ الباقة لإضافة المزيد.',
  'Test mode: no payment is taken in the app': 'وضع الاختبار: لا يُحصَّل أي دفع داخل التطبيق',
  'Invoices are recorded here and paid by bank transfer as agreed with BidForge AI. They are billing records, not ZATCA e-invoices.':
    'تُسجَّل الفواتير هنا وتُدفع بالتحويل البنكي حسب الاتفاق مع BidForge AI. وهي سجلات فوترة وليست فواتير إلكترونية معتمدة من هيئة الزكاة والضريبة والجمارك.',
  'No plan is set for this company yet': 'لم تُحدَّد باقة لهذه الشركة بعد',
  'Until the platform owner sets one, no limits apply. The plans below show what is available.':
    'لا تنطبق أي حدود حتى يحدد مالك المنصة باقة. تعرض الباقات أدناه ما هو متاح.',
  'New bids, AI runs, uploads and users are paused. Everything already here stays readable and can be exported.':
    'أُوقفت إضافة المنافسات وتشغيلات الذكاء الاصطناعي والملفات والمستخدمين. يبقى كل ما هو موجود متاحاً للقراءة والتصدير.',
  'Moves to the {0} plan at renewal on {1}.': 'تنتقل إلى الباقة {0} عند التجديد في {1}.',

  // Plan buttons
  'Set by the platform owner': 'يحددها مالك المنصة',
  'Contact us': 'تواصل معنا',
  'Start paid plan now': 'ابدأ الباقة المدفوعة الآن',
  'Use in trial': 'استخدمها في التجربة',
  'Choose this plan': 'اختر هذه الباقة',
  'Not available': 'غير متاح',
  'Switch to {0} billing': 'التحويل إلى الفوترة {0}',
  'Starts at renewal': 'تبدأ عند التجديد',
  'Upgrade now': 'ترقية الآن',
  'Downgrade at renewal': 'تخفيض عند التجديد',
  'Cancel at renewal': 'إلغاء عند التجديد',
  'Keep subscription': 'الإبقاء على الاشتراك',
  'Keep current plan': 'الإبقاء على الباقة الحالية',
  'Start plan': 'بدء الباقة',
  'Change plan': 'تغيير الباقة',
  'Move at renewal': 'الانتقال عند التجديد',
  'Go back': 'رجوع',

  // Confirmations
  'Cancel at renewal?': 'الإلغاء عند التجديد؟',
  'The plan keeps working until {0}. After that, bids stay readable but new work is paused.':
    'تستمر الباقة حتى {0}. بعد ذلك تبقى المنافسات متاحة للقراءة لكن يُوقف العمل الجديد.',
  'Keep the subscription?': 'الإبقاء على الاشتراك؟',
  'The plan renews on {0} as usual.': 'تتجدد الباقة في {0} كالمعتاد.',
  'Keep the current plan?': 'الإبقاء على الباقة الحالية؟',
  'The plan change planned for renewal is withdrawn.': 'يُسحب تغيير الباقة المقرر عند التجديد.',
  'Try the {0} plan?': 'تجربة الباقة {0}؟',
  'The trial goes on with this plan’s limits. Nothing is charged.': 'تستمر التجربة بحدود هذه الباقة دون أي رسوم.',
  'Start the {0} plan?': 'بدء الباقة {0}؟',
  'A new {0} period starts today and an invoice for it is added to the billing history, payable by bank transfer within 14 days.':
    'تبدأ اليوم فترة {0} جديدة وتُضاف فاتورتها إلى سجل الفوترة، وتُدفع بالتحويل البنكي خلال ١٤ يوماً.',
  'Change to the {0} plan now?': 'التغيير إلى الباقة {0} الآن؟',
  'The new limits apply at once. An invoice for the difference over the rest of the period is added to the billing history.':
    'تسري الحدود الجديدة فوراً، وتُضاف إلى سجل الفوترة فاتورة بالفرق عن باقي الفترة.',
  'Move to the {0} plan at renewal?': 'الانتقال إلى الباقة {0} عند التجديد؟',
  'The current plan stays until {0}; the {1} plan and its limits start then.': 'تبقى الباقة الحالية حتى {0}، ثم تبدأ الباقة {1} وحدودها.',

  // Results
  'The plan could not be changed.': 'تعذّر تغيير الباقة.',
  'The plan could not be changed: no connection to the server.': 'تعذّر تغيير الباقة: لا يوجد اتصال بالخادم.',
  'Invoice {0} for SAR {1} is in the billing history.': 'الفاتورة {0} بمبلغ {1} ريال في سجل الفوترة.',
  'The subscription will end at renewal.': 'سينتهي الاشتراك عند التجديد.',
  'The subscription will renew as usual.': 'سيتجدد الاشتراك كالمعتاد.',
  'The plan change at renewal was withdrawn.': 'سُحب تغيير الباقة المقرر عند التجديد.',
  'The trial now uses the {0} plan.': 'تستخدم التجربة الآن الباقة {0}.',
  'The {0} plan is active.': 'الباقة {0} نشطة.',
  'The {0} plan starts at renewal.': 'تبدأ الباقة {0} عند التجديد.',
  'The {0} plan applies now.': 'تسري الباقة {0} الآن.',

  // Billing history
  'Billing history': 'سجل الفوترة',
  'No invoices yet.': 'لا توجد فواتير بعد.',
  'Invoice': 'الفاتورة',
  'Invoices': 'الفواتير',
  'Issued': 'تاريخ الإصدار',
  'For': 'عن',
  'Total incl. VAT': 'الإجمالي شامل الضريبة',
  'Due {0}': 'مستحقة في {0}',
  'Paid {0}': 'دُفعت في {0}',
  'Open': 'مفتوحة',
  'Paid': 'مدفوعة',
  'Void': 'ملغاة',
  'Plan change': 'تغيير الباقة',
  'Renewal': 'تجديد',
  'Pay by bank transfer as agreed with BidForge AI. The invoice is marked paid once the payment is received.':
    'ادفع بالتحويل البنكي حسب الاتفاق مع BidForge AI. تُعلَّم الفاتورة مدفوعة عند استلام المبلغ.',

  // Banner
  'The free trial has ended. Bids stay readable; new work is paused until a plan is chosen.':
    'انتهت التجربة المجانية. تبقى المنافسات متاحة للقراءة، ويُوقف العمل الجديد حتى تُختار باقة.',
  'The subscription has ended. Bids stay readable; new work is paused until it is renewed.':
    'انتهى الاشتراك. تبقى المنافسات متاحة للقراءة، ويُوقف العمل الجديد حتى يُجدَّد.',
  'View plan': 'عرض الباقة',
  'Ask your workspace admin about the plan.': 'اسأل مسؤول مساحة العمل عن الباقة.',

  // Platform owner view
  'Companies': 'الشركات',
  'Company': 'الشركة',
  'Paying': 'مدفوعة',
  'On a free trial': 'في تجربة مجانية',
  'Need attention': 'تحتاج إلى متابعة',
  'Yearly plan value (excl. VAT)': 'القيمة السنوية للباقات (دون الضريبة)',
  'Open invoices (incl. VAT)': 'الفواتير المفتوحة (شاملة الضريبة)',
  'Refresh': 'تحديث',
  'Next date': 'التاريخ القادم',
  'Bids this month': 'المنافسات هذا الشهر',
  'Manage': 'إدارة',
  'Demo': 'تجريبي',
  'The companies could not be loaded.': 'تعذّر تحميل الشركات.',
  'The change could not be saved.': 'تعذّر حفظ التغيير.',
  'The change could not be saved: no connection to the server.': 'تعذّر حفظ التغيير: لا يوجد اتصال بالخادم.',
  'Subscription saved.': 'حُفظ الاشتراك.',
  'Subscription, contract terms and invoices for this company.': 'الاشتراك وشروط العقد والفواتير لهذه الشركة.',
  'Save subscription': 'حفظ الاشتراك',
  'This company has no plan yet, so no limits apply. Start a trial or save a plan below.':
    'لا توجد باقة لهذه الشركة بعد، لذا لا تنطبق أي حدود. ابدأ تجربة أو احفظ باقة أدناه.',
  'Trial days': 'أيام التجربة',
  'Free trial started.': 'بدأت التجربة المجانية.',
  'Start a free trial of {0}': 'بدء تجربة مجانية للباقة {0}',
  'Renewed, and the renewal invoice issued.': 'جُدِّد الاشتراك وصدرت فاتورة التجديد.',
  'Renew for the next period': 'التجديد للفترة التالية',
  'Plan at renewal': 'الباقة عند التجديد',
  'Same plan': 'الباقة نفسها',
  'Discount (%)': 'الخصم (٪)',
  'Leave at 0 for the plan’s launch price.': 'اتركه ٠ لاستخدام سعر الإطلاق للباقة.',
  'Contract price per cycle (SAR)': 'سعر العقد لكل دورة (ريال)',
  'Leave blank for the plan price.': 'اتركه فارغاً لاستخدام سعر الباقة.',
  'Contract limits': 'حدود العقد',
  'Leave blank to use the plan’s limit.': 'اتركه فارغاً لاستخدام حد الباقة.',
  'Payment reference': 'مرجع الدفع',
  'Bank transfer reference, saved when you mark an invoice paid.': 'مرجع التحويل البنكي، ويُحفظ عند تعليم الفاتورة مدفوعة.',
  'Invoice marked paid.': 'عُلِّمت الفاتورة مدفوعة.',
  'Mark paid': 'تعليم كمدفوعة',
  'Invoice voided.': 'أُلغيت الفاتورة.',
  '→ {0} at renewal': '← {0} عند التجديد',

  // Server messages (limit checks)
  'The free trial has ended. Choose a plan on the Subscription page to keep adding work; your bids stay readable.':
    'انتهت التجربة المجانية. اختر باقة من صفحة الاشتراك لمواصلة إضافة العمل، وتبقى منافساتك متاحة للقراءة.',
  'The subscription has been cancelled. Your bids stay readable; ask the platform owner to restart it to add new work.':
    'أُلغي الاشتراك. تبقى منافساتك متاحة للقراءة، واطلب من مالك المنصة إعادة تشغيله لإضافة عمل جديد.',
  'The subscription has expired. Your bids stay readable; renew it to add new work.':
    'انتهى الاشتراك. تبقى منافساتك متاحة للقراءة، وجدّده لإضافة عمل جديد.',
  'The Enterprise plan is set up under a contract. Contact BidForge AI to move to it.':
    'تُفعَّل باقة المؤسسات بموجب عقد. تواصل مع BidForge AI للانتقال إليها.',
  'No plan has been set up for this company yet. The platform owner sets the first plan.':
    'لم تُحدَّد باقة لهذه الشركة بعد. يحدد مالك المنصة الباقة الأولى.',
  'This subscription was cancelled by the platform owner. Contact BidForge AI to restart it.':
    'ألغى مالك المنصة هذا الاشتراك. تواصل مع BidForge AI لإعادة تشغيله.',
  'This company is already on that plan.': 'الشركة مشتركة في هذه الباقة بالفعل.',
  'Only a paid subscription can be cancelled at renewal. A trial simply ends on its date.':
    'لا يمكن الإلغاء عند التجديد إلا لاشتراك مدفوع. تنتهي التجربة في موعدها.',
  'The subscription is not set to end.': 'الاشتراك غير مقرر انتهاؤه.',
  'Only the platform owner can see every company.': 'لا يرى جميع الشركات إلا مالك المنصة.',
  'Only the platform owner can change other companies’ subscriptions.': 'لا يغيّر اشتراكات الشركات الأخرى إلا مالك المنصة.',
};

export const AR_BILLING_PATTERNS: Record<string, string> = {
  'The free trial ends in {0} days, on {1}.': `تنتهي التجربة المجانية خلال ${DAYS}، في {1}.`,
  'The renewal date has passed. Work goes on until {0} while the renewal is paid.': 'مضى تاريخ التجديد. يستمر العمل حتى {0} ريثما يُدفع التجديد.',
  'A subscription invoice is overdue. Work goes on until {0}.': 'فاتورة اشتراك متأخرة السداد. يستمر العمل حتى {0}.',
  'The subscription ends on {0} and will not renew.': 'ينتهي الاشتراك في {0} ولن يتجدد.',
  '{0}: nearly at the plan’s limit.': '{0}: اقترب من حد الباقة.',
  '{0}: the plan’s limit is reached ({1} of {2}).': '{0}: بلغ حد الباقة ({1} من {2}).',
  'The plan allows {0} active users and they are all in use. Upgrade the plan or deactivate a user first.':
    'تتيح الباقة {0} مستخدمين نشطين وجميعهم مستخدَمون. رقِّ الباقة أو عطّل مستخدماً أولاً.',
  'The plan allows {0} new bids a month and this month’s are used. Upgrade the plan or wait for next month.':
    'تتيح الباقة {0} منافسات جديدة شهرياً واستُنفدت حصة هذا الشهر. رقِّ الباقة أو انتظر الشهر القادم.',
  'The plan allows {0} AI runs a month and this month’s are used. Upgrade the plan or wait for next month.':
    'تتيح الباقة {0} تشغيلاً للذكاء الاصطناعي شهرياً واستُنفدت حصة هذا الشهر. رقِّ الباقة أو انتظر الشهر القادم.',
  'The plan allows {0} MB of files and this upload would go over it. Upgrade the plan or remove old files first.':
    'تتيح الباقة {0} ميغابايت من الملفات وهذا الرفع سيتجاوزها. رقِّ الباقة أو احذف ملفات قديمة أولاً.',
  'This is not part of the {0} plan. Upgrade to Professional or Enterprise to use it.':
    'هذه الميزة ليست ضمن الباقة {0}. رقِّ إلى الاحترافية أو المؤسسات لاستخدامها.',
  'The {0} plan is paid yearly.': 'تُدفع الباقة {0} سنوياً.',
  'The {0} plan allows {1} active users. Deactivate users first, then choose it again.':
    'تتيح الباقة {0} عدد {1} من المستخدمين النشطين. عطّل مستخدمين أولاً ثم اخترها مجدداً.',
  'The {0} plan allows less file storage than this company uses. Remove old files first, then choose it again.':
    'تتيح الباقة {0} مساحة تخزين أقل مما تستخدمه الشركة. احذف ملفات قديمة أولاً ثم اخترها مجدداً.',
};
