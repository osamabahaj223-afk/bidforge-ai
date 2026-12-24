import { formatLocalDate } from '@/lib/rich-document';
import type { OfferLanguage } from '@/lib/gulf-tender/proposal-sections';
import type { ProposalDocumentType, TemplateConfig } from '@/lib/types';

/**
 * Every fixed word an exported offer prints around its sections. An Arabic offer is Arabic from the
 * cover to the last page; a bilingual one shows both on headings and English on small print.
 */
export function exportLabels(language: OfferLanguage, documentType: ProposalDocumentType, dateFormat: TemplateConfig['dateFormat']) {
  const rtl = language === 'ar';
  const t = (en: string, ar: string) => (rtl ? ar : en);
  const both = (en: string, ar: string) => (rtl ? ar : language === 'bilingual' ? `${en} / ${ar}` : en);
  const commercial = documentType === 'commercial';
  const classes: Record<string, string> = { public: 'عام', internal: 'داخلي', confidential: 'سري', 'strictly confidential': 'سري للغاية', restricted: 'مقيد' };
  return {
    rtl,
    t,
    both,
    document: both(commercial ? 'Commercial Proposal' : 'Technical Proposal', commercial ? 'العرض المالي' : 'العرض الفني'),
    subtitle: commercial ? t('Prices, payment and commercial terms', 'الأسعار والدفعات والشروط المالية') : t('Scope, method, team and technical compliance', 'النطاق والمنهجية والفريق والالتزام الفني'),
    watermark: commercial
      ? t('DRAFT COMMERCIAL — NOT APPROVED FOR SUBMISSION (INTERNAL REVIEW ONLY)', 'مسودة العرض المالي، غير معتمدة للتقديم (للمراجعة الداخلية فقط)')
      : t('DRAFT TECHNICAL — NOT APPROVED FOR SUBMISSION (INTERNAL REVIEW ONLY)', 'مسودة العرض الفني، غير معتمدة للتقديم (للمراجعة الداخلية فقط)'),
    draftTag: t('DRAFT — NOT APPROVED', 'مسودة غير معتمدة'),
    emptySection: t('Section content pending review.', 'محتوى القسم قيد المراجعة.'),
    page: (n: number, total: number) => t(`Page ${n} of ${total}`, `الصفحة ${n} من ${total}`),
    classification: (value: string) => {
      const v = value.replace(/_/g, ' ').toLowerCase();
      return rtl ? (classes[v] ?? v) : v;
    },
    /** Arabic offers show the Gregorian date with its Hijri equivalent. */
    date: (iso: string) => {
      const d = new Date(iso);
      if (!rtl || Number.isNaN(d.getTime())) return formatLocalDate(iso, dateFormat, 'en');
      const f = (calendar: string) => new Intl.DateTimeFormat(`ar-SA-u-ca-${calendar}-nu-latn`, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d).replace(/\s*(هـ|م)$/, '').replace(/[\u200e\u200f]/g, '');
      return `${f('gregory')} م الموافق ${f('islamic-umalqura')} هـ`;
    },
  };
}

export type ExportLabels = ReturnType<typeof exportLabels>;
