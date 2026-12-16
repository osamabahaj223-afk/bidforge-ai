/**
 * Gulf procurement rules that decide how a bid is split into a technical and a commercial envelope,
 * which documents go in each, and the guarantee and validity figures to check.
 *
 * Every figure names the provision it was read from. Where the text could only be read in a
 * secondary source, applies to one buyer only, or may have changed, the entry is marked
 * `requires_authorized_review`: it is a reminder, not a rule. The tender documents of each
 * competition always take precedence. Nothing here is legal advice.
 *
 * Saudi Arabia keeps its fuller catalogue in `src/lib/saudi-tender/`; this module maps those items
 * onto the two envelopes instead of repeating them.
 *
 * Shared by the server and the browser, so it must stay free of server imports.
 */

import type { SourceRef, VerificationStatus } from '../saudi-tender/catalogue';

export const COUNTRY_CODES = ['SA', 'AE', 'AE-DU', 'QA', 'KW', 'OM', 'BH'] as const;
export type CountryCode = (typeof COUNTRY_CODES)[number];

export type Envelope = 'technical' | 'commercial';

/**
 * required: the law asks for separate sealed technical and financial offers.
 * by_rule: separate files are required above a value or when the buyer asks (Saudi Arabia).
 * if_tender_says: one envelope unless the tender documents ask for two.
 * not_stated: the text read does not say; the tender documents decide.
 */
export type EnvelopeMode = 'required' | 'by_rule' | 'if_tender_says' | 'not_stated';

/** What a bid bond percentage is taken of. */
export type BondBase = 'offer_value' | 'estimated_value';

/** How long the bid bond has to run. */
export type BondValidity =
  | { kind: 'days_after_opening'; days: number }
  | { kind: 'days_after_offer_validity'; days: number }
  | { kind: 'days_after_closing'; days: number }
  | { kind: 'same_as_offer_validity' };

export interface CountryRule<T> {
  value: T;
  verification: VerificationStatus;
  source: SourceRef;
}

export interface CountryProfile {
  code: CountryCode;
  nameEn: string;
  nameAr: string;
  currency: 'SAR' | 'AED' | 'QAR' | 'KWD' | 'OMR' | 'BHD';
  /** Decimal places the currency uses for amounts. */
  currencyDecimals: 2 | 3;
  portal: string;
  lawEn: string;
  envelopeMode: CountryRule<EnvelopeMode>;
  bidBond: CountryRule<{ minPct: string | null; maxPct: string | null; base: BondBase }> | null;
  bidBondValidity: CountryRule<BondValidity> | null;
  performanceBondPct: CountryRule<string> | null;
  offerValidityDays: CountryRule<{ min: number | null; max: number | null; usual: number | null }> | null;
  localPreference: CountryRule<string> | null;
  language: CountryRule<string> | null;
  /** Points the bidder should know that do not fit the fields above. */
  notes: Array<CountryRule<string>>;
}

