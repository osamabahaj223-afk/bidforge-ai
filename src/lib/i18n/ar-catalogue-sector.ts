/**
 * Arabic screen text for the buyer type (government, private company, Aramco and oil and gas) and
 * the buyer checklist.
 *
 * Same status as the main catalogue: MACHINE-MADE, NOT YET REVIEWED by a native Arabic speaker
 * (docs/arabic-review.md). Merged into AR_CATALOGUE at load time. The buyer names, buyer type
 * descriptions and checklist wording come with their own Arabic from `lib/bid-sector/`, which is
 * machine-made too.
 */
export const AR_SECTOR: Record<string, string> = {
  'Buyer type': 'نوع المشتري',
  'Oil and gas buyer': 'المشتري في قطاع النفط والغاز',
  'Standard sections for the buyer type': 'الأقسام المعتادة لنوع المشتري',
  'Changes the checks, the suggested sections and what the AI writer is told. Written sections stay as they are.':
    'يغيّر الفحوصات والأقسام المقترحة وما يُبلَّغ به كاتب الذكاء الاصطناعي. وتبقى الأقسام المكتوبة كما هي.',
  'What {0} usually asks for': 'ما يطلبه {0} عادةً',
  'Offers go through: {0}': 'تُقدَّم العروض عبر: {0}',
  '{0, plural, one {# item is} other {# items are}} mentioned in the tender':
    '{0, plural, one {بند واحد مذكور} two {بندان مذكوران} few {# بنود مذكورة} many {# بندًا مذكورًا} other {# بند مذكور}} في كراسة المنافسة',
  'The tender mentions it: {0}, page {1}': 'تذكره كراسة المنافسة: {0}، الصفحة {1}',
  'Source:': 'المصدر:',
  'Source: common practice; check the tender documents.': 'المصدر: الممارسة الشائعة؛ راجع مستندات المنافسة.',
  'Buyer rule': 'قاعدة لدى المشتري',
  'Usually asked': 'يُطلب عادةً',
  'If the tender asks': 'إذا طلبته المنافسة',
  'A reminder list from published buyer pages and common practice, not legal advice. The buyer’s own RFP, bid slate invitation and contract schedules decide. BidForge is not connected with, approved by or certified by any buyer.':
    'قائمة تذكيرية من صفحات المشترين المنشورة والممارسة الشائعة، وليست استشارة قانونية. والمرجع هو كراسة طلب العروض لدى المشتري ودعوته لتقديم العطاء وملاحق العقد. ولا يرتبط BidForge بأي مشترٍ ولا يحمل اعتمادًا أو شهادة منه.',
  'Private company': 'شركة خاصة',
  'Other oil and gas': 'نفط وغاز (أخرى)',
  'Suggested for this buyer: {0}': 'المقترح لهذا المشتري: {0}',
};
