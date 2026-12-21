/**
 * Regulatory source registry (master prompt Part 3; plan section F).
 *
 * Two frameworks that are never mixed: Saudi Arabia and International. Each record is one version of
 * one instrument, with its dates and how far we have checked it. Rules elsewhere point at a record;
 * the selector below picks the version in force on the tender's dates and says when a tender falls
 * across a change.
 *
 * Kept as reviewed code rather than a database table so every change goes through a pull request.
 * Nothing here is legal advice, and no record claims more than the text that was read.
 *
 * Verification levels:
 * - official_text: the dates and facts were read in the official publication (date in checkedOn).
 * - official_listing: read on the issuer's own site, but not in the instrument's full text.
 * - secondary_only: only a law firm, news or other secondary source; requires authorised review.
 * - not_checked: listed so a tender that cites it can be flagged; nothing about it is asserted.
 */

export type Framework = 'saudi' | 'international';
export type Verification = 'official_text' | 'official_listing' | 'secondary_only' | 'not_checked';
export type InstrumentKind = 'law' | 'regulation' | 'instruction' | 'standard' | 'contract_form' | 'client_rule' | 'model_law' | 'tax';

export interface RegulatorySource {
  id: string;
  framework: Framework;
  /** Groups versions of the same instrument (for example both procurement laws). */
  family: string;
  kind: InstrumentKind;
  titleEn: string;
  titleAr: string;
  /** Version label as the issuer names it, or null when not checked. */
  version: string | null;
  /** Decree, decision or document number, only when read in an official source. */
  reference: string | null;
  publishedOn: string | null;
  effectiveFrom: string | null;
  /** Last day in force, when a later version replaces it. */
  effectiveTo: string | null;
  /** How the effective date was obtained. */
  effectiveBasis: string | null;
  officialUrl: string | null;
  issuer: string;
  verification: Verification;
  checkedOn: string | null;
  /** Applied automatically for its framework (procurement law) or only when the tender cites it. */
  applies: 'always_in_framework' | 'when_cited' | 'when_buyer_is_government';
  /** Words that show the tender cites it (English and Arabic). */
  citedBy?: RegExp;
  notes: string;
}