const S = {
  saGtpl: {
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://www.mof.gov.sa/en/Documents/Government_Tenders_and_Procurement_Law.pdf',
  },
  saRegs: {
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://mof.gov.sa/en/Knowledgecenter/newGovTendandProcLow/Documents/Executive%20Regulations.pdf',
  },
  saLocalContent: {
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://mof.gov.sa/en/docslibrary/RegulationsInstructions/Documents/Regulations%20on%20Preference%20for%20Local%20Content%20and%20Local%20SMEs%20and%20Companies%20Listed%20on%20the%20Capital%20Market%20in%20Business%20and%20Procurement%20Transactions2.pdf',
  },
  aeFederalLaw: {
    publisher: 'Ministry of Finance (UAE)',
    url: 'https://www.mof.gov.ae/wp-content/uploads/2024/01/Federal-Law-No.-11-of-2023-on-Procurements-in-the-Federal-Government.pdf',
  },
  aePortalGuide: {
    publisher: 'UAE Government portal (u.ae)',
    url: 'https://u.ae/en/information-and-services/business/Managing-and-growing-your-business/ppp/government-tendering-and-awarding',
  },
  dubaiLaw: {
    publisher: 'Government of Dubai (official English text)',
    url: 'https://www.gdrfad.gov.ae/themes/gdrfad/content/pdf/law_no.(12)of2020_en.pdf',
  },
  qaAshghal: {
    publisher: 'Public Works Authority (Ashghal), Qatar',
    url: 'https://www.ashghal.gov.qa/en/Tenders/Pages/ParticipationTerms.aspx',
  },
  qaQna: {
    publisher: 'Qatar News Agency (Ministry of Finance statement)',
    url: 'https://www.qna.org.qa/en/News-Area/News/2022-08/09/0047-ministry-of-finance-highlights-prominent-amendments-to-law-regulating-tenders,-auctions',
  },
  qaTradeGov: {
    publisher: 'US International Trade Administration (secondary source)',
    url: 'https://trade.gov/country-commercial-guides/qatar-selling-public-sector',
  },
  kwLaw: {
    publisher: 'Kuwait Public Tenders Law 49/2016 and its regulations (copy published by Kuwait University)',
    url: 'https://pur.ku.edu.kw/sites/default/files/2025-06/%D9%82%D8%A7%D9%86%D9%88%D9%86%20%D8%A7%D9%84%D9%85%D9%86%D8%A7%D9%82%D8%B5%D8%A7%D8%AA%20%D8%A7%D9%84%D8%B9%D8%A7%D9%85%D8%A9%20%D9%85%D8%B9%20%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9%20%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9.pdf',
  },
  kwAmendment2026: {
    publisher: 'Al Tamimi & Co. (secondary source on Law 94/2026)',
    url: 'https://www.tamimi.com/news/kuwait-amends-the-public-tenders-law/',
  },
  omLaw: {
    publisher: 'Oman Tender Law, Royal Decree 36/2008 (copy published by UN ESCWA)',
    url: 'https://alp.unescwa.org/sites/default/files/2023-03/Public%20Procurement%20law%20no%2036%202008%20and%20amendments.pdf',
  },
  omTradeGov: {
    publisher: 'US International Trade Administration (secondary source)',
    url: 'https://trade.gov/country-commercial-guides/oman-selling-public-sector',
  },
  bhLaw: {
    publisher: 'Legislation and Legal Opinion Commission, Bahrain',
    url: 'https://www.lloc.gov.bh/FullEn/L3602.docx',
  },
} as const;

function rule<T>(value: T, citation: string, key: keyof typeof S, verification: VerificationStatus = 'confirmed'): CountryRule<T> {
  return { value, verification, source: { citation, ...S[key] } };
}

