/**
 * What private and oil and gas buyers usually ask a bidder for, on top of the tender's own list.
 *
 * Government tenders are covered by the Saudi submission checklist (`saudi-tender/catalogue.ts`)
 * and the Gulf envelope rules (`gulf-tender/countries.ts`); this list adds the items that differ
 * when the buyer is a company. Every entry names where it comes from. An entry that rests on
 * common practice or on a secondary source is `requires_authorized_review`: it is a reminder, not
 * a rule. The buyer's own RFP, bid slate invitation and contract schedules always decide.
 *
 * Nothing here says that a bidder, or BidForge, is registered with, approved by, partnered with
 * or certified by any buyer.
 *
 * Shared by the server and the browser, so it must stay free of server imports.
 */

import type { SourceRef, VerificationStatus } from '../saudi-tender/catalogue';
import type { BuyerChoice, BuyerSector, OilGasBuyer } from './sectors';

/** required: the buyer's own published rules ask for it. usually: most tenders of this buyer type ask for it. if_asked: only when the tender asks. */
export type SectorItemLevel = 'required' | 'usually' | 'if_asked';
export type SectorItemArea = 'registration' | 'technical' | 'commercial' | 'hse' | 'local_value' | 'conditions';

export interface SectorRequirement {
  key: string;
  sectors: readonly BuyerSector[];
  /** For oil and gas items: the buyers it is about. Left out: every oil and gas buyer. */
  buyers?: readonly OilGasBuyer[];
  area: SectorItemArea;
  level: SectorItemLevel;
  titleEn: string;
  titleAr: string;
  guidanceEn: string;
  guidanceAr: string;
  /** Words that, found in the tender pack, show the buyer asks for this item (EN and AR). */
  tenderKeywords: RegExp;
  verification: VerificationStatus;
  sources: SourceRef[];
}

export const SECTOR_SOURCES = {
  gtplScope: {
    citation: 'GTPL (M/128, 1440H) Art. 1 (definition of government agencies) and Art. 10 (scope)',
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://www.mof.gov.sa/en/Documents/Government_Tenders_and_Procurement_Law.pdf',
  },
  aramcoBecomeSupplier: {
    citation: 'Aramco, “Become a supplier”: registration through the e-Marketplace and the documents Saudi-based suppliers submit',
    publisher: 'Saudi Aramco',
    url: 'https://www.aramco.com/what-we-do/suppliers/become-a-supplier',
  },
  aramcoDoingBusiness: {
    citation: 'Aramco, “Doing business with Aramco” guide (2025): registration, safety prequalification, technical then commercial evaluation, confidentiality',
    publisher: 'Saudi Aramco (Aramco Asia edition)',
    url: 'https://china.aramco.com/-/media/aramcochina/spld/20250108_doing-business-with-aramco_guide.pdf',
  },
  aramcoSafetyPrequal: {
    citation: 'Aramco, Safety prequalification quick reference guide for suppliers (2026)',
    publisher: 'Saudi Aramco',
    url: 'https://www.aramco.com/-/media/downloads/working-with-us/become-a-supplier/safety-prequalification-quick-reference--guide-for-suppliers---2026.pdf',
  },
  aramcoCcc: {
    citation: 'Aramco, Cybersecurity Compliance Certificate (CCC) programme, based on the Third Party Cybersecurity Standard SACS-210',
    publisher: 'Saudi Aramco',
    url: 'https://www.aramco.com/en/what-we-do/suppliers/supplier-resources/cybersecurity-compliance-certificate-program',
  },
  aramcoResources: {
    citation: 'Aramco, Supplier resources: Supplier Code of Conduct, engineering requirements for technical and quality approval, construction safety manual',
    publisher: 'Saudi Aramco',
    url: 'https://www.aramco.com/en/what-we-do/suppliers/supplier-resources',
  },
  aramcoIktva: {
    citation: 'Aramco, In-Kingdom Total Value Add (iktva) programme page',
    publisher: 'Saudi Aramco (Aramco Asia edition)',
    url: 'https://china.aramco.com/en/what-we-do/suppliers/iktva',
  },
  tamimiIktva: {
    citation: 'Al Tamimi & Co, “Doing business with Saudi Aramco: the IKTVA program” (March 2018): score formula, third-party verification, use in evaluation',
    publisher: 'Al Tamimi & Company (secondary source, 2018)',
    url: 'https://www.tamimi.com/law-update/march-2018/articles/doing-business-with-saudi-aramco-the-iktva-program/',
  },
  adnocIcv: {
    citation: 'ADNOC, In-Country Value programme: certificate not compulsory to bid, ICV documents in the commercial bid, ICV Improvement Plan if the RFT asks',
    publisher: 'ADNOC',
    url: 'https://www.adnoc.ae/incountry-value/adnocs-icv-program',
  },
  qatarEnergyTender: {
    citation: 'QatarEnergy, How to tender (Contracts Department): SAP vendor code, written queries, tender bond, sealed envelopes',
    publisher: 'QatarEnergy',
    url: 'https://www.qatarenergy.qa/en/SupplyManagement/Tenders/Pages/Howtotendercontractsdepartment.aspx',
  },
  jsrs: {
    citation: 'JSRS certification: supplier compliance system run for the Oman Ministry of Energy and Minerals',
    publisher: 'Business Gateways International (JSRS operator)',
    url: 'https://businessgateways.com/jsrs/jsrs-certification/',
  },
} as const;

