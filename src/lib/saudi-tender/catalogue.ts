/**
 * Saudi tender submission requirements and standard terms, as structured data.
 *
 * Every entry names the provision it comes from. Entries whose source text could not be read or
 * that depend on the specific tender are marked `requires_authorized_review`: they are reminders,
 * not rules. Nothing here is legal advice. The tender booklet (كراسة الشروط والمواصفات) of each
 * competition always takes precedence, and the bidder's legal, finance and tax owners must confirm
 * applicability before submission.
 *
 * This module is shared by the server and the browser, so it must stay free of server imports.
 */

export type ProcurementSector = 'government' | 'private';
export type ProcurementRegime = 'gtpl_1440' | 'gtpl_1448';
export type VerificationStatus = 'confirmed' | 'requires_authorized_review';

export type RequirementCategory =
  | 'company_documents'
  | 'bid_documents'
  | 'guarantees'
  | 'local_content'
  | 'language_and_format';

export interface SourceRef {
  /** Short citation, e.g. "GTPL (M/128, 1440H) Art. 41(1)". */
  citation: string;
  /** Official publisher of the text. */
  publisher: string;
  url?: string;
}

/** Facts about one tender and one bidder that decide which items apply. */
export interface SubmissionProfileInput {
  sector: ProcurementSector;
  regime: ProcurementRegime;
  isLocalSme: boolean;
  isForeignLicensed: boolean;
  requiresClassification: boolean;
  isContractingWorks: boolean;
  isEngineeringServices: boolean;
  localContentRequired: boolean;
  includesSupplyItems: boolean;
}

export type ValidityRule =
  /** The document must still be valid on the bid opening date. */
  | { kind: 'valid_at_opening' }
  /** The document is valid for a fixed number of days from its issue date. */
  | { kind: 'days_from_issue'; days: number }
  /** A guarantee that must run for at least `days` after the bid opening date. */
  | { kind: 'days_after_opening'; days: number };

export interface SaudiRequirement {
  key: string;
  category: RequirementCategory;
  titleEn: string;
  titleAr: string;
  /** What the bidder has to have ready, in plain words. */
  guidance: string;
  /** Where the document is usually obtained. Names an authority or platform, never a URL to act on. */
  issuedBy?: string;
  /** Words that, found in the tender pack, show the buyer asks for this item (EN and AR). */
  tenderKeywords: RegExp;
  validity?: ValidityRule;
  verification: VerificationStatus;
  sources: SourceRef[];
  /** Decides whether the item applies to this tender, and whether it is mandatory there. */
  applies: (p: SubmissionProfileInput) => 'mandatory' | 'recommended' | 'not_applicable';
  /** Shown as "Optional": only some tenders ask for it, so "Not applicable" raises no warning. */
  optional?: boolean;
}

export const SOURCES = {
  gtpl1440: {
    publisher: 'Ministry of Finance',
    url: 'https://www.mof.gov.sa/en/Documents/Government_Tenders_and_Procurement_Law.pdf',
  },
  gtplRegs1441: {
    publisher: 'Ministry of Finance',
    url: 'https://mof.gov.sa/en/Knowledgecenter/newGovTendandProcLow/Documents/Executive%20Regulations.pdf',
  },
  gtpl1448Decree: {
    publisher: 'Umm Al-Qura (Official Gazette)',
    url: 'https://www.uqn.gov.sa/decisions-and-regulations/4001759',
  },
  gtpl1448Amendments: {
    publisher: 'Ministry of Finance',
    url: 'https://mof.gov.sa/Knowledgecenter/newGovTendandProcLow/Pages/default.aspx',
  },
  localContentRegs: {
    publisher: 'Ministry of Finance',
    url: 'https://mof.gov.sa/en/docslibrary/RegulationsInstructions/Documents/Regulations%20on%20Preference%20for%20Local%20Content%20and%20Local%20SMEs%20and%20Companies%20Listed%20on%20the%20Capital%20Market%20in%20Business%20and%20Procurement%20Transactions2.pdf',
  },
  saudizationCertificate: {
    publisher: 'Ministry of Human Resources and Social Development',
    url: 'https://hrsd.gov.sa/en/ministry-services/services/70071',
  },
  chambersLaw: {
    publisher: 'Ministry of Investment (official English translation)',
    url: 'https://misa.gov.sa/app/uploads/2025/07/Chambers-of-Commerce-Law.pdf',
  },
  commercialRegister: {
    publisher: 'Ministry of Commerce',
    url: 'https://mc.gov.sa/en/mediacenter/News/Pages/06-07-25-03.aspx',
  },
  zatcaVat: {
    publisher: 'Zakat, Tax and Customs Authority',
    url: 'https://zatca.gov.sa/en/RulesRegulations/VAT/Pages/About-Vat.aspx',
  },
  etimadManual: {
    publisher: 'Etimad (Ministry of Finance)',
    url: 'https://portal.etimad.sa/',
  },
} as const;

