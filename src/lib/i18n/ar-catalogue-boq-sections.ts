/**
 * Arabic screen text for section headings in the estimate's BOQ lines (D-047).
 *
 * Same status as the main catalogue: MACHINE-MADE, NOT YET REVIEWED by a native Arabic speaker
 * (docs/arabic-review.md). Merged into AR_CATALOGUE at load time.
 */
export const AR_BOQ_SECTIONS: Record<string, string> = {
  'Add section': 'إضافة قسم',
  'Adds a heading row to group the lines under it, with its own subtotal': 'يضيف صف عنوان تُجمَّع تحته البنود، وله مجموع فرعي خاص به',
  'New section': 'قسم جديد',
  'Lines without a section': 'بنود بلا قسم',
  'Lines without a section: type a heading': 'بنود بلا قسم: اكتب عنواناً',
  'Section {0}: {1}': 'القسم {0}: {1}',
  'Section {0} heading': 'عنوان القسم {0}',
  '{0, plural, one {# line} other {# lines}}': '{0, plural, one {بند واحد} two {بندان} few {# بنود} many {# بنداً} other {# بند}}',
  'Subtotal shows after you calculate and save': 'يظهر المجموع الفرعي بعد الحساب والحفظ',
  'Add line here': 'إضافة بند هنا',
  'Move section up: {0}': 'نقل القسم إلى الأعلى: {0}',
  'Move section up': 'نقل القسم إلى الأعلى',
  'Move section down: {0}': 'نقل القسم إلى الأسفل: {0}',
  'Move section down': 'نقل القسم إلى الأسفل',
  'Remove heading {0} (its lines stay)': 'إزالة العنوان {0} (تبقى بنوده)',
  'Remove heading (its lines stay)': 'إزالة العنوان (تبقى بنوده)',
  'Line {0}: move to section': 'البند {0}: النقل إلى قسم',
  'Move to section…': 'نقل إلى قسم…',
  'Section: {0}': 'القسم: {0}',
};
