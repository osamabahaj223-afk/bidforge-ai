/**
 * The standard sections of the technical and the commercial (financial) offer in Gulf public
 * tenders, with English and Arabic titles and, per country, how firmly the sources ask for each.
 *
 * Levels:
 *  - mandatory: a law or regulation says the offer must contain it.
 *  - expected: an official model tender booklet or regulation lists it as standard offer content.
 *    The tender documents still decide the exact list.
 *  - if_applicable: only when the tender or the bidder's situation calls for it (a joint venture,
 *    a local content mechanism, an alternative offer the tender allows).
 *  - practice: common tender practice or international standard forms; no Gulf rule was found.
 *
 * Each source says whether it is official or secondary. A level that rests only on a secondary
 * source is marked `requires_authorized_review`. Nothing here is legal advice, and the tender's
 * own instructions to bidders always take precedence.
 *
 * The envelope documents (CR, Zakat, bonds...) are tracked in `countries.ts` and the Saudi
 * catalogue; these sections are the narrative and priced parts of each offer.
 *
 * Shared by the server and the browser, so it must stay free of server imports.
 */

import type { SourceRef, VerificationStatus } from '../saudi-tender/catalogue';
import { COUNTRY_CODES, type CountryCode, type Envelope } from './countries';
import { outlineFor, type OutlineHeading } from './section-outline';

export type SectionLevel = 'mandatory' | 'expected' | 'if_applicable' | 'practice';

export const SECTION_LEVEL_TEXT: Record<SectionLevel, string> = {
  mandatory: 'Required by law',
  expected: 'Standard in official tender booklets',
  if_applicable: 'Only when the tender or your situation calls for it',
  practice: 'Common practice',
};

export interface SectionSource {
  ref: SourceRef;
  official: boolean;
  /** Countries the source speaks for. */
  countries: readonly CountryCode[];
}

export interface GulfProposalSection {
  key: string;
  envelope: Envelope;
  titleEn: string;
  titleAr: string;
  guidance: string;
  expectedTables: string[];
  /** Kept in every default proposal even where the sources only show it as practice. */
  core: boolean;
  rtl?: boolean;
  /** Level per country; countries not listed use `defaultLevel`. */
  levels: Partial<Record<CountryCode, SectionLevel>>;
  defaultLevel: SectionLevel;
  sources: SectionSource[];
}

const ALL = COUNTRY_CODES;

