import Decimal from 'decimal.js';
import type { StructureKey } from '@/lib/proposal-templates/structures';
import { amountInWords } from './amount-words';
import { draftNote } from './draft-notes';

/**
 * Writes each section of the government (EXPRO) and Aramco formats with the fields and table columns
 * its form asks for, in English or Arabic. Everything known about the bid is filled in; anything a
 * person must supply carries a confirmation marker, which holds final export. Nothing is guessed.
 *
 * Pure: figures come from the saved estimate and commercial model, never from a model.
 */

const M = '[NEEDS CONFIRMATION]';

export interface FormPriceLine {
  item: string;
  description: string;
  quantity: string;
  unit: string;
  unitRate: string;
  total: string;
  group?: string;
}

export interface FormContext {
  structure: StructureKey;
  documentType: 'technical' | 'commercial';
  lang: 'en' | 'ar';
  bid: { title: string; customerName: string; reference: string; deadline: string; duration: string; currency: string };
  company: { legalName: string; address: string; registrationId: string; taxId: string; email: string; phone: string } | null;
  /** Reference numbers of the company's saved documents, by document key. */
  documents: Record<string, { reference: string; expiry: string }>;
  offerValidityDays: number | null;
  bond: { pct: string; amount: string; validUntil: string };
  /** Priced lines; empty until an estimate is saved. */
  lines: FormPriceLine[];
  /** Set when the tender's BOQ and the saved estimate do not add up to the same figure. */
  boqMismatch: boolean;
  totals: { subtotal: string; discount: string; tax: string; total: string } | null;
  assumptions: string;
  exclusions: string;
  manpower: Array<{ title: string; headcount: number; months: string; monthlyRate: string }>;
  payments: Array<{ label: string; pct: string; amount: string; trigger: string }>;
  paymentTerms: { advancePct: string | null; retentionPct: string | null; paymentDays: number | null };
  subcontractors: Array<{ name: string; scope: string }>;
  /** Requirements a person placed in this section. */
  requirements: Array<{ code: string; text: string; source: string; response: string }>;
  /** Approved company knowledge that fits this section, already cited. */
  evidence: string[];
}

