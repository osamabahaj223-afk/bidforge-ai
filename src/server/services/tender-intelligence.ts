import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { analyzeContractRisksFromPages } from './contract-risk';
import { isManualReviewMarker } from './text-quality';
import type { ParsedPage } from './parser';
import {
  buildTenderIntelligenceReport,
  type ContractConditionInput,
  type IntelligencePage,
  type ReportDocument,
  type RequirementSummaryInput,
  type TenderIntelligenceReport,
} from '@/lib/tender-intelligence/report';
import type { DocumentClass } from '@/lib/tender-intelligence/classify-document';
import type { RequirementType } from '@/lib/tender-intelligence/requirement-trace';

export interface StoredIntelligenceReport {
  id: string;
  version: number;
  createdAt: string;
  generatedBy: string | null;
  report: TenderIntelligenceReport;
}

interface SourceFileRow {
  id: string;
  original_name: string;
  extracted_pages_json: string | null;
  doc_class: string | null;
  doc_class_confidence: string | null;
  duplicate_of: string | null;
  version_number: number;
  superseded_by: string | null;
  parse_status: string;
}

function parsePages(json: string | null): ParsedPage[] {
  if (!json) return [];
  try {
    const pages = JSON.parse(json) as ParsedPage[];
    return Array.isArray(pages) ? pages : [];
  } catch {
    return [];
  }
}

/**
 * Reads the bid's current tender files (not superseded, not duplicates) and builds a new report
 * version. Older versions are kept, so the person can see what changed after an addendum.
 */
export async function generateTenderIntelligenceReport(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  now?: Date;
}): Promise<StoredIntelligenceReport | null> {
  const { db, tenantId, bidId, actorId } = params;
  const bid = await db.queryOne<{
    title: string | null;
    customer_name: string | null;
    opportunity_code: string | null;
    reference_number: string | null;
    deadline: string | null;
    currency: string | null;
    jurisdiction: string | null;
  }>(
    `SELECT title, customer_name, opportunity_code, reference_number, deadline, currency, jurisdiction
     FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  if (!bid) return null;

  const files = await db.query<SourceFileRow>(
    `SELECT id, original_name, extracted_pages_json, doc_class, doc_class_confidence, duplicate_of, version_number, superseded_by, parse_status
     FROM source_files WHERE tenant_id = ? AND bid_id = ? ORDER BY created_at ASC`,
    [tenantId, bidId]
  );

  const pages: IntelligencePage[] = [];
  const documents: ReportDocument[] = [];
  const contractConditions: ContractConditionInput[] = [];

  for (const f of files) {
    const parsed = parsePages(f.extracted_pages_json);
    documents.push({
      fileId: f.id,
      fileName: f.original_name,
      docClass: (f.doc_class as DocumentClass | null) ?? null,
      docClassConfidence: f.doc_class_confidence,
      duplicateOf: f.duplicate_of,
      version: f.version_number,
      superseded: Boolean(f.superseded_by),
      pages: parsed.length,
      ocrPages: parsed.filter((p) => p.source === 'ocr').length,
      lowQualityPages: parsed.filter((p) => p.quality === 'low').map((p) => p.page),
      unreadablePages: parsed.filter((p) => p.quality === 'unreadable' || isManualReviewMarker(p.text)).map((p) => p.page),
    });
    // Only the current copy of each document is read: an older version or a second copy of the
    // same file would count its words twice.
    if (f.superseded_by || f.duplicate_of) continue;
    const readable = parsed.filter((p) => p.quality !== 'unreadable' && !isManualReviewMarker(p.text));
    for (const p of readable) {
      pages.push({ fileId: f.id, fileName: f.original_name, page: p.page, text: p.text, language: p.language });
    }
    for (const risk of analyzeContractRisksFromPages(f.id, readable)) {
      contractConditions.push({
        category: risk.category,
        clauseRef: risk.clauseRef,
        riskLevel: risk.riskLevel,
        excerpt: risk.evidenceExcerpt,
        fileName: f.original_name,
        page: Number(/\d+/.exec(risk.sourceLocation)?.[0] ?? 1),
      });
    }
  }

  const reqRows = await db.query<{
    trace_code: string | null;
    requirement_type: string | null;
    mandatory: number | boolean;
    review_status: string;
    stale: number | boolean;
  }>(
    `SELECT trace_code, requirement_type, mandatory, review_status, stale
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const requirements: RequirementSummaryInput[] = reqRows.map((r) => ({
    traceCode: r.trace_code,
    type: (r.requirement_type as RequirementType | null) ?? null,
    mandatory: Boolean(r.mandatory),
    reviewStatus: r.review_status,
    stale: Boolean(r.stale),
  }));

  const report = buildTenderIntelligenceReport({
    pages,
    documents,
    requirements,
    contractConditions,
    bid: {
      title: bid.title,
      clientName: bid.customer_name,
      tenderNumber: bid.opportunity_code,
      referenceNumber: bid.reference_number,
      submissionDeadline: bid.deadline ? bid.deadline.slice(0, 10) : null,
      currency: bid.currency,
      jurisdiction: bid.jurisdiction,
    },
    now: params.now,
  });

  const id = randomId('tir');
  const createdAt = (params.now ?? new Date()).toISOString();
  const stored = await db.transaction(async (tx) => {
    const last = await tx.queryOne<{ version: number | null }>(
      `SELECT MAX(version) AS version FROM bid_intelligence_reports WHERE tenant_id = ? AND bid_id = ?`,
      [tenantId, bidId]
    );
    const version = Number(last?.version ?? 0) + 1;
    await tx.execute(
      `INSERT INTO bid_intelligence_reports (id, tenant_id, bid_id, version, report_json, generated_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, tenantId, bidId, version, JSON.stringify(report), actorId, createdAt]
    );
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'bid.intelligence_report_generated',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: {
        version,
        files: documents.length,
        missing: report.missingInformation.length,
        framework: report.jurisdiction.framework,
      },
    });
    return version;
  }, tenantId);

  return { id, version: stored, createdAt, generatedBy: actorId, report };
}

export async function loadLatestTenderIntelligenceReport(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string
): Promise<StoredIntelligenceReport | null> {
  const row = await db.queryOne<{ id: string; version: number; report_json: string; generated_by: string | null; created_at: string }>(
    `SELECT id, version, report_json, generated_by, created_at FROM bid_intelligence_reports
     WHERE tenant_id = ? AND bid_id = ? ORDER BY version DESC LIMIT 1`,
    [tenantId, bidId]
  );
  if (!row) return null;
  try {
    return {
      id: row.id,
      version: Number(row.version),
      createdAt: String(row.created_at),
      generatedBy: row.generated_by,
      report: JSON.parse(row.report_json) as TenderIntelligenceReport,
    };
  } catch {
    return null;
  }
}