export const REGULATORY_SOURCES: readonly RegulatorySource[] = [
  // ---------------------------------------------------------------- Saudi Arabia: procurement law
  {
    id: 'sa-gtpl-1440',
    framework: 'saudi',
    family: 'sa-gtpl',
    kind: 'law',
    titleEn: 'Government Tenders and Procurement Law (1440H)',
    titleAr: 'نظام المنافسات والمشتريات الحكومية (1440هـ)',
    version: '1440H',
    reference: 'Royal Decree M/128 dated 13/11/1440H',
    publishedOn: null,
    effectiveFrom: null,
    effectiveTo: '2027-01-01',
    effectiveBasis:
      'Replaced by the 1448H law (its Art. 100 repeals this law). Last day computed from the 1448H law\'s Art. 111; confirm the gazette date.',
    officialUrl: 'https://www.mof.gov.sa/en/Documents/Government_Tenders_and_Procurement_Law.pdf',
    issuer: 'Ministry of Finance',
    verification: 'official_text',
    checkedOn: '2026-12-21',
    applies: 'when_buyer_is_government',
    notes: 'Applies to government entities. Tenders announced while it is in force stay under it unless the Minister applies new provisions (see the 1448H decree).',
  },
  {
    id: 'sa-gtpl-regs-1441',
    framework: 'saudi',
    family: 'sa-gtpl-regs',
    kind: 'regulation',
    titleEn: 'Implementing Regulations of the Government Tenders and Procurement Law (1441H)',
    titleAr: 'اللائحة التنفيذية لنظام المنافسات والمشتريات الحكومية (1441هـ)',
    version: '1441H',
    reference: 'Minister of Finance decision 1242 (1441H)',
    publishedOn: null,
    effectiveFrom: null,
    effectiveTo: '2027-01-01',
    effectiveBasis: 'Start date not recorded here. End assumed to be the same day as the 1440H law; confirm when the 1448H regulations\' transition article is read.',
    officialUrl: 'https://mof.gov.sa/en/Knowledgecenter/newGovTendandProcLow/Documents/Executive%20Regulations.pdf',
    issuer: 'Ministry of Finance',
    verification: 'official_listing',
    checkedOn: '2026-12-21',
    applies: 'when_buyer_is_government',
    notes: 'Article references used by the Saudi submission checklist (Arts. 13, 60, 61, 67, 70, 102, 105, 108) come from this text.',
  },
  {
    id: 'sa-gtpl-1448',
    framework: 'saudi',
    family: 'sa-gtpl',
    kind: 'law',
    titleEn: 'Government Tenders and Procurement Law (1448H)',
    titleAr: 'نظام المنافسات والمشتريات الحكومية (1448هـ)',
    version: '1448H',
    reference: 'Royal Decree M/76 dated 27/02/1448H',
    publishedOn: '2026-09-04',
    effectiveFrom: '2027-01-02',
    effectiveTo: null,
    effectiveBasis:
      'Art. 111: in force 120 days after publication in the Official Gazette. Published 22/03/1448H (4 September 2026) on Umm Al-Qura; 2 January 2027 is our count from that date.',
    officialUrl: 'https://www.uqn.gov.sa/decisions-and-regulations/4001762',
    issuer: 'Umm Al-Qura (Official Gazette)',
    verification: 'official_text',
    checkedOn: '2026-12-21',
    applies: 'when_buyer_is_government',
    notes: 'Art. 100 repeals the 1440H law. No transitional article for tenders already announced was found in the law\'s text; the regulations\' transition article has not been read yet.',
  },
  {
    id: 'sa-gtpl-regs-1448',
    framework: 'saudi',
    family: 'sa-gtpl-regs',
    kind: 'regulation',
    titleEn: 'Implementing Regulations of the Government Tenders and Procurement Law (1448H)',
    titleAr: 'اللائحة التنفيذية لنظام المنافسات والمشتريات الحكومية (1448هـ)',
    version: '1448H',
    reference: null,
    publishedOn: '2026-12-04',
    effectiveFrom: '2027-01-02',
    effectiveTo: null,
    effectiveBasis:
      'Published on Umm Al-Qura 24/06/1448H (4 December 2026). That the regulations start with the law on 2 January 2027, the decision number (443) and the article figures come only from a law firm summary.',
    officialUrl: 'https://www.uqn.gov.sa/decisions-and-regulations/4002573',
    issuer: 'Umm Al-Qura (Official Gazette)',
    verification: 'secondary_only',
    checkedOn: '2026-12-21',
    applies: 'when_buyer_is_government',
    notes: 'Commencement and transition articles were not readable on the official page. No rule uses this version until a person reads those articles.',
  },
  {
    id: 'sa-local-content',
    framework: 'saudi',
    family: 'sa-local-content',
    kind: 'regulation',
    titleEn: 'Regulations on Preference for Local Content, Local SMEs and Listed Companies',
    titleAr: 'لائحة تفضيل المحتوى المحلي والمنشآت الصغيرة والمتوسطة المحلية والشركات المدرجة',
    version: null,
    reference: null,
    publishedOn: null,
    effectiveFrom: null,
    effectiveTo: null,
    effectiveBasis: null,
    officialUrl:
      'https://mof.gov.sa/en/docslibrary/RegulationsInstructions/Documents/Regulations%20on%20Preference%20for%20Local%20Content%20and%20Local%20SMEs%20and%20Companies%20Listed%20on%20the%20Capital%20Market%20in%20Business%20and%20Procurement%20Transactions2.pdf',
    issuer: 'Ministry of Finance',
    verification: 'official_listing',
    checkedOn: '2026-12-14',
    applies: 'when_buyer_is_government',
    notes: 'Version and dates not recorded yet.',
  },
  {
    id: 'sa-vat',
    framework: 'saudi',
    family: 'sa-vat',
    kind: 'tax',
    titleEn: 'Value Added Tax (ZATCA)',
    titleAr: 'ضريبة القيمة المضافة (هيئة الزكاة والضريبة والجمارك)',
    version: 'Standard rate 15%',
    reference: null,
    publishedOn: null,
    effectiveFrom: '2020-07-01',
    effectiveTo: null,
    effectiveBasis: 'ZATCA: standard rate 15% since 1 July 2020.',
    officialUrl: 'https://zatca.gov.sa/en/RulesRegulations/VAT/Pages/About-Vat.aspx',
    issuer: 'Zakat, Tax and Customs Authority',
    verification: 'official_listing',
    checkedOn: '2026-12-14',
    applies: 'always_in_framework',
    notes: 'The rate used in a bid still comes from the workspace tax profile, which a person approves (Q-010).',
  },
  ...(
    [
      ['sa-pdpl', 'Personal Data Protection Law (PDPL)', 'نظام حماية البيانات الشخصية', 'law', 'Saudi Data and AI Authority (SDAIA)', /\bPDPL\b|personal data protection law|نظام حماية البيانات الشخصية/i],
      ['sa-nca-ecc', 'NCA Essential Cybersecurity Controls (ECC)', 'الضوابط الأساسية للأمن السيبراني (الهيئة الوطنية للأمن السيبراني)', 'standard', 'National Cybersecurity Authority', /\bNCA\b|\bECC\b|essential cybersecurity controls|الهيئة الوطنية للأمن السيبراني|الضوابط الأساسية للأمن السيبراني/i],
      ['sa-sbc', 'Saudi Building Code (SBC)', 'كود البناء السعودي', 'standard', 'Saudi Building Code National Committee', /\bSBC\b|saudi building code|كود البناء السعودي/i],
      ['sa-saso', 'SASO technical regulations and standards', 'اللوائح الفنية والمواصفات (الهيئة السعودية للمواصفات والمقاييس والجودة)', 'standard', 'Saudi Standards, Metrology and Quality Organization', /\bSASO\b|الهيئة السعودية للمواصفات/i],
      ['sa-civil-defense', 'Civil Defense safety requirements', 'اشتراطات الدفاع المدني', 'standard', 'General Directorate of Civil Defense', /civil defen[cs]e|الدفاع المدني/i],
      ['sa-aramco', 'Saudi Aramco engineering standards and procurement requirements', 'معايير أرامكو السعودية الهندسية ومتطلبات الشراء', 'client_rule', 'Saudi Aramco', /\baramco\b|\bSAES\b|\bSAMSS\b|أرامكو/i],
      ['sa-sec', 'Saudi Electricity Company specifications', 'مواصفات الشركة السعودية للكهرباء', 'client_rule', 'Saudi Electricity Company', /saudi electricity company|\bSEC\b\s+(?:standard|specification)|الشركة السعودية للكهرباء/i],
      ['sa-sabic', 'SABIC procurement and engineering requirements', 'متطلبات سابك للمشتريات والهندسة', 'client_rule', 'SABIC', /\bSABIC\b|سابك/i],
      ['sa-gosi', 'Social insurance (GOSI) obligations', 'التزامات التأمينات الاجتماعية', 'law', 'General Organization for Social Insurance', /\bGOSI\b|التأمينات الاجتماعية/i],
      ['sa-nitaqat', 'Saudization (Nitaqat) requirements', 'متطلبات التوطين (نطاقات)', 'instruction', 'Ministry of Human Resources and Social Development', /nitaqat|saudi[sz]ation|نطاقات|السعودة|التوطين/i],
    ] as const
  ).map(
    ([id, titleEn, titleAr, kind, issuer, citedBy]): RegulatorySource => ({
      id,
      framework: 'saudi',
      family: id,
      kind,
      titleEn,
      titleAr,
      version: null,
      reference: null,
      publishedOn: null,
      effectiveFrom: null,
      effectiveTo: null,
      effectiveBasis: null,
      officialUrl: null,
      issuer,
      verification: 'not_checked',
      checkedOn: null,
      applies: 'when_cited',
      citedBy,
      notes: 'Listed so a tender that cites it is flagged for review. Version, dates and obligations are not recorded until checked against the official text.',
    })
  ),

  // ---------------------------------------------------------------- International
  {
    id: 'int-wb-procurement-regs-2025',
    framework: 'international',
    family: 'int-wb-procurement-regs',
    kind: 'regulation',
    titleEn: 'World Bank Procurement Regulations for IPF Borrowers',
    titleAr: 'لوائح المشتريات للبنك الدولي للمقترضين في تمويل المشاريع الاستثمارية',
    version: 'Seventh edition, September 2025',
    reference: null,
    publishedOn: null,
    effectiveFrom: null,
    effectiveTo: null,
    effectiveBasis:
      'The World Bank procurement framework page lists the September 2025 edition as current (earlier: July 2016, revised November 2017, August 2018, November 2020, September 2023). Which edition a project uses is set in its legal agreement, not by date alone.',
    officialUrl: 'https://www.worldbank.org/en/programs/project-procurement/framework',
    issuer: 'World Bank',
    verification: 'official_listing',
    checkedOn: '2026-12-21',
    applies: 'when_cited',
    citedBy: /world\s+bank|\bIBRD\b|\bIDA\b|procurement\s+regulations\s+for\s+IPF|bid\s+data\s+sheet/i,
    notes: 'The edition to apply is the one named in the project\'s legal agreement or the procurement plan; confirm from the tender.',
  },
  {
    id: 'int-wb-spd',
    framework: 'international',
    family: 'int-wb-spd',
    kind: 'contract_form',
    titleEn: 'World Bank Standard Procurement Documents',
    titleAr: 'وثائق الشراء القياسية للبنك الدولي',
    version: null,
    reference: null,
    publishedOn: null,
    effectiveFrom: null,
    effectiveTo: null,
    effectiveBasis: null,
    officialUrl: 'https://www.worldbank.org/en/programs/project-procurement/framework',
    issuer: 'World Bank',
    verification: 'official_listing',
    checkedOn: '2026-12-21',
    applies: 'when_cited',
    citedBy: /standard\s+procurement\s+document|\bSPD\b|bid\s+data\s+sheet|instructions\s+to\s+bidders\s*\(ITB\)/i,
    notes: 'The tender itself is built on one SPD; its forms are kept as given.',
  },
  {
    id: 'int-uncitral-2011',
    framework: 'international',
    family: 'int-uncitral',
    kind: 'model_law',
    titleEn: 'UNCITRAL Model Law on Public Procurement (2011)',
    titleAr: 'قانون الأونسيترال النموذجي للاشتراء العمومي (2011)',
    version: '2011',
    reference: null,
    publishedOn: null,
    effectiveFrom: null,
    effectiveTo: null,
    effectiveBasis: 'A model law: it binds nobody by itself. It matters only through a country\'s law that adopts it.',
    officialUrl: 'https://uncitral.un.org/en/texts/procurement_infrastructure/2011Model',
    issuer: 'UNCITRAL',
    verification: 'not_checked',
    checkedOn: null,
    applies: 'when_cited',
    citedBy: /UNCITRAL|الأونسيترال/i,
    notes: 'Flag only; the applicable national law is what the bidder follows.',
  },
  {
    id: 'int-fidic',
    framework: 'international',
    family: 'int-fidic',
    kind: 'contract_form',
    titleEn: 'FIDIC conditions of contract',
    titleAr: 'شروط عقود فيديك',
    version: null,
    reference: null,
    publishedOn: null,
    effectiveFrom: null,
    effectiveTo: null,
    effectiveBasis: 'The edition (for example the Red, Yellow or Silver Book and its year) is whatever the tender names.',
    officialUrl: null,
    issuer: 'FIDIC',
    verification: 'not_checked',
    checkedOn: null,
    applies: 'when_cited',
    citedBy: /\bFIDIC\b|فيديك/i,
    notes: 'Paid, copyrighted forms: the app records which form and edition the tender cites and never reproduces their text.',
  },
  ...(
    [
      ['int-iso-9001', 'ISO 9001 (quality management)', 'آيزو 9001 (إدارة الجودة)', /ISO\s*9001/i],
      ['int-iso-27001', 'ISO/IEC 27001 (information security)', 'آيزو 27001 (أمن المعلومات)', /ISO\s*(?:\/\s*IEC\s*)?27001/i],
      ['int-iso-14001', 'ISO 14001 (environmental management)', 'آيزو 14001 (الإدارة البيئية)', /ISO\s*14001/i],
      ['int-iso-45001', 'ISO 45001 (occupational health and safety)', 'آيزو 45001 (الصحة والسلامة المهنية)', /ISO\s*45001/i],
      ['int-iso-22301', 'ISO 22301 (business continuity)', 'آيزو 22301 (استمرارية الأعمال)', /ISO\s*22301/i],
    ] as const
  ).map(
    ([id, titleEn, titleAr, citedBy]): RegulatorySource => ({
      id,
      framework: 'international',
      family: id,
      kind: 'standard',
      titleEn,
      titleAr,
      version: null,
      reference: null,
      publishedOn: null,
      effectiveFrom: null,
      effectiveTo: null,
      effectiveBasis: 'The edition is whatever the tender asks for; the certificate on file must match it.',
      officialUrl: null,
      issuer: 'ISO',
      verification: 'not_checked',
      checkedOn: null,
      applies: 'when_cited',
      citedBy,
      notes: 'A certificate requirement only when the tender asks for it. Never imposed by default.',
    })
  ),
];