const cell = (v: string | number | null | undefined) => {
  const s = String(v ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ').trim();
  return s || M;
};
/** Like `cell`, but an empty value stays a dash: for columns that may rightly be blank. */
const soft = (v: string | number | null | undefined) => String(v ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ').trim() || '—';

function table(headers: string[], rows: string[][]): string[] {
  return [`| ${headers.join(' | ')} |`, `|${headers.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`), ''];
}

export function money(value: string): string {
  const [whole, dec = '00'] = new Decimal(value).toFixed(2).split('.');
  return `${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${dec}`;
}

/** Label of the row that carries the offer total. The exporter reads it back to catch stale prices. */
export const TOTAL_ROW = { en: 'Total tender price including VAT', ar: 'إجمالي سعر العطاء شامل ضريبة القيمة المضافة' } as const;

type Builder = (c: FormContext, t: (en: string, ar: string) => string) => string[];

const field = (t: (en: string, ar: string) => string) => [t('Information requested', 'المعلومات المطلوبة'), t('Tenderer response', 'إجابة مقدم العطاء')];
const question = (t: (en: string, ar: string) => string) => [t('Question', 'السؤال'), t('Tenderer response', 'إجابة مقدم العطاء')];

function requirementTable(c: FormContext, t: (en: string, ar: string) => string): string[] {
  if (c.requirements.length === 0) return [];
  return [
    `### ${t('Tender requirements answered here', 'متطلبات المنافسة التي يجيب عنها هذا القسم')}`,
    ...table(
      [t('No.', 'الرقم'), t('Requirement', 'المتطلب'), t('Our response', 'ردنا')],
      c.requirements.map((r) => [cell(r.code), `${cell(r.text)} ${r.source}`, cell(r.response)])
    ),
  ];
}

function evidenceList(c: FormContext, t: (en: string, ar: string) => string): string[] {
  return c.evidence.length ? [`### ${t('Supporting information', 'معلومات داعمة')}`, ...c.evidence.map((e) => `- ${e}`), ''] : [];
}

/** A form that is a list of points to answer. */
function points(c: FormContext, t: (en: string, ar: string) => string, list: Array<[string, string]>, headers = question(t)): string[] {
  return table(headers, list.map(([en, ar]) => [t(en, ar), M]));
}

function signature(c: FormContext, t: (en: string, ar: string) => string): string[] {
  const cr = c.documents.commercial_registration;
  return [
    `### ${t('Tenderer', 'مقدم العطاء')}`,
    ...table(field(t), [
      [t('Company', 'الشركة'), cell(c.company?.legalName)],
      [t('Signed by (name)', 'اسم الموقع'), M],
      [t('Title', 'المسمى الوظيفي'), M],
      [t('Business address', 'عنوان العمل'), cell(c.company?.address)],
      [t('License or registration No.', 'رقم الرخصة أو السجل'), cell(c.company?.registrationId || cr?.reference)],
      [t('License expiry date', 'تاريخ انتهاء الرخصة'), cell(cr?.expiry)],
      [t('Dun and Bradstreet No. (if any)', 'رقم Dun and Bradstreet (إن وجد)'), '—'],
      [t('Date', 'التاريخ'), M],
      [t('Signature and company stamp', 'التوقيع وختم الشركة'), '____________________________'],
    ]),
    t('Evidence of the signatory’s authority is attached.', 'مرفق ما يثبت تفويض الموقع.'),
    '',
    draftNote(
      c.lang,
      'If you bid as a joint venture, consortium or partnership, attach the authority signed by every member with their full names, and state that members are jointly and severally liable.',
      'في حال التضامن أو الائتلاف أو الشراكة، أرفق تفويضًا موقعًا من جميع الأعضاء بأسمائهم الكاملة، واذكر أنهم مسؤولون بالتضامن والتكافل.'
    ),
    '',
  ];
}

const validity = (c: FormContext, t: (en: string, ar: string) => string) =>
  c.offerValidityDays ? t(`${c.offerValidityDays} calendar days`, `${c.offerValidityDays} يومًا ميلاديًا`) : `${M} ${t('calendar days', 'يومًا ميلاديًا')}`;

function priceTotals(c: FormContext, t: (en: string, ar: string) => string): string[][] {
  if (!c.totals) return [];
  const rows = [[t('Subtotal', 'المجموع'), money(c.totals.subtotal)]];
  if (!new Decimal(c.totals.discount).isZero()) rows.push([t('Discount', 'الخصم'), `-${money(c.totals.discount)}`]);
  rows.push([t('VAT', 'ضريبة القيمة المضافة'), money(c.totals.tax)]);
  rows.push([`**${t(TOTAL_ROW.en, TOTAL_ROW.ar)}**`, `**${money(c.totals.total)}**`]);
  return rows;
}

/** Filling instructions are for the team, so they are draft notes and leave the document on approval. */
const NONE_HINT = (c: FormContext) => draftNote(c.lang, 'If there are none, write “None” in the table.', 'إن لم يوجد شيء فاكتب "لا يوجد" في الجدول.');

const inCommercial: [string, string] = ['Stated in the commercial offer', 'مذكورة في العرض المالي'];

const BUILDERS: Record<string, Builder> = {
  // ------------------------------------------------------------------ letters
  offer_letter: (c, t) => {
    const words = c.totals ? amountInWords(c.totals.total, c.bid.currency, c.lang) : null;
    return [
      `${t('To', 'إلى')}: **${c.bid.customerName}**`,
      '',
      `${t('Subject', 'الموضوع')}: **${c.bid.title}** (${c.bid.reference})`,
      '',
      t(
        `In reply to your request for proposals and its instructions to tenderers, we offer to supply everything needed to complete **${c.bid.title}**, under the terms of the tender documents and their addenda, at the prices in our price table.`,
        `استجابةً لطلب تقديم العروض وتعليماته، نتقدم بعرضنا لتوفير كل ما يلزم لإنجاز **${c.bid.title}** وفقًا لأحكام مستندات المنافسة وملحقاتها، وبالأسعار الواردة في جدول الأسعار المرفق.`
      ),
      '',
      ...(c.totals
        ? table([t('Offer price', 'سعر العرض'), `${t('Amount', 'المبلغ')} (${c.bid.currency})`], [
            [`**${t(TOTAL_ROW.en, TOTAL_ROW.ar)}**`, `**${money(c.totals.total)}**`],
            [t('Amount in words', 'المبلغ كتابةً'), words ?? M],
          ])
        : [`- ${M} ${t('Save the estimate, then write this letter again so it carries the price.', 'احفظ التسعير ثم أعد كتابة الخطاب ليتضمن السعر.')}`, '']),
      `### ${t('Our commitments', 'التزاماتنا')}`,
      `1. ${t('This is a firm offer. We will not withdraw it for', 'هذا عرض ثابت لا يحق لنا سحبه لمدة')} ${validity(c, t)} ${t('from the submission deadline, or until a contract is signed, whichever comes first.', 'من الموعد النهائي لتقديم العروض، أو حتى توقيع العقد، أيهما أسبق.')}`,
      `2. ${t('We have read the tender documents and their addenda, checked our quantities, prices and statements, and informed ourselves of the site and local conditions where they apply. Errors or omissions in this offer are our responsibility.', 'اطلعنا على مستندات المنافسة وملحقاتها، وراجعنا الكميات والأسعار والبيانات، ووقفنا على ظروف الموقع والظروف المحلية حيثما انطبق ذلك. ونتحمل مسؤولية أي خطأ أو سهو في هذا العرض.')}`,
      `3. ${t('If awarded, we will sign the contract and deliver it with the required insurance certificates and securities within the period the tender sets.', 'في حال الترسية نلتزم بتوقيع العقد وتسليمه مع شهادات التأمين والضمانات المطلوبة خلال المدة المحددة في المنافسة.')}`,
      `4. ${t('Every exception we take is stated in this offer. Any exception that is not written into the contract is void.', 'جميع استثناءاتنا مذكورة في هذا العرض، وأي استثناء لا يُدرج في العقد يُعد لاغيًا.')}`,
      `5. ${t('We have received and considered these addenda, by number:', 'استلمنا ملحقات التعديل الآتية بأرقامها وأخذناها في الاعتبار:')} ${M}`,
      '',
      ...signature(c, t),
    ];
  },
  technical_cover_letter: (c, t) => [
    `${t('To', 'إلى')}: **${c.bid.customerName}**`,
    '',
    `${t('Subject: technical offer for', 'الموضوع: العرض الفني لمشروع')} **${c.bid.title}** (${c.bid.reference})`,
    '',
    t(
      'We submit our technical offer for this tender. It follows the tender’s instructions and answers its technical forms. Prices appear only in the separate commercial offer.',
      'نتقدم بعرضنا الفني لهذه المنافسة وفقًا لتعليماتها ونماذجها الفنية. وترد الأسعار في العرض المالي المنفصل فقط.'
    ),
    '',
    `- ${t('Offer validity:', 'صلاحية العرض:')} ${validity(c, t)}`,
    `- ${t('Addenda received, by number:', 'ملحقات التعديل المستلمة بأرقامها:')} ${M}`,
    `- ${t('Contact person for this offer:', 'مسؤول التواصل لهذا العرض:')} ${M}`,
    '',
    ...signature(c, t),
  ],
  administrative_documents: (c, t) => {
    const docs: Array<[string, string, string]> = [
      ['commercial_registration', 'Commercial registration', 'السجل التجاري'],
      ['zakat_tax_certificate', 'Zakat and tax certificate', 'شهادة الزكاة والضريبة'],
      ['gosi_certificate', 'Social insurance (GOSI) certificate', 'شهادة التأمينات الاجتماعية'],
      ['chamber_membership', 'Chamber of Commerce membership', 'شهادة الاشتراك في الغرفة التجارية'],
      ['saudization_certificate', 'Saudization certificate', 'شهادة السعودة'],
      ['vat_registration', 'VAT registration', 'شهادة التسجيل في ضريبة القيمة المضافة'],
      ['classification_certificate', 'Classification certificate (where required)', 'شهادة التصنيف (عند الطلب)'],
    ];
    return table(
      [t('No.', 'الرقم'), t('Document', 'المستند'), t('Reference No.', 'الرقم المرجعي'), t('Valid until', 'صالح حتى')],
      docs.map(([key, en, ar], i) => [String(i + 1), t(en, ar), cell(c.documents[key]?.reference), soft(c.documents[key]?.expiry)])
    );
  },

  // ------------------------------------------------------------------ technical forms
  company_profile: (c, t) => {
    const yesNo = t('Yes / No, and % of turnover', 'نعم / لا، والنسبة من المبيعات');
    return [
      ...table(field(t), [
        [t('Full name of company', 'الاسم الكامل للشركة'), cell(c.company?.legalName)],
        [t('Registered office address', 'عنوان الشركة المسجل'), cell(c.company?.address)],
        [t('Date of registration', 'تاريخ التسجيل'), M],
        [t('KSA registration No.', 'رقم التسجيل في المملكة العربية السعودية'), cell(c.company?.registrationId || c.documents.commercial_registration?.reference)],
        [t('KSA classification class', 'فئة التصنيف في المملكة العربية السعودية'), cell(c.documents.classification_certificate?.reference)],
        [t('Minimum and maximum value for bidding', 'الحد الأدنى والأعلى لقيمة العطاء'), t(...inCommercial)],
        [t('International registration No. (if any)', 'رقم التسجيل الدولي (إن وجد)'), '—'],
        [t('Public or private company', 'شركة عامة أو خاصة'), M],
        [t('Nominated representative: name', 'الممثل المرشح: الاسم'), M],
        [t('Nominated representative: phone and email', 'الممثل المرشح: الهاتف والبريد الإلكتروني'), cell([c.company?.phone, c.company?.email].filter(Boolean).join(' / '))],
        [t('Company structure: corporation, subsidiary, division, or joint venture / consortium', 'نوع الشركة: مؤسسة أو شركة تابعة أو فرع أو مشروع مشترك / اتحاد شركات'), M],
        [t('Parent company: name, address, contact person, phone (if applicable)', 'الشركة الأم: الاسم والعنوان وجهة الاتصال والهاتف (إن وجدت)'), M],
        [t('Number of employees: total, management, non-manual, manual', 'عدد الموظفين: الإجمالي والإدارة وغير الحرفيين والحرفيين'), M],
        [t('Saudization level', 'مستوى السعودة'), cell(c.documents.saudization_certificate?.reference)],
      ]),
      `### ${t('Type of business', 'نوع الأعمال التجارية')}`,
      ...table(
        [t('Scope', 'النطاق'), yesNo],
        ([
          ['Civil construction', 'التشييد المدني'],
          ['Roads and highways', 'الطرق والطرق السريعة'],
          ['Manufacturing / fabrication', 'التصنيع / التجميع'],
          ['Buildings', 'المباني'],
          ['Mechanical / electrical', 'الأعمال الميكانيكية / الكهربائية'],
          ['Engineering / design', 'الهندسة / التصميم'],
          ['Consulting', 'الاستشارات'],
          ['Other', 'أخرى'],
        ] as Array<[string, string]>).map(([en, ar]) => [t(en, ar), M])
      ),
      ...evidenceList(c, t),
    ];
  },
  design_execution_plan: (c, t) => [
    ...table(
      [t('Item No.', 'الرقم'), t('Location of design office', 'موقع مكتب التصميم'), t('Provider', 'مقدم الخدمة'), t('Scope', 'النطاق'), t('Previous experience with tenderer', 'الخبرة السابقة مع مقدم العطاء')],
      [['1', M, M, M, M]]
    ),
    draftNote(c.lang, 'Provider: in-house, subsidiary company, or a second party (named). Scope: the design discipline.', 'مقدم الخدمة: داخلي أو شركة تابعة أو طرف ثانٍ (يُذكر اسمه). النطاق: تخصص التصميم.'),
    '',
    `### ${t('Methodology for the detailed design', 'منهجية إعداد التصميم التفصيلي')}`,
    `- ${M}`,
    '',
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],
  subcontractors: (c, t) => {
    const subs = c.subcontractors.length ? c.subcontractors : [{ name: '', scope: '' }];
    return [
      ...points(c, t, [
        ['1. How we identify, prequalify, evaluate and select subcontractors and suppliers', '1. كيفية تحديد المقاولين من الباطن والموردين وتأهيلهم وتقييمهم واختيارهم'],
        ['2. How we manage them during the work to keep schedule and quality', '2. كيفية إدارتهم أثناء التنفيذ لضمان الالتزام بالجدول الزمني والجودة'],
        ['3. Quality inspection, assurance, delivery, storage and distribution of materials and equipment', '3. فحص الجودة وضمانها وتسليم المواد والمعدات وتخزينها وتوزيعها'],
        ['4. Which of them work on the critical path, the risks and the planned mitigation', '4. من يعمل منهم على المسار الحرج، والمخاطر، وتدابير التخفيف المخطط لها'],
        ['5. How their contracts carry the terms of this tender', '5. كيفية توافق عقودهم مع شروط هذه المنافسة'],
      ]),
      `### ${t('Named subcontractors and suppliers', 'المتعاقدون من الباطن والموردون')}`,
      ...table(
        [t('No.', 'الرقم'), t('Name', 'الاسم'), t('Scope of works or supply', 'نطاق الأعمال أو التوريد'), t('Agreement value', 'قيمة الاتفاقية'), t('Agreement terms', 'شروط الاتفاقية'), t('Planned duration', 'المدة المخططة')],
        subs.map((s, i) => [String(i + 1), cell(s.name), cell(s.scope), t(...inCommercial), M, M])
      ),
      `### ${t('Form F-1: Lower-Tier Experience Statement (one for each company above)', 'النموذج و-1: بيان مؤهلات الخبرة من المستوى الأدنى (لكل شركة مذكورة أعلاه)')}`,
      ...points(c, t, [
        ['Employees: total, non-manual and manual, with the number and % of Saudi nationals', 'الموظفون: الإجمالي وغير الحرفيين والحرفيين، مع عدد السعوديين ونسبتهم'],
        ['Scopes of work that make up 70% of turnover', 'نطاقات الأعمال التي تمثل 70% من المبيعات'],
        ['Basis of selection', 'أساس الاختيار'],
        ['Health and safety policy, and how it is audited', 'سياسة الصحة والسلامة وكيفية تدقيقها'],
        ['Accredited quality management system, and how it is audited', 'نظام إدارة جودة معتمد وكيفية تدقيقه'],
        ['Products or materials made in KSA or imported, with the source', 'المنتجات أو المواد المصنعة في المملكة أو المستوردة ومصدرها'],
        ['Projects with us in the last five years, and years of similar work', 'المشاريع معنا خلال آخر خمس سنوات، وسنوات العمل المماثل'],
        ['Excluded by a government entity in the last ten years', 'هل سبق استبعادها من جهة حكومية خلال آخر عشر سنوات'],
      ], field(t)),
      ...table(
        [t('Project name', 'اسم المشروع'), t('Award date', 'تاريخ الترسية'), t('Completion date', 'تاريخ الإنجاز'), t('Owner or main contractor, contact and phone', 'المالك أو المقاول الرئيسي وجهة الاتصال والهاتف')],
        [[M, M, M, M]]
      ),
      ...requirementTable(c, t),
    ];
  },
  project_schedule: (c, t) => [
    ...table([t('Contract dates', 'تواريخ العقد'), t('Value', 'القيمة')], [
      [t('Contract duration', 'مدة العقد'), cell(c.bid.duration)],
      [t('Proposed start', 'تاريخ البدء المقترح'), M],
    ]),
    `### ${t('Preliminary contract schedule', 'الجدول الزمني الأولي للعقد')}`,
    ...table(
      [t('No.', 'الرقم'), t('Contract milestone or critical activity', 'المرحلة أو النشاط الحرج'), t('Start', 'البداية'), t('Finish', 'النهاية'), t('Depends on', 'يعتمد على')],
      (c.payments.length ? c.payments.map((p) => p.label) : ['', '', '']).map((label, i) => [String(i + 1), cell(label), M, M, '—'])
    ),
    `### ${t('Three problem areas that may affect completion', 'ثلاثة مجالات قد تؤثر في إنجاز العقد')}`,
    ...table(
      [t('No.', 'الرقم'), t('Risk', 'الخطر'), t('Proposed resolution', 'الحل المقترح'), t('Contingency in the schedule', 'الاحتياطي في الجدول الزمني')],
      ['1', '2', '3'].map((n) => [n, M, M, M])
    ),
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],
  resource_manpower_plan: (c, t) => {
    const months = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const roles = c.manpower.length ? c.manpower : [];
    const rows = roles.map((r) => {
      const n = Math.min(12, Math.max(0, Math.ceil(Number(r.months) || 0)));
      return [cell(r.title), ...months.map((_, i) => (i < n ? String(r.headcount) : '—'))];
    });
    return [
      t('Number of people assigned in each month of the contract.', 'عدد الأشخاص المكلفين في كل شهر من أشهر العقد.'),
      '',
      ...table(
        [t('Resource category (months 1 to 12)', 'فئة الموظف (الأشهر 1 إلى 12)'), ...months],
        [
          ...(rows.length ? rows : [[`${t('Non-manual position', 'وظيفة غير حرفية')} ${M}`, ...months.map(() => '—')]]),
          [`${t('Trades (list, or state none)', 'الحرفيون (تُذكر الفئات أو لا يوجد)')} ${M}`, ...months.map(() => '—')],
        ]
      ),
      ...(roles.length
        ? [draftNote(c.lang, 'The months come from the manpower table, counted from month 1. Move people to the months they work in, and add any months after 12.', 'الأشهر مأخوذة من جدول القوى العاملة وتبدأ من الشهر الأول. عدّلها حسب أشهر العمل الفعلية وأضف ما بعد الشهر 12.'), '']
        : []),
      `### ${t('Planned workforce percentages', 'النسب المتوقعة للعاملين')}`,
      ...table(
        [t('Group', 'الفئة'), t('Non-manual %', 'غير الحرفيين %'), t('Manual %', 'الحرفيون %'), t('Comments', 'ملاحظات')],
        ([
          ['Saudi nationals', 'مواطنون سعوديون'],
          ['International workers', 'عمال دوليون'],
          ['Expatriate workers', 'عمال أجانب'],
        ] as Array<[string, string]>).map(([en, ar]) => [t(en, ar), M, M, '—'])
      ),
      `- ${t('Hours worked per day, manual:', 'ساعات العمل اليومية للحرفيين:')} ${M}`,
      `- ${t('Hours worked per day, non-manual:', 'ساعات العمل اليومية لغير الحرفيين:')} ${M}`,
      '',
      ...requirementTable(c, t),
    ];
  },
  saudization_plan: (c, t) => [
    `### ${t('Policies for hiring and developing Saudi nationals', 'سياسات توظيف المواطنين السعوديين وتطويرهم')}`,
    `- ${M}`,
    '',
    `### ${t('(1) Target roles for Saudi nationals', '(1) الأدوار المستهدفة للمواطنين السعوديين')}`,
    ...table([t('Role', 'الدور'), t('Filled by an existing employee or a new hire', 'يشغله موظف حالي أو تعيين جديد')], c.manpower.length ? c.manpower.map((m) => [cell(m.title), M]) : [[M, M]]),
    `### ${t('(2) Saudi-made products and goods', '(2) المنتجات والسلع المصنعة في السعودية')}`,
    ...table([t('Goods', 'السلع'), t('Manufacturer', 'الشركة المصنعة'), t('Manufacturing location', 'موقع التصنيع'), t('Approximate value', 'القيمة التقريبية')], [[M, M, M, t(...inCommercial)]]),
    `### ${t('(3) and (4) Saudi carriers', '(3) و(4) الناقلات السعودية')}`,
    ...points(c, t, [
      ['Use of Saudi Arabian Airlines for passengers and freight', 'استخدام الخطوط الجوية العربية السعودية لنقل الركاب والبضائع'],
      ['Use of Saudi-flag ships for marine transport', 'استخدام السفن السعودية للنقل البحري'],
    ], field(t)),
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],
  project_management: (c, t) => [
    `### ${t('Part 1: Project organization', 'الجزء الأول: الهيكل التنظيمي للمشروع')}`,
    ...table(
      [t('Position', 'الوظيفة'), t('Number', 'العدد'), t('Office or site', 'المكتب أو الموقع'), t('Reports to', 'يتبع')],
      c.manpower.length ? c.manpower.map((m) => [cell(m.title), String(m.headcount), M, M]) : [[M, M, M, M]]
    ),
    ...points(c, t, [
      ['Lines of authority, responsibility and communication', 'خطوط الصلاحية والمسؤولية والاتصال'],
      ['How the office and the site work together', 'آلية العمل بين المكتب والموقع'],
      ['How the work is monitored and controlled', 'إجراءات متابعة الأعمال ومراقبتها'],
    ]),
    `### ${t('Part 2: Work plan', 'الجزء الثاني: خطة العمل')}`,
    ...points(c, t, [
      ['Compliance with the client’s procedures', 'الامتثال لإجراءات الجهة'],
      ['Detailed design and engineering', 'الأعمال الهندسية وأعمال التصميم التفصيلي'],
      ['Procurement and manufacture', 'الشراء والتصنيع'],
      ['Mobilization of people, equipment and materials, with permits and dates', 'حشد الأفراد والمعدات والمواد مع التصاريح والتواريخ'],
      ['Site set-up and access', 'تجهيز الموقع والوصول إليه'],
      ['Execution of the work through to handover', 'تنفيذ الأعمال حتى التسليم'],
    ]),
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],
  hse_plan: (c, t) => {
    // The Form L letters belong to the government (EXPRO) forms; company buyers get plain headings.
    const gov = c.structure === 'government';
    const y = [t('Year 1', 'السنة 1'), t('Year 2', 'السنة 2'), t('Year 3', 'السنة 3')];
    const stats: Array<[string, string]> = [
      ['Lost workday cases', 'حالات أيام العمل المفقودة'],
      ['Restricted workday cases', 'حالات أيام العمل المقيدة'],
      ['Medical attention only', 'حالات الرعاية الطبية فقط'],
      ['Fatalities', 'الوفيات'],
      ['Hours worked', 'ساعات العمل'],
    ];
    return [
      gov ? `### ${t('Form L: documents submitted', 'النموذج ل: الوثائق المقدمة')}` : `### ${t('HSE documents submitted', 'وثائق الصحة والسلامة والبيئة المقدمة')}`,
      ...points(c, t, [
        ['1. Written safety program', '1. برنامج السلامة المكتوب'],
        ['2. Safety and environmental accreditation from a second party', '2. اعتماد السلامة والبيئة من طرف ثانٍ'],
        ['3. Orientation program for new hires', '3. برنامج تهيئة الموظفين الجدد'],
        ['4. Program for new or promoted foremen', '4. برنامج المراقبين الجدد أو المترقين'],
        ['5. Risk assessment for this contract', '5. تقييم المخاطر لهذا العقد'],
        ...(gov ? [] : ([['6. ISO 45001 certificate, or a description of the safety management system', '6. شهادة ISO 45001 أو وصف نظام إدارة السلامة']] as Array<[string, string]>)),
      ], [t('Document', 'الوثيقة'), t('Attached (reference) or not applicable', 'مرفق (المرجع) أو لا ينطبق')]),
      gov ? `### ${t('Form L-1: safety performance, three most recent years', 'النموذج ل-1: أداء السلامة لآخر ثلاث سنوات')}` : `### ${t('Safety performance, three most recent years', 'أداء السلامة لآخر ثلاث سنوات')}`,
      ...table([t('Our company', 'شركتنا'), ...y], stats.map(([en, ar]) => [t(en, ar), M, M, M])),
      ...table([t('Subcontractors under our direction', 'المقاولون من الباطن تحت إدارتنا'), ...y], stats.map(([en, ar]) => [t(en, ar), M, M, M])),
      gov ? `### ${t('Form L-1: questionnaire', 'النموذج ل-1: الاستبيان')}` : `### ${t('Safety questionnaire', 'استبيان السلامة')}`,
      ...points(c, t, [
        ['Description of each fatality, ours and subcontractors’ (or none)', 'وصف كل حالة وفاة لدينا أو لدى المقاولين من الباطن (أو لا يوجد)'],
        ['Who receives accident reports, and how often', 'من يتلقى تقارير الحوادث ومعدل إرسالها'],
        ['Site safety meetings and how often', 'اجتماعات السلامة في الموقع ومعدلها'],
        ['Project safety inspections: who and how often', 'عمليات تفتيش السلامة: من يجريها ومعدلها'],
        ['How accident records and costs are kept and reported', 'كيفية حفظ سجلات الحوادث وتكاليفها والإبلاغ عنها'],
        ['Key safety and health people for this project, with positions', 'الأشخاص الرئيسيون للسلامة والصحة في المشروع ووظائفهم'],
        ['Toolbox safety meetings and how often', 'اجتماعات السلامة القصيرة مع العمال ومعدلها'],
        ['Written hazard communication program and safety data sheets', 'برنامج مكتوب للتوعية بالمخاطر وصحائف بيانات السلامة'],
        ['Three client references: name, address, phone', 'ثلاثة عملاء مرجعيين: الاسم والعنوان والهاتف'],
      ]),
      ...requirementTable(c, t),
      ...evidenceList(c, t),
    ];
  },
  team_cvs: (c, t) => {
    const roles = c.manpower.length ? c.manpower.map((m) => m.title) : [t('Project Manager', 'مدير المشروع'), t('Quality Manager', 'مدير ضبط الجودة')];
    return [
      ...table(
        [t('CV No.', 'رقم السيرة'), t('Position', 'الوظيفة'), t('Years of relevant experience', 'سنوات الخبرة ذات الصلة'), t('Degree', 'المؤهل الأكاديمي'), t('Proposed individual', 'الشخص المقترح'), t('Employee or subcontractor', 'موظف أو متعاقد من الباطن')],
        roles.map((r, i) => [String(i + 1), cell(r), M, M, M, M])
      ),
      `### ${t('Resume layout, one for each person (two pages at most)', 'نموذج السيرة الذاتية لكل شخص (صفحتان كحد أقصى)')}`,
      ...points(c, t, [
        ['a. Full name', 'أ. الاسم الكامل'],
        ['b. Current employer', 'ب. صاحب العمل الحالي'],
        ['c. Nationality and residence permit validity', 'ج. الجنسية وصلاحية الإقامة'],
        ['d. Qualifications: title, year, issuing body', 'د. المؤهلات: المؤهل والسنة وجهة الإصدار'],
        ['e. Professional memberships', 'هـ. العضويات المهنية'],
        ['f. Current position and time in it', 'و. الوظيفة الحالية ومدتها'],
        ['g. Relevant experience (half a page)', 'ز. الخبرة ذات الصلة (نصف صفحة)'],
        ['h. Employment history: employer, country, dates, role', 'ح. الوظائف السابقة: صاحب العمل والدولة والتواريخ والدور'],
      ], field(t)),
      ...requirementTable(c, t),
      ...evidenceList(c, t),
    ];
  },
  quality_assurance: (c, t) => [
    ...points(c, t, [
      ['Responsibilities of everyone in the quality process', 'مسؤوليات جميع المشاركين في عملية الجودة'],
      ['Quality managers and engineers who report to the project manager', 'مديرو الجودة ومهندسوها التابعون لمدير المشروع'],
      ['Policies and procedures that keep the work to the quality and contract requirements', 'السياسات والإجراءات التي تضمن مطابقة الأعمال لمتطلبات الجودة والعقد'],
      ['Quality audits and approvals by clients or independent bodies in the last four years', 'عمليات تدقيق الجودة والاعتمادات من عملاء أو جهات مستقلة خلال آخر أربع سنوات'],
      ['Non-conformance process, including telling the client', 'إجراءات عدم المطابقة بما فيها إخطار العميل'],
      ['Typical inspection and test plan, with the client’s notice period', 'خطة التفتيش والاختبار النموذجية مع فترة إخطار العميل'],
      ['ISO 9001 or other certificate, and its scope', 'شهادة ISO 9001 أو غيرها ونطاقها'],
    ]),
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],
  technical_architecture: (c, t) => [
    t('Technical data that shows how we understand the requirements and what we will deliver.', 'البيانات الفنية التي توضح فهمنا للمتطلبات وما سنقدمه.'),
    '',
    ...requirementTable(c, t),
    ...evidenceList(c, t),
    `### ${t('Technical data schedule', 'جدول البيانات الفنية')}`,
    ...table(
      [t('No.', 'الرقم'), t('System, product or deliverable', 'النظام أو المنتج أو المخرج'), t('Specification or standard', 'المواصفة أو المعيار'), t('Data sheet or drawing reference', 'مرجع صحيفة البيانات أو المخطط')],
      [['1', M, M, M]]
    ),
    ...points(c, t, [
      ['Submittal matrix: drawings and documents to be produced, with dates', 'مصفوفة التقديمات: المخططات والوثائق المطلوب إعدادها وتواريخها'],
      ['Spare parts included in the offer (or none)', 'قطع الغيار المشمولة في العرض (أو لا يوجد)'],
    ]),
  ],
  miscellaneous_requirements: (c, t) => [
    ...points(c, t, [
      ['1. Space we need for our facilities, and where', '1. المساحة المطلوبة لمرافقنا وموقعها'],
      ['2a. Programs and databases for each activity', '2أ. البرامج وقواعد البيانات لكل نشاط'],
      ['2b. Computer hardware at each work location', '2ب. أجهزة الحاسب في كل موقع عمل'],
      ['3. Group management agreement (joint venture, consortium or partnership)', '3. اتفاقية إدارة المجموعة (تضامن أو ائتلاف أو شراكة)'],
    ]),
    ...requirementTable(c, t),
  ],
  workers_welfare: (c, t) => [
    ...points(c, t, [
      ['Address and size of the accommodation available', 'عنوان السكن المتاح وسعته'],
      ['People per room: junior workers', 'عدد الأشخاص في الغرفة: العمال المبتدئون'],
      ['People per room: senior workers', 'عدد الأشخاص في الغرفة: العمال الرئيسيون'],
      ['Recreational facilities', 'المرافق الترفيهية'],
      ['Specifications and standards of worker transport', 'مواصفات ومعايير نقل العمال'],
      ['Other facilities in the camps', 'المرافق الأخرى في السكن'],
      ['Standard working hours', 'ساعات العمل المعتادة'],
      ['Standard personal protective clothing', 'ملابس الحماية الشخصية المعتادة'],
      ['Other welfare provisions, such as medical services', 'أوجه الرعاية الأخرى مثل الخدمات الطبية'],
      ['How catering and accommodation meet the needs of different nationalities', 'كيفية تلبية احتياجات الجنسيات المختلفة في الطعام والسكن'],
    ]),
    ...requirementTable(c, t),
  ],
  environmental_compliance: (c, t) => [
    ...points(c, t, [
      ['1. Written corporate environmental policy', '1. السياسة البيئية المكتوبة للشركة'],
      ['3. Environmental incidents, offences, penalties or orders in the last five years (or none)', '3. الحوادث أو المخالفات أو الغرامات أو الأوامر البيئية خلال آخر خمس سنوات (أو لا يوجد)'],
      ['4. Environmental permits to be obtained, by agency', '4. التصاريح البيئية المطلوبة حسب الجهة'],
      ['5. Environmental management system: certificate, responsibilities and training', '5. نظام الإدارة البيئية: الشهادة والمسؤوليات والتدريب'],
      ['6. Procedures for hazardous materials, waste and spills', '6. إجراءات المواد الخطرة والنفايات والانسكابات'],
      ['7. Preliminary environmental management plan', '7. خطة الإدارة البيئية الأولية'],
      ['8. How the plan and system are audited, inside and outside the company', '8. كيفية تدقيق الخطة والنظام داخليًا وخارجيًا'],
    ]),
    `### ${t('2. Work under environmental regulators in the last five years', '2. الأعمال الخاضعة لجهات تنظيمية بيئية خلال آخر خمس سنوات')}`,
    ...table([t('Client name and address', 'اسم العميل وعنوانه'), t('Work description', 'وصف العمل'), t('Location', 'الموقع'), t('Duration', 'المدة'), t('Agencies involved', 'الجهات المعنية')], [[M, M, M, M, M]]),
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],
  importation_materials_plan: (c, t) => [
    draftNote(c.lang, 'If everything is bought inside Saudi Arabia, replace this table with a statement that nothing is imported.', 'إذا كانت جميع المشتريات من داخل المملكة فاستبدل هذا الجدول بعبارة تفيد بعدم استيراد أي مواد أو معدات.'),
    '',
    ...table(
      [t('Reference', 'المرجع'), t('Product (material or equipment)', 'المنتج (المواد أو المعدات)'), t('Manufacturer / supplier', 'الجهة المصنعة / المورد'), t('Manufacturing location (city, country)', 'موقع التصنيع (المدينة، الدولة)'), t('Port of arrival to KSA', 'ميناء الوصول إلى المملكة'), t('Lead time (weeks)', 'مدة التوريد (بالأسابيع)')],
      [['1', M, M, M, M, M]]
    ),
    ...points(c, t, [
      ['1. Key people and organization for logistics and importation', '1. الأفراد الرئيسيون والهيكل التنظيمي للخدمات اللوجستية والاستيراد'],
      ['2. Proposed customs clearance and freight forwarding subcontractors', '2. مقاولو الباطن للتخليص الجمركي وشحن البضائع'],
      ['3. Laydown and storage requirements and locations', '3. متطلبات التخزين ومواقعه'],
      ['4. Material inspection and receiving, from factory to site', '4. فحص المواد واستلامها من المصنع إلى الموقع'],
      ['5. Surplus or non-conforming materials', '5. المواد الزائدة أو غير المطابقة'],
      ['6. Tracking and reporting', '6. المتابعة والتقارير'],
    ]),
    ...requirementTable(c, t),
  ],
  alternative_materials: (c, t) => [
    t('Our base offer complies with the tender. Alternatives are listed separately below.', 'عرضنا الأساسي ملتزم بمتطلبات المنافسة، وتُدرج البدائل أدناه على حدة.'),
    '',
    NONE_HINT(c),
    '',
    ...table(
      [t('ITT reference', 'المرجع في مستندات الدعوة'), t('Specified product or approved equal', 'المنتج المحدد أو المكافئ المعتمد'), t('Proposed product and manufacturer', 'المنتج والشركة المصنعة المقترحة'), t('Benefit (schedule, quality)', 'المنفعة (الجدول الزمني، الجودة)')],
      [[M, M, M, M]]
    ),
    t('Any price effect is stated in the commercial offer.', 'يُذكر أي أثر على السعر في العرض المالي.'),
    '',
  ],
  deviations_register: (c, t) => deviations(c, t, false),
  commercial_deviations: (c, t) => deviations(c, t, true),

  // ------------------------------------------------------------------ commercial forms
  priced_boq: (c, t) => {
    const aramco = c.structure === 'aramco';
    const cur = c.bid.currency;
    if (!c.totals || c.lines.length === 0) {
      return [`- ${M} ${t('No priced items are saved yet. Complete the pricing step, then write this section again.', 'لا توجد بنود مسعرة محفوظة بعد. أكمل خطوة التسعير ثم أعد كتابة هذا القسم.')}`, ''];
    }
    const words = amountInWords(c.totals.total, cur, c.lang);
    const groups = [...new Set(c.lines.map((l) => l.group?.trim() ?? ''))];
    const headers = [
      aramco ? t('Line item', 'البند') : t('Pay item', 'بند الدفع'),
      t('Description', 'التعريف'),
      t('Quantity', 'الكمية'),
      t('Unit', 'الوحدة'),
      `${aramco ? t('Price', 'السعر') : t('Unit rate', 'سعر الوحدة')} (${cur})`,
      `${aramco ? t('Extended price', 'السعر الممتد') : t('Total', 'الإجمالي')} (${cur})`,
    ];
    const rows: string[][] = [];
    for (const g of groups) {
      const lines = c.lines.filter((l) => (l.group?.trim() ?? '') === g);
      if (g) rows.push(['—', `**${cell(g)}**`, '—', '—', '—', '—']);
      for (const l of lines) {
        const priced = new Decimal(l.total || '0').gt(0);
        rows.push([cell(l.item), cell(l.description), cell(l.quantity), cell(l.unit), priced ? money(l.unitRate) : M, priced ? money(l.total) : M]);
      }
      if (g && groups.length > 1) {
        rows.push(['—', `**${t('Total for', 'إجمالي')} ${cell(g)}**`, '—', '—', '—', `**${money(lines.reduce((s, l) => s.plus(l.total || '0'), new Decimal(0)).toFixed(2))}**`]);
      }
    }
    return [
      ...(c.boqMismatch
        ? [`- ${M} ${t('The tender’s BOQ and the saved estimate add up to different figures. This table shows the estimate. Bring the two into line before submission.', 'مجموع جدول الكميات يختلف عن التسعير المحفوظ. يعرض هذا الجدول التسعير، ويجب مطابقتهما قبل التقديم.')}`, '']
        : []),
      ...table(headers, rows),
      `### ${t('Offer total', 'إجمالي العرض')}`,
      ...table([t('Item', 'البند'), `${t('Amount', 'المبلغ')} (${cur})`], [...priceTotals(c, t), [t('Total in words', 'الإجمالي كتابةً'), words ?? M]]),
      ...(aramco
        ? []
        : [
            t('Every pay item is priced. These rates also value changes and variations whose scope matches the item.', 'جميع بنود الدفع مسعرة، وتُستخدم هذه الأسعار أيضًا لتقييم التغييرات التي يطابق نطاقها وصف البند.'),
            '',
          ]),
    ];
  },
  method_of_measurement: (c, t) => [
    `- ${t('The quantities and unit rates in Form A are measured under this standard method of measurement, as named in the tender:', 'قيست الكميات وأسعار الوحدات في النموذج أ وفق طريقة القياس المعيارية الآتية المحددة في المنافسة:')} ${M}`,
    `- ${t('Where the tender names no method, each item is measured in the unit shown in Form A.', 'إذا لم تحدد المنافسة طريقة قياس، يُقاس كل بند بالوحدة المبينة في النموذج أ.')}`,
    `- ${t('Clarifications requested during the tender period (or none):', 'الاستفسارات المقدمة خلال فترة المنافسة (أو لا يوجد):')} ${M}`,
    '',
  ],
  change_rates: (c, t) => {
    const cur = c.bid.currency;
    const labour = c.lines.filter((l) => /^(hour|hr|hrs|hours|ساعة)$/i.test(l.unit.trim()));
    return [
      t('Rates for day work and time-related changes. They include overheads, travel, accommodation, insurance and employment costs.', 'أسعار العمل اليومي والتغييرات المرتبطة بالوقت، وتشمل النفقات العامة والسفر والإقامة والتأمين وتكاليف التوظيف.'),
      '',
      ...(c.structure === 'government'
        ? [draftNote(c.lang, 'Form C asks for rates without profit or margin. The rates in the estimate are selling rates, so check each one before confirming it.', 'يطلب النموذج ج أسعارًا دون ربح أو هامش، بينما أسعار التسعير هي أسعار بيع، فراجع كل سعر قبل تأكيده.'), '']
        : []),
      `### ${t('Craft and labor rates', 'أسعار الأعمال الحرفية والعمال')}`,
      ...table(
        [t('No.', 'الرقم'), t('Labor category', 'فئة العمل'), t('Labor classification', 'فئة العامل'), `${t('Hourly rate', 'سعر الساعة')} (${cur})`],
        labour.length ? labour.map((l, i) => [String(i + 1), t('Services', 'خدمات'), cell(l.description), `${money(l.unitRate)} ${M}`]) : [['1', M, M, M]]
      ),
      `### ${t('Design rates', 'أسعار التصميم')}`,
      ...table(
        [t('No.', 'الرقم'), t('Design category', 'فئة التصميم'), t('Home office location', 'موقع المكتب الرئيسي'), `${t('Home office hourly rate', 'سعر الساعة في المكتب الرئيسي')} (${cur})`, `${t('Hourly rate at jobsite', 'سعر الساعة في موقع العمل')} (${cur})`],
        c.manpower.length ? c.manpower.map((m, i) => [String(i + 1), cell(m.title), M, M, M]) : [['1', M, M, M, M]]
      ),
    ];
  },
  equipment_list: (c, t) => {
    const months = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const cur = c.bid.currency;
    return [
      ...table(
        [t('Equipment type', 'نوع المعدة'), t('Current location', 'الموقع الحالي'), t('Owned (a), hired (b) or to buy (c)', 'مملوكة (أ) أو مستأجرة (ب) أو ستُشترى (ج)'), t('Mobilization date', 'تاريخ النقل إلى الموقع'), `${t('Mobilization cost', 'تكلفة النقل إلى الموقع')} (${cur})`, `${t('Demobilization cost', 'تكلفة الإخلاء')} (${cur})`, `${t('Weekly rate', 'السعر الأسبوعي')} (${cur})`],
        [[M, M, M, M, M, M, M]]
      ),
      `### ${t('Equipment on site by month after award', 'المعدات في الموقع حسب الشهر بعد الترسية')}`,
      ...table([t('Equipment type (months 1 to 12)', 'نوع المعدة (الأشهر 1 إلى 12)'), ...months], [[M, ...months.map(() => '—')]]),
    ];
  },
  company_financials: (c, t) => {
    const cur = c.bid.currency;
    return [
      ...table(field(t), [
        [`${t('Present net worth', 'صافي القيمة الحالية')} (${cur})`, M],
        [`${t('Annual sales volume, last year', 'حجم المبيعات السنوية، السنة الأخيرة')} (${cur})`, M],
        [`${t('Annual sales volume, one year earlier', 'حجم المبيعات السنوية، السنة السابقة')} (${cur})`, M],
        [`${t('Annual sales volume, two years earlier', 'حجم المبيعات السنوية، قبل سنتين')} (${cur})`, M],
        [t('Banking reference: name, position, phone', 'المرجع المصرفي: الاسم والوظيفة والهاتف'), M],
        [t('Performance bond: can you furnish one, maximum value, provider and contact', 'ضمان الأداء: إمكانية تقديمه وأعلى قيمة والكفيل وجهة الاتصال'), M],
        [t('Bank guarantee or letter of credit: maximum value, bank and contact', 'الضمان البنكي أو الاعتماد المستندي: أعلى قيمة والبنك وجهة الاتصال'), M],
        [t('Audited financial statements for the last three years (attached, or the reason)', 'القوائم المالية المدققة لآخر ثلاث سنوات (مرفقة أو يُذكر السبب)'), M],
      ]),
      draftNote(c.lang, 'In a joint venture, partnership or consortium, each member completes this table.', 'في حال التضامن أو الشراكة أو الائتلاف يعبئ كل عضو هذا الجدول.'),
      '',
    ];
  },
  bid_bond: (c, t) =>
    table(field(t), [
      [t('Security reference No.', 'الرقم المرجعي للضمان'), cell(c.documents.initial_guarantee?.reference)],
      [t('Issuing bank or institution', 'اسم البنك أو المؤسسة المصدرة'), M],
      [`${t('Amount', 'المبلغ')} (${c.bid.currency})`, c.bond.amount ? cell(/^\d+(\.\d+)?$/.test(c.bond.amount) ? money(c.bond.amount) : c.bond.amount) : M],
      [t('Percentage of the offer', 'النسبة من قيمة العرض'), c.bond.pct ? `${c.bond.pct}%` : M],
      [t('Valid until', 'صالح حتى'), cell(c.bond.validUntil)],
    ]),
  commercial_payment_milestones: (c, t) => {
    const cur = c.bid.currency;
    const terms = [
      c.paymentTerms.advancePct ? `- ${t('Advance payment:', 'الدفعة المقدمة:')} ${c.paymentTerms.advancePct}%` : null,
      c.paymentTerms.retentionPct ? `- ${t('Retention:', 'المحتجز:')} ${c.paymentTerms.retentionPct}%` : null,
      c.paymentTerms.paymentDays !== null ? `- ${t('Payment period:', 'مدة السداد:')} ${c.paymentTerms.paymentDays} ${t('days', 'يومًا')}` : null,
    ].filter((x): x is string => x !== null);
    let running = new Decimal(0);
    const agreed = c.payments.length || c.structure !== 'government'
      ? [
          `### ${t('Payment milestones', 'مراحل الدفع')}`,
          ...table(
            [t('Milestone', 'المرحلة'), '%', t('When', 'موعد الاستحقاق'), `${t('Amount', 'المبلغ')} (${cur})`, `${t('Cumulative amount', 'المبلغ التراكمي')} (${cur})`],
            c.payments.length === 0 ? [[M, M, M, M, M]] : c.payments.map((p) => {
              running = running.plus(p.amount);
              return [cell(p.label), cell(p.pct), soft(p.trigger), money(p.amount), money(running.toFixed(2))];
            })
          ),
        ]
      : [];
    const monthly =
      c.structure === 'government'
        ? [
            `### ${t('Estimated monthly billings', 'الفواتير الشهرية المقدرة')}`,
            ...table(
              [t('Month after notice to proceed', 'الشهر بعد إشعار المباشرة'), `${t('(a) Preliminary and overhead', '(أ) البنود الأولية والعامة')} (${cur})`, `${t('(b) Direct works', '(ب) الأعمال المباشرة')} (${cur})`, `${t('(c) = (a) + (b)', '(ج) = (أ) + (ب)')} (${cur})`],
              [1, 2, 3].map((n) => [`${t('Month', 'الشهر')} ${n}`, M, M, M])
            ),
            t('Advance payments are not included in these amounts.', 'لا تشمل هذه المبالغ الدفعات المقدمة.'),
            '',
            draftNote(c.lang, 'Add a row for each month of the contract.', 'أضف صفًا لكل شهر من أشهر العقد.'),
            '',
          ]
        : [];
    return [...agreed, ...(terms.length ? [...terms, ''] : []), ...monthly];
  },
  commercial_assumptions: (c, t) => [
    `### ${t('Assumptions', 'الافتراضات')}`,
    `- ${c.assumptions.trim() || M}`,
    '',
    `### ${t('Exclusions', 'الاستثناءات')}`,
    `- ${c.exclusions.trim() || M}`,
    '',
  ],
  alternative_offer: (c, t) => [
    t('The base offer stays as priced. Each alternative is separate from it.', 'يبقى العرض الأساسي كما سُعّر، وكل بديل مستقل عنه.'),
    '',
    NONE_HINT(c),
    '',
    ...table(
      [t('Alternative name', 'اسم البديل'), t('Line item', 'البند'), t('What changes', 'ما الذي يتغير'), `${t('Alternative price', 'السعر البديل')} (${c.bid.currency})`],
      [[M, M, M, M]]
    ),
  ],

  // ------------------------------------------------------------------ sections of older bids
  price_summary: (c, t) => {
    if (!c.totals) return [`- ${M} ${t('No estimate is saved yet. Complete the pricing step, then write this section again.', 'لا يوجد تسعير محفوظ بعد. أكمل خطوة التسعير ثم أعد كتابة هذا القسم.')}`, ''];
    const words = amountInWords(c.totals.total, c.bid.currency, c.lang);
    return table([t('Item', 'البند'), `${t('Amount', 'المبلغ')} (${c.bid.currency})`], [...priceTotals(c, t), [t('Total in words', 'الإجمالي كتابةً'), words ?? M]]);
  },
  price_lines: (c, t) =>
    c.lines.length
      ? table(
          [t('Item', 'البند'), t('Description', 'التعريف'), t('Quantity', 'الكمية'), t('Unit', 'الوحدة'), `${t('Unit rate', 'سعر الوحدة')} (${c.bid.currency})`, `${t('Total', 'الإجمالي')} (${c.bid.currency})`],
          c.lines.map((l) => [cell(l.item), cell(l.description), cell(l.quantity), cell(l.unit), money(l.unitRate || '0'), money(l.total || '0')])
        )
      : [`- ${M} ${t('No priced items are saved yet. Complete the pricing step, then write this section again.', 'لا توجد بنود مسعرة محفوظة بعد. أكمل خطوة التسعير ثم أعد كتابة هذا القسم.')}`, ''],
  exclusions_only: (c) => [`- ${c.exclusions.trim() || M}`, ''],
  validity_only: (c, t) => [`- ${t('This offer stays valid for', 'يسري هذا العرض لمدة')} ${validity(c, t)} ${t('from the submission deadline.', 'من الموعد النهائي لتقديم العروض.')}`, ''],
  vat_only: (c, t) => [
    ...(c.totals ? table([t('Item', 'البند'), `${t('Amount', 'المبلغ')} (${c.bid.currency})`], [[t('VAT', 'ضريبة القيمة المضافة'), money(c.totals.tax)]]) : [`- ${t('VAT amount:', 'مبلغ ضريبة القيمة المضافة:')} ${M}`]),
    `- ${t('Company VAT number:', 'الرقم الضريبي للشركة:')} ${c.company?.taxId || M}`,
    `- ${t('Other taxes or duties that apply (or none):', 'الضرائب أو الرسوم الأخرى المنطبقة (أو لا يوجد):')} ${M}`,
    '',
  ],
  payment_terms: (c, t) => [
    `- ${t('Advance payment:', 'الدفعة المقدمة:')} ${c.paymentTerms.advancePct ? `${c.paymentTerms.advancePct}%` : M}`,
    `- ${t('Retention:', 'المحتجز:')} ${c.paymentTerms.retentionPct ? `${c.paymentTerms.retentionPct}%` : M}`,
    `- ${t('Payment period in days:', 'مدة السداد بالأيام:')} ${c.paymentTerms.paymentDays ?? M}`,
    '',
  ],
  warranty_only: (c, t) =>
    table(field(t), [
      [t('Warranty period', 'مدة الضمان'), M],
      [t('What it covers', 'ما يشمله الضمان'), M],
      [t('Support and response times', 'الدعم وأزمنة الاستجابة'), M],
    ]),
  signature_only: (c, t) => signature(c, t),

  // ------------------------------------------------------------------ oil and gas sections
  vendor_prequalification: (c, t) => {
    const cr = c.documents.commercial_registration;
    return [
      ...table(field(t), [
        [t('Vendor or supplier number with the buyer', 'رقم المورد لدى المشتري'), M],
        [t('Registration status with the buyer', 'حالة التسجيل لدى المشتري'), M],
        [t('Safety prequalification: status and date', 'التأهيل المسبق للسلامة: الحالة والتاريخ'), M],
        [t('ISO 45001 certificate, or the safety management system used', 'شهادة ISO 45001 أو نظام إدارة السلامة المعتمد'), M],
        [t('Technical and quality approvals for the items offered', 'الاعتمادات الفنية واعتمادات الجودة للبنود المعروضة'), M],
        [t('Cybersecurity certificate the buyer asks for: type and expiry', 'شهادة الأمن السيبراني التي يطلبها المشتري: النوع وتاريخ الانتهاء'), M],
        [t('Local value certificate (IKTVA, ICV or similar): score and expiry', 'شهادة القيمة المحلية (اكتفاء أو ICV أو ما يماثلها): الدرجة وتاريخ الانتهاء'), M],
        [t('Commercial registration No. and expiry', 'رقم السجل التجاري وتاريخ انتهائه'), cr?.reference ? `${cell(cr.reference)} / ${soft(cr.expiry)}` : M],
      ]),
      draftNote(
        c.lang,
        'Give only what your registration records and certificates show. Write “not applicable” where the buyer does not ask for an item.',
        'اذكر فقط ما تثبته سجلات التسجيل والشهادات لديك. واكتب "لا ينطبق" للبند الذي لا يطلبه المشتري.'
      ),
      '',
      ...requirementTable(c, t),
      ...evidenceList(c, t),
    ];
  },
  engineering_standards_compliance: (c, t) => [
    t(
      'We have reviewed the standards and specifications listed in the bid pack. Our position on each one is below; every exception is also listed in the exceptions section.',
      'راجعنا المعايير والمواصفات الواردة في حزمة المناقصة، وموقفنا من كل منها مبيّن أدناه، وكل استثناء مذكور أيضًا في قسم الاستثناءات.'
    ),
    '',
    draftNote(c.lang, 'Copy each standard’s code and revision exactly as the bid pack lists it.', 'انسخ رمز كل معيار وإصداره كما وردا في حزمة المناقصة تمامًا.'),
    '',
    ...table(
      [
        t('No.', 'الرقم'),
        t('Standard or specification (code and revision)', 'المعيار أو المواصفة (الرمز والإصدار)'),
        t('Clause', 'البند'),
        t('Position: comply, exception or not applicable', 'الموقف: ملتزم أو استثناء أو لا ينطبق'),
        t('How it is met, or the proposed alternative', 'كيفية الالتزام أو البديل المقترح'),
      ],
      [['1', M, M, M, M]]
    ),
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],

  // ------------------------------------------------------------------ Aramco sections
  bidding_instructions: (c, t) =>
    table(question(t), [
      [t('Do you accept the bidding instructions and conditions? (Yes / No)', 'هل تقبلون تعليمات وشروط تقديم العطاءات؟ (نعم / لا)'), M],
      [t('Prerequisites reviewed and accepted (Yes / No)', 'هل روجعت المتطلبات وقُبلت؟ (نعم / لا)'), M],
      [t('Comments or attachments', 'التعليقات أو المرفقات'), '—'],
    ]),
  general_requirements: (c, t) =>
    table(field(t), [
      [t('Bid validity', 'صلاحية العطاء'), c.offerValidityDays ? validity(c, t) : M],
      [t('Packaging and labelling', 'التغليف والملصقات'), M],
      [t('Comments or attachments', 'التعليقات أو المرفقات'), '—'],
    ]),
  technical_documents: (c, t) => [
    t('Documents attached to section 5.1.1 of the technical envelope.', 'الوثائق المرفقة في القسم 5.1.1 من الملف الفني.'),
    '',
    ...table([t('No.', 'الرقم'), t('Document', 'الوثيقة'), t('File name', 'اسم الملف'), t('Revision', 'المراجعة')], [['1', M, M, M]]),
    ...requirementTable(c, t),
    ...evidenceList(c, t),
  ],
  part_number_revision: (c, t) => [
    t('Part number revisions requested in section 5.2.1 of the technical envelope.', 'مراجعات أرقام القطع المطلوبة في القسم 5.2.1 من الملف الفني.'),
    '',
    ...table([t('Line item', 'البند'), t('Part number', 'رقم القطعة'), t('Revision requested', 'المراجعة المطلوبة'), t('Revision offered', 'المراجعة المقدمة')], [[M, M, M, M]]),
  ],
  incoterms_details: (c, t) =>
    table(field(t), [
      [t('Delivery Incoterm (or “not applicable” for services)', 'مصطلح التسليم الدولي (أو "لا ينطبق" للخدمات)'), M],
      [t('Named place of delivery', 'مكان التسليم المحدد'), M],
      [t('Comments or attachments', 'التعليقات أو المرفقات'), '—'],
    ]),
  line_item_details: (c, t) => [
    draftNote(c.lang, 'Lead time and manufacturer part number are required for each line item. For services, write “not applicable”.', 'مدة الإنجاز ورقم الصانع والقطعة مطلوبان لكل بند. وللخدمات اكتب "لا ينطبق".'),
    '',
    ...table(
      [t('Line item', 'البند'), t('Material No.', 'رقم المادة'), t('Lead time (days)', 'مدة الإنجاز (بالأيام)'), t('MPN', 'رقم الصانع'), t('Manufacturer', 'الشركة المصنعة'), t('Model / part number', 'الطراز / رقم القطعة'), t('Country of origin', 'بلد المنشأ'), t('Delivery point', 'موقع التسليم')],
      (c.lines.length ? c.lines : [{ item: '1' }]).map((l) => [cell(l.item), M, M, M, M, M, M, M])
    ),
  ],
};

function deviations(c: FormContext, t: (en: string, ar: string) => string, commercial: boolean): string[] {
  return [
    t('Our exceptions are listed below in the order of the tender documents. All other tender terms are accepted.', 'استثناءاتنا مدرجة أدناه وفق ترتيب مستندات المنافسة، وجميع الشروط الأخرى مقبولة.'),
    '',
    NONE_HINT(c),
    '',
    ...table(
      [t('No.', 'الرقم'), t('ITT reference', 'المرجع في مستندات الدعوة'), t('Exception or deviation', 'الاستثناء أو الانحراف'), commercial ? t('Price / schedule impact', 'أثر السعر / الجدول الزمني') : t('Schedule impact', 'أثر الجدول الزمني')],
      [['1', M, M, M]]
    ),
    ...(commercial ? [] : [t('Any price effect is stated in the commercial offer.', 'يُذكر أي أثر على السعر في العرض المالي.'), '']),
  ];
}

/** Forms with room for a written answer: an AI draft goes above the form's own fields. */
const NARRATIVE = new Set(['engineering_standards_compliance', 'design_execution_plan', 'project_schedule', 'project_management', 'hse_plan', 'quality_assurance', 'technical_architecture', 'technical_documents', 'environmental_compliance', 'importation_materials_plan', 'saudization_plan']);

/** Section keys that older bids, templates and the section library use, and the content each one gets. */
const ALIASES: Record<string, string> = {
  comm_submission_letter: 'offer_letter',
  commercial_pricing_schedule: 'price_summary',
  commercial_summary: 'price_summary',
  comm_offer_summary: 'price_summary',
  arabic_commercial_summary: 'price_summary',
  commercial_rate_breakdown: 'price_lines',
  cost_breakdown: 'price_lines',
  comm_price_schedule: 'price_lines',
  comm_app_detailed_boq: 'price_lines',
  comm_app_breakdown: 'price_lines',
  comm_priced_boq: 'priced_boq',
  commercial_exclusions: 'exclusions_only',
  comm_exclusions: 'exclusions_only',
  offer_validity: 'validity_only',
  comm_validity_period: 'validity_only',
  vat_taxes: 'vat_only',
  comm_vat_taxes: 'vat_only',
  comm_advance_payment: 'payment_terms',
  comm_app_payment_schedule: 'commercial_payment_milestones',
  comm_bonds_guarantees: 'bid_bond',
  securities: 'bid_bond',
  warranty_support: 'warranty_only',
  comm_warranty_terms: 'warranty_only',
  comm_deviations: 'commercial_deviations',
  comm_optional_items: 'alternative_offer',
  comm_authorized_signature: 'signature_only',
};

function builderKey(key: string): string | null {
  const k = ALIASES[key] ?? key;
  return Object.prototype.hasOwnProperty.call(BUILDERS, k) ? k : null;
}

export function hasForm(key: string): boolean {
  return builderKey(key) !== null;
}
export function formTakesNarrative(key: string): boolean {
  return NARRATIVE.has(key);
}

export function buildForm(key: string, ctx: FormContext): string | null {
  const k = builderKey(key);
  if (!k) return null;
  const t = (en: string, ar: string) => (ctx.lang === 'ar' ? ar : en);
  return BUILDERS[k]!(ctx, t).join('\n').trim();
}

/** The form with nothing filled in: only its own headings, questions and column names. */
function emptyForm(key: string, lang: 'en' | 'ar'): string[] {
  const empty: FormContext = {
    structure: 'government', documentType: 'technical', lang,
    bid: { title: '', customerName: '', reference: '', deadline: '', duration: '', currency: 'SAR' },
    company: null, documents: {}, offerValidityDays: null, bond: { pct: '', amount: '', validUntil: '' },
    lines: [], boqMismatch: false, totals: null, assumptions: '', exclusions: '', manpower: [], payments: [],
    paymentTerms: { advancePct: null, retentionPct: null, paymentDays: null }, subcontractors: [], requirements: [], evidence: [],
  };
  return (buildForm(key, empty) ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
}

/** The questions a form asks, for the AI writer. Built from an empty form, so it carries no bid data. */
export function formPoints(key: string, lang: 'en' | 'ar'): string[] {
  return emptyForm(key, lang)
    .map((l) => l.match(/^\| ([^|]+) \| \[NEEDS CONFIRMATION\] \|$/)?.[1]?.trim() ?? l.match(/^### (.+)$/)?.[1]?.trim() ?? '')
    .filter(Boolean);
}

/**
 * What the company itself wrote in a form section, without the form's questions and column names.
 * Reviews read this, so that a question about spare parts is not taken for an offer of spare parts.
 */
export function answersOnly(key: string, content: string): string {
  if (!hasForm(key)) return content;
  const printed = [...emptyForm(key, 'en'), ...emptyForm(key, 'ar')];
  const lines = new Set(printed);
  const cells = new Set(printed.filter((l) => l.startsWith('|')).flatMap((l) => l.split('|').map((c) => c.trim())));
  const prefixes = printed.filter((l) => !l.startsWith('|') && l.includes(M)).map((l) => l.slice(0, l.indexOf(M)).trim()).filter((p) => p.length > 3);
  return content
    .split('\n')
    .map((raw) => {
      const line = raw.trim();
      if (lines.has(line)) return '';
      if (line.startsWith('|')) return line.split('|').map((c) => c.trim()).filter((c) => !cells.has(c)).join(' | ');
      const prefix = prefixes.find((p) => line.startsWith(p));
      return prefix ? line.slice(prefix.length).trim() : raw;
    })
    .join('\n');
}

/** A commercial section with no form of its own: its tender requirements, never a repeated price block. */
export function buildOpenSection(ctx: FormContext): string {
  const t = (en: string, ar: string) => (ctx.lang === 'ar' ? ar : en);
  return [...requirementTable(ctx, t), `- ${M} ${t('Write this section, or remove it if the tender does not ask for it.', 'اكتب هذا القسم أو احذفه إن لم تطلبه المنافسة.')}`].join('\n').trim();
}

/** Totals written in a saved section, for comparison with the estimate as it is now. */
export function totalsWrittenIn(content: string): string[] {
  const out: string[] = [];
  for (const line of content.split('\n')) {
    if (!line.includes(TOTAL_ROW.en) && !line.includes(TOTAL_ROW.ar)) continue;
    const m = line.replace(/\*/g, '').match(/\|\s*(\d[\d,]*\.\d{2})\s*\|/);
    if (m) out.push(new Decimal(m[1]!.replace(/,/g, '')).toFixed(2));
  }
  return out;
}
