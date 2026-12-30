/**
 * Arabic screen text for "Suggest with AI" drafts (placeholders, why no AI model was used) and the bid
 * type switch in the Sections panel.
 *
 * Same status as the main catalogue: MACHINE-MADE, NOT YET REVIEWED by a native Arabic speaker
 * (docs/arabic-review.md). Merged into AR_CATALOGUE at load time.
 */
export const AR_SUGGEST: Record<string, string> = {
  'AI draft added to the box. Nothing in the tender or approved knowledge backs this statement yet, so replace each [ADD: …] placeholder with the real detail and check every word before you confirm.':
    'أُضيفت مسودة من الذكاء الاصطناعي إلى المربع. لا يوجد في المنافسة أو المعرفة المعتمدة ما يدعم هذه العبارة بعد، لذا استبدل كل عنصر [أضف: …] بالمعلومة الحقيقية وراجع كل كلمة قبل التأكيد.',
  'Draft added to the box from the section template. Nothing in the tender or approved knowledge backs this statement yet, so replace each [ADD: …] placeholder with the real detail before you confirm.':
    'أُضيفت مسودة إلى المربع من قالب القسم. لا يوجد في المنافسة أو المعرفة المعتمدة ما يدعم هذه العبارة بعد، لذا استبدل كل عنصر [أضف: …] بالمعلومة الحقيقية قبل التأكيد.',
  'Replace each [ADD: …] placeholder with the real detail before you confirm.': 'استبدل كل عنصر [أضف: …] بالمعلومة الحقيقية قبل التأكيد.',
  '{0, plural, one {# placeholder} other {# placeholders}} to fill in':
    '{0, plural, one {عنصر واحد} two {عنصران} few {# عناصر} many {# عنصرًا} other {# عنصر}} للتعبئة',
  'No AI key is set. An admin adds one on the AI dashboard, under AI keys.': 'لم يُضبط مفتاح للذكاء الاصطناعي. يضيفه المسؤول من لوحة الذكاء الاصطناعي ضمن مفاتيح الذكاء الاصطناعي.',
  'The AI key cannot be used with the current settings. Check the AI dashboard.': 'لا يمكن استخدام مفتاح الذكاء الاصطناعي بالإعدادات الحالية. راجع لوحة الذكاء الاصطناعي.',
  'The AI model’s text did not pass the checks, so this suggestion was written without it.': 'لم يجتز نص نموذج الذكاء الاصطناعي الفحوصات، لذا كُتب هذا الاقتراح دونه.',
  'The AI model could not be reached, so this suggestion was written without it. Test the key on the AI dashboard.':
    'تعذر الوصول إلى نموذج الذكاء الاصطناعي، لذا كُتب هذا الاقتراح دونه. اختبر المفتاح من لوحة الذكاء الاصطناعي.',
  'External AI is switched off on this server. Remove AI_ALLOW_EXTERNAL_INFERENCE=false from the .env file and restart BidForge.':
    'الذكاء الاصطناعي الخارجي متوقف على هذا الخادم. احذف AI_ALLOW_EXTERNAL_INFERENCE=false من ملف ‎.env‎ وأعد تشغيل BidForge.',
  'This workspace keeps its data in Saudi Arabia only, so external AI is not used. An admin can change Data location in Administration.':
    'تحتفظ مساحة العمل هذه ببياناتها داخل المملكة العربية السعودية فقط، لذا لا يُستخدم الذكاء الاصطناعي الخارجي. يمكن للمسؤول تغيير موقع البيانات من الإدارة.',
  'External AI waits for an admin to confirm the notice about sending data outside Saudi Arabia. An admin reads the notice beside the box on the AI dashboard and presses Save choices.':
    'ينتظر الذكاء الاصطناعي الخارجي أن يؤكد المسؤول الإشعار الخاص بإرسال البيانات خارج المملكة العربية السعودية. يقرأ المسؤول الإشعار بجانب المربع في لوحة الذكاء الاصطناعي ثم يضغط حفظ الاختيارات.',
  'External AI is not allowed for this workspace yet. An admin ticks the box on the AI dashboard.':
    'لم يُسمح بالذكاء الاصطناعي الخارجي لمساحة العمل هذه بعد. يحدد المسؤول المربع في لوحة الذكاء الاصطناعي.',
  'The provider is blocked by this server’s network rules.': 'مزود الخدمة محظور بقواعد الشبكة في هذا الخادم.',
  'These are common conditions, not taken from the tender. Keep only the ones your price really depends on, and edit them to fit.':
    'هذه شروط شائعة وليست مأخوذة من المنافسة. احتفظ فقط بما يعتمد عليه سعرك فعلًا وعدّله ليناسبك.',
  'Bid type': 'نوع العرض',
  'Change the bid type': 'تغيير نوع العرض',
  'Only a bid owner or an admin can change the bid type.': 'لا يغيّر نوع العرض إلا مالك العرض أو المسؤول.',
  'Change this bid to {0}? The checks, the suggested sections and what the AI writer is told follow the new type. You can also switch both proposals to its format now: missing sections are added, empty sections outside it are removed, and written sections stay at the end.':
    'تغيير هذا العرض إلى {0}؟ تتبع الفحوصات والأقسام المقترحة وما يُبلَّغ به كاتب الذكاء الاصطناعي النوع الجديد. ويمكنك أيضًا تحويل العرضين الآن إلى شكله: تُضاف الأقسام الناقصة، وتُحذف الأقسام الفارغة الخارجة عنه، وتبقى الأقسام المكتوبة في النهاية.',
  'Change and switch sections': 'تغيير النوع وتحويل الأقسام',
  'Change the type only': 'تغيير النوع فقط',
  'We couldn’t change the bid type.': 'تعذر تغيير نوع العرض.',
  'Bid type changed to {0}. Both proposals now follow the {1} format.': 'تغيّر نوع العرض إلى {0}. يتبع العرضان الآن شكل {1}.',
  'Bid type changed to {0}. Your sections stay as they are.': 'تغيّر نوع العرض إلى {0}. تبقى أقسامك كما هي.',
};
