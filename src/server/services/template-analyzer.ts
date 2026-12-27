import { sectionTopics } from '@/lib/tender-intelligence/section-topics';
import JSZip from 'jszip';
import type { ProposalDocumentType, TemplateConfig, TemplateSectionDef } from '@/lib/types';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';

function decodeXml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function twipsToMm(twips: number): number {
  return Math.max(10, Math.min(50, Math.round((twips / 1440) * 25.4)));
}

function slugifyKey(title: string, idx: number): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return ascii || `section_${idx + 1}`;
}

export interface AnalyzedDocxResult {
  suggestedName: string;
  suggestedScope: 'technical' | 'commercial' | 'both';
  config: TemplateConfig;
  detectedHeadingsCount: number;
  detectedTablesCount: number;
  detectedAppendicesCount: number;
}

export function templateExplicitlyRequiresPricing(config: TemplateConfig | null | undefined): boolean {
  if (!config) return false;
  const haystacks = [
    ...config.sections.map((s) => `${s.key} ${s.title} ${s.expectedTables.join(' ')}`),
    ...config.recurringTables.map((t) => `${t.title} ${t.columns.join(' ')}`),
  ];
  return haystacks.some((h) =>
    /\b(pricing|price|rate card|rate breakdown|unit rate|fee schedule|boq|bill of quantities|payment milestone|payment schedule|invoice|vat|subtotal|total price|financial offer|commercial schedule|commercial summary|الأسعار|الجدول المالي|الدفعات|ضريبة القيمة المضافة)\b/i.test(
      h
    )
  );
}

export function templateExplicitlyRequiresTechnical(config: TemplateConfig | null | undefined): boolean {
  if (!config) return false;
  const haystacks = [
    ...config.sections.map((s) => `${s.key} ${s.title} ${s.expectedTables.join(' ')}`),
    ...config.recurringTables.map((t) => `${t.title} ${t.columns.join(' ')}`),
  ];
  return haystacks.some((h) =>
    /\b(architecture|solution design|technical methodology|delivery plan|work plan|sprint|uat|cybersecurity|security control|sla governance|staffing|team structure|المعمارية|المنهجية الفنية|خطة التنفيذ)\b/i.test(
      h
    )
  );
}

/**
 * Analyzes an uploaded reference .docx proposal to extract headings, numbering,
 * recurring tables, appendices, page size, margins, fonts, and RTL/LTR layout.
 */