function src(key: keyof typeof SOURCES, citation: string): SourceRef {
  return { citation, ...SOURCES[key] };
}

const REGS_ART_13 = 'GTPL Implementing Regulations (MoF decision 1242, 1441H) Art. 13';

/** Government tenders: mandatory. Private tenders: commonly requested, so recommended. */
const governmentMandatory = (p: SubmissionProfileInput) => (p.sector === 'government' ? 'mandatory' : 'recommended');

export const SAUDI_REQUIREMENTS: readonly SaudiRequirement[] = [
  // ------------------------------------------------------------------ company documents
  {
    key: 'commercial_registration',
    category: 'company_documents',
    titleEn: 'Commercial Registration (or licence for the activity)',
    titleAr: 'السجل التجاري أو الترخيص النظامي',
    guidance:
      'The registration must cover the activity of the tender and be valid when bids are opened. Under the Commercial Register Law the registration is suspended if the annual data confirmation is not made within 90 days of its due date.',
    issuedBy: 'Ministry of Commerce (Business Platform)',
    tenderKeywords: /commercial\s+regist(?:ration|er)|\bC\.?R\.?\s*(?:no|number|copy)|السجل\s+التجاري/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'confirmed',
    sources: [
      src('gtplRegs1441', `${REGS_ART_13}(1)(a) and 13(2)`),
      src('commercialRegister', 'Commercial Register Law: annual confirmation'),
    ],
    applies: governmentMandatory,
  },
  {
    key: 'zakat_tax_certificate',
    category: 'company_documents',
    titleEn: 'Zakat and/or tax certificate',
    titleAr: 'شهادة الزكاة والضريبة',
    guidance:
      'A certificate proving payment of zakat or tax (or both, where the bidder is liable), valid on the bid opening date. Buyers can verify it through the ZATCA certificate verification service.',
    issuedBy: 'Zakat, Tax and Customs Authority (ZATCA)',
    tenderKeywords: /zakat\s+certificate|zakat\s+and\s+(?:income\s+)?tax|شهادة\s+الزكاة|الزكاة\s+والضريبة|الزكاة\s+والدخل/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'confirmed',
    sources: [src('gtplRegs1441', `${REGS_ART_13}(1)(b) and 13(2)`)],
    applies: governmentMandatory,
  },
  {
    key: 'gosi_certificate',
    category: 'company_documents',
    titleEn: 'Social insurance (GOSI) certificate',
    titleAr: 'شهادة التأمينات الاجتماعية',
    guidance: 'A certificate from the General Organization for Social Insurance, valid on the bid opening date.',
    issuedBy: 'General Organization for Social Insurance (GOSI)',
    tenderKeywords: /\bGOSI\b|social\s+insurance|التأمينات\s+الاجتماعية/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'confirmed',
    sources: [src('gtplRegs1441', `${REGS_ART_13}(1)(c) and 13(2)`)],
    applies: governmentMandatory,
  },
  {
    key: 'chamber_membership',
    category: 'company_documents',
    titleEn: 'Chamber of Commerce membership certificate',
    titleAr: 'شهادة الاشتراك في الغرفة التجارية',
    guidance:
      'Every establishment registered in the commercial register must subscribe to the chamber in its area. The membership must be valid on the bid opening date.',
    issuedBy: 'Local Chamber of Commerce',
    tenderKeywords: /chamber\s+of\s+commerce|الغرفة\s+التجارية/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'confirmed',
    sources: [
      src('gtplRegs1441', `${REGS_ART_13}(1)(d) and 13(2)`),
      src('chambersLaw', 'Chambers of Commerce Law (M/37) Art. 29(1)'),
    ],
    applies: governmentMandatory,
  },
  {
    key: 'saudization_certificate',
    category: 'company_documents',
    titleEn: 'Saudization certificate',
    titleAr: 'شهادة السعودة',
    guidance:
      'Proves the establishment meets the required Saudization percentage under the Nitaqat programme. Issued through Qiwa and valid for 3 months from the date of issue, so it often needs re-issuing close to the deadline. The establishment must also be registered for the national address.',
    issuedBy: 'Ministry of Human Resources and Social Development (Qiwa)',
    tenderKeywords: /saudi[sz]ation|nitaqat|شهادة\s+السعودة|نطاقات|توطين\s+الوظائف/i,
    validity: { kind: 'days_from_issue', days: 90 },
    verification: 'confirmed',
    sources: [
      src('gtplRegs1441', `${REGS_ART_13}(1)(i)`),
      src('saudizationCertificate', 'MHRSD service "Issue Saudization Certificate": valid 3 months from issue'),
    ],
    applies: governmentMandatory,
  },
  {
    key: 'classification_certificate',
    category: 'company_documents',
    titleEn: 'Contractor classification certificate',
    titleAr: 'شهادة التصنيف',
    guidance:
      'Required where the works and their value fall under the contractor classification rules. The classification must cover the field of the tender and be valid on the bid opening date.',
    issuedBy: 'Contractor classification agency',
    tenderKeywords: /classification\s+certificate|contractor\s+classification|شهادة\s+التصنيف|تصنيف\s+المقاولين/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'confirmed',
    sources: [src('gtplRegs1441', `${REGS_ART_13}(1)(e) and 13(2)`)],
    applies: (p) => (!p.requiresClassification ? 'not_applicable' : governmentMandatory(p)),
  },
  {
    key: 'contractors_authority_membership',
    category: 'company_documents',
    titleEn: 'Saudi Contractors Authority membership',
    titleAr: 'عضوية الهيئة السعودية للمقاولين',
    guidance: 'Required for contracting works. The membership must be valid on the bid opening date.',
    issuedBy: 'Saudi Contractors Authority',
    tenderKeywords: /contractors\s+authority|الهيئة\s+السعودية\s+للمقاولين/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'confirmed',
    sources: [src('gtplRegs1441', `${REGS_ART_13}(1)(f) and 13(2)`)],
    applies: (p) => (!p.isContractingWorks ? 'not_applicable' : governmentMandatory(p)),
  },
  {
    key: 'engineers_council_membership',
    category: 'company_documents',
    titleEn: 'Saudi Council of Engineers membership',
    titleAr: 'عضوية الهيئة السعودية للمهندسين',
    guidance: 'Required for engineering and consultancy services. The membership must be valid on the bid opening date.',
    issuedBy: 'Saudi Council of Engineers',
    tenderKeywords: /council\s+of\s+engineers|الهيئة\s+السعودية\s+للمهندسين/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'confirmed',
    sources: [src('gtplRegs1441', `${REGS_ART_13}(1)(g) and 13(2)`)],
    applies: (p) => (!p.isEngineeringServices ? 'not_applicable' : governmentMandatory(p)),
  },
  {
    key: 'sme_evidence',
    category: 'company_documents',
    titleEn: 'Evidence of local SME status',
    titleAr: 'ما يثبت أن المنشأة صغيرة أو متوسطة محلية',
    guidance:
      'A local SME is classified as micro, small or medium by the SME General Authority (Monsha\'at) and is at least 50% owned by Saudi citizens. Local SMEs are exempt from the initial guarantee and may receive a price preference.',
    issuedBy: 'Small and Medium Enterprises General Authority (Monsha\'at)',
    tenderKeywords: /\bSMEs?\b|small\s+and\s+medium|منشآت\s+صغيرة|الصغيرة\s+والمتوسطة/i,
    verification: 'confirmed',
    sources: [
      src('gtplRegs1441', `${REGS_ART_13}(1)(h)`),
      src('localContentRegs', 'Local Content Preference Regulations Art. 1 (definition of local SME)'),
    ],
    applies: (p) => (!p.isLocalSme ? 'not_applicable' : governmentMandatory(p)),
  },
  {
    key: 'investment_licence',
    category: 'company_documents',
    titleEn: 'Investment licence (foreign-owned bidders)',
    titleAr: 'ترخيص الاستثمار',
    guidance:
      'Bidders licensed under the investment law are usually asked for their investment licence. Confirm against the tender booklet.',
    issuedBy: 'Ministry of Investment (MISA)',
    tenderKeywords: /investment\s+licen[cs]e|foreign\s+investment|ترخيص\s+(?:الاستثمار|استثمار)|الاستثمار\s+الأجنبي/i,
    validity: { kind: 'valid_at_opening' },
    verification: 'requires_authorized_review',
    sources: [
      src(
        'gtplRegs1441',
        'Listed in the earlier (1428H) regulations Art. 12(a)(6); not confirmed in the 1441H regulations. Covered by the "other documents" clause, Art. 13(1)(j)'
      ),
    ],
    applies: (p) => (!p.isForeignLicensed ? 'not_applicable' : governmentMandatory(p)),
  },
  {
    key: 'vat_registration',
    category: 'company_documents',
    titleEn: 'VAT registration certificate',
    titleAr: 'شهادة التسجيل في ضريبة القيمة المضافة',
    guidance:
      'Not on the regulations\' list of standard documents, but tender booklets commonly ask for it because prices must include taxes. The standard VAT rate is 15%.',
    issuedBy: 'Zakat, Tax and Customs Authority (ZATCA)',
    tenderKeywords: /VAT\s+(?:registration|certificate|number)|tax\s+registration|ضريبة\s+القيمة\s+المضافة|الرقم\s+الضريبي/i,
    verification: 'requires_authorized_review',
    sources: [
      src('gtplRegs1441', `${REGS_ART_13}(1)(j) (other documents the tender asks for)`),
      src('zatcaVat', 'ZATCA: standard VAT rate 15% from 1 July 2020'),
    ],
    applies: () => 'recommended',
  },

  // ------------------------------------------------------------------ bid documents
  {
    key: 'tender_booklet_purchased',
    category: 'bid_documents',
    titleEn: 'Tender booklet purchased on Etimad',
    titleAr: 'شراء كراسة الشروط والمواصفات',
    guidance:
      'The booklet fee must be paid before the booklet can be downloaded and an offer submitted through the portal. Keep the payment receipt.',
    issuedBy: 'Etimad portal',
    tenderKeywords: /tender\s+(?:booklet|documents?\s+fee)|كراسة\s+الشروط|قيمة\s+الكراسة|وثائق\s+المنافسة/i,
    verification: 'confirmed',
    sources: [src('etimadManual', 'Etimad private-sector user manual: "Purchasing brochure and make offers"')],
    applies: (p) => (p.sector === 'government' ? 'mandatory' : 'not_applicable'),
  },
  {
    key: 'technical_offer',
    category: 'bid_documents',
    titleEn: 'Technical offer file',
    titleAr: 'العرض الفني',
    guidance:
      'Submitted through the portal as an encrypted file. When the tender asks for separate technical and financial offers (required for works or purchases estimated at SAR 5 million or more), the technical offer is its own file and contains no prices.',
    issuedBy: 'Prepared by the bidder',
    tenderKeywords: /technical\s+(?:offer|proposal|bid)|العرض\s+الفني/i,
    verification: 'confirmed',
    sources: [
      src('gtpl1440', 'GTPL (M/128, 1440H) Art. 37(1)'),
      src('gtplRegs1441', 'GTPL Implementing Regulations Arts. 60 and 61(1)'),
    ],
    applies: () => 'mandatory',
  },
  {
    key: 'financial_offer',
    category: 'bid_documents',
    titleEn: 'Financial offer and priced bill of quantities',
    titleAr: 'العرض المالي وجدول الكميات المسعّر',
    guidance:
      'Fill in every line of the bill of quantities. Total prices must include all fees and taxes, including VAT. Corrections must be rewritten, signed and stamped.',
    issuedBy: 'Prepared by the bidder',
    tenderKeywords: /financial\s+(?:offer|proposal|bid)|bill\s+of\s+quantities|\bBOQ\b|العرض\s+المالي|جدول\s+الكميات/i,
    verification: 'confirmed',
    sources: [
      src('gtpl1440', 'GTPL (M/128, 1440H) Art. 65 (prices include fees and taxes)'),
      src('etimadManual', 'Etimad user manual: technical and financial offer files and bill of quantities'),
    ],
    applies: () => 'mandatory',
  },
  {
    key: 'tender_specific_documents',
    category: 'bid_documents',
    titleEn: 'Other documents the tender booklet asks for',
    titleAr: 'المستندات الأخرى المطلوبة في كراسة الشروط',
    guidance:
      'Only when the booklet asks for documents beyond this list, for example method statements, schedules, CVs, prior experience or samples. Check the booklet and every addendum; the requirement matrix in this bid lists what was extracted. Mark it not applicable when the booklet asks for nothing more.',
    issuedBy: 'Prepared by the bidder',
    tenderKeywords: /shall\s+submit|must\s+submit|يجب\s+(?:على\s+المتنافس\s+)?تقديم|على\s+المتنافس\s+أن\s+يقدم/i,
    verification: 'confirmed',
    sources: [src('gtplRegs1441', `${REGS_ART_13}(1)(j)`)],
    // Art. 13(1)(j) lets a booklet add documents; it does not add any by itself, so the item is optional.
    // A tender pack that mentions documents to submit still gets a gentle note (see readiness.ts).
    applies: () => 'recommended',
    optional: true,
  },

  // ------------------------------------------------------------------ guarantees
  {
    key: 'initial_guarantee',
    category: 'guarantees',
    titleEn: 'Initial guarantee (bid bond)',
    titleAr: 'الضمان الابتدائي',
    guidance:
      '1% to 2% of the offer value, as the tender states. The original bank guarantee letter goes with the bid and must stay valid for at least 90 days from the bid opening date. It must be unconditional, irrevocable and payable on first demand, in the Ministry of Finance format. An offer without it, or with less than the required amount, is not accepted.',
    issuedBy: 'A bank licensed in the Kingdom',
    tenderKeywords: /bid\s+bond|initial\s+(?:bank\s+)?guarantee|bid\s+security|الضمان\s+الابتدائي|ضمان\s+ابتدائي/i,
    validity: { kind: 'days_after_opening', days: 90 },
    verification: 'confirmed',
    sources: [
      src('gtpl1440', 'GTPL (M/128, 1440H) Art. 41(1); SME exemption Art. 42(5)'),
      src('gtplRegs1441', 'GTPL Implementing Regulations Arts. 70, 105 and 106'),
    ],
    applies: (p) => (p.sector !== 'government' ? 'recommended' : p.isLocalSme ? 'not_applicable' : 'mandatory'),
  },

  // ------------------------------------------------------------------ local content
  {
    key: 'local_content_target',
    category: 'local_content',
    titleEn: 'Targeted local content percentage (LCGPA form)',
    titleAr: 'نسبة المحتوى المحلي المستهدفة',
    guidance:
      'Where the tender evaluates local content, state the targeted local content percentage in the technical offer using the Local Content and Government Procurement Authority forms. It cannot be below any minimum the tender sets.',
    issuedBy: 'Local Content and Government Procurement Authority (forms)',
    tenderKeywords: /local\s+content|المحتوى\s+المحلي/i,
    verification: 'confirmed',
    sources: [src('localContentRegs', 'Local Content Preference Regulations Arts. 5(1)(b), 16(1) and 25(2)')],
    applies: (p) => (!p.localContentRequired ? 'not_applicable' : 'mandatory'),
  },
  {
    key: 'local_content_baseline',
    category: 'local_content',
    titleEn: 'Local content baseline',
    titleAr: 'خط الأساس للمحتوى المحلي',
    guidance: 'Where the tender sets a minimum local content baseline, provide the baseline in the technical offer.',
    issuedBy: 'Prepared by the bidder on the authority\'s forms',
    tenderKeywords: /local\s+content\s+baseline|baseline\s+(?:local\s+content|LC)\b|خط\s+الأساس/i,
    verification: 'confirmed',
    sources: [src('localContentRegs', 'Local Content Preference Regulations Art. 15')],
    applies: (p) => (!p.localContentRequired ? 'not_applicable' : 'mandatory'),
  },
  {
    key: 'national_products_share',
    category: 'local_content',
    titleEn: 'Share of national products and mandatory list compliance',
    titleAr: 'نسبة المنتجات الوطنية والالتزام بالقائمة الإلزامية',
    guidance:
      'In supply tenders, state the share of national products in the offer. Items on the authority\'s mandatory list must be national products, or the offer is excluded.',
    issuedBy: 'Prepared by the bidder',
    tenderKeywords: /national\s+products?|mandatory\s+list|المنتجات\s+الوطنية|القائمة\s+الإلزامية/i,
    verification: 'confirmed',
    sources: [src('localContentRegs', 'Local Content Preference Regulations Arts. 9(1) and 11(3)')],
    applies: (p) => (!p.includesSupplyItems || p.sector !== 'government' ? 'not_applicable' : 'mandatory'),
  },

  // ------------------------------------------------------------------ language & format
  {
    key: 'arabic_documents',
    category: 'language_and_format',
    titleEn: 'Arabic text for contract documents',
    titleAr: 'تحرير المستندات باللغة العربية',
    guidance:
      'Contracts, their annexes and related documents are drafted in Arabic. Another language may be added, but the Arabic text governs. Prepare Arabic versions of documents that will form part of the contract.',
    issuedBy: 'Prepared by the bidder',
    tenderKeywords: /arabic\s+language|in\s+arabic|اللغة\s+العربية/i,
    verification: 'confirmed',
    sources: [src('gtpl1440', 'GTPL (M/128, 1440H) Art. 55(1)')],
    applies: governmentMandatory,
  },
];

