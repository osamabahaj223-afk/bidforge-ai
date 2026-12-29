import type { DatabaseAdapter } from '../db/adapter';
import { countryFromJurisdiction } from '@/lib/gulf-tender/proposal-sections';
import { proposalStructure, structureForBuyer, usesSaudiFormats, type StructureKey } from '@/lib/proposal-templates/structures';
import { bidBuyer } from '@/lib/bid-sector/sectors';
import { masterTitleAr } from '@/lib/proposal-templates/master-library-ar';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { snapshotBidAndInvalidateApprovals } from './versioning';
import {
  COMMERCIAL_MASTER_LIBRARY,
  TECHNICAL_MASTER_LIBRARY,
  findMasterSection,
  type MasterSectionDef,
  type TocClassification,
} from '@/lib/proposal-templates/master-library';
import { computeRequirementSectionMappings } from './template-analyzer';
import { getIndustryPack, inferIndustryPackKey } from '@/lib/proposal-templates/industry-packs';
import type { ProposalDocumentType, TemplateConfig } from '@/lib/types';

export interface TenderAnalysisResult {
  id: string;
  bidId: string;
  clientName: string;
  projectTitle: string;
  tenderReference: string;
  submissionDeadline: string | null;
  prescribedFormat: string;
  industryPackKey: string;
  evaluationCriteria: Array<{ criterion: string; weight: string; source: string }>;
  requiredCertificates: Array<{ name: string; status: 'requires_verification'; source: string }>;
  requiredPersonnel: Array<{ role: string; source: string }>;
  bondsAndTerms: {
    bidBondMentioned: boolean;
    performanceBondMentioned: boolean;
    validityDays: number | null;
    vatMentioned: boolean;
    liquidatedDamagesMentioned: boolean;
    advancePaymentMentioned: boolean;
    retentionMentioned: boolean;
  };
  addendaSummary: Array<{ fileName: string; uploadedAt: string }>;
  conflictsAndGaps: Array<{ kind: 'gap' | 'conflict'; message: string }>;
  analyzedAt: string;
}

interface PageSnippet {
  fileName: string;
  page: number;
  text: string;
}

function findFirstEvidence(
  pages: PageSnippet[],
  keywords: string[]
): { docName: string; ref: string } | null {
  for (const p of pages) {
    const lower = p.text.toLowerCase();
    for (const kw of keywords) {
      if (lower.includes(kw.toLowerCase())) {
        return { docName: p.fileName, ref: `p.${p.page}` };
      }
    }
  }
  return null;
}