export async function analyzeReferenceDocx(
  buffer: Buffer,
  fileName: string
): Promise<AnalyzedDocxResult> {
  const zip = await JSZip.loadAsync(buffer);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('Reference DOCX missing word/document.xml');
  }
  const stylesXml = (await zip.file('word/styles.xml')?.async('string')) ?? '';

  // Page size & margins (twips: 1440 twips = 1 inch = 25.4mm; A4 width ~11906, Letter ~12240)
  const pgSzMatch = docXml.match(/<w:pgSz[^>]*w:w="(\d+)"[^>]*w:h="(\d+)"/);
  const widthTwips = pgSzMatch ? Number(pgSzMatch[1]) : 11906;
  const pageSize: 'A4' | 'Letter' = widthTwips >= 12100 ? 'Letter' : 'A4';

  const pgMarMatch = docXml.match(/<w:pgMar([^>]+)\/>/);
  const marAttrs = pgMarMatch?.[1] ?? '';
  const getMar = (attr: string) => {
    const m = marAttrs.match(new RegExp(`w:${attr}="(\\d+)"`));
    return m ? twipsToMm(Number(m[1])) : 20;
  };
  const marginsMm = {
    top: getMar('top'),
    right: getMar('right'),
    bottom: getMar('bottom'),
    left: getMar('left'),
  };

  // Font family detection
  const fontMatch =
    stylesXml.match(/w:ascii="([^"]+)"/) ?? docXml.match(/w:ascii="([^"]+)"/);
  const fontFamily = fontMatch?.[1] ?? 'Helvetica';

  // Extract paragraphs with style & RTL hints
  const pBlocks = docXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
  const sections: TemplateSectionDef[] = [];
  const appendices: Array<{ key: string; title: string; rtlDirection: 'ltr' | 'rtl' }> = [];

  let arabicChars = 0;
  let latinChars = 0;

  for (const pXml of pBlocks) {
    const text = decodeXml(pXml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (!text) continue;

    arabicChars += (text.match(/[\u0600-\u06FF]/g) ?? []).length;
    latinChars += (text.match(/[A-Za-z]/g) ?? []).length;

    const styleMatch = pXml.match(/<w:pStyle\s+w:val="([^"]+)"/);
    const styleVal = styleMatch?.[1] ?? '';
    const isHeadingStyle = /heading|title|toc|h1|h2/i.test(styleVal);
    const isNumberedHeading =
      /^(\d+(\.\d+)*[.)]?|section\s+\d+[:.]?|appendix\s+[a-z0-9]+[:.]?|الملحق\s+)/i.test(text) &&
      text.length <= 120;

    if (!isHeadingStyle && !isNumberedHeading) continue;
    if (text.length < 3 || text.length > 140) continue;

    const isRtlParagraph =
      /<w:bidi\b/.test(pXml) || /[\u0600-\u06FF]/.test(text);
    const rtlDirection: 'ltr' | 'rtl' = isRtlParagraph ? 'rtl' : 'ltr';

    if (/^(appendix|annex|الملحق)\b/i.test(text)) {
      appendices.push({
        key: slugifyKey(text, appendices.length),
        title: text,
        rtlDirection,
      });
      continue;
    }

    const numMatch = text.match(/^(\d+(?:\.\d+)*[.)]?)\s+(.+)$/);
    const numberPrefix = numMatch ? numMatch[1]! : `${sections.length + 1}.`;
    const cleanTitle = numMatch ? numMatch[2]! : text;

    // Avoid duplicate keys
    let key = slugifyKey(cleanTitle, sections.length);
    if (sections.some((s) => s.key === key)) {
      key = `${key}_${sections.length + 1}`;
    }

    sections.push({
      key,
      title: cleanTitle,
      numberPrefix,
      required: true,
      optional: false,
      rtlDirection,
      expectedTables: [],
      guidance: `Derived from reference proposal (${fileName})`,
    });
  }

  // Extract recurring tables & header columns
  const tblBlocks = docXml.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/g) ?? [];
  const recurringTables: Array<{ title: string; columns: string[] }> = [];
  tblBlocks.forEach((tblXml, idx) => {
    const firstRow = tblXml.match(/<w:tr\b[\s\S]*?<\/w:tr>/)?.[0];
    if (!firstRow) return;
    const cells = firstRow.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) ?? [];
    const columns = cells
      .map((c) => decodeXml(c.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))
      .filter(Boolean)
      .slice(0, 12);
    if (columns.length > 0) {
      recurringTables.push({
        title: `Reference Table ${idx + 1}`,
        columns,
      });
    }
  });

  // Fallback section if document had no explicit heading styles
  if (sections.length === 0) {
    sections.push(
      {
        key: 'executive_summary',
        title: 'Executive Summary',
        numberPrefix: '1.',
        required: true,
        optional: false,
        rtlDirection: arabicChars > latinChars ? 'rtl' : 'ltr',
        expectedTables: [],
        guidance: 'Default section when no explicit heading styles were found in reference DOCX.',
      },
      {
        key: 'technical_approach',
        title: 'Technical & Delivery Approach',
        numberPrefix: '2.',
        required: true,
        optional: false,
        rtlDirection: arabicChars > latinChars ? 'rtl' : 'ltr',
        expectedTables: [],
        guidance: 'Confirm structure with proposal owner.',
      }
    );
  }

  const languageMode: 'en' | 'ar' | 'bilingual' =
    arabicChars > 20 && latinChars > 20
      ? 'bilingual'
      : arabicChars > latinChars
        ? 'ar'
        : 'en';

  const headingStyle: TemplateConfig['headingStyle'] = sections.some((s) => /^\d+/.test(s.numberPrefix))
    ? 'numbered_decimal'
    : 'unnumbered';

  const previewCfg: TemplateConfig = {
    pageSize,
    marginsMm,
    fontFamily,
    headingStyle,
    dateFormat: 'DD MMM YYYY',
    currencyDisplay: 'prefix',
    citationStyle: 'endnotes',
    languageMode,
    sections: sections.slice(0, 25),
    appendices: appendices.slice(0, 10),
    recurringTables: recurringTables.slice(0, 10),
    localWordingNote:
      'Analyzed from user-uploaded reference DOCX; review numbering, local wording, and section mapping before enabling.',
  };

  const hasPricingSignal = templateExplicitlyRequiresPricing(previewCfg);
  const hasTechSignal = templateExplicitlyRequiresTechnical(previewCfg);
  const suggestedScope: 'technical' | 'commercial' | 'both' =
    hasPricingSignal && !hasTechSignal
      ? 'commercial'
      : hasTechSignal && !hasPricingSignal
        ? 'technical'
        : 'both';

  return {
    suggestedName: fileName.replace(/\.docx$/i, '').replace(/[_-]+/g, ' '),
    suggestedScope,
    detectedHeadingsCount: sections.length,
    detectedTablesCount: recurringTables.length,
    detectedAppendicesCount: appendices.length,
    config: previewCfg,
  };
}