export const COUNTRIES: Record<CountryCode, CountryProfile> = {
  SA: {
    code: 'SA',
    nameEn: 'Saudi Arabia',
    nameAr: 'المملكة العربية السعودية',
    currency: 'SAR',
    currencyDecimals: 2,
    portal: 'Etimad',
    lawEn: 'Government Tenders and Procurement Law (M/128, 1440H) and its Implementing Regulations',
    envelopeMode: rule(
      'by_rule',
      'Implementing Regulations Arts. 60 and 61: separate encrypted technical and financial files when the value is SAR 5 million or more, or when the buyer asks for two proposals',
      'saRegs'
    ),
    bidBond: rule({ minPct: '1', maxPct: '2', base: 'offer_value' }, 'GTPL Art. 41(1); local SMEs exempt under Art. 42(5)', 'saGtpl'),
    bidBondValidity: rule({ kind: 'days_after_opening', days: 90 }, 'Implementing Regulations Art. 70(2)', 'saRegs'),
    performanceBondPct: rule('5', 'GTPL Art. 61(1), within 15 working days of the award notice', 'saGtpl'),
    offerValidityDays: rule({ min: 90, max: null, usual: 90 }, 'GTPL Art. 39(1): 90 days from opening', 'saGtpl'),
    localPreference: rule(
      'National products 10% price preference; local SMEs 10% (not in supply); local content can weigh 40% of the evaluation',
      'Local Content Preference Regulations Arts. 4(2), 10(2) and 17(1)',
      'saLocalContent'
    ),
    language: rule('Contracts and related documents in Arabic; the Arabic text governs', 'GTPL Art. 55(1)', 'saGtpl'),
    notes: [
      rule(
        'The local content baseline and target go in the technical offer',
        'Local Content Preference Regulations Arts. 15(2) and 16(1)',
        'saLocalContent'
      ),
    ],
  },
  AE: {
    code: 'AE',
    nameEn: 'United Arab Emirates (federal)',
    nameAr: 'الإمارات العربية المتحدة (اتحادي)',
    currency: 'AED',
    currencyDecimals: 2,
    portal: 'Digital Procurement Platform (Ministry of Finance)',
    lawEn: 'Federal Decree-Law No. 11 of 2023 on Procurement in the Federal Government',
    envelopeMode: rule(
      'not_stated',
      'Technical and financial proposals are submitted on the Digital Procurement Platform; the law does not set an envelope rule',
      'aePortalGuide',
      'requires_authorized_review'
    ),
    bidBond: null,
    bidBondValidity: null,
    performanceBondPct: rule(
      'Set by the executive regulations',
      'Art. 32: a bank guarantee at contract signing if required; the percentage is in the executive regulations, which were not read',
      'aeFederalLaw',
      'requires_authorized_review'
    ),
    offerValidityDays: null,
    localPreference: rule(
      'A preferential margin may be given for in-country value',
      'Art. 22(2)',
      'aeFederalLaw',
      'requires_authorized_review'
    ),
    language: rule('Tender documents and contracts in Arabic; English allowed where the entity decides', 'Art. 39(1)', 'aeFederalLaw'),
    notes: [
      rule(
        'Register in the Federal Supplier Register first; activation takes up to 30 working days and registration is renewed every year',
        'UAE Government portal: government tendering and awarding',
        'aePortalGuide'
      ),
    ],
  },
  'AE-DU': {
    code: 'AE-DU',
    nameEn: 'Dubai government',
    nameAr: 'حكومة دبي',
    currency: 'AED',
    currencyDecimals: 2,
    portal: 'eSupply (Dubai)',
    lawEn: 'Dubai Law No. 12 of 2020 on Contracts and Warehouses of the Government of Dubai',
    envelopeMode: rule(
      'if_tender_says',
      'Art. 33: the financial and technical assessments are separate; the tender documents set how offers are packed',
      'dubaiLaw',
      'requires_authorized_review'
    ),
    bidBond: rule({ minPct: null, maxPct: '2', base: 'estimated_value' }, 'Art. 31(a): at most 2% of the estimated tender value', 'dubaiLaw'),
    bidBondValidity: rule({ kind: 'days_after_offer_validity', days: 30 }, 'Art. 31(c): at least 30 days after the bid validity', 'dubaiLaw'),
    performanceBondPct: rule('10', 'Art. 40(a)', 'dubaiLaw'),
    offerValidityDays: null,
    localPreference: null,
    language: rule('Arabic prevails where the tender documents are also in another language', 'Art. 24(a)(10)', 'dubaiLaw'),
    notes: [
      rule('Be registered in the Central Register of Suppliers and licensed in the UAE', 'Arts. 15(1) and 15(3)', 'dubaiLaw'),
      rule('The entity may extend bid validity and its guarantees by up to 60 days', 'Art. 30(1)', 'dubaiLaw'),
    ],
  },
  QA: {
    code: 'QA',
    nameEn: 'Qatar',
    nameAr: 'قطر',
    currency: 'QAR',
    currencyDecimals: 2,
    portal: 'Monaqasat (Ministry of Finance)',
    lawEn: 'Law No. 24 of 2015 on Tenders and Auctions, as amended',
    envelopeMode: rule(
      'not_stated',
      'Not stated in the sources read; follow the tender documents',
      'qaAshghal',
      'requires_authorized_review'
    ),
    bidBond: rule(
      { minPct: null, maxPct: null, base: 'offer_value' },
      'A secondary source gives 5% as the usual bid bond; use the percentage in the tender documents',
      'qaTradeGov',
      'requires_authorized_review'
    ),
    bidBondValidity: rule(
      { kind: 'days_after_closing', days: 120 },
      'Ashghal participation terms: tender bond valid 120 days from the closing date (Ashghal tenders)',
      'qaAshghal',
      'requires_authorized_review'
    ),
    performanceBondPct: rule(
      '10',
      'Ashghal participation terms: performance bond 10% of the contract price (Ashghal tenders)',
      'qaAshghal',
      'requires_authorized_review'
    ),
    offerValidityDays: rule(
      { min: 90, max: null, usual: 90 },
      'Ashghal participation terms: tenders valid 90 days from closing (Ashghal tenders)',
      'qaAshghal',
      'requires_authorized_review'
    ),
    localPreference: rule(
      'In-country value is used to rank bids, from a certificate on past contracts or the target in the bid',
      'Cabinet Decision 11 of 2022, as announced by the Ministry of Finance',
      'qaQna',
      'requires_authorized_review'
    ),
    language: null,
    notes: [
      rule(
        'Micro companies are exempt from bid and performance bonds on tenders under QR 1 million',
        'Cabinet Decision 11 of 2022, as announced by the Ministry of Finance',
        'qaQna',
        'requires_authorized_review'
      ),
    ],
  },
  KW: {
    code: 'KW',
    nameEn: 'Kuwait',
    nameAr: 'الكويت',
    currency: 'KWD',
    currencyDecimals: 3,
    portal: 'Central Agency for Public Tenders (CAPT)',
    lawEn: 'Public Tenders Law No. 49 of 2016 and its Executive Regulations',
    envelopeMode: rule('required', 'Law Art. 43: technical and financial offers in two sealed envelopes where both are asked for', 'kwLaw'),
    bidBond: rule(
      { minPct: '1', maxPct: '5', base: 'estimated_value' },
      'Regulations Art. 30: 1% to 5% of the estimated tender value; Law Art. 45 sets the form',
      'kwLaw'
    ),
    bidBondValidity: rule({ kind: 'same_as_offer_validity' }, 'Regulations Art. 30: valid for the whole bid validity period', 'kwLaw'),
    performanceBondPct: rule('10', 'Regulations Art. 42: at least 10% of the contract value', 'kwLaw'),
    offerValidityDays: rule({ min: null, max: 90, usual: 90 }, 'Law Art. 35: at most 90 days after opening', 'kwLaw'),
    localPreference: rule('Local products 20% price preference', 'Law Art. 62, as amended by Law 74/2019', 'kwLaw'),
    language: null,
    notes: [
      rule(
        'Law 94/2026 (in force about 27 December 2026): local agents banned, an SME within 10% of the lowest bid wins, at least 30% of products from the Industrial Guide and 30% of works subcontracted locally',
        'Law 94/2026 amending Law 49/2016',
        'kwAmendment2026',
        'requires_authorized_review'
      ),
    ],
  },
  OM: {
    code: 'OM',
    nameEn: 'Oman',
    nameAr: 'سلطنة عُمان',
    currency: 'OMR',
    currencyDecimals: 3,
    portal: 'Tender Board eTendering',
    lawEn: 'Tender Law, Royal Decree 36/2008, as amended',
    envelopeMode: rule('if_tender_says', 'Art. 26: one envelope unless the Board decides the tender needs two', 'omLaw', 'requires_authorized_review'),
    bidBond: rule({ minPct: '1', maxPct: null, base: 'offer_value' }, 'Art. 43: provisional security of 1% of the bid value', 'omLaw', 'requires_authorized_review'),
    bidBondValidity: rule({ kind: 'same_as_offer_validity' }, 'Art. 43: kept until the bid validity ends', 'omLaw', 'requires_authorized_review'),
    performanceBondPct: rule('5', 'Art. 44: 5% within 10 working days of acceptance', 'omLaw', 'requires_authorized_review'),
    offerValidityDays: rule({ min: 60, max: null, usual: 90 }, 'Art. 20: 90 days, never under 60', 'omLaw', 'requires_authorized_review'),
    localPreference: rule(
      'National products of small and medium industries may win at up to 10% above the lowest price',
      'Art. 36',
      'omLaw',
      'requires_authorized_review'
    ),
    language: null,
    notes: [
      rule(
        'In-country value: at least 10% of the contract value invested in Oman',
        'In-Country Value policy, as summarised by a secondary source',
        'omTradeGov',
        'requires_authorized_review'
      ),
    ],
  },
  BH: {
    code: 'BH',
    nameEn: 'Bahrain',
    nameAr: 'البحرين',
    currency: 'BHD',
    currencyDecimals: 3,
    portal: 'Tender Board eTendering',
    lawEn: 'Legislative Decree No. 36 of 2002 regulating government tenders',
    envelopeMode: rule('if_tender_says', 'Art. 24: two envelopes where the tender documents provide for it', 'bhLaw'),
    bidBond: rule(
      { minPct: null, maxPct: null, base: 'offer_value' },
      'Art. 28: every bid needs a bid bond; the Tender Board sets the amount',
      'bhLaw'
    ),
    bidBondValidity: null,
    performanceBondPct: null,
    offerValidityDays: rule({ min: 90, max: null, usual: 90 }, 'Art. 27: at least 90 days', 'bhLaw'),
    localPreference: null,
    language: null,
    notes: [rule('Local tenders are open to companies registered in Bahrain', 'Arts. 19 and 20', 'bhLaw')],
  },
};