export const CATEGORY_LABELS: Record<RequirementCategory, { en: string; ar: string }> = {
  company_documents: { en: 'Company documents', ar: 'مستندات المنشأة' },
  bid_documents: { en: 'Offer documents', ar: 'مستندات العرض' },
  guarantees: { en: 'Guarantees', ar: 'الضمانات' },
  local_content: { en: 'Local content', ar: 'المحتوى المحلي' },
  language_and_format: { en: 'Language and format', ar: 'اللغة والشكل' },
};

export function requirementByKey(key: string): SaudiRequirement | undefined {
  return SAUDI_REQUIREMENTS.find((r) => r.key === key);
}

// ------------------------------------------------------------------ standard terms

export interface StandardTerm {
  key: string;
  labelEn: string;
  labelAr: string;
  value: string;
  verification: VerificationStatus;
  source: SourceRef;
}

/**
 * Figures every government bidder plans around. `gtpl_1440` is the law in force until the new law
 * takes effect; `gtpl_1448` lists what is known of the new law before its implementing regulations
 * are published, so most of its entries require authorized review.
 */
export const STANDARD_TERMS: Record<ProcurementRegime, readonly StandardTerm[]> = {
  gtpl_1440: [
    {
      key: 'initial_guarantee_pct',
      labelEn: 'Initial guarantee',
      labelAr: 'الضمان الابتدائي',
      value: '1% to 2% of the offer value, as the tender states. Local SMEs are exempt.',
      verification: 'confirmed',
      source: src('gtpl1440', 'GTPL (M/128, 1440H) Arts. 41(1) and 42(5)'),
    },
    {
      key: 'initial_guarantee_validity',
      labelEn: 'Initial guarantee validity',
      labelAr: 'مدة سريان الضمان الابتدائي',
      value: 'At least 90 days from the bid opening date; original letter submitted with the bid.',
      verification: 'confirmed',
      source: src('gtplRegs1441', 'GTPL Implementing Regulations Art. 70(2)'),
    },
    {
      key: 'offer_validity',
      labelEn: 'Offer validity',
      labelAr: 'مدة سريان العرض',
      value: '90 days from the bid opening date. The buyer may ask for an extension of up to 90 more days; bidders who accept extend their guarantee too.',
      verification: 'confirmed',
      source: src('gtpl1440', 'GTPL (M/128, 1440H) Art. 39(1); Implementing Regulations Art. 67'),
    },
    {
      key: 'final_guarantee',
      labelEn: 'Final guarantee',
      labelAr: 'الضمان النهائي',
      value: '5% of the contract value, within 15 working days of the award notice. SMEs are not exempt from it.',
      verification: 'confirmed',
      source: src('gtpl1440', 'GTPL (M/128, 1440H) Art. 61(1)'),
    },
    {
      key: 'prices_include_taxes',
      labelEn: 'Prices',
      labelAr: 'الأسعار',
      value: 'The contract value includes all costs, fees and taxes. Standard VAT is 15%.',
      verification: 'confirmed',
      source: src('gtpl1440', 'GTPL (M/128, 1440H) Art. 65; ZATCA VAT rate'),
    },
    {
      key: 'submission',
      labelEn: 'Submission',
      labelAr: 'تقديم العروض',
      value: 'Encrypted through the Etimad portal; two files (technical and financial) when the tender requires it, and always for works or purchases estimated at SAR 5 million or more.',
      verification: 'confirmed',
      source: src('gtplRegs1441', 'GTPL Art. 37(1); Implementing Regulations Arts. 60 and 61'),
    },
    {
      key: 'local_preferences',
      labelEn: 'Local preferences',
      labelAr: 'الأفضلية المحلية',
      value: 'National products are compared as if foreign products were priced 10% higher; local SMEs get a 10% price preference outside supply contracts; where local content is evaluated, price weighs 60% and local content criteria 40%.',
      verification: 'confirmed',
      source: src('localContentRegs', 'Local Content Preference Regulations Arts. 4(2), 10(2) and 17(1)'),
    },
    {
      key: 'advance_payment',
      labelEn: 'Advance payment',
      labelAr: 'الدفعة المقدمة',
      value: 'At most 10% of the contract value, against a bank guarantee of equal value.',
      verification: 'confirmed',
      source: src('gtplRegs1441', 'GTPL Art. 66; Implementing Regulations Arts. 102 and 108'),
    },
    {
      key: 'delay_penalty_cap',
      labelEn: 'Delay penalty cap',
      labelAr: 'الحد الأعلى لغرامة التأخير',
      value: '6% of the value for supply contracts, 20% for other contracts.',
      verification: 'confirmed',
      source: src('gtpl1440', 'GTPL (M/128, 1440H) Art. 72'),
    },
    {
      key: 'standstill',
      labelEn: 'Standstill period after award',
      labelAr: 'فترة التوقف',
      value: 'Not less than 5 and not more than 10 working days.',
      verification: 'confirmed',
      source: src('gtpl1440', 'GTPL (M/128, 1440H) Art. 53'),
    },
  ],
  gtpl_1448: [
    {
      key: 'status',
      labelEn: 'Status of the new law',
      labelAr: 'حالة النظام الجديد',
      value: 'Approved by Royal Decree M/76 dated 27/02/1448H and published on 22/03/1448H (4 September 2026). Tenders issued while the 1440H law is in force stay under it, though the Minister of Finance may apply some new provisions to them (decree item 3). Article 111 of the law says it takes effect 120 days after publication in the Official Gazette, which we count as 2 January 2027; confirm the date and the new implementing regulations before relying on the figures below.',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Decree', 'Royal Decree M/76, Umm Al-Qura'),
    },
    {
      key: 'initial_guarantee_pct',
      labelEn: 'Initial guarantee',
      labelAr: 'الضمان الابتدائي',
      value: '1% to 2% of the offer value. Exempt bidders pay 2% of their offer value if their guarantee would otherwise have been forfeited.',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Amendments', 'Ministry of Finance summary of key amendments (1448H)'),
    },
    {
      key: 'offer_validity',
      labelEn: 'Offer validity',
      labelAr: 'مدة سريان العرض',
      value: '90 working days (was 90 calendar days). The extension mechanism is set by the regulations.',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Amendments', 'Ministry of Finance summary of key amendments (1448H)'),
    },
    {
      key: 'final_guarantee',
      labelEn: 'Final guarantee',
      labelAr: 'الضمان النهائي',
      value: '5% of the contract value. The exemption threshold rises from SAR 100,000 to SAR 300,000, and the exemption for companies at least 51% state-owned is cancelled.',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Amendments', 'Ministry of Finance summary of key amendments (1448H)'),
    },
    {
      key: 'contract_signing',
      labelEn: 'Contract signing',
      labelAr: 'توقيع العقد',
      value: 'The winning bidder signs within 10 working days of notification, or the award is cancelled; an exempt bidder that does not sign pays 5% of its offer value.',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Amendments', 'Ministry of Finance summary of key amendments (1448H)'),
    },
    {
      key: 'delay_penalty_cap',
      labelEn: 'Delay penalty cap',
      labelAr: 'الحد الأعلى لغرامة التأخير',
      value: '15% of the contract value for non-supply contracts (was 20%).',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Amendments', 'Ministry of Finance summary of key amendments (1448H)'),
    },
    {
      key: 'standstill',
      labelEn: 'Standstill period after award',
      labelAr: 'فترة التوقف',
      value: 'At least 3 working days (was 5).',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Amendments', 'Ministry of Finance summary of key amendments (1448H)'),
    },
    {
      key: 'direct_purchase',
      labelEn: 'Direct purchase ceiling',
      labelAr: 'حد الشراء المباشر',
      value: 'SAR 1,000,000 (was SAR 100,000).',
      verification: 'requires_authorized_review',
      source: src('gtpl1448Amendments', 'Ministry of Finance summary of key amendments (1448H)'),
    },
  ],
};

/** Publication date of the 1448H law in Umm Al-Qura (22/03/1448H). */
export const GTPL_1448_PUBLISHED_ON = '2026-09-04';
/**
 * Art. 111 of the 1448H law: in force 120 days after publication in the Official Gazette (read on
 * Umm Al-Qura, 2026-12-21). The day itself is our count from the publication date, so confirm it
 * with the Ministry of Finance. The versioned record is in src/lib/regulatory/registry.ts.
 */
export const GTPL_1448_ESTIMATED_EFFECTIVE_DATE = '2027-01-02';

export const DISCLAIMER =
  'Guidance only, not legal or tax advice. The tender booklet and its addenda take precedence. Confirm every item with your legal, finance and tax owners before submission.';