export interface RequirementSectionMapping {
  requirementId: string;
  mappedSectionKey: string | null;
  mappedDocumentType: ProposalDocumentType | 'both';
  suggestedSectionTitle: string | null;
  unmappedReviewRequired: boolean;
}

const CATEGORY_HINTS: Record<string, string[]> = {
  Technical: ['technical', 'architecture', 'scope', 'solution', 'integration', 'system', 'فني', 'معمارية'],
  Security: ['security', 'privacy', 'compliance', 'cyber', 'access', 'أمن', 'حوكمة'],
  Delivery: ['delivery', 'plan', 'schedule', 'timeline', 'sla', 'support', 'methodology', 'team', 'تنفيذ', 'جدول'],
  Commercial: ['commercial', 'pricing', 'financial', 'rate', 'tax', 'payment', 'milestone', 'validity', 'assumptions', 'exclusions', 'مالي', 'تجاري'],
  Compliance: ['compliance', 'governance', 'regulatory', 'legal', 'risk', 'التزام', 'امتثال'],
  General: ['executive', 'overview', 'summary', 'ملخص'],
};

const STOP_WORDS = new Set([
  'and', 'the', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'must', 'shall', 'should', 'will', 'have',
]);

/**
 * Maps extracted tender requirements to the selected Technical and Commercial templates' sections.
 * Keeps technical requirements mapped to Technical Proposal and commercial requirements mapped to Commercial Proposal.
 */
/** Sections that carry a letter or a wrapper, not answers: a requirement lands there only by its topic. */
const NON_ANSWER_SECTIONS = new Set(['technical_cover_letter', 'offer_letter', 'appendices', 'pricing_appendices', 'bidding_instructions']);