const src = (key: keyof typeof SECTOR_SOURCES): SourceRef => ({ ...SECTOR_SOURCES[key] });

const PRIVATE_AND_OIL: readonly BuyerSector[] = ['private', 'oil_gas'];

export const SECTOR_REQUIREMENTS: readonly SectorRequirement[] = [
  // ------------------------------------------------------------------ private and oil and gas
  {
    key: 'buyer_rules_decide',
    sectors: PRIVATE_AND_OIL,
    area: 'conditions',
    level: 'required',
    titleEn: 'The buyer’s own RFP and terms decide',
    titleAr: 'كراسة طلب العروض وشروط المشتري هي المرجع',
    guidanceEn:
      'The Government Tenders and Procurement Law applies to government agencies. A company buyer sets its own rules, so take the registration steps, bond amounts, offer format, validity and evaluation from its RFP, not from the law’s defaults (Etimad, the 1% and 5% guarantees, the EXPRO forms).',
    guidanceAr:
      'يطبَّق نظام المنافسات والمشتريات الحكومية على الجهات الحكومية. أما الشركة المشترية فتضع قواعدها، فخذ خطوات التسجيل ومبالغ الضمانات وشكل العرض ومدة صلاحيته وطريقة التقييم من كراسة طلب العروض، لا من الإعدادات الافتراضية للنظام (منصة اعتماد والضمان 1% و5% ونماذج إكسبرو).',
    tenderKeywords: /instructions\s+to\s+(?:bidders|tenderers)|request\s+for\s+proposals?|\bRFP\b|\bITB\b|تعليمات\s+(?:تقديم\s+)?العطاءات|طلب\s+(?:تقديم\s+)?العروض/i,
    verification: 'confirmed',
    sources: [src('gtplScope')],
  },
  {
    key: 'buyer_vendor_registration',
    sectors: ['private'],
    area: 'registration',
    level: 'usually',
    titleEn: 'Vendor registration with the buyer',
    titleAr: 'التسجيل كمورد لدى المشتري',
    guidanceEn:
      'Most company buyers only accept offers from registered vendors. Check whether you need a vendor number before the closing date and which company documents the buyer’s form asks for.',
    guidanceAr:
      'لا تقبل معظم الشركات المشترية العروض إلا من الموردين المسجلين لديها. تحقق مما إذا كنت تحتاج إلى رقم مورد قبل موعد الإغلاق، وما المستندات التي يطلبها نموذج المشتري.',
    tenderKeywords: /vendor\s+(?:registration|code|number|id)|supplier\s+(?:registration|code|number|id)|approved\s+vendor|تسجيل\s+(?:المورد|الموردين)|رقم\s+المورد/i,
    verification: 'requires_authorized_review',
    sources: [],
  },
  {
    key: 'buyer_bonds_per_rfp',
    sectors: PRIVATE_AND_OIL,
    area: 'commercial',
    level: 'if_asked',
    titleEn: 'Bid and performance bonds only as the RFP sets them',
    titleAr: 'ضمان العطاء وضمان الأداء وفق ما تحدده الكراسة فقط',
    guidanceEn:
      'There is no legal rate for a company buyer. Give a bid bond or performance bond only when the RFP asks, with the amount, issuing bank and validity it sets.',
    guidanceAr:
      'لا توجد نسبة نظامية للشركة المشترية. قدّم ضمان العطاء أو ضمان الأداء فقط عندما تطلبه الكراسة، وبالمبلغ والبنك المصدر ومدة الصلاحية التي تحددها.',
    tenderKeywords: /bid\s+(?:bond|security)|tender\s+bond|performance\s+(?:bond|guarantee|security)|bank\s+guarantee|ضمان\s+(?:العطاء|ابتدائي|نهائي|الأداء|بنكي)/i,
    verification: 'confirmed',
    sources: [src('gtplScope')],
  },
  {
    key: 'buyer_terms_exceptions',
    sectors: PRIVATE_AND_OIL,
    area: 'conditions',
    level: 'usually',
    titleEn: 'Exceptions to the buyer’s terms and conditions',
    titleAr: 'الاستثناءات على شروط وأحكام المشتري',
    guidanceEn:
      'Company buyers send their own contract and general terms. List every exception and every change to payment terms, liability, warranty or delivery in the exceptions sections; anything not listed is usually taken as accepted.',
    guidanceAr:
      'ترسل الشركات المشترية عقدها وشروطها العامة. اذكر كل استثناء وكل تعديل على شروط الدفع والمسؤولية والضمان والتسليم في أقسام الاستثناءات، فما لم يُذكر يُعدّ عادةً مقبولًا.',
    tenderKeywords: /general\s+(?:terms|conditions)|terms\s+and\s+conditions|exceptions?\s+and\s+deviations?|الشروط\s+(?:العامة|والأحكام)|الاستثناءات/i,
    verification: 'requires_authorized_review',
    sources: [],
  },
  {
    key: 'buyer_confidentiality',
    sectors: PRIVATE_AND_OIL,
    area: 'conditions',
    level: 'if_asked',
    titleEn: 'Confidentiality agreement',
    titleAr: 'اتفاقية السرية',
    guidanceEn:
      'Company buyers often treat the enquiry and the tender documents as confidential and may ask you to sign a confidentiality agreement before you receive them. Aramco’s guide says bidders may need to sign one.',
    guidanceAr:
      'كثيرًا ما تعامل الشركات المشترية الاستفسار ومستندات المناقصة على أنها سرية، وقد تطلب توقيع اتفاقية سرية قبل استلامها. ويذكر دليل أرامكو أن مقدمي العطاءات قد يُطلب منهم توقيعها.',
    tenderKeywords: /confidentiality\s+agreement|non[-\s]?disclosure|\bNDA\b|اتفاقية\s+(?:السرية|عدم\s+الإفصاح)/i,
    verification: 'confirmed',
    sources: [src('aramcoDoingBusiness')],
  },
  {
    key: 'buyer_negotiation',
    sectors: ['private'],
    area: 'commercial',
    level: 'if_asked',
    titleEn: 'Negotiation or best and final offer',
    titleAr: 'التفاوض أو العرض النهائي الأفضل',
    guidanceEn:
      'Company buyers often negotiate after the first round or ask for a best and final offer. Decide your walk-away price and margin floor before you submit.',
    guidanceAr:
      'كثيرًا ما تتفاوض الشركات المشترية بعد الجولة الأولى أو تطلب عرضًا نهائيًا أفضل. حدد السعر الأدنى وهامش الربح الأدنى قبل التقديم.',
    tenderKeywords: /best\s+and\s+final|\bBAFO\b|negotiat|التفاوض|العرض\s+النهائي/i,
    verification: 'requires_authorized_review',
    sources: [],
  },

  // ------------------------------------------------------------------ oil and gas, all buyers
  {
    key: 'og_supplier_registration',
    sectors: ['oil_gas'],
    area: 'registration',
    level: 'required',
    titleEn: 'Supplier registration and vendor number',
    titleAr: 'تسجيل المورد ورقم المورد',
    guidanceEn:
      'Oil and gas buyers work only with registered suppliers. Aramco: “All companies supplying goods and services to Aramco are required to be registered”, through its e-Marketplace (SAP Ariba), which gives a vendor ID. QatarEnergy: a QatarEnergy SAP vendor code is mandatory to receive tender documents. Registration does not guarantee business.',
    guidanceAr:
      'لا تتعامل شركات النفط والغاز إلا مع الموردين المسجلين. أرامكو: يجب أن تكون جميع الشركات التي تورّد سلعًا وخدمات لأرامكو مسجلة عبر سوقها الإلكترونية (SAP Ariba) التي تمنح رقم مورد. قطر للطاقة: رقم مورد SAP لدى قطر للطاقة إلزامي لاستلام مستندات المناقصة. ولا يضمن التسجيل الحصول على أعمال.',
    tenderKeywords: /vendor\s+(?:id|code|number|registration)|supplier\s+(?:id|registration)|e[-\s]?marketplace|\bariba\b|bid\s+slate|تسجيل\s+(?:المورد|الموردين)|رقم\s+المورد/i,
    verification: 'confirmed',
    sources: [src('aramcoBecomeSupplier'), src('aramcoDoingBusiness'), src('qatarEnergyTender')],
  },
  {
    key: 'og_safety_prequalification',
    sectors: ['oil_gas'],
    area: 'hse',
    level: 'usually',
    titleEn: 'Safety prequalification and HSE questionnaire',
    titleAr: 'التأهيل المسبق للسلامة واستبيان الصحة والسلامة والبيئة',
    guidanceEn:
      'Aramco asks contractors for a separate pass/fail safety prequalification, which decides whether they are placed on bid slates. Suppliers answer its safety questionnaire only when invited to bid, with either ISO 45001 certification or a description of their safety management system. Other operators run their own HSE prequalification.',
    guidanceAr:
      'تطلب أرامكو من المقاولين تأهيلًا مسبقًا منفصلًا للسلامة بنتيجة ناجح أو راسب، ويحدد إدراجهم في قوائم المدعوين لتقديم العطاءات. ولا يجيب الموردون عن استبيان السلامة إلا عند دعوتهم لتقديم عطاء، إما بشهادة ISO 45001 أو بوصف نظام إدارة السلامة لديهم. ولدى المشغلين الآخرين تأهيلهم المسبق الخاص.',
    tenderKeywords: /safety\s+pre[-\s]?qualification|hse\s+(?:pre[-\s]?qualification|questionnaire|plan)|iso\s*45001|safety\s+management\s+system|التأهيل\s+المسبق\s+للسلامة|استبيان\s+السلامة/i,
    verification: 'confirmed',
    sources: [src('aramcoDoingBusiness'), src('aramcoSafetyPrequal')],
  },
  {
    key: 'og_engineering_standards',
    sectors: ['oil_gas'],
    area: 'technical',
    level: 'usually',
    titleEn: 'Compliance with the buyer’s engineering standards',
    titleAr: 'الالتزام بالمعايير الهندسية للمشتري',
    guidanceEn:
      'Oil and gas bid packs cite the buyer’s own standards and specifications, for Aramco for example SAES (engineering standards), SAMSS (materials specifications) and SAEP (engineering procedures). Answer each cited standard as comply, exception or not applicable, using only the codes and revisions the bid pack lists. Manufacturers of engineering goods need Aramco’s technical and quality approval.',
    guidanceAr:
      'تستشهد حزم مناقصات النفط والغاز بمعايير المشتري ومواصفاته، ومنها لدى أرامكو مثلًا SAES (المعايير الهندسية) وSAMSS (مواصفات المواد) وSAEP (الإجراءات الهندسية). أجب عن كل معيار مذكور بملتزم أو استثناء أو لا ينطبق، باستخدام الرموز والإصدارات الواردة في حزمة المناقصة فقط. ويحتاج مصنّعو السلع الهندسية إلى الاعتماد الفني واعتماد الجودة من أرامكو.',
    tenderKeywords: /\bSAES\b|\bSAMSS\b|\bSAEP\b|\bSASD\b|engineering\s+standards?|company\s+specifications?|المعايير\s+الهندسية|المواصفات\s+الفنية\s+للشركة/i,
    verification: 'requires_authorized_review',
    sources: [src('aramcoResources')],
  },
  {
    key: 'og_technical_first',
    sectors: ['oil_gas'],
    area: 'technical',
    level: 'usually',
    titleEn: 'Technical offer is evaluated first',
    titleAr: 'يُقيَّم العرض الفني أولًا',
    guidanceEn:
      'Aramco reviews the technical proposal first: “the bidder’s commercial proposal will be evaluated only if the technical proposal is determined to be sufficient.” Keep every price out of the technical offer, and put questions to the buyer in writing.',
    guidanceAr:
      'تراجع أرامكو العرض الفني أولًا، ولا يُقيَّم العرض التجاري إلا إذا عُدّ العرض الفني كافيًا. أبقِ جميع الأسعار خارج العرض الفني، ووجّه الاستفسارات إلى المشتري كتابيًا.',
    tenderKeywords: /technical\s+(?:proposal|offer|evaluation)|two[-\s]?envelope|separate(?:ly)?\s+(?:sealed\s+)?(?:technical|commercial)|العرض\s+الفني|المظروف\s+الفني/i,
    verification: 'confirmed',
    sources: [src('aramcoDoingBusiness')],
  },

  // ------------------------------------------------------------------ Saudi Aramco
  {
    key: 'aramco_registration_documents',
    sectors: ['oil_gas'],
    buyers: ['saudi_aramco'],
    area: 'registration',
    level: 'required',
    titleEn: 'Aramco registration documents (Saudi-based suppliers)',
    titleAr: 'مستندات التسجيل لدى أرامكو (للموردين داخل المملكة)',
    guidanceEn:
      'Aramco lists: Commercial Registration, Industrial Licence (manufacturers), Investment Licence (if applicable), Zakat, VAT and GOSI certificates, Civil Defense or equivalent licence, Chamber of Commerce membership, contractor classification (service providers, if applicable), the signed Supplier Code of Conduct acknowledgement, a bank letter, a company ownership profile, an authorised signatory letter, a Jadeer certificate from Monsha’at (SMEs, if applicable) and the Cybersecurity Compliance Certificate.',
    guidanceAr:
      'تطلب أرامكو: السجل التجاري، والترخيص الصناعي (للمصنّعين)، وترخيص الاستثمار (إن وجد)، وشهادات الزكاة وضريبة القيمة المضافة والتأمينات الاجتماعية، وترخيص الدفاع المدني أو ما يعادله، وشهادة الغرفة التجارية، وتصنيف المقاولين (لمقدمي الخدمات إن وجد)، وإقرار مدونة سلوك الموردين موقعًا، وخطابًا من البنك، وملف ملكية الشركة، وخطاب المفوضين بالتوقيع، وشهادة جدير من منشآت (للمنشآت الصغيرة والمتوسطة إن وجدت)، وشهادة الالتزام بالأمن السيبراني.',
    tenderKeywords: /code\s+of\s+conduct|authori[sz]ed\s+signatory|ownership\s+profile|jadeer|civil\s+defen[cs]e|مدونة\s+(?:قواعد\s+)?السلوك|المفوض(?:ين)?\s+بالتوقيع|جدير/i,
    verification: 'confirmed',
    sources: [src('aramcoBecomeSupplier')],
  },
  {
    key: 'aramco_ccc',
    sectors: ['oil_gas'],
    buyers: ['saudi_aramco'],
    area: 'registration',
    level: 'required',
    titleEn: 'Aramco Cybersecurity Compliance Certificate (CCC)',
    titleAr: 'شهادة الالتزام بالأمن السيبراني من أرامكو (CCC)',
    guidanceEn:
      'Aramco says “All Third Parties are required to obtain the Cybersecurity Compliance Certificate (CCC)”, based on its Third Party Cybersecurity Standard SACS-210 and issued by audit firms Aramco selected. The type (CCC or CCC+) follows your classification for the contract; a new contract with a classification your certificate does not cover needs a new one.',
    guidanceAr:
      'تشترط أرامكو حصول جميع الأطراف الثالثة على شهادة الالتزام بالأمن السيبراني (CCC) وفق معيار الأمن السيبراني للأطراف الثالثة SACS-210، وتصدرها شركات تدقيق اختارتها أرامكو. ويتبع نوع الشهادة (CCC أو CCC+) تصنيفك في العقد، ويحتاج العقد الجديد بتصنيف لا تغطيه شهادتك إلى شهادة جديدة.',
    tenderKeywords: /cyber\s*security\s+compliance\s+certificate|\bCCC\+?\b|SACS[-\s]?(?:210|002)|الأمن\s+السيبراني/i,
    verification: 'confirmed',
    sources: [src('aramcoCcc')],
  },
  {
    key: 'aramco_iktva',
    sectors: ['oil_gas'],
    buyers: ['saudi_aramco'],
    area: 'local_value',
    level: 'usually',
    titleEn: 'IKTVA (In-Kingdom Total Value Add)',
    titleAr: 'برنامج اكتفاء (إجمالي القيمة المضافة داخل المملكة)',
    guidanceEn:
      'Aramco’s iktva programme rewards spending, jobs, training and supplier development in the Kingdom. A 2018 legal note describes an IKTVA score verified by an Aramco-approved third party, reported each year and used as a main part of proposal evaluation. Aramco does not publish the weighting or a minimum score, so take both from the bid pack and confirm your current certificate and any IKTVA plan the tender asks for.',
    guidanceAr:
      'يكافئ برنامج اكتفاء من أرامكو الإنفاق والوظائف والتدريب وتطوير الموردين داخل المملكة. وتصف مذكرة قانونية من عام 2018 درجة اكتفاء يتحقق منها طرف ثالث معتمد من أرامكو، وتُرفع سنويًا، وتُعد جزءًا رئيسيًا من تقييم العروض. ولا تنشر أرامكو وزن الدرجة أو حدها الأدنى، فخذهما من حزمة المناقصة وتأكد من شهادتك الحالية ومن أي خطة اكتفاء تطلبها المناقصة.',
    tenderKeywords: /\biktva\b|in[-\s]?kingdom\s+total\s+value|اكتفاء|القيمة\s+المضافة\s+(?:الإجمالية\s+)?داخل\s+المملكة/i,
    verification: 'requires_authorized_review',
    sources: [src('aramcoIktva'), src('tamimiIktva')],
  },
  {
    key: 'aramco_saudization',
    sectors: ['oil_gas'],
    buyers: ['saudi_aramco'],
    area: 'local_value',
    level: 'if_asked',
    titleEn: 'Saudization plan for Aramco contracts',
    titleAr: 'خطة السعودة لعقود أرامكو',
    guidanceEn:
      'Aramco publishes a Saudization guide for contractor companies. Give the Saudization figures and plan the bid pack asks for; the contractor handles visas and iqamas for foreign staff.',
    guidanceAr:
      'تنشر أرامكو دليلًا للسعودة لشركات المقاولات. قدّم أرقام السعودة والخطة التي تطلبها حزمة المناقصة، ويتولى المقاول التأشيرات والإقامات للعاملين غير السعوديين.',
    tenderKeywords: /saudi[sz]ation|nitaqat|سعودة|نطاقات/i,
    verification: 'confirmed',
    sources: [src('aramcoResources'), src('aramcoDoingBusiness')],
  },

  // ------------------------------------------------------------------ other oil and gas buyers
  {
    key: 'adnoc_icv',
    sectors: ['oil_gas'],
    buyers: ['adnoc'],
    area: 'local_value',
    level: 'usually',
    titleEn: 'ADNOC In-Country Value (ICV) certificate and improvement plan',
    titleAr: 'شهادة القيمة المحلية المضافة (ICV) لدى أدنوك وخطة تحسينها',
    guidanceEn:
      'ADNOC: an ICV certificate is not compulsory to take part in an ADNOC Group tender, but certified suppliers have an advantage and suppliers without one are scored at 0% ICV. Put the ICV documents in the commercial bid, and an ICV Improvement Plan when the RFT asks for one.',
    guidanceAr:
      'أدنوك: شهادة القيمة المحلية المضافة ليست إلزامية للمشاركة في مناقصات مجموعة أدنوك، لكن الموردين الحاصلين عليها يتمتعون بميزة، ومن لا يملكها تُحتسب قيمته المحلية 0%. ضع مستندات القيمة المحلية في العرض التجاري، وخطة تحسين القيمة المحلية عندما تطلبها كراسة المناقصة.',
    tenderKeywords: /\bICV\b|in[-\s]?country\s+value|القيمة\s+(?:الوطنية|المحلية)\s+المضافة/i,
    verification: 'confirmed',
    sources: [src('adnocIcv')],
  },
  {
    key: 'qatarenergy_tender_bond',
    sectors: ['oil_gas'],
    buyers: ['qatarenergy'],
    area: 'commercial',
    level: 'required',
    titleEn: 'QatarEnergy tender bond and written queries',
    titleAr: 'ضمان المناقصة لدى قطر للطاقة والاستفسارات الكتابية',
    guidanceEn:
      'QatarEnergy asks for a provisional bank guarantee (tender bond) issued by a bank operating in Qatar and valid for at least 150 days after the tender closing date. Queries must be written and reach it at least 10 days before closing; acknowledge each tender bulletin on the Form of Tender.',
    guidanceAr:
      'تطلب قطر للطاقة ضمانًا بنكيًا مؤقتًا (ضمان المناقصة) صادرًا من بنك يعمل في قطر وساريًا 150 يومًا على الأقل بعد تاريخ إغلاق المناقصة. ويجب أن تكون الاستفسارات كتابية وأن تصل قبل الإغلاق بعشرة أيام على الأقل، مع الإقرار بكل نشرة مناقصة في نموذج العطاء.',
    tenderKeywords: /tender\s+bond|provisional\s+(?:bank\s+)?guarantee|tender\s+bulletin|form\s+of\s+tender|ضمان\s+(?:المناقصة|مؤقت)/i,
    verification: 'confirmed',
    sources: [src('qatarEnergyTender')],
  },
  {
    key: 'qatarenergy_tawteen',
    sectors: ['oil_gas'],
    buyers: ['qatarenergy'],
    area: 'local_value',
    level: 'if_asked',
    titleEn: 'QatarEnergy local content (Tawteen)',
    titleAr: 'المحتوى المحلي لدى قطر للطاقة (توطين)',
    guidanceEn:
      'QatarEnergy runs a localisation programme called Tawteen. Its tender rules for bidders could not be confirmed from a QatarEnergy page, so follow the tender documents and confirm with the buyer.',
    guidanceAr:
      'تدير قطر للطاقة برنامجًا للتوطين باسم «توطين». ولم يُتحقق من قواعده لمقدمي العطاءات من صفحة لقطر للطاقة، فاتبع مستندات المناقصة وتأكد من المشتري.',
    tenderKeywords: /tawteen|local\s+content|توطين|المحتوى\s+المحلي/i,
    verification: 'requires_authorized_review',
    sources: [src('qatarEnergyTender')],
  },
  {
    key: 'oman_jsrs',
    sectors: ['oil_gas'],
    buyers: ['oman_operator'],
    area: 'registration',
    level: 'usually',
    titleEn: 'JSRS registration (Oman)',
    titleAr: 'التسجيل في نظام JSRS (عُمان)',
    guidanceEn:
      'JSRS is the supplier compliance system run on behalf of Oman’s Ministry of Energy and Minerals and a main sourcing base for Oman’s oil and gas operators. A valid JSRS certificate is needed for its additional local-company certifications. Whether a tender requires it is set by the operator, so check the tender documents.',
    guidanceAr:
      'نظام JSRS هو نظام امتثال الموردين الذي يُدار نيابةً عن وزارة الطاقة والمعادن في عُمان، وهو قاعدة توريد رئيسية لمشغلي النفط والغاز فيها. وتُشترط شهادة JSRS سارية للحصول على شهاداته الإضافية للشركات المحلية. أما اشتراطها في مناقصة بعينها فيحدده المشغل، فراجع مستندات المناقصة.',
    tenderKeywords: /\bJSRS\b|joint\s+supplier\s+registration|\bICV\b|in[-\s]?country\s+value|القيمة\s+المحلية\s+المضافة/i,
    verification: 'requires_authorized_review',
    sources: [src('jsrs')],
  },
];