const SRC = {
  saBooklet: {
    citation: 'MoF model tender booklet (general construction), cl. 35-41 and Annex 1',
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://www.mof.gov.sa/documents/516178/516180/%D9%86%D9%85%D9%88%D8%B0%D8%AC+%D9%83%D8%B1%D8%A7%D8%B3%D8%A9+%D8%A7%D9%84%D8%B4%D8%B1%D9%88%D8%B7+%D9%88%D8%A7%D9%84%D9%85%D9%88%D8%A7%D8%B5%D9%81%D8%A7%D8%AA+%28%D8%A5%D9%86%D8%B4%D8%A7%D8%A1%D8%A7%D8%AA+%D8%B9%D8%A7%D9%85%D8%A9%29+%281%29.pdf/c26647af-f446-0758-f8ee-9ba43bbe1c19',
  },
  saMoj: {
    citation: 'Ministry of Justice tender booklet, technical offer items and annexes (older booklet)',
    publisher: 'Ministry of Justice (Saudi Arabia)',
    url: 'https://www.moj.gov.sa/Documents/Project_specifications.doc',
  },
  saLaw: {
    citation: 'GTPL (M/128, 1440H)',
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://www.mof.gov.sa/en/Documents/Government_Tenders_and_Procurement_Law.pdf',
  },
  saRegs: {
    citation: 'GTPL Implementing Regulations',
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://mof.gov.sa/en/Knowledgecenter/newGovTendandProcLow/Documents/Executive%20Regulations.pdf',
  },
  saLocalContent: {
    citation: 'Local Content Preference Regulations',
    publisher: 'Ministry of Finance (Saudi Arabia)',
    url: 'https://mof.gov.sa/en/docslibrary/RegulationsInstructions/Documents/Regulations%20on%20Preference%20for%20Local%20Content%20and%20Local%20SMEs%20and%20Companies%20Listed%20on%20the%20Capital%20Market%20in%20Business%20and%20Procurement%20Transactions2.pdf',
  },
  aeLaw: {
    citation: 'Federal Decree-Law 11/2023',
    publisher: 'Ministry of Finance (UAE)',
    url: 'https://www.mof.gov.ae/wp-content/uploads/2024/01/Federal-Law-No.-11-of-2023-on-Procurements-in-the-Federal-Government.pdf',
  },
  aeIcv: {
    citation: 'MoF and MoIAT statement on the ICV programme in federal procurement',
    publisher: 'Ministry of Finance (UAE)',
    url: 'https://mof.gov.ae/en/news/ministry-of-industry-and-advanced-technology-and-ministry-of-finance-start-implementing-the-in-country-value-program-on-all-federal-government-procurement-in-the-uae/',
  },
  dubaiLaw: {
    citation: 'Dubai Law 12/2020',
    publisher: 'Government of Dubai (official English text)',
    url: 'https://www.gdrfad.gov.ae/themes/gdrfad/content/pdf/law_no.(12)of2020_en.pdf',
  },
  qaAshghal: {
    citation: 'Ashghal tender participation terms',
    publisher: 'Public Works Authority (Ashghal), Qatar',
    url: 'https://www.ashghal.gov.qa/en/Tenders/Pages/ParticipationTerms.aspx',
  },
  qaRegsSummary: {
    citation: 'Qatar Law 24/2015 implementing regulations (2016), as summarised by Al Sharq; may be superseded by the 2019 regulations',
    publisher: 'Al Sharq newspaper (secondary source)',
    url: 'https://al-sharq.com/article/30/06/2016/%D8%A8%D9%88%D8%A7%D8%A8%D8%A9-%D8%A7%D9%84%D8%B4%D8%B1%D9%82-%D8%AA%D9%86%D8%B4%D8%B1-%D8%A3%D8%A8%D8%B1%D8%B2-%D9%85%D9%88%D8%A7%D8%AF-%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9-%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9-%D9%84%D9%82%D8%A7%D9%86%D9%88%D9%86-%D8%AA%D9%86%D8%B8%D9%8A%D9%85-%D8%A7%D9%84%D9%85%D9%86%D8%A7%D9%82%D8%B5%D8%A7%D8%AA-%D9%88%D8%A7%D9%84%D9%85%D8%B2%D8%A7%D9%8A%D8%AF%D8%A7%D8%AA',
  },
  qaTradeGov: {
    citation: 'Country commercial guide, Qatar: selling to the public sector',
    publisher: 'US International Trade Administration (secondary source)',
    url: 'https://trade.gov/country-commercial-guides/qatar-selling-public-sector',
  },
  kwRegs: {
    citation: 'Kuwait Public Tenders Law 49/2016 and its Executive Regulation',
    publisher: 'Copy published by Kuwait University',
    url: 'https://pur.ku.edu.kw/sites/default/files/2025-06/%D9%82%D8%A7%D9%86%D9%88%D9%86%20%D8%A7%D9%84%D9%85%D9%86%D8%A7%D9%82%D8%B5%D8%A7%D8%AA%20%D8%A7%D9%84%D8%B9%D8%A7%D9%85%D8%A9%20%D9%85%D8%B9%20%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9%20%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9.pdf',
  },
  omLaw: {
    citation: 'Oman Tender Law, Royal Decree 36/2008',
    publisher: 'Copy published by UN ESCWA (secondary copy of the official text)',
    url: 'https://alp.unescwa.org/sites/default/files/2023-03/Public%20Procurement%20law%20no%2036%202008%20and%20amendments.pdf',
  },
  omTradeGov: {
    citation: 'Country commercial guide, Oman: selling to the public sector',
    publisher: 'US International Trade Administration (secondary source)',
    url: 'https://trade.gov/country-commercial-guides/oman-selling-public-sector',
  },
  bhLaw: {
    citation: 'Bahrain Legislative Decree 36/2002 (article numbers read from a poor text copy)',
    publisher: 'Legislation and Legal Opinion Commission, Bahrain',
    url: 'https://www.lloc.gov.bh/FullEn/L3602.docx',
  },
  mdbForms: {
    citation: 'Standard Request for Proposals forms TECH-1 to TECH-6 and FIN-1 to FIN-4 (international practice)',
    publisher: 'Caribbean Development Bank master RFP template (secondary source)',
    url: 'https://www.caribank.org/sites/default/files/publication-resources/Standard-Request-for-Proposal-Document-Template.pdf',
  },
} as const satisfies Record<string, SourceRef>;

type SrcKey = keyof typeof SRC;

const OFFICIAL: ReadonlySet<SrcKey> = new Set<SrcKey>([
  'saBooklet',
  'saMoj',
  'saLaw',
  'saRegs',
  'saLocalContent',
  'aeLaw',
  'aeIcv',
  'dubaiLaw',
  'qaAshghal',
  'kwRegs',
  'bhLaw',
]);

function src(key: SrcKey, articles: string, countries: readonly CountryCode[]): SectionSource {
  const base = SRC[key];
  return {
    ref: { ...base, citation: articles ? `${base.citation}, ${articles}` : base.citation },
    official: OFFICIAL.has(key),
    countries,
  };
}

const PRACTICE_SRC = src('mdbForms', '', ALL);

