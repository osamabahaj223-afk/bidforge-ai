/**
 * Arabic screen text for reading supplier quotations into the estimate (the "Upload supplier quote"
 * dialog and its server messages).
 *
 * Same status as the main catalogue: MACHINE-MADE, NOT YET REVIEWED by a native Arabic speaker
 * (docs/arabic-review.md). Merged into AR_CATALOGUE at load time.
 */
export const AR_QUOTES: Record<string, string> = {
  // Estimate card
  'Enter quantities and rates, or upload a supplier’s quotation to fill costs and prices with your margin. Totals, tax and margin are calculated on the server with exact decimal arithmetic when you save. For roles on the approved rate card, the server uses the rate card’s cost; for lines from a supplier quotation, the quoted cost.':
    'أدخل الكميات والأسعار، أو ارفع عرض سعر المورد لتعبئة التكاليف والأسعار مع هامشك. تُحسب المجاميع والضريبة والهامش على الخادم بحساب عشري دقيق عند الحفظ. للأدوار المدرجة في جدول الأسعار المعتمد يستخدم الخادم تكلفة الجدول، وللبنود المأخوذة من عرض سعر المورد يستخدم التكلفة المعروضة.',
  'From supplier quote': 'من عرض سعر المورد',
  'Upload supplier quote': 'رفع عرض سعر المورد',
  'Reads the prices from a supplier’s quotation (PDF, Excel, Word or a photo). You check the lines and set your margin before anything changes.':
    'يقرأ الأسعار من عرض سعر المورد (PDF أو Excel أو Word أو صورة). تراجع البنود وتحدد هامشك قبل أن يتغير أي شيء.',
  'We couldn’t read this quotation. Try the Excel or PDF copy.': 'تعذّرت قراءة عرض السعر هذا. جرّب نسخة Excel أو PDF.',
  'We couldn’t reach the server. Check your connection and try again.': 'تعذّر الوصول إلى الخادم. تحقق من الاتصال وحاول مرة أخرى.',

  // Dialog
  'Check the supplier quote': 'راجع عرض سعر المورد',
  '{0}: {1, plural, one {# line read} other {# lines read}}. Correct anything that was misread, set your margin, then add the lines to the estimate.':
    '{0}: {1, plural, one {قُرئ بند واحد} two {قُرئ بندان} few {قُرئت # بنود} many {قُرئ # بنداً} other {قُرئ # بند}}. صحّح ما قُرئ خطأً، وحدد هامشك، ثم أضف البنود إلى التقدير.',
  'Two quote lines go to the same estimate line. Choose one for each.': 'بندان من عرض السعر موجّهان إلى بند التقدير نفسه. اختر بنداً واحداً لكل منهما.',
  'Fix the highlighted fields first.': 'صحّح الحقول المميزة أولاً.',
  'Add to the estimate and save': 'أضف إلى التقدير واحفظ',
  'Check before you add': 'راجع قبل الإضافة',
  'Supplier': 'المورد',
  'New supplier…': 'مورد جديد…',
  'New supplier name': 'اسم المورد الجديد',
  'Added to your supplier list.': 'يُضاف إلى قائمة الموردين لديك.',
  'Quotation reference': 'مرجع عرض السعر',
  'Quotation currency': 'عملة عرض السعر',
  '1 {0} = how many {1}?': '١ {0} = كم {1}؟',
  'The rate you are pricing at, for example 3.75 for USD to SAR.': 'سعر الصرف الذي تسعّر به، مثل ٣٫٧٥ من الدولار الأمريكي إلى الريال السعودي.',
  'Prices on this quotation include VAT': 'أسعار عرض السعر هذا شاملة ضريبة القيمة المضافة',
  'When ticked, the VAT is taken out so your cost is before VAT.': 'عند التحديد تُستبعد الضريبة لتكون تكلفتك قبل ضريبة القيمة المضافة.',
  'VAT rate on the quotation (%)': 'نسبة الضريبة في عرض السعر (٪)',
  'Your margin': 'هامشك',
  'How to add your margin': 'طريقة إضافة هامشك',
  'Percentage on cost': 'نسبة على التكلفة',
  'Cost 100 at 20% sells at 120.': 'تكلفة ١٠٠ بنسبة ٢٠٪ تُباع بـ ١٢٠.',
  'Gross margin %': 'هامش الربح الإجمالي ٪',
  'Cost 100 at 20% sells at 125.': 'تكلفة ١٠٠ بهامش ٢٠٪ تُباع بـ ١٢٥.',
  'Fixed amount ({0})': 'مبلغ ثابت ({0})',
  'Shared across the lines by their cost.': 'يوزَّع على البنود بحسب تكلفتها.',
  'Margin amount ({0})': 'مبلغ الهامش ({0})',
  'Margin (%)': 'الهامش (٪)',
  'Applies to every line. Give a line its own margin in the table.': 'ينطبق على كل البنود. يمكنك تحديد هامش خاص لأي بند في الجدول.',
  'Item': 'البند',
  'Unit cost ({0})': 'تكلفة الوحدة ({0})',
  'Line margin ({0})': 'هامش البند ({0})',
  'Sell per unit ({0})': 'سعر بيع الوحدة ({0})',
  'Line price ({0})': 'سعر البند ({0})',
  'Goes to': 'يُضاف إلى',
  'Line {0}: item': 'البند {0}: الوصف',
  'Line {0}: unit': 'البند {0}: الوحدة',
  'Line {0}: unit cost': 'البند {0}: تكلفة الوحدة',
  'Line {0}: own margin': 'البند {0}: هامش خاص',
  'Line {0}: sell per unit': 'البند {0}: سعر بيع الوحدة',
  'Line {0}: line price': 'البند {0}: سعر البند',
  'Line {0}: goes to': 'البند {0}: يُضاف إلى',
  'New estimate line': 'بند تقدير جديد',
  'Price: {0}': 'تسعير: {0}',
  'Add a line': 'إضافة بند',
  'Cost': 'التكلفة',
  'Selling price before VAT': 'سعر البيع قبل الضريبة',
  'Profit': 'الربح',
  'Gross margin {0}% · markup {1}%': 'هامش إجمالي {0}٪ · نسبة على التكلفة {1}٪',
  'VAT ({0}%)': 'ضريبة القيمة المضافة ({0}٪)',
  'Total with VAT': 'الإجمالي شامل الضريبة',
  '{0, plural, one {# line updates} other {# lines update}} an existing estimate line: it keeps the tender’s quantity and takes this cost and price. {1, plural, one {# line is} other {# lines are}} added as new.':
    '{0, plural, one {بند واحد يحدّث} two {بندان يحدّثان} few {# بنود تحدّث} many {# بنداً يحدّث} other {# بند يحدّث}} بنود تقدير قائمة: تبقى كمية المنافسة وتؤخذ هذه التكلفة والسعر. {1, plural, zero {لا بنود جديدة} one {ويُضاف بند واحد جديد} two {ويُضاف بندان جديدان} few {وتُضاف # بنود جديدة} many {ويُضاف # بنداً جديداً} other {ويُضاف # بند جديد}}.',
  'All lines are added to the estimate as new lines.': 'تُضاف جميع البنود إلى التقدير كبنود جديدة.',
  'Costs are before VAT. The estimate adds VAT from your tax profile and recalculates everything when it saves.':
    'التكاليف قبل الضريبة. يضيف التقدير الضريبة من ملف الضرائب لديك ويعيد حساب كل شيء عند الحفظ.',
  'Read from {0}.': 'قُرئ من {0}.',
  'Quantity × unit cost doesn’t match the line total on the quotation ({0}). Check it.': 'الكمية × تكلفة الوحدة لا تطابق إجمالي البند في عرض السعر ({0}). راجعه.',
  'No price was read. Enter the unit cost.': 'لم يُقرأ سعر. أدخل تكلفة الوحدة.',
  'No quantity was read, so 1 is used.': 'لم تُقرأ كمية، فاستُخدم ١.',
  'No priced lines were found in this file. Add the lines by hand below, or upload the Excel copy of the quotation.':
    'لم يُعثر على بنود مسعّرة في هذا الملف. أضف البنود يدوياً أدناه، أو ارفع نسخة Excel من عرض السعر.',
  'The lines don’t add up to the subtotal printed on the quotation ({0}). Check for a missed or misread line.':
    'مجموع البنود لا يساوي المجموع الفرعي المطبوع في عرض السعر ({0}). تحقق من بند فائت أو مقروء خطأً.',
  'The quotation doesn’t name a currency. Check the currency below.': 'لا يذكر عرض السعر عملة. تحقق من العملة أدناه.',
  'The quotation doesn’t say whether its prices include VAT. Check the VAT box below.': 'لا يذكر عرض السعر إن كانت أسعاره شاملة الضريبة. تحقق من خانة الضريبة أدناه.',
  'Enter what the line is.': 'أدخل وصف البند.',
  'Use a number above 0.': 'استخدم رقماً أكبر من ٠.',
  'Use a number such as 1250.00.': 'استخدم رقماً مثل ١٢٥٠٫٠٠.',
  'Use a number, or leave it empty.': 'استخدم رقماً أو اتركه فارغاً.',
  'Enter your margin. Use 0 for none.': 'أدخل هامشك. استخدم ٠ إن لم يكن هناك هامش.',
  'A gross margin must be below 100%.': 'يجب أن يكون هامش الربح الإجمالي أقل من ١٠٠٪.',
  'Enter the exchange rate.': 'أدخل سعر الصرف.',
  'Use a rate such as 15.': 'استخدم نسبة مثل ١٥.',
  'Enter the supplier’s name.': 'أدخل اسم المورد.',
  'Check the figures.': 'راجع الأرقام.',
  'We couldn’t add the quotation. Nothing in the estimate changed.': 'تعذّرت إضافة عرض السعر. لم يتغير شيء في التقدير.',

  // Server messages
  'Upload the quotation as a PDF, Excel (.xlsx), CSV, Word (.docx), text file or a photo (PNG or JPG).':
    'ارفع عرض السعر بصيغة PDF أو Excel (.xlsx) أو CSV أو Word (.docx) أو ملف نصي أو صورة (PNG أو JPG).',
  'We couldn’t read this file. Try the Excel or PDF copy of the quotation, or add the lines by hand.':
    'تعذّرت قراءة هذا الملف. جرّب نسخة Excel أو PDF من عرض السعر، أو أضف البنود يدوياً.',
  'Check the quotation lines: every line needs a description, a quantity and a unit cost.': 'راجع بنود عرض السعر: كل بند يحتاج وصفاً وكمية وتكلفة وحدة.',
  'Two quote lines point at the same estimate line. Choose one for each.': 'بندان من عرض السعر يشيران إلى بند التقدير نفسه. اختر بنداً واحداً لكل منهما.',
  'The uploaded quotation was not found for this bid': 'لم يُعثر على عرض السعر المرفوع لهذه المنافسة',
  'Supplier not found in this workspace': 'لم يُعثر على المورد في مساحة العمل هذه',
  'The gross margin must be below 100%': 'يجب أن يكون هامش الربح الإجمالي أقل من ١٠٠٪',
};