export function sectorRequirementsFor(choice: BuyerChoice): SectorRequirement[] {
  return SECTOR_REQUIREMENTS.filter(
    (r) => r.sectors.includes(choice.sector) && (!r.buyers || (choice.oilGasBuyer !== null && r.buyers.includes(choice.oilGasBuyer)))
  );
}

export function sectorRequirementByKey(key: string): SectorRequirement | undefined {
  return SECTOR_REQUIREMENTS.find((r) => r.key === key);
}

export interface TenderMention {
  fileName: string;
  page: number;
  excerpt: string;
}

export interface SectorRequirementView {
  key: string;
  area: SectorItemArea;
  level: SectorItemLevel;
  titleEn: string;
  titleAr: string;
  guidanceEn: string;
  guidanceAr: string;
  verification: VerificationStatus;
  sources: SourceRef[];
  /** Where the tender pack mentions the item, first hit only. */
  mention: TenderMention | null;
}

const MAX_EXCERPT = 160;

function firstMention(pages: ReadonlyArray<{ fileName: string; page: number; text: string }>, re: RegExp): TenderMention | null {
  const flags = re.flags.replace('g', '');
  const probe = new RegExp(re.source, flags);
  for (const p of pages) {
    const m = probe.exec(p.text);
    if (!m) continue;
    const start = Math.max(0, m.index - 60);
    const raw = p.text.slice(start, start + MAX_EXCERPT).replace(/\s+/g, ' ').trim();
    return { fileName: p.fileName, page: p.page, excerpt: raw };
  }
  return null;
}

/** The items for a buyer, each with where the tender pack mentions it. Government bids get none: their list is the submission checklist. */
export function evaluateSectorRequirements(
  choice: BuyerChoice,
  pages: ReadonlyArray<{ fileName: string; page: number; text: string }>
): SectorRequirementView[] {
  return sectorRequirementsFor(choice).map((r) => ({
    key: r.key,
    area: r.area,
    level: r.level,
    titleEn: r.titleEn,
    titleAr: r.titleAr,
    guidanceEn: r.guidanceEn,
    guidanceAr: r.guidanceAr,
    verification: r.verification,
    sources: r.sources,
    mention: firstMention(pages, r.tenderKeywords),
  }));
}