export interface ApplicableSource {
  source: RegulatorySource;
  /** Why it is listed. */
  reason: 'in_force_on_tender_dates' | 'cited_by_tender' | 'framework_default';
  /** Where the tender cites it, when it does. */
  citation?: { fileName: string; page: number; excerpt: string } | null;
}

export interface FrameworkSelection {
  frameworks: Framework[];
  /** Separate lists, never merged. */
  byFramework: Record<Framework, ApplicableSource[]>;
  /** text is the English wording; args hold source ids, so a screen can show each title in its own language. */
  warnings: Array<{ code: 'crosses_law_change' | 'law_date_unconfirmed' | 'secondary_only' | 'no_dates' | 'no_framework'; text: string; args?: string[] }>;
}

export interface FrameworkInput {
  /** From the bid configuration: saudi, international, multiple, comparison (empty when unknown). */
  jurisdictions: string[];
  buyerIsGovernment: boolean | null;
  /** ISO dates (YYYY-MM-DD) when known. */
  announcedOn: string | null;
  submissionOn: string | null;
  pages: Array<{ fileName: string; page: number; text: string }>;
}

function inForce(s: RegulatorySource, date: string): boolean {
  if (s.effectiveFrom && date < s.effectiveFrom) return false;
  if (s.effectiveTo && date > s.effectiveTo) return false;
  return true;
}

