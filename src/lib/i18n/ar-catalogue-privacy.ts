/**
 * Arabic screen text for personal data controls: data location, the external AI notice, the privacy
 * notice page, My data on the account page and the dates in the privacy register.
 *
 * Same status as the main catalogue: MACHINE-MADE, NOT YET REVIEWED by a native Arabic speaker
 * (docs/arabic-review.md). Merged into AR_CATALOGUE at load time.
 */
export const AR_PRIVACY: Record<string, string> = {
  // External AI notice (server text, shown on the Privacy tab)
  'The AI providers you can add here (OpenAI, Anthropic Claude and Google Gemini) process requests on servers outside Saudi Arabia, for example in the United States.':
    'يعالج مزوّدو الذكاء الاصطناعي الذين يمكن إضافتهم هنا (OpenAI وAnthropic Claude وGoogle Gemini) الطلبات على خوادم خارج المملكة العربية السعودية، مثل الولايات المتحدة.',
  'For each AI step, BidForge sends the tender text that step needs: requirement wording, your answers, matching approved library text, the bid title and the customer name. Tender files can contain personal data, such as names and CVs.':
    'في كل خطوة ذكاء اصطناعي يرسل BidForge نص المنافسة الذي تحتاجه الخطوة: صياغة المتطلبات وإجاباتكم ونصوص المكتبة المعتمدة المطابقة وعنوان العرض واسم الجهة. وقد تحتوي ملفات المنافسة على بيانات شخصية مثل الأسماء والسير الذاتية.',
  'Prices, rates, margins, supplier costs, user accounts and passwords are never sent.':
    'لا تُرسَل الأسعار والمعدلات والهوامش وتكاليف الموردين وحسابات المستخدمين وكلمات المرور أبداً.',
  'Under the Saudi Personal Data Protection Law, sending personal data outside the Kingdom needs a lawful basis, such as standard contractual clauses with the provider, and in some cases a risk assessment. Your company is responsible for that.':
    'وفق نظام حماية البيانات الشخصية السعودي، يحتاج نقل البيانات الشخصية إلى خارج المملكة إلى أساس نظامي، مثل البنود التعاقدية القياسية مع المزوّد، وفي بعض الحالات إلى تقييم للمخاطر. وتتحمل شركتكم هذه المسؤولية.',
  'Keep tender files that the customer classifies as government or confidential data inside the Kingdom: choose "Saudi Arabia only" below.':
    'أبقوا ملفات المنافسات التي يصنّفها العميل بيانات حكومية أو سرية داخل المملكة: اختاروا «داخل السعودية فقط» أدناه.',

  // Privacy tab
  'Personal data and data location': 'البيانات الشخصية وموقع البيانات',
  'Where this workspace’s data may be processed, and who people contact about their personal data. These settings support your company’s duties under the Saudi Personal Data Protection Law; they do not make the company compliant on their own.':
    'أين يجوز معالجة بيانات مساحة العمل هذه، ومن يتواصل معه الأشخاص بشأن بياناتهم الشخصية. تدعم هذه الإعدادات التزامات شركتكم وفق نظام حماية البيانات الشخصية السعودي، لكنها وحدها لا تجعل الشركة ممتثلة.',
  'Data location': 'موقع البيانات',
  'Ask before sending data outside Saudi Arabia': 'الاستئذان قبل إرسال البيانات إلى خارج السعودية',
  'Saudi Arabia only': 'داخل السعودية فقط',
  'No text is sent to AI providers outside Saudi Arabia. Agents use the built-in rules or a model on your own server.':
    'لا يُرسَل أي نص إلى مزوّدي ذكاء اصطناعي خارج السعودية. يعمل الوكلاء بالقواعد المدمجة أو بنموذج على خادمكم.',
  'External AI providers are used only after an admin ticks the box on the AI dashboard, under the notice below.':
    'لا يُستخدم مزوّدو الذكاء الاصطناعي الخارجيون إلا بعد أن يحدد المسؤول المربع في لوحة الذكاء الاصطناعي، تحت الإشعار أدناه.',
  'Company name for the privacy notice': 'اسم الشركة في إشعار الخصوصية',
  'Privacy contact email': 'بريد التواصل بشأن الخصوصية',
  'Data protection officer': 'مسؤول حماية البيانات',
  'Data protection officer email': 'بريد مسؤول حماية البيانات',
  'Required in some cases, for example when core activities involve sensitive data. Leave empty if your counsel says none is needed.':
    'مطلوب في بعض الحالات، مثل أن تتضمن الأنشطة الأساسية بيانات حساسة. اتركه فارغاً إذا أفاد مستشاركم القانوني بعدم الحاجة إليه.',
  'Notice shown before external AI is allowed': 'الإشعار المعروض قبل السماح بالذكاء الاصطناعي الخارجي',
  'An admin confirmed this notice on {0}.': 'أكّد مسؤول هذا الإشعار في {0}.',
  'Nobody has confirmed this notice yet, so external AI is not used.': 'لم يؤكد أحد هذا الإشعار بعد، لذا لا يُستخدم الذكاء الاصطناعي الخارجي.',
  'Download record of processing (draft)': 'تنزيل سجل أنشطة المعالجة (مسودة)',
  'Save privacy settings': 'حفظ إعدادات الخصوصية',
  'Privacy settings saved and recorded in the audit trail.': 'حُفظت إعدادات الخصوصية وسُجّلت في سجل التدقيق.',
  'We couldn’t load the privacy settings.': 'تعذّر تحميل إعدادات الخصوصية.',
  'We couldn’t save the privacy settings.': 'تعذّر حفظ إعدادات الخصوصية.',
  'We couldn’t build the record of processing.': 'تعذّر إعداد سجل أنشطة المعالجة.',

  // Privacy register
  'When the company became aware of it': 'وقت علم الشركة بالحادثة',
  'Leave empty if it is now. A personal data breach is reported to SDAIA within 72 hours of this time.':
    'اتركه فارغاً إذا كان الآن. يُبلَّغ سدايا بتسرّب البيانات الشخصية خلال ٧٢ ساعة من هذا الوقت.',
  'Requests are tracked against a reply date 30 days after they are logged (the rules allow one extension of 30 days). Incidents are tracked against the 72-hour notice to SDAIA. Check both periods with counsel.':
    'تُتابَع الطلبات حتى تاريخ رد بعد ٣٠ يوماً من تسجيلها (تسمح القواعد بتمديد واحد مدته ٣٠ يوماً). وتُتابَع الحوادث حتى مهلة إبلاغ سدايا البالغة ٧٢ ساعة. تحققوا من المدتين مع المستشار القانوني.',
  'asked by the person on their account page': 'طلبه صاحب الحساب من صفحة حسابه',
  'SDAIA has been told about this breach': 'أُبلغت سدايا بهذا التسرّب',
  'Tick once the report has gone to SDAIA. The time is recorded.': 'حدّده بعد إرسال البلاغ إلى سدايا. يُسجَّل الوقت.',
  'The people affected have been told': 'أُبلغ الأشخاص المتأثرون',
  'Needed when the breach could harm them. The time is recorded.': 'مطلوب إذا كان التسرّب قد يضرّ بهم. يُسجَّل الوقت.',
  'Recorded on {0}.': 'سُجّل في {0}.',
  'SDAIA told on {0}': 'أُبلغت سدايا في {0}',
  'The 72-hour notice to SDAIA was due on {0}': 'كان موعد إبلاغ سدايا خلال ٧٢ ساعة في {0}',
  'Tell SDAIA by {0} if personal data is affected': 'أبلغوا سدايا قبل {0} إذا تأثرت بيانات شخصية',
  'Reply was due on {0}': 'كان موعد الرد في {0}',
  'Reply due by {0}': 'الرد مطلوب قبل {0}',

  // AI dashboard
  'Before you allow this: data leaves Saudi Arabia': 'قبل السماح بذلك: البيانات تخرج من السعودية',
  'These providers process requests outside Saudi Arabia. The agents send the tender text each step needs, which can include personal data such as names and CVs. Under the Saudi Personal Data Protection Law your company needs a lawful basis for this, such as standard contractual clauses with the provider. Keep government or confidential tenders in the Kingdom with Data location in Administration.':
    'يعالج هؤلاء المزوّدون الطلبات خارج السعودية. يرسل الوكلاء نص المنافسة الذي تحتاجه كل خطوة، وقد يتضمن بيانات شخصية مثل الأسماء والسير الذاتية. وفق نظام حماية البيانات الشخصية السعودي تحتاج شركتكم إلى أساس نظامي لذلك، مثل البنود التعاقدية القياسية مع المزوّد. أبقوا المنافسات الحكومية أو السرية داخل المملكة من «موقع البيانات» في الإدارة.',
  'This workspace keeps its data in Saudi Arabia only, so external providers are not used. An admin can change Data location in Administration.':
    'تحتفظ مساحة العمل هذه ببياناتها داخل السعودية فقط، لذا لا يُستخدم المزوّدون الخارجيون. يمكن للمسؤول تغيير «موقع البيانات» في الإدارة.',
  'I have read the notice above. Allow the agents to send tender text to these providers':
    'قرأت الإشعار أعلاه. السماح للوكلاء بإرسال نص المنافسة إلى هؤلاء المزوّدين',
  'Data may leave Saudi Arabia': 'يجوز أن تخرج البيانات من السعودية',
  'Data location is set to Saudi Arabia only in Administration.': 'موقع البيانات مضبوط على «داخل السعودية فقط» في الإدارة.',
  'An admin confirms the notice about sending data outside Saudi Arabia by saving the box ticked.':
    'يؤكد المسؤول الإشعار الخاص بإرسال البيانات إلى خارج السعودية بحفظ المربع محدداً.',
  'An admin confirmed the notice about sending data outside Saudi Arabia.': 'أكّد مسؤول الإشعار الخاص بإرسال البيانات إلى خارج السعودية.',
  'This workspace keeps its data in Saudi Arabia only, so external AI is not used. An admin can change Data location in Administration.':
    'تحتفظ مساحة العمل هذه ببياناتها داخل السعودية فقط، لذا لا يُستخدم الذكاء الاصطناعي الخارجي. يمكن للمسؤول تغيير «موقع البيانات» في الإدارة.',
  'External AI waits for an admin to confirm the notice about sending data outside Saudi Arabia. An admin reads the notice beside the box on the AI dashboard and presses Save choices.':
    'ينتظر الذكاء الاصطناعي الخارجي تأكيد المسؤول للإشعار الخاص بإرسال البيانات إلى خارج السعودية. يقرأ المسؤول الإشعار بجوار المربع في لوحة الذكاء الاصطناعي ثم يضغط «حفظ الاختيارات».',

  // Account page: your data
  'Your data': 'بياناتك',
  'See what BidForge holds about your account, correct your name, or ask for your account to be deleted.':
    'اطّلع على ما يحتفظ به BidForge عن حسابك، أو صحّح اسمك، أو اطلب حذف حسابك.',
  'Download my data': 'تنزيل بياناتي',
  'Your name': 'اسمك',
  'Save name': 'حفظ الاسم',
  'Enter your name (2 to 120 characters).': 'أدخل اسمك (من ٢ إلى ١٢٠ حرفاً).',
  'Your name is updated.': 'حُدّث اسمك.',
  'We couldn’t collect your data.': 'تعذّر جمع بياناتك.',
  'We couldn’t save your name.': 'تعذّر حفظ اسمك.',
  'We couldn’t send the request.': 'تعذّر إرسال الطلب.',
  'Ask to delete my account': 'طلب حذف حسابي',
  'Ask to delete your account?': 'هل تطلب حذف حسابك؟',
  'Send the request': 'إرسال الطلب',
  'Your company’s admin receives the request. Once they carry it out you can no longer sign in, and your name and email are removed. Records of your work stay, without your identity.':
    'يصل الطلب إلى مسؤول شركتك. بعد تنفيذه لن تتمكن من تسجيل الدخول، ويُحذف اسمك وبريدك. وتبقى سجلات عملك دون ما يدل على هويتك.',
  'Your request is logged. Your company has a legal hold on its records, so deletion waits until it ends.':
    'سُجّل طلبك. لدى شركتك تحفّظ نظامي على سجلاتها، لذا ينتظر الحذف حتى ينتهي.',
  'You have already asked for deletion. Your company’s admin will handle it.': 'سبق أن طلبت الحذف. سيتولاه مسؤول شركتك.',
  'Your request is logged for your company’s admin. The reply date is {0}.': 'سُجّل طلبك لدى مسؤول شركتك. تاريخ الرد هو {0}.',

  // Sign-in and privacy notice page
  'By signing in you use BidForge under your company’s agreement.': 'بتسجيل الدخول تستخدم BidForge وفق اتفاقية شركتك.',
  'How BidForge handles personal data': 'كيف يتعامل BidForge مع البيانات الشخصية',
  'This notice describes what the software does. Your company’s own privacy policy and agreement with its operator set the legal terms.':
    'يصف هذا الإشعار ما يفعله البرنامج. أما الشروط النظامية فتحددها سياسة الخصوصية الخاصة بشركتك واتفاقيتها مع مشغّل الخادم.',
  'Who is responsible': 'الجهة المسؤولة',
  'The company that runs this BidForge server has not added its name yet.': 'لم تضف الشركة التي تشغّل خادم BidForge هذا اسمها بعد.',
  'Ask your company’s BidForge admin for the privacy contact.': 'اسأل مسؤول BidForge في شركتك عن جهة التواصل بشأن الخصوصية.',
  'What BidForge collects': 'ما يجمعه BidForge',
  'Your account: name, work email, role, a hash of your password, sign-in and two-step verification state, and your language choice.':
    'حسابك: الاسم وبريد العمل والدور وقيمة مُجزّأة لكلمة المرور وحالة تسجيل الدخول والتحقق بخطوتين واللغة المختارة.',
  'What you do in BidForge: a tamper-evident audit trail of actions, with times. It holds record IDs, not document text.':
    'ما تفعله في BidForge: سجل تدقيق يكشف أي تلاعب بالإجراءات وأوقاتها. يحفظ معرّفات السجلات لا نصوص المستندات.',
  'Files your company uploads: tenders, company documents, CVs and supplier quotes. These can contain other people’s personal data. Your company decides what to upload.':
    'الملفات التي ترفعها شركتك: المنافسات ومستندات الشركة والسير الذاتية وعروض أسعار الموردين. وقد تحتوي على بيانات شخصية لأشخاص آخرين. وتقرر شركتك ما ترفعه.',
  'Why it is used': 'لماذا تُستخدم',
  'To let your company prepare, review and submit bids, and to keep the work secure and traceable.':
    'لتمكين شركتك من إعداد العروض ومراجعتها وتقديمها، وللحفاظ على أمان العمل وإمكانية تتبّعه.',
  'BidForge does not sell data, show advertising, or load tracking or analytics scripts.': 'لا يبيع BidForge البيانات ولا يعرض إعلانات ولا يحمّل نصوص تتبّع أو تحليلات.',
  'Where it is processed and who receives it': 'أين تُعالَج ومن يتلقاها',
  'Data is stored on the server your company or its operator runs BidForge on.': 'تُخزَّن البيانات على الخادم الذي تشغّل عليه شركتك أو مشغّلها BidForge.',
  'AI is off unless your company’s admin turns it on. An admin can keep all data in Saudi Arabia, in which case no AI provider outside the Kingdom is used.':
    'الذكاء الاصطناعي متوقف ما لم يشغّله مسؤول شركتك. ويمكن للمسؤول إبقاء جميع البيانات داخل السعودية، وعندها لا يُستخدم أي مزوّد ذكاء اصطناعي خارج المملكة.',
  'If your admin allows an external AI provider, tender text that an AI step needs is sent to that provider, outside Saudi Arabia. Prices, rates, margins, supplier costs and passwords are never sent.':
    'إذا سمح المسؤول بمزوّد ذكاء اصطناعي خارجي، يُرسَل نص المنافسة الذي تحتاجه خطوة الذكاء الاصطناعي إلى ذلك المزوّد خارج السعودية. ولا تُرسَل الأسعار والمعدلات والهوامش وتكاليف الموردين وكلمات المرور أبداً.',
  'Reading scanned pages happens on the server, unless the operator switches on an outside reading service.':
    'تتم قراءة الصفحات الممسوحة على الخادم، ما لم يشغّل المشغّل خدمة قراءة خارجية.',
  'Apart from these, the only other company that holds the data is the hosting provider your operator chooses.':
    'عدا ذلك، الجهة الوحيدة الأخرى التي تحتفظ بالبيانات هي مزوّد الاستضافة الذي يختاره المشغّل.',
  'How long it is kept': 'مدة الاحتفاظ',
  'Your company’s admin sets how long replaced files and generated exports are kept. Accounts are kept until deleted or erased on request.':
    'يحدد مسؤول شركتك مدة الاحتفاظ بالملفات المستبدلة والملفات المصدّرة. وتبقى الحسابات حتى تُحذف أو تُمحى بناءً على طلب.',
  'Your rights': 'حقوقك',
  'You can see and download the data held on your account, correct your name, and ask for your account to be deleted, on the Account & Security page.':
    'يمكنك الاطلاع على بيانات حسابك وتنزيلها وتصحيح اسمك وطلب حذف حسابك من صفحة «الحساب والأمان».',
  'Each request is tracked against a reply date {0} days after it is made. Deletion can be refused while a legal hold applies.':
    'يُتابَع كل طلب حتى تاريخ رد بعد {0} يوماً من تقديمه. ويجوز رفض الحذف أثناء وجود تحفّظ نظامي.',
  'If you think your data has been misused, you can complain to the Saudi Data and AI Authority (SDAIA).':
    'إذا رأيت أن بياناتك أسيء استخدامها، يمكنك تقديم شكوى إلى الهيئة السعودية للبيانات والذكاء الاصطناعي (سدايا).',
  'Security and breaches': 'الأمان وتسرّب البيانات',
  'Access depends on your role and is checked on the server. Companies are kept apart from each other.':
    'يعتمد الوصول على دورك ويُتحقق منه على الخادم. وتُفصل بيانات الشركات عن بعضها.',
  'Your company records security incidents and tracks the {0}-hour period for telling SDAIA about a personal data breach.':
    'تسجّل شركتك الحوادث الأمنية وتتابع مهلة {0} ساعة لإبلاغ سدايا بتسرّب البيانات الشخصية.',
  'Back to sign in': 'العودة إلى تسجيل الدخول',
};