export const GULF_PROPOSAL_SECTIONS: readonly GulfProposalSection[] = [
  // ------------------------------------------------------------------ technical offer
  {
    key: 'technical_cover_letter',
    envelope: 'technical',
    titleEn: 'Technical Offer Covering Letter',
    titleAr: 'خطاب تقديم العرض الفني',
    guidance:
      'A short letter on company letterhead naming the tender and its number, listing what the technical offer contains and who to contact. Signed by the authorised signatory. No prices.',
    expectedTables: [],
    core: true,
    levels: {},
    defaultLevel: 'practice',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'executive_summary',
    envelope: 'technical',
    titleEn: 'Executive Summary & Scope Overview',
    titleAr: 'الملخص التنفيذي ونطاق العمل',
    guidance: 'Summarise the scope, outcomes and why your offer meets the requirements. No prices.',
    expectedTables: ['Requirement Alignment Summary'],
    core: true,
    levels: { SA: 'expected' },
    defaultLevel: 'practice',
    sources: [src('saMoj', 'technical offer item (a)', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'company_profile',
    envelope: 'technical',
    titleEn: 'Company Profile & Bidder Information',
    titleAr: 'نبذة عن الشركة وبيانات المتنافس',
    guidance: 'Legal name, address, ownership and management, organisation chart, main activity and years in business.',
    expectedTables: [],
    core: true,
    levels: { SA: 'expected', QA: 'expected' },
    defaultLevel: 'practice',
    sources: [
      src('saMoj', 'technical offer item (b) and Annex (b)', ['SA']),
      src('qaRegsSummary', 'Art. 28', ['QA']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'administrative_documents',
    envelope: 'technical',
    titleEn: 'Administrative & Qualification Documents',
    titleAr: 'المستندات النظامية ووثائق التأهيل',
    guidance:
      'List each registration and certificate the tender asks for (CR, Zakat and tax, GOSI, Chamber of Commerce, Saudization (Nitaqat), classification, professional bodies) with its number. They are taken from the company documents saved once in the company profile, so they do not have to be entered for each tender.',
    expectedTables: ['Statutory Documents Register'],
    core: true,
    levels: { SA: 'mandatory', KW: 'mandatory' },
    defaultLevel: 'expected',
    sources: [
      src('saRegs', 'Art. 13(1) and Art. 61(5)', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 15', ['KW']),
      src('aeLaw', 'supplier registration', ['AE']),
      src('dubaiLaw', 'Art. 15(3) Central Register of Suppliers', ['AE-DU']),
      src('omLaw', 'Arts. 16 and 41 registration', ['OM']),
      src('bhLaw', 'Arts. 19 and 20 registration', ['BH']),
      src('qaAshghal', 'registration and classification', ['QA']),
    ],
  },
  {
    key: 'past_experience',
    envelope: 'technical',
    titleEn: 'Previous Experience & Similar Projects',
    titleAr: 'الخبرات السابقة والمشاريع المماثلة',
    guidance: 'Similar projects with client, scope, value, dates and role. Attach client references or completion certificates.',
    expectedTables: ['Similar Projects'],
    core: true,
    levels: { SA: 'expected', KW: 'expected', QA: 'expected' },
    defaultLevel: 'practice',
    sources: [
      src('saBooklet', 'cl. 35 (previous experience)', ['SA']),
      src('saMoj', 'Annex (c)', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 35', ['KW']),
      src('qaRegsSummary', 'Art. 28(5)', ['QA']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'understanding_requirements',
    envelope: 'technical',
    titleEn: 'Understanding of Requirements & Comments on Scope',
    titleAr: 'فهم المتطلبات والملاحظات على نطاق العمل',
    guidance: 'Restate the buyer’s objectives in your own words and note any gaps or clarifications on the scope of work.',
    expectedTables: [],
    core: true,
    levels: { SA: 'expected' },
    defaultLevel: 'practice',
    sources: [src('saMoj', 'technical offer item (c)', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'technical_architecture',
    envelope: 'technical',
    titleEn: 'Proposed Solution, Technical Architecture & Security',
    titleAr: 'الحل المقترح والبنية الفنية والأمن',
    guidance: 'Describe the proposed solution, products and techniques in full, with integration and security controls.',
    expectedTables: [],
    core: true,
    levels: { SA: 'expected' },
    defaultLevel: 'practice',
    sources: [src('saMoj', 'technical offer item (d) and product detail', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'delivery_methodology',
    envelope: 'technical',
    titleEn: 'Approach & Methodology',
    titleAr: 'منهجية التنفيذ',
    guidance: 'How the work will be done, phase by phase, including testing, acceptance and handover.',
    expectedTables: [],
    core: true,
    levels: { SA: 'expected', KW: 'expected' },
    defaultLevel: 'practice',
    sources: [
      src('saBooklet', 'cl. 35 (work methodology)', ['SA']),
      src('saMoj', 'technical offer item (e)', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 35 (execution method)', ['KW']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'work_plan_schedule',
    envelope: 'technical',
    titleEn: 'Work Plan & Project Schedule',
    titleAr: 'خطة العمل والجدول الزمني',
    guidance: 'Milestones, durations and dependencies against the contract period.',
    expectedTables: ['Milestone Schedule'],
    core: true,
    levels: { SA: 'expected', KW: 'expected' },
    defaultLevel: 'practice',
    sources: [
      src('saBooklet', 'cl. 35 (time schedule)', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 35', ['KW']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'deliverables',
    envelope: 'technical',
    titleEn: 'Deliverables',
    titleAr: 'المخرجات',
    guidance: 'Each interim and final deliverable, its format and when it is due.',
    expectedTables: ['Schedule of Deliverables'],
    core: true,
    levels: { SA: 'expected' },
    defaultLevel: 'practice',
    sources: [src('saMoj', 'technical offer item (g)', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'team_cvs',
    envelope: 'technical',
    titleEn: 'Project Team, Key Personnel & CVs',
    titleAr: 'فريق العمل والكوادر الرئيسية والسير الذاتية',
    guidance: 'Organisation chart, roles, time on the project and a CV for each key person. Show local (Saudi or national) staff where the tender asks.',
    expectedTables: ['Key Personnel'],
    core: true,
    levels: { SA: 'expected', KW: 'expected', QA: 'expected' },
    defaultLevel: 'practice',
    sources: [
      src('saBooklet', 'cl. 35 (work team)', ['SA']),
      src('saMoj', 'Annex (e)', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 35 (supervising technical staff)', ['KW']),
      src('qaRegsSummary', 'Art. 28(5)', ['QA']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'technical_compliance',
    envelope: 'technical',
    titleEn: 'Technical Compliance Statement & Product Data',
    titleAr: 'بيان المطابقة الفنية وبيانات المنتجات',
    guidance: 'Clause-by-clause compliance against the specification, with datasheets, catalogues, drawings and country of origin.',
    expectedTables: ['Technical Compliance Matrix'],
    core: true,
    levels: { SA: 'expected', KW: 'expected', QA: 'expected' },
    defaultLevel: 'practice',
    sources: [
      src('saMoj', 'product and technique detail', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 28 (technical data)', ['KW']),
      src('qaRegsSummary', 'Art. 28(2) and 28(6)', ['QA']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'equipment_resources',
    envelope: 'technical',
    titleEn: 'Equipment, Tools & Resources',
    titleAr: 'المعدات والأدوات والموارد',
    guidance: 'Equipment, facilities and tools you will use, owned or hired.',
    expectedTables: [],
    core: false,
    levels: { KW: 'expected', QA: 'expected' },
    defaultLevel: 'if_applicable',
    sources: [
      src('kwRegs', 'Executive Regulation Art. 35 (equipment)', ['KW']),
      src('qaRegsSummary', 'Art. 28(3)', ['QA']),
    ],
  },
  {
    key: 'quality_assurance',
    envelope: 'technical',
    titleEn: 'Quality Assurance & Quality Control (QA/QC)',
    titleAr: 'ضمان الجودة ومراقبتها',
    guidance: 'Quality plan, reviews, testing and certifications such as ISO 9001.',
    expectedTables: [],
    core: false,
    levels: {},
    defaultLevel: 'practice',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'hse_plan',
    envelope: 'technical',
    titleEn: 'Health, Safety & Environment (HSE)',
    titleAr: 'الصحة والسلامة والبيئة',
    guidance: 'Site safety, environmental controls and incident reporting. Usually needed for construction, engineering and on-site services.',
    expectedTables: [],
    core: false,
    levels: {},
    defaultLevel: 'if_applicable',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'subcontractors',
    envelope: 'technical',
    titleEn: 'Subcontractors & Sub-consultants',
    titleAr: 'مقاولو الباطن',
    guidance: 'Who will do which part of the work, with their registrations. Kuwait may require Kuwaiti subcontractors.',
    expectedTables: ['Proposed Subcontractors'],
    core: false,
    levels: {},
    defaultLevel: 'if_applicable',
    sources: [
      src('saMoj', 'Annex (d)', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 28 (Kuwaiti subcontractors)', ['KW']),
    ],
  },
  {
    key: 'local_content_plan',
    envelope: 'technical',
    titleEn: 'Local Content / In-Country Value (ICV) Plan',
    titleAr: 'خطة المحتوى المحلي والقيمة المضافة الوطنية',
    guidance:
      'Saudi Arabia: target local content percentage and baseline, entered on the Etimad form when the tender applies the mechanism; leaving them out excludes the bid. UAE, Qatar and Oman: ICV certificate or commitment where the buyer evaluates it.',
    expectedTables: ['Local Content Target'],
    core: false,
    levels: { SA: 'if_applicable', AE: 'if_applicable', 'AE-DU': 'if_applicable', QA: 'if_applicable', OM: 'if_applicable' },
    defaultLevel: 'practice',
    sources: [
      src('saBooklet', 'cl. 35 (target local content percentage)', ['SA']),
      src('saLocalContent', 'Arts. 15(2), 16(1) and 25(1)', ['SA']),
      src('aeIcv', '', ['AE', 'AE-DU']),
      src('qaTradeGov', 'ICV in energy-sector tenders', ['QA']),
      src('omTradeGov', 'ICV commitment', ['OM']),
    ],
  },
  {
    key: 'joint_venture',
    envelope: 'technical',
    titleEn: 'Joint Venture / Consortium Arrangement',
    titleAr: 'التحالف',
    guidance: 'Members, lead member, share of work and the joint and several liability undertaking.',
    expectedTables: [],
    core: false,
    levels: {},
    defaultLevel: 'if_applicable',
    sources: [src('saRegs', 'Art. 31(1)', ['SA'])],
  },
  {
    key: 'technical_assumptions_risks',
    envelope: 'technical',
    titleEn: 'Assumptions, Risks & Deviations',
    titleAr: 'الافتراضات والمخاطر والانحرافات',
    guidance: 'Scope boundaries, risks and mitigations, and any deviation from the specification stated clause by clause.',
    expectedTables: [],
    core: true,
    levels: {},
    defaultLevel: 'practice',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'project_management',
    envelope: 'technical',
    titleEn: 'Project Management, Governance & Reporting',
    titleAr: 'إدارة المشروع والحوكمة والتقارير',
    guidance: 'Steering committee, progress meetings and reports, change control and how risks and issues are escalated.',
    expectedTables: [],
    core: true,
    levels: {},
    defaultLevel: 'practice',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'cybersecurity_data_protection',
    envelope: 'technical',
    titleEn: 'Cybersecurity & Data Protection',
    titleAr: 'الأمن السيبراني وحماية البيانات',
    guidance:
      'How you meet the cybersecurity controls the tender cites, where data is hosted and how personal data is protected. Name only certificates and approvals you actually hold.',
    expectedTables: [],
    core: false,
    levels: {},
    defaultLevel: 'if_applicable',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'training_knowledge_transfer',
    envelope: 'technical',
    titleEn: 'Training & Knowledge Transfer',
    titleAr: 'التدريب ونقل المعرفة',
    guidance: 'Training programmes, who is trained and for how many hours, and how knowledge passes to the buyer’s staff.',
    expectedTables: ['Training Plan'],
    core: false,
    levels: {},
    defaultLevel: 'if_applicable',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'support_warranty',
    envelope: 'technical',
    titleEn: 'Warranty, Maintenance & Technical Support',
    titleAr: 'الضمان والصيانة والدعم الفني',
    guidance: 'Warranty period and what it covers, support hours and service levels, preventive and corrective maintenance.',
    expectedTables: ['Service Levels'],
    core: false,
    levels: {},
    defaultLevel: 'if_applicable',
    sources: [PRACTICE_SRC],
  },
  {
    key: 'appendices',
    envelope: 'technical',
    titleEn: 'Appendices & Supporting Documents',
    titleAr: 'الملاحق والمستندات الداعمة',
    guidance: 'Copies of company documents, completion certificates, CVs, datasheets and every form the tender booklet asks to be attached.',
    expectedTables: [],
    core: true,
    levels: {},
    defaultLevel: 'practice',
    sources: [src('saRegs', 'Art. 13(1)(j) (other documents the tender asks for)', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'arabic_summary',
    envelope: 'technical',
    titleEn: 'Arabic Summary of the Technical Offer',
    titleAr: 'ملخص العرض الفني باللغة العربية',
    guidance:
      'Only for an offer written in English: a short Arabic summary for buyers who need Arabic. Arabic prevails in UAE federal and Dubai tenders. An offer written in Arabic, or in Arabic and English, does not need it.',
    expectedTables: [],
    core: false,
    rtl: true,
    levels: { AE: 'expected', 'AE-DU': 'expected' },
    defaultLevel: 'if_applicable',
    sources: [
      src('aeLaw', 'Art. 39(1) (Arabic language)', ['AE']),
      src('dubaiLaw', 'Art. 24(a)(10) (Arabic prevails)', ['AE-DU']),
    ],
  },

  // ------------------------------------------------------------------ commercial (financial) offer
  {
    key: 'offer_letter',
    envelope: 'commercial',
    titleEn: 'Bid Submission Letter (Form of Tender)',
    titleAr: 'خطاب تقديم العرض',
    guidance:
      'Total price in figures and words, offer validity and any discount. In Saudi Arabia a discount counts only if it is in this letter. The authorised signatory signs it.',
    expectedTables: [],
    core: true,
    levels: { SA: 'mandatory', KW: 'mandatory', QA: 'mandatory' },
    defaultLevel: 'expected',
    sources: [
      src('saLaw', 'Art. 40(1)', ['SA']),
      src('saRegs', 'Art. 61(3)', ['SA']),
      src('saBooklet', 'Annex 1', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 28', ['KW']),
      src('qaRegsSummary', 'Art. 28(1)', ['QA']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'commercial_pricing_schedule',
    envelope: 'commercial',
    titleEn: 'Commercial Summary & Pricing Schedule',
    titleAr: 'ملخص العرض المالي وجدول الأسعار',
    guidance: 'Total fee by lot or phase, pricing basis and summary of commercial compliance.',
    expectedTables: ['Pricing Schedule'],
    core: true,
    levels: { SA: 'expected' },
    defaultLevel: 'practice',
    sources: [src('saBooklet', 'cl. 36 and 37', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'priced_boq',
    envelope: 'commercial',
    titleEn: 'Priced Bill of Quantities (BOQ)',
    titleAr: 'جدول الكميات والأسعار',
    guidance:
      'Price every item, unit and total, in figures and words, with no reservations. Saudi Arabia: show the national product share and country of origin per item where local content applies. Ashghal asks for the BOQ as a scan and as editable Excel.',
    expectedTables: ['Bill of Quantities'],
    core: true,
    levels: { SA: 'mandatory', KW: 'mandatory', QA: 'mandatory' },
    defaultLevel: 'expected',
    sources: [
      src('saRegs', 'Art. 69', ['SA']),
      src('saLocalContent', 'Art. 11(3)', ['SA']),
      src('kwRegs', 'Executive Regulation Art. 28', ['KW']),
      src('qaAshghal', 'BOQ submission format', ['QA']),
      PRACTICE_SRC,
    ],
  },
  {
    key: 'commercial_rate_breakdown',
    envelope: 'commercial',
    titleEn: 'Cost Breakdown, Rates & Taxes (VAT)',
    titleAr: 'تحليل الأسعار والضرائب',
    guidance: 'Rates, reimbursables and a statement that prices include all taxes and fees, with VAT shown as the tender asks.',
    expectedTables: ['Rate Breakdown'],
    core: true,
    levels: { SA: 'expected' },
    defaultLevel: 'practice',
    sources: [src('saBooklet', 'cl. 39 (taxes and fees)', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'bid_bond',
    envelope: 'commercial',
    titleEn: 'Bid Bond / Initial Guarantee',
    titleAr: 'الضمان الابتدائي',
    guidance:
      'Amount, issuing bank and validity. Saudi Arabia: 1-2%, original bond in the financial file, SMEs may be exempt. Kuwait puts the bond in the technical envelope. Check the tender for the exact figure.',
    expectedTables: [],
    core: true,
    levels: { AE: 'if_applicable' },
    defaultLevel: 'mandatory',
    sources: [
      src('saLaw', 'Arts. 41 and 42', ['SA']),
      src('saRegs', 'Art. 70', ['SA']),
      src('saBooklet', 'cl. 41', ['SA']),
      src('aeLaw', 'Art. 32 (if required)', ['AE']),
      src('dubaiLaw', 'Art. 31', ['AE-DU']),
      src('qaAshghal', 'tender bond', ['QA']),
      src('kwRegs', 'Law Art. 45 and Executive Regulation Arts. 28 and 30', ['KW']),
      src('omLaw', 'Art. 43', ['OM']),
      src('bhLaw', 'Art. 28', ['BH']),
    ],
  },
  {
    key: 'commercial_payment_milestones',
    envelope: 'commercial',
    titleEn: 'Payment Schedule & Offer Validity',
    titleAr: 'جدول الدفعات ومدة سريان العرض',
    guidance: 'Payment milestones and triggers, invoicing and how long the offer stays valid.',
    expectedTables: ['Payment Schedule'],
    core: true,
    levels: { SA: 'expected' },
    defaultLevel: 'practice',
    sources: [src('saBooklet', 'cl. 36 and 38 (payment schedule)', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'local_content_pricing',
    envelope: 'commercial',
    titleEn: 'Local Content & National Product Price Preference',
    titleAr: 'تفضيل المحتوى المحلي والمنتج الوطني في الأسعار',
    guidance: 'Which priced items qualify for the national product or local content preference, and the evidence for each.',
    expectedTables: [],
    core: false,
    levels: { SA: 'if_applicable', AE: 'if_applicable', KW: 'if_applicable', OM: 'if_applicable' },
    defaultLevel: 'practice',
    sources: [
      src('saLocalContent', 'Art. 11(3)', ['SA']),
      src('aeLaw', 'Art. 22(2) (preferential margin)', ['AE']),
      src('kwRegs', 'Law Art. 62 (local product preference)', ['KW']),
      src('omLaw', 'Art. 36', ['OM']),
    ],
  },
  {
    key: 'alternative_offer',
    envelope: 'commercial',
    titleEn: 'Alternative Offer (only if allowed)',
    titleAr: 'العرض البديل (إن سُمح به)',
    guidance: 'Only when the tender documents allow an alternative. Price it separately from the main offer.',
    expectedTables: [],
    core: false,
    levels: {},
    defaultLevel: 'if_applicable',
    sources: [src('saRegs', 'Art. 63', ['SA'])],
  },
  {
    key: 'commercial_assumptions',
    envelope: 'commercial',
    titleEn: 'Commercial Terms, Assumptions & Deviations',
    titleAr: 'الشروط التجارية والافتراضات والانحرافات',
    guidance: 'Commercial assumptions and exclusions. Reservations on prices can get a bid excluded, so keep them out of the BOQ.',
    expectedTables: [],
    core: true,
    levels: {},
    defaultLevel: 'practice',
    sources: [src('saRegs', 'Art. 69', ['SA']), PRACTICE_SRC],
  },
  {
    key: 'arabic_commercial_summary',
    envelope: 'commercial',
    titleEn: 'Arabic Summary of the Financial Offer',
    titleAr: 'ملخص العرض المالي باللغة العربية',
    guidance:
      'Only for a financial offer written in English: a short Arabic summary of the total price and the main commercial terms, for buyers who need Arabic. A financial offer written in Arabic, or in Arabic and English, does not need it.',
    expectedTables: [],
    core: false,
    rtl: true,
    levels: { AE: 'expected', 'AE-DU': 'expected' },
    defaultLevel: 'if_applicable',
    sources: [
      src('aeLaw', 'Art. 39(1) (Arabic language)', ['AE']),
      src('dubaiLaw', 'Art. 24(a)(10) (Arabic prevails)', ['AE-DU']),
    ],
  },
];

export function sectionLevel(section: GulfProposalSection, country: CountryCode): SectionLevel {
  return section.levels[country] ?? section.defaultLevel;
}

/** Sources that speak for this country, official first. */
export function sectionSources(section: GulfProposalSection, country: CountryCode): SectionSource[] {
  return section.sources
    .filter((s) => s.countries.includes(country))
    .sort((a, b) => Number(b.official) - Number(a.official));
}

/**
 * Confirmed only when an official source backs the level for this country. A level that rests on
 * a secondary source, or on practice alone, needs a person to check the tender.
 */
export function sectionVerification(section: GulfProposalSection, country: CountryCode): VerificationStatus {
  const level = sectionLevel(section, country);
  if (level === 'practice') return 'requires_authorized_review';
  const sources = sectionSources(section, country);
  return sources.some((s) => s.official) ? 'confirmed' : 'requires_authorized_review';
}

/** Included in a new proposal by default; the rest are offered to add. */
export function isDefaultSection(section: GulfProposalSection, country: CountryCode): boolean {
  const level = sectionLevel(section, country);
  return section.core || level === 'mandatory' || level === 'expected';
}

/**
 * The order sections take in a submitted offer. Technical offers in Saudi and Gulf practice open
 * with the covering letter and the summary, prove the bidder's standing and experience, describe
 * the work, then close with compliance, assumptions and appendices.
 */
export const SECTION_ORDER: Readonly<Record<Envelope, readonly string[]>> = {
  technical: [
    'technical_cover_letter',
    'executive_summary',
    'company_profile',
    'administrative_documents',
    'past_experience',
    'understanding_requirements',
    'technical_architecture',
    'delivery_methodology',
    'work_plan_schedule',
    'project_management',
    'team_cvs',
    'deliverables',
    'quality_assurance',
    'hse_plan',
    'cybersecurity_data_protection',
    'training_knowledge_transfer',
    'support_warranty',
    'equipment_resources',
    'subcontractors',
    'local_content_plan',
    'joint_venture',
    'technical_compliance',
    'technical_assumptions_risks',
    'appendices',
    'arabic_summary',
  ],
  commercial: [
    'offer_letter',
    'commercial_pricing_schedule',
    'priced_boq',
    'commercial_rate_breakdown',
    'bid_bond',
    'commercial_payment_milestones',
    'local_content_pricing',
    'alternative_offer',
    'commercial_assumptions',
    'arabic_commercial_summary',
  ],
};

function orderIndex(section: GulfProposalSection): number {
  const i = SECTION_ORDER[section.envelope].indexOf(section.key);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
}

export function sectionsForEnvelope(envelope: Envelope): GulfProposalSection[] {
  return GULF_PROPOSAL_SECTIONS.filter((s) => s.envelope === envelope).sort((a, b) => orderIndex(a) - orderIndex(b));
}

export function gulfSectionByKey(key: string): GulfProposalSection | undefined {
  return GULF_PROPOSAL_SECTIONS.find((s) => s.key === key);
}

/** Language a bid is written in. Anything else is treated as English. */
export type OfferLanguage = 'en' | 'ar' | 'bilingual';

export function offerLanguage(language: string | null | undefined): OfferLanguage {
  return language === 'ar' || language === 'bilingual' ? language : 'en';
}

/**
 * The separate Arabic summary sections exist for offers written in English only. An offer written
 * in Arabic, or in Arabic and English, already carries every heading and its text in Arabic.
 */
export function sectionNeededForLanguage(section: GulfProposalSection, language: string | null | undefined): boolean {
  return !section.rtl || offerLanguage(language) === 'en';
}

export function sectionTitle(section: GulfProposalSection, language: string): string {
  return language === 'ar' || section.rtl ? section.titleAr : section.titleEn;
}

export function sectionOutline(section: GulfProposalSection): readonly OutlineHeading[] {
  return outlineFor(section.key);
}

export interface DefaultSectionRow {
  key: string;
  title: string;
  /** Arabic heading, kept for every section so the offer can be exported in Arabic or in both languages. */
  titleAr: string;
  num: string;
  order: number;
  dir: 'ltr' | 'rtl';
  opt: 0 | 1;
}

/** The sections a new bid starts with when no template is chosen. */
export function defaultSectionRows(envelope: Envelope, country: CountryCode, language: string): DefaultSectionRow[] {
  return sectionsForEnvelope(envelope)
    .filter((s) => isDefaultSection(s, country) && sectionNeededForLanguage(s, language))
    .map((s, i) => {
      const level = sectionLevel(s, country);
      return {
        key: s.key,
        title: sectionTitle(s, language),
        titleAr: s.titleAr,
        num: `${i + 1}.`,
        order: i + 1,
        dir: s.rtl || language === 'ar' ? 'rtl' : 'ltr',
        opt: level === 'mandatory' || level === 'expected' || s.core ? 0 : 1,
      } satisfies DefaultSectionRow;
    });
}

/** Template section definitions (same shape as `TemplateSectionDef`) built from the catalogue. */
export function templateSectionDefs(envelope: Envelope, country: CountryCode) {
  return sectionsForEnvelope(envelope)
    .filter((s) => isDefaultSection(s, country) || s.rtl)
    .map((s, i) => {
      const level = sectionLevel(s, country);
      const required = level === 'mandatory' || level === 'expected' || s.core;
      return {
        key: s.key,
        title: s.rtl ? s.titleAr : s.titleEn,
        titleAr: s.titleAr,
        numberPrefix: `${i + 1}.`,
        required,
        optional: !required,
        rtlDirection: (s.rtl ? 'rtl' : 'ltr') as 'ltr' | 'rtl',
        expectedTables: [...s.expectedTables],
        guidance: s.guidance,
      };
    });
}

/** Older builds added this suffix to Arabic section titles. It is not part of the heading. */
export function cleanSectionTitle(title: string): string {
  return title.replace(/\s*\(Arabic RTL Ready\)/gi, '').trim();
}

export interface TocHeading {
  num: string;
  titleEn: string;
  titleAr: string;
}

export interface TocEntry extends TocHeading {
  key: string;
  envelope: Envelope;
  level: SectionLevel;
  /** False for a section that is only added when the tender or the bidder's situation calls for it. */
  included: boolean;
  children: TocHeading[];
}

/**
 * The full bilingual table of contents of one offer, numbered as it is submitted: every standard
 * section with its sub-headings. Sections that are not part of the default offer for this country
 * are still listed, marked `included: false`, so the bidder sees the whole structure and adds what
 * the tender asks for.
 */
export function buildTableOfContents(envelope: Envelope, country: CountryCode, language: string = 'bilingual'): TocEntry[] {
  let n = 0;
  return sectionsForEnvelope(envelope)
    .filter((s) => sectionNeededForLanguage(s, language))
    .map((s) => {
      n += 1;
      const num = String(n);
      return {
        key: s.key,
        envelope: s.envelope,
        num,
        titleEn: s.titleEn,
        titleAr: s.titleAr,
        level: sectionLevel(s, country),
        included: isDefaultSection(s, country),
        children: sectionOutline(s).map((c, i) => ({ num: `${num}.${i + 1}`, titleEn: c.en, titleAr: c.ar })),
      };
    });
}

/**
 * Sub-headings written into a new section as its starting outline, in the bid's language.
 * Bilingual offers get the English heading with the Arabic under it.
 */
export function sectionOutlineText(key: string, language: string): string {
  const lang = offerLanguage(language);
  return outlineFor(key)
    .map((c) => (lang === 'ar' ? c.ar : lang === 'bilingual' ? `${c.en} / ${c.ar}` : c.en))
    .join('\n');
}

/** Maps the free-text jurisdiction on a bid to a country code. Saudi Arabia when unknown. */
export function countryFromJurisdiction(jurisdiction: string | null | undefined): CountryCode {
  const j = (jurisdiction ?? '').trim().toLowerCase();
  if (!j) return 'SA';
  if (/dubai|dxb|ae-du/.test(j)) return 'AE-DU';
  if (/^(ae|uae)$|emirates|abu dhabi/.test(j)) return 'AE';
  if (/^qa$|qatar/.test(j)) return 'QA';
  if (/^kw$|kuwait/.test(j)) return 'KW';
  if (/^om$|oman/.test(j)) return 'OM';
  if (/^bh$|bahrain/.test(j)) return 'BH';
  return 'SA';
}

export interface MissingSectionView {
  key: string;
  envelope: Envelope;
  titleEn: string;
  titleAr: string;
  guidance: string;
  level: SectionLevel;
  verification: VerificationStatus;
  sources: Array<SourceRef & { official: boolean }>;
  /** Suggested for adding (mandatory, expected or core). */
  suggested: boolean;
}

/**
 * Catalogue sections that a bid does not have yet. A section counts as present when its key is
 * there, or when a section with the same English or Arabic title is there (a user may have typed
 * it by hand).
 */
export function missingSections(
  envelope: Envelope,
  country: CountryCode,
  existing: ReadonlyArray<{ section_key: string; title: string }>,
  language?: string | null
): MissingSectionView[] {
  const keys = new Set(existing.map((e) => e.section_key));
  const norm = (t: string) => t.replace(/\(arabic rtl[^)]*\)/gi, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  const titles = new Set(existing.map((e) => norm(e.title)));
  return sectionsForEnvelope(envelope)
    .filter((s) => language === undefined || sectionNeededForLanguage(s, language))
    .filter((s) => !keys.has(s.key) && !titles.has(norm(s.titleEn)) && !titles.has(norm(s.titleAr)))
    .map((s) => ({
      key: s.key,
      envelope: s.envelope,
      titleEn: s.titleEn,
      titleAr: s.titleAr,
      guidance: s.guidance,
      level: sectionLevel(s, country),
      verification: sectionVerification(s, country),
      sources: sectionSources(s, country).map((x) => ({ ...x.ref, official: x.official })),
      suggested: isDefaultSection(s, country),
    }));
}
