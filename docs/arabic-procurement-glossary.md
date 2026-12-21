# Arabic procurement glossary

The Arabic headings of offer sections (`src/lib/gulf-tender/proposal-sections.ts`,
`src/lib/gulf-tender/section-outline.ts`, `src/lib/proposal-templates/master-library-ar.ts`) use the
terms below. They follow the wording of Saudi government tender booklets (كراسة الشروط والمواصفات),
the Government Tenders and Procurement Law and its Implementing Regulations, and the Etimad portal.

The Arabic was written for this app term by term. No text was sent to an outside translation service
and nothing here is a literal word-for-word rendering of the English. It has **not yet been checked
by a native Arabic reviewer with Saudi procurement experience**; see "Open points" at the end.

Use these terms everywhere a new Arabic heading or screen text is added, so the same thing is never
called two different names.

## Parties and documents

| English | Arabic | Note |
| --- | --- | --- |
| Bidder | المتنافس | The word Saudi booklets use. Avoid «المناقص» and «مقدم العطاء» in Saudi text. |
| Government entity (buyer) | الجهة الحكومية | Saudi booklets say «الجهة الحكومية». Use «الجهة المالكة» only in a construction context the tender uses. |
| Tender, competition | المنافسة | Saudi law calls a tender «منافسة». Gulf countries outside the Kingdom often say «مناقصة». |
| Tender booklet (terms and specifications) | كراسة الشروط والمواصفات | Shortened to «كراسة الشروط» in running text. |
| Tender name and number | اسم المنافسة ورقمها | |
| Technical offer | العرض الفني | |
| Financial offer | العرض المالي | Saudi practice says «العرض المالي», not «العرض التجاري». |
| Offer submission letter | خطاب تقديم العرض | «خطاب تقديم العرض الفني» for the technical covering letter. |
| Authorised signatory | المفوض بالتوقيع | |
| Table of contents | فهرس المحتويات | |
| Appendices | الملاحق | |
| Addenda | الملاحق والإضافات على كراسة الشروط | Used for the buyer's tender addenda, not the bidder's appendices. |

## Company documents

| English | Arabic | Note |
| --- | --- | --- |
| Company documents | مستندات المنشأة | «المنشأة» is the general Saudi term for any registered business. |
| Company profile | ملف المنشأة | In the app; in an offer section the heading is «نبذة عن الشركة». |
| Commercial registration | السجل التجاري | |
| Zakat and tax certificate | شهادة الزكاة والضريبة | Older booklets say «شهادة الزكاة والدخل». |
| Social insurance (GOSI) certificate | شهادة التأمينات الاجتماعية | |
| Chamber of Commerce membership certificate | شهادة الاشتراك في الغرفة التجارية | |
| Saudization certificate | شهادة السعودة | Nitaqat is «نطاقات». |
| VAT registration certificate | شهادة التسجيل في ضريبة القيمة المضافة | |
| Classification certificate | شهادة التصنيف | |
| Completion certificate | شهادة إنجاز | Plural «شهادات الإنجاز». |
| Proof of purchase of the tender booklet | إيصال سداد قيمة كراسة الشروط والمواصفات | |

## Offer content

| English | Arabic | Note |
| --- | --- | --- |
| Executive summary | الملخص التنفيذي | |
| Scope of work | نطاق العمل | |
| Previous experience, similar projects | الخبرات السابقة، المشاريع المماثلة | |
| Proposed solution | الحل المقترح / الحل الفني المقترح | |
| Methodology | المنهجية / منهجية التنفيذ | |
| Work plan | خطة العمل | |
| Project schedule | الجدول الزمني للتنفيذ | |
| Milestones | المراحل الرئيسية | |
| Project team, key personnel | فريق العمل، الكوادر الرئيسية | |
| Organisation chart | الهيكل التنظيمي | |
| CVs | السير الذاتية | |
| Deliverables | المخرجات | «مُخرَج» in the singular. |
| Quality assurance and control | ضمان الجودة ومراقبتها | |
| Health, safety and environment | الصحة والسلامة والبيئة | |
| Cybersecurity | الأمن السيبراني | |
| Personal data protection | حماية البيانات الشخصية | |
| Training and knowledge transfer | التدريب ونقل المعرفة | |
| Warranty, maintenance, technical support | الضمان، الصيانة، الدعم الفني | Warranty period «مدة الضمان». |
| Service level agreement | اتفاقية مستوى الخدمة | |
| Subcontractor | مقاول الباطن | Plural «مقاولو الباطن». |
| Joint venture, consortium | التحالف | Saudi law uses «التحالف». |
| Local content | المحتوى المحلي | |
| Targeted local content percentage | نسبة المحتوى المحلي المستهدفة | |
| Local content baseline | خط الأساس للمحتوى المحلي | |
| National product | المنتج الوطني | |
| Technical compliance table | جدول المطابقة الفنية | |
| Assumptions | الافتراضات | |
| Deviations | الانحرافات | |
| Reservations (on prices or terms) | التحفظات | A reservation on prices can get a bid excluded. |
| Exclusions | الاستثناءات | |

## Prices and guarantees

| English | Arabic | Note |
| --- | --- | --- |
| Bill of quantities | جدول الكميات | Priced: «جدول الكميات والأسعار» or «جدول الكميات المسعّر». |
| Unit price | سعر الوحدة | |
| In figures and words | رقماً وكتابةً | |
| Value added tax | ضريبة القيمة المضافة | |
| Initial guarantee (bid bond) | الضمان الابتدائي | |
| Final guarantee (performance bond) | الضمان النهائي | |
| Offer validity | مدة سريان العرض | |
| Payment schedule | جدول الدفعات | |
| Advance payment | الدفعة المقدمة | |
| Delay penalties | غرامات التأخير | |
| Bid opening date | موعد فتح العروض | |

## Open points for a native reviewer

1. «ضمان الجودة ومراقبتها» and «ضمان الجودة وضبطها» are both in use; the app now uses the first.
   Confirm it with the reviewer.
2. «الاستثناءات» is used for exclusions; some booklets use «البنود المستثناة». Confirm the preferred form.
3. Sub-headings in `section-outline.ts` (about 120 lines) and the master library headings in
   `master-library-ar.ts` (89 headings) should be read once in full by the reviewer.
4. Eleven older section headings were reworded in this change to follow the glossary (for example
   «نبذة عن الشركة وبيانات المتنافس» instead of «... وبيانات المتقدم», and «جدول الكميات والأسعار»
   instead of «جدول الكميات المسعّر»). Sections already on a bid keep the title they were saved with.
5. Screen text in `src/lib/i18n/ar-catalogue.ts` is still marked machine-made as a whole
   (`ARABIC_REVIEW_STATUS`); the entries added for company documents and the table of contents were
   written with this glossary but are covered by the same review.