export async function analyzeTenderForToc(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  explicitPackKey?: string | null
): Promise<TenderAnalysisResult> {
  const bid = await db.queryOne<{
    id: string;
    title: string;
    customer_name: string;
    opportunity_code: string;
    deadline: string;
    response_language: string;
    currency: string;
    bid_type: string;
  }>(
    `SELECT id, title, customer_name, opportunity_code, deadline, response_language, currency, bid_type
     FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  if (!bid) throw new Error('Bid not found');

  const files = await db.query<{
    id: string;
    original_name: string;
    source_type: string;
    extracted_pages_json: string | null;
    created_at: string;
  }>(
    `SELECT id, original_name, source_type, extracted_pages_json, created_at
     FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND parse_status != 'failed'
     ORDER BY created_at ASC`,
    [tenantId, bidId]
  );

  const reqs = await db.query<{
    id: string;
    stable_code: string;
    text: string;
    category: string;
    review_status: string;
    source_file_id: string;
    location_page: number;
    location_section: string;
  }>(
    `SELECT id, stable_code, text, category, review_status, source_file_id, location_page, location_section
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );

  const boqCountRow = await db.queryOne<{ c: number }>(
    `SELECT COUNT(*) AS c FROM boq_items WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const boqCount = Number(boqCountRow?.c ?? 0);

  const pages: PageSnippet[] = [];
  const addendaSummary: Array<{ fileName: string; uploadedAt: string }> = [];
  for (const f of files) {
    if (/addend|amend|clarif|ملحق|تعديل/i.test(f.original_name) || f.source_type === 'addendum') {
      addendaSummary.push({ fileName: f.original_name, uploadedAt: f.created_at });
    }
    if (!f.extracted_pages_json) continue;
    try {
      const parsed = JSON.parse(f.extracted_pages_json) as Array<{ page?: unknown; text?: unknown }>;
      if (!Array.isArray(parsed)) continue;
      for (const p of parsed) {
        if (typeof p?.text === 'string' && p.text.trim()) {
          pages.push({ fileName: f.original_name, page: Number(p.page) || 1, text: p.text });
        }
      }
    } catch {
      // Ignore malformed page cache; reported at intake
    }
  }

  const corpus = [
    bid.title,
    bid.customer_name,
    ...pages.map((p) => p.text),
    ...reqs.map((r) => r.text),
  ].join('\n');
  const lowerCorpus = corpus.toLowerCase();

  const industryPackKey = inferIndustryPackKey(corpus, explicitPackKey);

  // Detect prescribed format
  const twoEnvEv = findFirstEvidence(pages, ['two envelope', 'two-envelope', 'separate technical', 'technical and commercial', 'مظروفين']);
  const etimadEv = findFirstEvidence(pages, ['etimad', 'اعتماد', 'gtpl']);
  const prescribedFormatParts: string[] = [];
  if (twoEnvEv) prescribedFormatParts.push(`Two-Envelope Technical & Commercial Separation (${twoEnvEv.docName} ${twoEnvEv.ref})`);
  if (etimadEv) prescribedFormatParts.push(`Etimad / KSA Government Format (${etimadEv.docName} ${etimadEv.ref})`);
  if (prescribedFormatParts.length === 0) {
    prescribedFormatParts.push('Standard Separate Technical & Commercial Proposals');
  }

  // Evaluation criteria detection
  const evaluationCriteria: Array<{ criterion: string; weight: string; source: string }> = [];
  for (const p of pages) {
    const matches = p.text.match(/(?:technical|commercial|financial|local content|experience)\s*(?:weight|score|evaluation)?\s*[:\-]?\s*(\d{1,3}\s*%)/gi) ?? [];
    for (const m of matches.slice(0, 6)) {
      const weightMatch = m.match(/(\d{1,3}\s*%)/);
      evaluationCriteria.push({
        criterion: m.replace(/\d{1,3}\s*%/, '').trim() || 'Evaluation Weight',
        weight: weightMatch?.[1] ?? 'Unspecified',
        source: `${p.fileName} p.${p.page}`,
      });
    }
  }

  // Required certificates detection (never claims compliance; marks requires_verification)
  const certPatterns: Array<{ name: string; keywords: string[] }> = [
    { name: 'Commercial Registration (CR)', keywords: ['commercial registration', 'سجل تجاري'] },
    { name: 'ZATCA / VAT Registration Certificate', keywords: ['zatca', 'vat certificate', 'tax certificate', 'زكاة'] },
    { name: 'GOSI Certificate', keywords: ['gosi', 'التأمينات'] },
    { name: 'Saudization / Nitaqat Certificate', keywords: ['nitaqat', 'saudization', 'نطاقات', 'توطين'] },
    { name: 'Local Content (LCGPA) Certificate', keywords: ['local content', 'lcgpa', 'المحتوى المحلي'] },
    { name: 'ISO 9001 Quality Management', keywords: ['iso 9001'] },
    { name: 'ISO 27001 / NCA Cybersecurity', keywords: ['iso 27001', 'nca', 'ecc', 'ccc'] },
    { name: 'HSE / ISO 45001 Safety', keywords: ['iso 45001', 'osha', 'hse'] },
    { name: 'OEM / Manufacturer Authorization (MAF)', keywords: ['oem', 'manufacturer authorization', 'maf'] },
  ];
  const requiredCertificates: Array<{ name: string; status: 'requires_verification'; source: string }> = [];
  for (const cp of certPatterns) {
    const ev = findFirstEvidence(pages, cp.keywords);
    if (ev) {
      requiredCertificates.push({ name: cp.name, status: 'requires_verification', source: `${ev.docName} ${ev.ref}` });
    }
  }

  // Required personnel detection
  const roleKeywords = [
    'Project Manager',
    'Solution Architect',
    'Principal Architect',
    'Security Lead',
    'Cybersecurity',
    'QA/QC Engineer',
    'HSE Officer',
    'Site Engineer',
    'Delivery Lead',
    'Quantity Surveyor',
  ];
  const requiredPersonnel: Array<{ role: string; source: string }> = [];
  for (const role of roleKeywords) {
    const ev = findFirstEvidence(pages, [role]);
    if (ev) requiredPersonnel.push({ role, source: `${ev.docName} ${ev.ref}` });
  }

  // Bonds & Commercial terms
  const validityMatch = corpus.match(/valid(?:ity)?\s*(?:for|period)?\s*[:\-]?\s*(\d{2,3})\s*days/i);
  const bondsAndTerms = {
    bidBondMentioned: /bid\s*bond|initial\s*guarantee|ضمان\s*ابتدائي/i.test(corpus),
    performanceBondMentioned: /performance\s*bond|final\s*guarantee|ضمان\s*نهائي/i.test(corpus),
    validityDays: validityMatch ? Number(validityMatch[1]) : null,
    vatMentioned: /\bvat\b|zatca|ضريبة/i.test(corpus),
    liquidatedDamagesMentioned: /liquidated\s*damages|penalt|غرامة/i.test(corpus),
    advancePaymentMentioned: /advance\s*payment|down\s*payment|دفعة\s*مقدمة/i.test(corpus),
    retentionMentioned: /\bretention\b|holdback|استبقاء/i.test(corpus),
  };

  // Conflicts and gaps
  const conflictsAndGaps: Array<{ kind: 'gap' | 'conflict'; message: string }> = [];
  if (files.length === 0) {
    conflictsAndGaps.push({ kind: 'gap', message: 'No active tender source files uploaded; TOC uses industry defaults pending tender intake.' });
  }
  if (reqs.length === 0) {
    conflictsAndGaps.push({ kind: 'gap', message: 'No extracted requirements found yet; run extraction before finalizing TOC mapping.' });
  }
  if (/boq|bill of quantities|جدول الكميات/i.test(lowerCorpus) && boqCount === 0) {
    conflictsAndGaps.push({ kind: 'gap', message: 'Tender references a BOQ/Bill of Quantities, but no BOQ items have been imported yet.' });
  }
  const unreviewedCount = reqs.filter((r) => r.review_status === 'unreviewed').length;
  if (unreviewedCount > 0) {
    conflictsAndGaps.push({ kind: 'gap', message: `${unreviewedCount} extracted requirement(s) remain unreviewed.` });
  }

  const now = new Date().toISOString();
  const analysisId = randomId('tan');
  await db.execute(
    `INSERT INTO bid_tender_analyses (
       id, tenant_id, bid_id, client_name, project_title, tender_reference, submission_deadline,
       prescribed_format, industry_pack_key, evaluation_criteria_json, required_certificates_json,
       required_personnel_json, bonds_and_terms_json, addenda_summary_json, conflicts_and_gaps_json, analyzed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (bid_id) DO UPDATE SET
       client_name = excluded.client_name,
       project_title = excluded.project_title,
       tender_reference = excluded.tender_reference,
       submission_deadline = excluded.submission_deadline,
       prescribed_format = excluded.prescribed_format,
       industry_pack_key = excluded.industry_pack_key,
       evaluation_criteria_json = excluded.evaluation_criteria_json,
       required_certificates_json = excluded.required_certificates_json,
       required_personnel_json = excluded.required_personnel_json,
       bonds_and_terms_json = excluded.bonds_and_terms_json,
       addenda_summary_json = excluded.addenda_summary_json,
       conflicts_and_gaps_json = excluded.conflicts_and_gaps_json,
       analyzed_at = excluded.analyzed_at`,
    [
      analysisId,
      tenantId,
      bidId,
      bid.customer_name,
      bid.title,
      bid.opportunity_code,
      bid.deadline,
      prescribedFormatParts.join('; '),
      industryPackKey,
      JSON.stringify(evaluationCriteria),
      JSON.stringify(requiredCertificates),
      JSON.stringify(requiredPersonnel),
      JSON.stringify(bondsAndTerms),
      JSON.stringify(addendaSummary),
      JSON.stringify(conflictsAndGaps),
      now,
    ]
  );

  return {
    id: analysisId,
    bidId,
    clientName: bid.customer_name,
    projectTitle: bid.title,
    tenderReference: bid.opportunity_code,
    submissionDeadline: bid.deadline,
    prescribedFormat: prescribedFormatParts.join('; '),
    industryPackKey,
    evaluationCriteria,
    requiredCertificates,
    requiredPersonnel,
    bondsAndTerms,
    addendaSummary,
    conflictsAndGaps,
    analyzedAt: now,
  };
}

export async function loadTenderAnalysis(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string
): Promise<TenderAnalysisResult | null> {
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM bid_tender_analyses WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  if (!row) return null;
  const parseJson = <T>(raw: unknown, fallback: T): T => {
    try {
      return typeof raw === 'string' ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    id: String(row.id),
    bidId: String(row.bid_id),
    clientName: String(row.client_name ?? ''),
    projectTitle: String(row.project_title ?? ''),
    tenderReference: String(row.tender_reference ?? ''),
    submissionDeadline: row.submission_deadline ? String(row.submission_deadline) : null,
    prescribedFormat: String(row.prescribed_format ?? ''),
    industryPackKey: String(row.industry_pack_key ?? 'it_si'),
    evaluationCriteria: parseJson(row.evaluation_criteria_json, []),
    requiredCertificates: parseJson(row.required_certificates_json, []),
    requiredPersonnel: parseJson(row.required_personnel_json, []),
    bondsAndTerms: parseJson(row.bonds_and_terms_json, {
      bidBondMentioned: false,
      performanceBondMentioned: false,
      validityDays: null,
      vatMentioned: false,
      liquidatedDamagesMentioned: false,
      advancePaymentMentioned: false,
      retentionMentioned: false,
    }),
    addendaSummary: parseJson(row.addenda_summary_json, []),
    conflictsAndGaps: parseJson(row.conflicts_and_gaps_json, []),
    analyzedAt: String(row.analyzed_at ?? ''),
  };
}

interface SelectedSection {
  def: Pick<MasterSectionDef, 'key' | 'title' | 'description' | 'evidenceRequired'>;
  /** Heading of the section's own format; the master library supplies it otherwise. */
  titleAr?: string;
  classification: TocClassification;
  requirementSource: string;
  sourceDocName: string;
  sourceRef: string;
}

function selectRelevantSections(
  library: MasterSectionDef[],
  packKeys: string[],
  pages: PageSnippet[],
  reqsText: string,
  boqCount: number
): SelectedSection[] {
  const packSet = new Set(packKeys);
  const fullLower = `${pages.map((p) => p.text).join('\n')}\n${reqsText}`.toLowerCase();

  const selected: Array<{
    def: MasterSectionDef;
    classification: TocClassification;
    requirementSource: string;
    sourceDocName: string;
    sourceRef: string;
  }> = [];

  for (const def of library) {
    const ev = findFirstEvidence(pages, def.matchKeywords);
    const matchedKeyword = def.matchKeywords.some((kw) => fullLower.includes(kw.toLowerCase()));
    const boqTrigger =
      boqCount > 0 && (def.key === 'comm_priced_boq' || def.key === 'comm_app_detailed_boq');
    const inPack = packSet.has(def.key);

    if (!def.coreDefault && !inPack && !ev && !matchedKeyword && !boqTrigger) {
      continue;
    }

    const classification: TocClassification =
      def.defaultClassification === 'mandatory' || ev
        ? 'mandatory'
        : inPack
          ? 'mandatory'
          : 'conditional';

    selected.push({
      def,
      classification,
      requirementSource: ev
        ? 'tender_document'
        : boqTrigger
          ? 'boq_schedule'
          : inPack
            ? 'industry_pack'
            : 'master_baseline',
      sourceDocName: ev?.docName ?? '',
      sourceRef: ev?.ref ?? '',
    });
  }

  return selected;
}

/**
 * Saudi government bids and every company buyer's bid: the format of its buyer type (government, Aramco,
 * private or oil and gas), with its "if it applies" sections added when the
 * tender's own text calls for them.
 */
function selectFormatSections(structure: StructureKey, kind: ProposalDocumentType, pages: PageSnippet[], reqsText: string): SelectedSection[] {
  const out: SelectedSection[] = [];
  for (const e of proposalStructure(structure, kind)) {
    if (e.level === 'generated') continue;
    const words = e.keywords.map((k) => k.toLowerCase());
    const hit = pages.find((p) => words.some((w) => p.text.toLowerCase().includes(w)));
    const inReqs = words.some((w) => reqsText.toLowerCase().includes(w));
    if (e.level === 'if_applicable' && !hit && !inReqs) continue;
    out.push({
      def: { key: e.key, title: e.titleEn, description: '', evidenceRequired: '' },
      titleAr: e.titleAr,
      classification: e.level === 'required' ? 'mandatory' : 'conditional',
      requirementSource: hit || inReqs ? 'tender_document' : 'master_baseline',
      sourceDocName: hit?.fileName ?? '',
      sourceRef: hit ? `p.${hit.page}` : '',
    });
  }
  return out;
}

export async function generateTenderToc(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  documentType?: ProposalDocumentType | 'both';
  industryPackKey?: string;
  preserveExisting?: boolean;
}) {
  const { db, tenantId, bidId, actorId, documentType = 'both', preserveExisting = false } = params;
  const analysis = await analyzeTenderForToc(db, tenantId, bidId, params.industryPackKey);
  const pack = getIndustryPack(params.industryPackKey || analysis.industryPackKey);

  const files = await db.query<{ original_name: string; extracted_pages_json: string | null }>(
    `SELECT original_name, extracted_pages_json FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND parse_status != 'failed'`,
    [tenantId, bidId]
  );
  const pages: PageSnippet[] = [];
  for (const f of files) {
    if (!f.extracted_pages_json) continue;
    try {
      const parsed = JSON.parse(f.extracted_pages_json) as Array<{ page?: unknown; text?: unknown }>;
      if (Array.isArray(parsed)) {
        for (const p of parsed) {
          if (typeof p?.text === 'string') pages.push({ fileName: f.original_name, page: Number(p.page) || 1, text: p.text });
        }
      }
    } catch {
      // ignore
    }
  }
  const reqs = await db.query<{ text: string }>(
    `SELECT text FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const reqsText = reqs.map((r) => r.text).join('\n');
  const boqCountRow = await db.queryOne<{ c: number }>(
    `SELECT COUNT(*) AS c FROM boq_items WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const boqCount = Number(boqCountRow?.c ?? 0);

  const bidRow = await db.queryOne<{ response_language: string; jurisdiction: string | null; customer_name: string; buyer_sector: string | null; oil_gas_buyer: string | null }>(
    `SELECT response_language, jurisdiction, customer_name, buyer_sector, oil_gas_buyer FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  const rtlDir = bidRow?.response_language === 'ar' ? 'rtl' : 'ltr';
  const writtenInArabic = bidRow?.response_language === 'ar';
  const now = new Date().toISOString();
  const docTypes: ProposalDocumentType[] =
    documentType === 'both' ? ['technical', 'commercial'] : [documentType];

  await db.transaction(async (tx) => {
    for (const dt of docTypes) {
      const library = dt === 'technical' ? TECHNICAL_MASTER_LIBRARY : COMMERCIAL_MASTER_LIBRARY;
      const packKeys = dt === 'technical' ? pack.technicalSectionKeys : pack.commercialSectionKeys;
      // Company buyers have their own format in every country; government bids follow the Saudi forms in Saudi Arabia.
      const buyer = bidBuyer(bidRow ?? {});
      const chosen = buyer.sector !== 'government' || usesSaudiFormats(countryFromJurisdiction(bidRow?.jurisdiction))
        ? selectFormatSections(structureForBuyer(buyer), dt, pages, reqsText)
        : selectRelevantSections(library, packKeys, pages, reqsText, boqCount);

      const existing = await tx.query<{
        id: string;
        section_key: string;
        current_version_id: string | null;
        sort_order: number;
      }>(
        `SELECT id, section_key, current_version_id, sort_order FROM draft_sections
         WHERE tenant_id = ? AND bid_id = ? AND document_type = ? ORDER BY sort_order ASC`,
        [tenantId, bidId, dt]
      );
      const existingByKey = new Map(existing.map((e) => [e.section_key, e]));

      if (!preserveExisting) {
        const chosenKeys = new Set(chosen.map((c) => c.def.key));
        for (const ex of existing) {
          if (!chosenKeys.has(ex.section_key)) {
            await tx.execute(`DELETE FROM draft_sections WHERE id = ? AND tenant_id = ?`, [ex.id, tenantId]);
          }
        }
      }

      let order = preserveExisting ? existing.length : 0;
      for (const [i, item] of chosen.entries()) {
        const prev = existingByKey.get(item.def.key);
        const sortOrder = preserveExisting && !prev ? ++order : i + 1;
        const secNum = `${sortOrder}.`;
        const isLocked = item.classification === 'mandatory';
        const isOptional = item.classification === 'optional';
        const titleAr = item.titleAr ?? masterTitleAr(item.def.key);
        const title = writtenInArabic && titleAr ? titleAr : item.def.title;

        if (prev) {
          await tx.execute(
            `UPDATE draft_sections
             SET title = ?, title_ar = ?, section_number = ?, sort_order = ?, is_optional = ?,
                 description = ?, classification = ?, is_locked = ?, evidence_required = ?,
                 requirement_source = ?, source_doc_name = ?, source_ref = ?, updated_at = ?
             WHERE id = ? AND tenant_id = ?`,
            [
              title,
              titleAr,
              secNum,
              sortOrder,
              isOptional,
              item.def.description,
              item.classification,
              isLocked,
              item.def.evidenceRequired,
              item.requirementSource,
              item.sourceDocName,
              item.sourceRef,
              now,
              prev.id,
              tenantId,
            ]
          );
        } else {
          await tx.execute(
            `INSERT INTO draft_sections (
               id, tenant_id, bid_id, document_type, section_key, title, title_ar, section_number, sort_order,
               current_version_id, is_controlled, is_optional, rtl_direction,
               description, classification, is_locked, owner_user_id, evidence_required,
               requirement_source, source_doc_name, source_ref, generation_status, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              randomId('sec'),
              tenantId,
              bidId,
              dt,
              item.def.key,
              title,
              titleAr,
              secNum,
              sortOrder,
              null,
              true,
              isOptional,
              rtlDir,
              item.def.description,
              item.classification,
              isLocked,
              actorId,
              item.def.evidenceRequired,
              item.requirementSource,
              item.sourceDocName,
              item.sourceRef,
              'not_started',
              now,
            ]
          );
        }
      }

      await snapshotBidAndInvalidateApprovals({
        db: tx,
        tenantId,
        bidId,
        documentType: dt,
        actorId,
        summaryNote: `Generated tender-specific ${dt} TOC (${pack.name}, ${chosen.length} sections)`,
      });
    }

    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'toc.generated',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { documentType, industryPackKey: pack.packKey },
    });
  }, tenantId);

  return analysis;
}

export async function importClientToc(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  documentType: ProposalDocumentType;
  rawTocText: string;
  sourceDocName?: string;
}) {
  const { db, tenantId, bidId, actorId, documentType, rawTocText, sourceDocName = 'Client Tender Booklet' } = params;
  const lines = rawTocText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) throw new Error('Client TOC text cannot be empty');

  const now = new Date().toISOString();
  const parsedEntries = lines.map((line, idx) => {
    const m = line.match(/^((?:\d+\.)*\d+\.?)\s+(.+)$/);
    const sectionNumber = m?.[1] ?? `${idx + 1}.`;
    const title = (m?.[2] ?? line).trim().slice(0, 180);
    const keyBase = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'client_section';
    return {
      sectionKey: `client_${idx + 1}_${keyBase}`,
      sectionNumber,
      title,
      sortOrder: idx + 1,
    };
  });

  await db.transaction(async (tx) => {
    await tx.execute(
      `DELETE FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND document_type = ?`,
      [tenantId, bidId, documentType]
    );
    for (const entry of parsedEntries) {
      await tx.execute(
        `INSERT INTO draft_sections (
           id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order,
           current_version_id, is_controlled, is_optional, rtl_direction,
           description, classification, is_locked, owner_user_id, evidence_required,
           requirement_source, source_doc_name, source_ref, generation_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          randomId('sec'),
          tenantId,
          bidId,
          documentType,
          entry.sectionKey,
          entry.title,
          entry.sectionNumber,
          entry.sortOrder,
          null,
          true,
          false,
          'ltr',
          'Client-prescribed TOC section.',
          'mandatory',
          true,
          actorId,
          'Tender-mandated content',
          'client_prescribed_toc',
          sourceDocName,
          entry.sectionNumber,
          'not_started',
          now,
        ]
      );
    }

    await snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId,
      bidId,
      documentType,
      actorId,
      summaryNote: `Imported client-prescribed ${documentType} TOC (${parsedEntries.length} sections)`,
    });

    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'toc.client_imported',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { documentType, count: parsedEntries.length, sourceDocName },
    });
  }, tenantId);

  return parsedEntries;
}

export async function saveTocAsTemplate(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  documentType: ProposalDocumentType;
  templateName: string;
  industry?: string;
  clientSegment?: string;
}) {
  const { db, tenantId, bidId, actorId, documentType, templateName, industry = 'General', clientSegment = 'Enterprise & Public Sector' } = params;
  const sections = await db.query<{
    section_key: string;
    title: string;
    section_number: string;
    is_optional: number | boolean;
    rtl_direction: 'ltr' | 'rtl';
    description: string;
    classification: string;
  }>(
    `SELECT section_key, title, section_number, is_optional, rtl_direction, description, classification
     FROM draft_sections
     WHERE tenant_id = ? AND bid_id = ? AND document_type = ?
     ORDER BY sort_order ASC`,
    [tenantId, bidId, documentType]
  );
  if (sections.length === 0) throw new Error('No sections available to save as template');

  const config: TemplateConfig = {
    pageSize: 'A4',
    marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
    fontFamily: 'Helvetica',
    headingStyle: 'numbered_decimal',
    dateFormat: 'DD MMM YYYY',
    currencyDisplay: 'prefix',
    citationStyle: 'endnotes',
    languageMode: 'en',
    sections: sections.map((s, idx) => ({
      key: s.section_key,
      title: s.title,
      numberPrefix: s.section_number || `${idx + 1}.`,
      required: s.classification === 'mandatory' || !s.is_optional,
      optional: Boolean(s.is_optional),
      rtlDirection: s.rtl_direction || 'ltr',
      expectedTables: [],
      guidance: s.description || '',
    })),
    appendices: [],
    recurringTables: [],
    localWordingNote: `Saved from bid ${bidId} (${documentType} TOC).`,
  };

  const templateId = randomId('tpl');
  const versionId = randomId('tplv');
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO document_templates (
         id, tenant_id, name, client_segment, industry, proposal_type, document_scope,
         language_mode, status, is_default, current_version_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        templateId,
        tenantId,
        templateName,
        clientSegment,
        industry,
        documentType === 'technical' ? 'Technical Proposal' : 'Commercial Proposal',
        documentType,
        'en',
        'approved',
        false,
        versionId,
        now,
        now,
      ]
    );
    await tx.execute(
      `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [versionId, tenantId, templateId, 1, JSON.stringify(config), now]
    );
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'toc.saved_as_template',
      resourceType: 'document_template',
      resourceId: templateId,
      metadata: { bidId, documentType, templateName, sectionCount: sections.length },
    });
  }, tenantId);

  return { templateId, versionId, sectionCount: sections.length };
}

export async function mapRequirementsToToc(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
}) {
  const { db, tenantId, bidId, actorId } = params;
  const [reqs, sections] = await Promise.all([
    db.query<{ id: string; text: string; category: string; location_section: string | null; citation_quote: string | null }>(
      `SELECT id, text, category, location_section, citation_quote FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ?`,
      [bidId, tenantId]
    ),
    db.query<{ section_key: string; title: string; document_type: ProposalDocumentType }>(
      `SELECT section_key, title, document_type FROM draft_sections
       WHERE bid_id = ? AND tenant_id = ? ORDER BY sort_order ASC`,
      [bidId, tenantId]
    ),
  ]);

  // First try keyword-rich matching against master library metadata for TOC sections
  const baseMappings = computeRequirementSectionMappings(reqs, sections);
  const refined = baseMappings.map((m) => {
    const req = reqs.find((r) => r.id === m.requirementId);
    if (!req) return m;
    const preferredDocType: ProposalDocumentType = req.category === 'Commercial' ? 'commercial' : 'technical';
    const candidates = sections.filter((s) => s.document_type === preferredDocType);
    if (candidates.length === 0) return m;

    const lowerReq = req.text.toLowerCase();
    let bestKey: string | null = null;
    let bestScore = 0;
    for (const sec of candidates) {
      const master = findMasterSection(sec.section_key);
      let score = 0;
      if (master) {
        for (const kw of master.matchKeywords) {
          if (lowerReq.includes(kw.toLowerCase())) score += 2;
        }
      }
      if (sec.title.toLowerCase().split(/\s+/).some((w) => w.length > 3 && lowerReq.includes(w))) {
        score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestKey = sec.section_key;
      }
    }

    if (bestKey && bestScore >= 2) {
      return {
        ...m,
        mappedSectionKey: bestKey,
        mappedDocumentType: preferredDocType,
        unmappedReviewRequired: false,
      };
    }
    // Fallback to compliance_matrix or commercial_pricing_schedule if available
    if (m.unmappedReviewRequired) {
      const fallback =
        preferredDocType === 'commercial'
          ? candidates.find((c) => c.section_key === 'comm_price_schedule' || c.section_key === 'commercial_pricing_schedule' || c.section_key === 'priced_boq')
          : candidates.find((c) => c.section_key === 'compliance_matrix' || c.section_key === 'sow_understanding' || c.section_key === 'technical_documents' || c.section_key === 'technical_architecture');
      if (fallback) {
        return {
          ...m,
          mappedSectionKey: fallback.section_key,
          mappedDocumentType: preferredDocType,
          unmappedReviewRequired: false,
        };
      }
    }
    return m;
  });

  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    for (const m of refined) {
      await tx.execute(
        `UPDATE extracted_requirements
         SET mapped_section_key = ?, mapped_document_type = ?, suggested_section_title = ?, unmapped_review_required = ?, updated_at = ?
         WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
        [
          m.mappedSectionKey,
          m.mappedDocumentType,
          m.suggestedSectionTitle,
          Boolean(m.unmappedReviewRequired),
          now,
          m.requirementId,
          bidId,
          tenantId,
        ]
      );
    }
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'toc.requirements_mapped',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: {
        total: refined.length,
        mappedCount: refined.filter((m) => !m.unmappedReviewRequired).length,
      },
    });
    await snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId,
      bidId,
      documentType: 'technical',
      actorId,
      summaryNote: 'Mapped requirements to Technical TOC sections',
    });
    await snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId,
      bidId,
      documentType: 'commercial',
      actorId,
      summaryNote: 'Mapped requirements to Commercial TOC sections',
    });
  }, tenantId);

  return {
    mappedCount: refined.filter((m) => !m.unmappedReviewRequired).length,
    unmappedCount: refined.filter((m) => m.unmappedReviewRequired).length,
    mappings: refined,
  };
}