export function countryByCode(code: string | null | undefined): CountryProfile {
  return (code && (COUNTRIES as Record<string, CountryProfile>)[code]) || COUNTRIES.SA;
}

export function isCountryCode(code: unknown): code is CountryCode {
  return typeof code === 'string' && (COUNTRY_CODES as readonly string[]).includes(code);
}

// ------------------------------------------------------------------ envelope documents

export interface EnvelopeDocument {
  key: string;
  envelope: Envelope;
  titleEn: string;
  titleAr: string;
  guidance: string;
  /** Countries the item applies to. Saudi Arabia uses its own catalogue, so it is never listed here. */
  countries: readonly Exclude<CountryCode, 'SA'>[];
  required: 'mandatory' | 'recommended';
  /** True when the bidder should record an expiry date that has to cover the opening date. */
  checkExpiry: boolean;
  tenderKeywords: RegExp;
  verification: VerificationStatus;
  /** Where the item comes from. Items that are common practice rather than law cite the practice. */
  source: SourceRef | null;
}

const NON_SA = ['AE', 'AE-DU', 'QA', 'KW', 'OM', 'BH'] as const;

const PRACTICE: SourceRef = {
  citation: 'Common tender practice; check the instructions to bidders',
  publisher: 'BidForge AI',
};

export const GULF_DOCUMENTS: readonly EnvelopeDocument[] = [
  // ------------------------------------------------------------------ technical envelope
  {
    key: 'gulf.technical_proposal',
    envelope: 'technical',
    titleEn: 'Technical proposal (approach, method, work plan)',
    titleAr: 'العرض الفني (المنهجية وخطة العمل)',
    guidance: 'Answer every technical requirement in the order the tender asks. No prices or rates in this envelope.',
    countries: NON_SA,
    required: 'mandatory',
    checkExpiry: false,
    tenderKeywords: /technical\s+(?:proposal|offer|submission)|العرض\s+الفني/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'gulf.compliance_statement',
    envelope: 'technical',
    titleEn: 'Compliance statement against the specifications',
    titleAr: 'بيان المطابقة مع المواصفات',
    guidance: 'List each specification clause with comply, partly comply or deviate, and the page that proves it.',
    countries: NON_SA,
    required: 'mandatory',
    checkExpiry: false,
    tenderKeywords: /compliance\s+(?:statement|matrix|sheet)|statement\s+of\s+compliance|deviation|بيان\s+المطابقة|الانحرافات/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'gulf.team_and_experience',
    envelope: 'technical',
    titleEn: 'Team CVs and similar past projects',
    titleAr: 'السير الذاتية للفريق والمشاريع المماثلة',
    guidance: 'Named key staff with CVs, and reference projects of similar size with the client and the year.',
    countries: NON_SA,
    required: 'recommended',
    checkExpiry: false,
    tenderKeywords: /curriculum\s+vitae|\bCVs?\b|similar\s+projects?|past\s+experience|السير\s+الذاتية|المشاريع\s+المماثلة/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'gulf.addenda_acknowledged',
    envelope: 'technical',
    titleEn: 'Signed acknowledgement of all addenda and clarifications',
    titleAr: 'إقرار باستلام جميع الملاحق والاستيضاحات',
    guidance: 'Confirm every addendum issued before closing is reflected in both envelopes.',
    countries: NON_SA,
    required: 'mandatory',
    checkExpiry: false,
    tenderKeywords: /addend(?:um|a)|clarification|ملحق|ملاحق|استيضاح/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'ae.supplier_register',
    envelope: 'technical',
    titleEn: 'Federal Supplier Register registration',
    titleAr: 'التسجيل في سجل الموردين الاتحادي',
    guidance: 'Needed before bidding to federal entities. It is renewed every year, so check it covers the closing date.',
    countries: ['AE'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /supplier\s+regist(?:er|ration)|سجل\s+الموردين/i,
    verification: 'confirmed',
    source: { citation: 'UAE Government portal: government tendering and awarding', ...S.aePortalGuide },
  },
  {
    key: 'ae.trade_licence',
    envelope: 'technical',
    titleEn: 'UAE trade licence',
    titleAr: 'الرخصة التجارية',
    guidance: 'Valid on the closing date and covering the activity of the tender.',
    countries: ['AE', 'AE-DU'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /trade\s+licen[cs]e|الرخصة\s+التجارية/i,
    verification: 'confirmed',
    source: { citation: 'Dubai Law 12/2020 Art. 15(1): licensed and registered in the UAE', ...S.dubaiLaw },
  },
  {
    key: 'ae.icv_certificate',
    envelope: 'technical',
    titleEn: 'In-country value (ICV) certificate',
    titleAr: 'شهادة القيمة الوطنية المضافة',
    guidance: 'Where the tender scores in-country value, attach the current certificate.',
    countries: ['AE'],
    required: 'recommended',
    checkExpiry: true,
    tenderKeywords: /in[-\s]country\s+value|\bICV\b|القيمة\s+(?:الوطنية\s+)?المضافة/i,
    verification: 'requires_authorized_review',
    source: { citation: 'Federal Decree-Law 11/2023 Art. 22(2)', ...S.aeFederalLaw },
  },
  {
    key: 'dxb.central_supplier_register',
    envelope: 'technical',
    titleEn: 'Central Register of Suppliers (Dubai) registration',
    titleAr: 'التسجيل في السجل المركزي للموردين (دبي)',
    guidance: 'Registered through the Dubai procurement system where the entity asks for it.',
    countries: ['AE-DU'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /central\s+register|esupply|السجل\s+المركزي/i,
    verification: 'confirmed',
    source: { citation: 'Dubai Law 12/2020 Art. 15(3)', ...S.dubaiLaw },
  },
  {
    key: 'qa.classification',
    envelope: 'technical',
    titleEn: 'Classification registered with the Government Procurement Regulatory Department',
    titleAr: 'التصنيف المسجل لدى إدارة تنظيم المشتريات الحكومية',
    guidance: 'Register the company classification on Monaqasat before bidding where the tender asks for a class.',
    countries: ['QA'],
    required: 'recommended',
    checkExpiry: true,
    tenderKeywords: /classification|monaqasat|التصنيف|مناقصات/i,
    verification: 'requires_authorized_review',
    source: { citation: 'Ashghal participation terms (Ashghal tenders)', ...S.qaAshghal },
  },
  {
    key: 'qa.financial_statements',
    envelope: 'technical',
    titleEn: 'Company financial statements',
    titleAr: 'القوائم المالية للشركة',
    guidance: 'Ashghal asks for audited financial statements through its e-tendering system.',
    countries: ['QA'],
    required: 'recommended',
    checkExpiry: false,
    tenderKeywords: /financial\s+statements?|audited\s+accounts|القوائم\s+المالية/i,
    verification: 'requires_authorized_review',
    source: { citation: 'Ashghal participation terms (Ashghal tenders)', ...S.qaAshghal },
  },
  {
    key: 'qa.icv',
    envelope: 'technical',
    titleEn: 'In-country value certificate or target',
    titleAr: 'شهادة أو مستهدف القيمة المحلية',
    guidance: 'Give the certificate for past contracts or the target in-country value for this bid.',
    countries: ['QA'],
    required: 'recommended',
    checkExpiry: false,
    tenderKeywords: /in[-\s]country\s+value|local\s+value|القيمة\s+المحلية/i,
    verification: 'requires_authorized_review',
    source: { citation: 'Cabinet Decision 11 of 2022', ...S.qaQna },
  },
  {
    key: 'kw.capt_registration',
    envelope: 'technical',
    titleEn: 'CAPT registration certificate',
    titleAr: 'شهادة التسجيل لدى الجهاز المركزي للمناقصات العامة',
    guidance: 'Registration with the Central Agency is needed to bid. It can take months, so start early.',
    countries: ['KW'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /central\s+agency|\bCAPT\b|الجهاز\s+المركزي/i,
    verification: 'confirmed',
    source: { citation: 'Law 49/2016 Art. 24', ...S.kwLaw },
  },
  {
    key: 'kw.company_documents',
    envelope: 'technical',
    titleEn: 'Commercial licence, articles of association, chamber certificate and commercial register',
    titleAr: 'الرخصة التجارية وعقد التأسيس وشهادة الغرفة والسجل التجاري',
    guidance: 'The documents the Agency lists for local companies; keep them current for the closing date.',
    countries: ['KW'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /commercial\s+licen[cs]e|chamber\s+of\s+commerce|الرخصة\s+التجارية|غرفة\s+التجارة/i,
    verification: 'confirmed',
    source: { citation: 'Executive Regulations Art. 15', ...S.kwLaw },
  },
  {
    key: 'kw.manpower_certificate',
    envelope: 'technical',
    titleEn: 'Public Authority for Manpower certificate on Kuwaiti employment',
    titleAr: 'شهادة الهيئة العامة للقوى العاملة بنسبة العمالة الوطنية',
    guidance: 'Shows the share of Kuwaiti staff the company employs.',
    countries: ['KW'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /manpower|القوى\s+العاملة|العمالة\s+الوطنية/i,
    verification: 'confirmed',
    source: { citation: 'Executive Regulations Art. 15', ...S.kwLaw },
  },
  {
    key: 'kw.arabic_translation',
    envelope: 'technical',
    titleEn: 'Certified Arabic translation of foreign documents',
    titleAr: 'ترجمة عربية معتمدة للمستندات الأجنبية',
    guidance: 'Foreign company documents are translated into Arabic by a certified translator and authenticated.',
    countries: ['KW'],
    required: 'recommended',
    checkExpiry: false,
    tenderKeywords: /certified\s+translat|ترجمة\s+معتمدة/i,
    verification: 'requires_authorized_review',
    source: {
      citation: 'Kuwait tender registration guidance (secondary source)',
      publisher: 'US International Trade Administration',
      url: 'https://www.trade.gov/market-intelligence/kuwait-regulations-public-tender-bidding-process',
    },
  },
  {
    key: 'om.registration',
    envelope: 'technical',
    titleEn: 'Commercial Register and Tender Board registration',
    titleAr: 'السجل التجاري والتسجيل لدى مجلس المناقصات',
    guidance: 'Local tenders are limited to registered companies; bids from unregistered bidders are excluded.',
    countries: ['OM'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /commercial\s+regist|tender\s+board|السجل\s+التجاري|مجلس\s+المناقصات/i,
    verification: 'requires_authorized_review',
    source: { citation: 'Tender Law Arts. 16 and 41(C)', ...S.omLaw },
  },
  {
    key: 'om.icv_plan',
    envelope: 'technical',
    titleEn: 'In-country value plan',
    titleAr: 'خطة القيمة المحلية المضافة',
    guidance: 'Where the tender scores in-country value, show how the contract spends in Oman.',
    countries: ['OM'],
    required: 'recommended',
    checkExpiry: false,
    tenderKeywords: /in[-\s]country\s+value|\bICV\b|القيمة\s+المحلية/i,
    verification: 'requires_authorized_review',
    source: { citation: 'In-Country Value policy (secondary source)', ...S.omTradeGov },
  },
  {
    key: 'bh.registration',
    envelope: 'technical',
    titleEn: 'Bahrain commercial registration',
    titleAr: 'السجل التجاري البحريني',
    guidance: 'Local tenders are open to companies registered in Bahrain; foreign winners register within 30 days.',
    countries: ['BH'],
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /commercial\s+regist|\bCR\b|السجل\s+التجاري/i,
    verification: 'confirmed',
    source: { citation: 'Legislative Decree 36/2002 Arts. 19 and 20', ...S.bhLaw },
  },

  // ------------------------------------------------------------------ commercial envelope
  {
    key: 'gulf.form_of_tender',
    envelope: 'commercial',
    titleEn: 'Signed form of tender (bid letter) with the total price',
    titleAr: 'خطاب العرض الموقّع بالسعر الإجمالي',
    guidance: 'The total in words and figures, matching the priced schedule to the last fils or halala.',
    countries: NON_SA,
    required: 'mandatory',
    checkExpiry: false,
    tenderKeywords: /form\s+of\s+(?:tender|bid)|bid\s+letter|tender\s+letter|خطاب\s+العرض|نموذج\s+العطاء/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'gulf.priced_boq',
    envelope: 'commercial',
    titleEn: 'Priced bill of quantities or price schedule',
    titleAr: 'جدول الكميات المسعّر',
    guidance: 'Every line priced in the tender currency. Qatar (Ashghal) asks for it scanned and as editable Excel.',
    countries: NON_SA,
    required: 'mandatory',
    checkExpiry: false,
    tenderKeywords: /bill\s+of\s+quantities|\bBOQ\b|price\s+schedule|جدول\s+الكميات/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'gulf.bid_bond',
    envelope: 'commercial',
    titleEn: 'Bid bond (tender guarantee)',
    titleAr: 'الضمان الابتدائي (كفالة العطاء)',
    guidance:
      'An unconditional bank guarantee in the buyer\'s name for the amount and period the tender sets. Some tenders want it in the technical envelope: follow the instructions to bidders.',
    countries: NON_SA,
    required: 'mandatory',
    checkExpiry: true,
    tenderKeywords: /bid\s+bond|tender\s+(?:bond|guarantee)|bid\s+security|الضمان\s+الابتدائي|التأمين\s+الأولي|كفالة/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'gulf.payment_terms_deviations',
    envelope: 'commercial',
    titleEn: 'Payment terms and commercial deviations',
    titleAr: 'شروط الدفع والانحرافات التجارية',
    guidance: 'State accepted payment terms and any commercial deviations; many buyers reject offers with conditions.',
    countries: NON_SA,
    required: 'recommended',
    checkExpiry: false,
    tenderKeywords: /payment\s+terms|commercial\s+deviation|شروط\s+الدفع/i,
    verification: 'confirmed',
    source: PRACTICE,
  },
  {
    key: 'kw.local_products_share',
    envelope: 'commercial',
    titleEn: 'Local products and local subcontracting shares',
    titleAr: 'نسبة المنتجات المحلية والتعاقد الباطن المحلي',
    guidance: 'Under Law 94/2026: at least 30% of products from the Industrial Guide and 30% of works to local contractors.',
    countries: ['KW'],
    required: 'recommended',
    checkExpiry: false,
    tenderKeywords: /local\s+products?|industrial\s+guide|المنتج\s+المحلي|الدليل\s+الصناعي/i,
    verification: 'requires_authorized_review',
    source: { citation: 'Law 94/2026 amending Law 49/2016', ...S.kwAmendment2026 },
  },
];

export function gulfDocumentByKey(key: string): EnvelopeDocument | undefined {
  return GULF_DOCUMENTS.find((d) => d.key === key);
}

export function documentsForCountry(code: CountryCode): EnvelopeDocument[] {
  if (code === 'SA') return [];
  return GULF_DOCUMENTS.filter((d) => (d.countries as readonly string[]).includes(code));
}

/**
 * Which envelope each Saudi checklist item belongs to. Company documents qualify the bidder and go
 * with the technical offer on Etimad; prices, guarantees and the national products share go with
 * the financial offer. The local content baseline and target are technical (Local Content
 * Preference Regulations Arts. 15(2) and 16(1)).
 */
export const SAUDI_ENVELOPE: Record<string, Envelope> = {
  commercial_registration: 'technical',
  zakat_tax_certificate: 'technical',
  gosi_certificate: 'technical',
  chamber_membership: 'technical',
  saudization_certificate: 'technical',
  classification_certificate: 'technical',
  contractors_authority_membership: 'technical',
  engineers_council_membership: 'technical',
  sme_evidence: 'technical',
  investment_licence: 'technical',
  vat_registration: 'commercial',
  tender_booklet_purchased: 'technical',
  technical_offer: 'technical',
  financial_offer: 'commercial',
  tender_specific_documents: 'technical',
  initial_guarantee: 'commercial',
  local_content_target: 'technical',
  local_content_baseline: 'technical',
  national_products_share: 'commercial',
  arabic_documents: 'technical',
};

export function saudiEnvelopeFor(key: string): Envelope {
  return SAUDI_ENVELOPE[key] ?? 'technical';
}

export const ENVELOPE_MODE_TEXT: Record<EnvelopeMode, string> = {
  required: 'The law requires separate sealed technical and financial offers.',
  by_rule: 'Separate technical and financial files are required above a value or when the buyer asks.',
  if_tender_says: 'One envelope unless the tender documents ask for two. Check the instructions to bidders.',
  not_stated: 'The sources read do not set an envelope rule. Follow the tender documents.',
};