function mentions(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  // Latin words match whole words ("plant" is not in "implantation"); Arabic has no word boundaries in
  // JavaScript regexes, so Arabic phrases match anywhere, prefixes and the article included.
  if (/^[a-z0-9 /&.-]+$/.test(phrase)) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`).test(haystack);
  }
  return haystack.includes(phrase);
}

export interface RequirementForMapping {
  text: string;
  category: string;
  /** The tender heading the requirement sits under, as read from the file. */
  location_section?: string | null;
  /** The clause as quoted from the tender. */
  citation_quote?: string | null;
}

/**
 * How well one requirement fits one section. Reads the requirement as the tender wrote it: its text, the
 * tender heading it sits under and its quoted clause.
 * - 3 points for each category hint in the section's key or title, and 2 for each meaningful word of the
 *   requirement found there (the original rule);
 * - 3 points for each of the section's topic words (SECTION_TOPICS) in the requirement's text or clause,
 *   and 4 when the tender heading itself names the topic, since that is how the tender files it.
 * 3 or more counts as a match.
 */
export function scoreRequirementForSection(
  req: RequirementForMapping,
  sec: { section_key: string; title: string }
): number {
  const reqTokens = req.text
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/)
    .filter((t) => t.length >= 4 && !STOP_WORDS.has(t));
  const catHints = CATEGORY_HINTS[req.category] ?? [];
  const secText = `${sec.section_key} ${sec.title}`.toLowerCase();
  let score = 0;
  if (!NON_ANSWER_SECTIONS.has(sec.section_key)) {
    for (const h of catHints) {
      if (secText.includes(h)) score += 3;
    }
    for (const tok of reqTokens) {
      if (secText.includes(tok)) score += 2;
    }
  }
  const body = `${req.text} ${req.citation_quote ?? ''}`.toLowerCase();
  const heading = (req.location_section ?? '').toLowerCase();
  let topicScore = 0;
  for (const topic of sectionTopics(sec.section_key)) {
    if (mentions(heading, topic)) topicScore += 4;
    else if (mentions(body, topic)) topicScore += 3;
  }
  return score + Math.min(topicScore, 12);
}

export const REQUIREMENT_MATCH_THRESHOLD = 3;

/**
 * Maps extracted tender requirements to the selected Technical and Commercial templates' sections.
 * Keeps technical requirements mapped to Technical Proposal and commercial requirements mapped to Commercial Proposal.
 */
export function computeRequirementSectionMappings(
  requirements: Array<{ id: string } & RequirementForMapping>,
  sections: Array<{ section_key: string; title: string; document_type?: ProposalDocumentType }>
): RequirementSectionMapping[] {
  const mainSections = sections.filter((s) => !s.section_key.startsWith('appendix_'));

  return requirements.map((req) => {
    const preferredDocType: ProposalDocumentType =
      req.category === 'Commercial' ? 'commercial' : 'technical';
    const domainSections = mainSections.filter(
      (s) => !s.document_type || s.document_type === preferredDocType
    );
    const candidatePool = domainSections.length > 0 ? domainSections : mainSections;

    let bestKey: string | null = null;
    let bestDocType: ProposalDocumentType = preferredDocType;
    let bestScore = 0;

    for (const sec of candidatePool) {
      const score = scoreRequirementForSection(req, sec);
      if (score > bestScore) {
        bestScore = score;
        bestKey = sec.section_key;
        bestDocType = sec.document_type ?? preferredDocType;
      }
    }

    if (bestScore >= REQUIREMENT_MATCH_THRESHOLD && bestKey) {
      return {
        requirementId: req.id,
        mappedSectionKey: bestKey,
        mappedDocumentType: bestDocType,
        suggestedSectionTitle: null,
        unmappedReviewRequired: false,
      };
    }

    return {
      requirementId: req.id,
      mappedSectionKey: null,
      mappedDocumentType: preferredDocType,
      suggestedSectionTitle:
        preferredDocType === 'commercial'
          ? `${req.category} Schedule & Terms`
          : `${req.category} Response & Compliance`,
      unmappedReviewRequired: true,
    };
  });
}

export async function applyTemplateToBidSections(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  documentType?: ProposalDocumentType;
  templateConfig: TemplateConfig;
}): Promise<void> {
  const { db, tenantId, bidId, templateConfig, documentType = 'technical' } = params;
  const now = new Date().toISOString();

  const existing = await db.query<{
    id: string;
    section_key: string;
    current_version_id: string | null;
  }>(
    `SELECT id, section_key, current_version_id
     FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ?`,
    [bidId, tenantId, documentType]
  );
  const existingMap = new Map(existing.map((e) => [e.section_key, e]));

  const desired = [
    ...templateConfig.sections.map((s, idx) => ({
      key: s.key,
      title: s.title,
      sectionNumber: s.numberPrefix || `${idx + 1}.`,
      sortOrder: idx + 1,
      isOptional: s.optional ? 1 : 0,
      rtlDirection: s.rtlDirection,
    })),
    ...templateConfig.appendices.map((a, idx) => ({
      key: `appendix_${a.key}`,
      title: a.title,
      sectionNumber: `Appendix ${String.fromCharCode(65 + idx)}`,
      sortOrder: templateConfig.sections.length + idx + 1,
      isOptional: 1,
      rtlDirection: a.rtlDirection,
    })),
  ];

  const desiredKeys = new Set(desired.map((d) => d.key));

  // Remove un-drafted sections that are not part of the newly selected template
  for (const old of existing) {
    if (!desiredKeys.has(old.section_key) && !old.current_version_id) {
      await db.execute(`DELETE FROM draft_sections WHERE id = ? AND tenant_id = ?`, [old.id, tenantId]);
    }
  }

  for (const item of desired) {
    const match = existingMap.get(item.key);
    if (match) {
      await db.execute(
        `UPDATE draft_sections
         SET title = ?, section_number = ?, sort_order = ?, is_optional = ?, rtl_direction = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [item.title, item.sectionNumber, item.sortOrder, item.isOptional, item.rtlDirection, now, match.id, tenantId]
      );
    } else {
      await db.execute(
        `INSERT INTO draft_sections
         (id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          randomId('sec'),
          tenantId,
          bidId,
          documentType,
          item.key,
          item.title,
          item.sectionNumber,
          item.sortOrder,
          null,
          1,
          item.isOptional,
          item.rtlDirection,
          now,
        ]
      );
    }
  }
}