function findCitation(re: RegExp, pages: FrameworkInput['pages']): ApplicableSource['citation'] {
  for (const p of pages) {
    const m = re.exec(p.text);
    if (m) {
      const start = Math.max(0, m.index - 60);
      return { fileName: p.fileName, page: p.page, excerpt: p.text.slice(start, m.index + m[0].length + 80).replace(/\s+/g, ' ').trim() };
    }
  }
  return null;
}

/**
 * Picks the sources for a bid. The procurement law version is the one in force on the date the
 * tender was announced (falling back to the submission date, then today); a tender that falls across
 * a change is flagged. International sources, standards and client rules appear only when the tender
 * cites them. Saudi and international lists stay separate.
 */
export function selectFrameworks(input: FrameworkInput, today: string): FrameworkSelection {
  const j = new Set(input.jurisdictions);
  const frameworks: Framework[] = [];
  if (j.has('saudi') || j.has('multiple') || j.has('comparison')) frameworks.push('saudi');
  if (j.has('international') || j.has('multiple') || j.has('comparison')) frameworks.push('international');

  const out: FrameworkSelection = { frameworks, byFramework: { saudi: [], international: [] }, warnings: [] };
  if (frameworks.length === 0) {
    out.warnings.push({ code: 'no_framework', text: 'Choose the jurisdiction in the project setup before any rules are applied.' });
    return out;
  }
  const date = input.announcedOn ?? input.submissionOn ?? today;
  if (!input.announcedOn && !input.submissionOn) {
    out.warnings.push({ code: 'no_dates', text: 'The tender dates are not known, so the law in force today is shown.' });
  }

  for (const fw of frameworks) {
    const list: ApplicableSource[] = [];
    const families = new Map<string, RegulatorySource[]>();
    for (const s of REGULATORY_SOURCES.filter((x) => x.framework === fw)) families.set(s.family, [...(families.get(s.family) ?? []), s]);
    for (const versions of families.values()) {
      const first = versions[0]!;
      if (first.applies === 'when_cited') {
        for (const s of versions) {
          const citation = s.citedBy ? findCitation(s.citedBy, input.pages) : null;
          if (citation) list.push({ source: s, reason: 'cited_by_tender', citation });
        }
        continue;
      }
      if (first.applies === 'when_buyer_is_government' && input.buyerIsGovernment === false) continue;
      const current = versions.find((s) => inForce(s, date));
      if (current) list.push({ source: current, reason: versions.length > 1 ? 'in_force_on_tender_dates' : 'framework_default' });
      if (versions.length > 1 && input.announcedOn && input.submissionOn) {
        const atSubmission = versions.find((s) => inForce(s, input.submissionOn!));
        if (atSubmission && current && atSubmission.id !== current.id) {
          out.warnings.push({
            code: 'crosses_law_change',
            text: 'This tender was announced under {0} and closes after {1} takes effect. Check which version the booklet names.',
            args: [current.id, atSubmission.id],
          });
        }
      }
    }
    for (const a of list) {
      if (a.source.verification === 'secondary_only') {
        out.warnings.push({ code: 'secondary_only', text: '{0}: dates or figures come only from a secondary source. Have them reviewed before relying on them.', args: [a.source.id] });
      }
      if (a.source.family === 'sa-gtpl' && a.source.effectiveBasis?.includes('our count')) {
        out.warnings.push({ code: 'law_date_unconfirmed', text: 'The start date of {0} is counted from its publication date; confirm it with the Ministry of Finance.', args: [a.source.id] });
      }
    }
    out.byFramework[fw] = list;
  }
  return out;
}

export function sourceById(id: string): RegulatorySource | undefined {
  return REGULATORY_SOURCES.find((s) => s.id === id);
}
