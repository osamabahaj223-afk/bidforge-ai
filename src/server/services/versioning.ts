import type { ProposalDocumentType } from '@/lib/types';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId, sha256Hex } from '../security/crypto';
import { recordAuditEvent } from './audit';

export async function computeBidContentHash(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  documentType: ProposalDocumentType = 'technical'
): Promise<string> {
  const allReqRows = await db.query<{
    stable_code: string;
    text: string;
    category: string;
    review_status: string;
    response_text: string;
    mandatory: number | boolean;
    stale: number | boolean;
    mapped_section_key: string | null;
    mapped_document_type: string | null;
  }>(
    `SELECT stable_code, text, category, review_status, response_text, mandatory, stale, mapped_section_key, mapped_document_type
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ? ORDER BY stable_code ASC`,
    [tenantId, bidId]
  );
  // Booleans are normalised so the hash is identical on SQLite (0/1) and PostgreSQL.
  const allReqs = allReqRows.map((r) => ({ ...r, mandatory: Boolean(r.mandatory), stale: Boolean(r.stale) }));

  const reqs = allReqs.filter((r) => {
    const docMap = r.mapped_document_type ?? (r.category === 'Commercial' ? 'commercial' : 'technical');
    if (docMap === 'both') return true;
    return docMap === documentType;
  });

  const sectionRows = await db.query<{
    section_key: string;
    title: string;
    section_number: string;
    is_optional: number | boolean;
    current_version_id: string | null;
    rtl_direction: string;
  }>(
    `SELECT section_key, title, section_number, is_optional, current_version_id, rtl_direction
     FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND document_type = ? ORDER BY sort_order ASC`,
    [tenantId, bidId, documentType]
  );
  const sections = sectionRows.map((s) => ({ ...s, is_optional: Boolean(s.is_optional) }));

  // Estimate rows are immutable (each save inserts a new row), so the row id pins every figure
  // that the commercial document prints: line items, subtotal, discounts, tax and total.
  const estimate =
    documentType === 'commercial'
      ? await db.queryOne<{ id: string; total_price: string; overall_discount_pct: string }>(
          `SELECT id, total_price, overall_discount_pct
           FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
          [tenantId, bidId]
        )
      : null;

  const bidMeta = await db.queryOne<{
    title: string;
    customer_name: string;
    opportunity_code: string;
    deadline: string;
    currency: string;
    company_profile_id: string | null;
    template_id: string | null;
    technical_template_id: string | null;
    commercial_template_id: string | null;
    technical_output_language: string | null;
    commercial_output_language: string | null;
  }>(
    `SELECT title, customer_name, opportunity_code, deadline, currency, company_profile_id, template_id, technical_template_id, commercial_template_id,
            technical_output_language, commercial_output_language
     FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );

  // Same fallback order the exporter uses when it picks the layout.
  const templateId =
    (documentType === 'commercial' ? bidMeta?.commercial_template_id : bidMeta?.technical_template_id) ??
    bidMeta?.template_id ??
    null;
  // The template *version* is part of the approved content: publishing a new layout version
  // changes what is exported, so it must change the hash and invalidate approvals.
  const template = templateId
    ? await db.queryOne<{ current_version_id: string | null }>(
        `SELECT current_version_id FROM document_templates WHERE id = ? AND tenant_id = ?`,
        [templateId, tenantId]
      )
    : null;

  const outputLanguage =
    documentType === 'commercial' ? bidMeta?.commercial_output_language ?? null : bidMeta?.technical_output_language ?? null;
  // The commercial model (manpower costing and payment schedule, migration 0022) is part of the
  // commercial document. Left out until one is saved, so existing hashes stay as they are.
  const commercialModel =
    documentType === 'commercial'
      ? await db.queryOne<{ id: string }>(
          `SELECT id FROM bid_commercial_models WHERE tenant_id = ? AND bid_id = ? ORDER BY version DESC LIMIT 1`,
          [tenantId, bidId]
        )
      : null;

  return sha256Hex(
    JSON.stringify({
      hashSchema: 2,
      documentType,
      bid: bidMeta
        ? {
            title: bidMeta.title,
            customerName: bidMeta.customer_name,
            opportunityCode: bidMeta.opportunity_code,
            deadline: String(bidMeta.deadline).slice(0, 19),
            currency: bidMeta.currency,
          }
        : null,
      companyProfileId: bidMeta?.company_profile_id ?? null,
      templateId,
      templateVersionId: template?.current_version_id ?? null,
      // The document's output language, once set in project setup (migration 0020). Left out while
      // unset so bids without a configuration keep the hashes their approvals were given on.
      ...(outputLanguage ? { outputLanguage } : {}),
      ...(commercialModel ? { commercialModelId: commercialModel.id } : {}),
      reqs,
      sections,
      estimate: estimate
        ? { id: estimate.id, totalPrice: String(estimate.total_price), overallDiscountPct: String(estimate.overall_discount_pct) }
        : null,
    })
  );
}

export interface SnapshotResult {
  documentType: ProposalDocumentType;
  bidVersionId: string;
  versionNumber: number;
  contentHash: string;
  invalidatedApprovals: number;
}

/**
 * Creates an immutable document-specific BidVersion snapshot when controlled content changes
 * and invalidates any existing 'approved' approvals bound to stale hashes for that document.
 */
export async function snapshotBidAndInvalidateApprovals(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  documentType?: ProposalDocumentType;
  actorId: string;
  summaryNote: string;
}): Promise<SnapshotResult> {
  const { db, tenantId, bidId, actorId, summaryNote, documentType = 'technical' } = params;
  const now = new Date().toISOString();
  const contentHash = await computeBidContentHash(db, tenantId, bidId, documentType);

  const currentBid = await db.queryOne<{
    current_version_id: string | null;
    technical_version_id: string | null;
    commercial_version_id: string | null;
  }>(
    `SELECT current_version_id, technical_version_id, commercial_version_id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );

  const curDocVerId =
    documentType === 'commercial'
      ? currentBid?.commercial_version_id
      : (currentBid?.technical_version_id ?? currentBid?.current_version_id);

  if (curDocVerId) {
    const existingVer = await db.queryOne<{ id: string; version_number: number; content_hash: string }>(
      `SELECT id, version_number, content_hash FROM bid_versions WHERE id = ? AND tenant_id = ? AND document_type = ?`,
      [curDocVerId, tenantId, documentType]
    );
    if (existingVer && existingVer.content_hash === contentHash) {
      return {
        documentType,
        bidVersionId: existingVer.id,
        versionNumber: existingVer.version_number,
        contentHash,
        invalidatedApprovals: 0,
      };
    }
  }

  const latestVer = await db.queryOne<{ max_ver: number | null }>(
    `SELECT MAX(version_number) AS max_ver FROM bid_versions WHERE bid_id = ? AND tenant_id = ? AND document_type = ?`,
    [bidId, tenantId, documentType]
  );
  const versionNumber = (latestVer?.max_ver ?? 0) + 1;
  const bidVersionId = randomId('bv');

  await db.execute(
    `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [bidVersionId, tenantId, bidId, documentType, versionNumber, contentHash, summaryNote, actorId, now]
  );

  if (documentType === 'commercial') {
    await db.execute(
      `UPDATE bids SET commercial_version_id = ?, current_version_id = COALESCE(technical_version_id, ?), updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [bidVersionId, bidVersionId, now, bidId, tenantId]
    );
  } else {
    await db.execute(
      `UPDATE bids SET technical_version_id = ?, current_version_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [bidVersionId, bidVersionId, now, bidId, tenantId]
    );
  }

  // Invalidate prior approvals for THIS document that do not match the new contentHash
  const invRes = await db.execute(
    `UPDATE approvals
     SET decision = 'invalidated', reason = reason || ' [Invalidated by subsequent edit: ' || ? || ']'
     WHERE tenant_id = ? AND bid_id = ? AND document_type = ? AND decision = 'approved' AND version_hash != ?`,
    [summaryNote, tenantId, bidId, documentType, contentHash]
  );

  if (invRes.changes > 0) {
    const statusCol = documentType === 'commercial' ? 'commercial_status' : 'technical_status';
    await db.execute(
      `UPDATE bids SET ${statusCol} = 'in_review', status = 'in_review', updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [now, bidId, tenantId]
    );
    await recordAuditEvent(db, {
      tenantId,
      actorId,
      eventType: 'approval.invalidated',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { documentType, bidVersionId, contentHash, invalidatedCount: invRes.changes, summaryNote },
    });
  }

  return {
    documentType,
    bidVersionId,
    versionNumber,
    contentHash,
    invalidatedApprovals: invRes.changes,
  };
}

export async function snapshotAllDocumentsOnSharedChange(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  summaryNote: string;
}): Promise<{ technical: SnapshotResult; commercial: SnapshotResult }> {
  const technical = await snapshotBidAndInvalidateApprovals({ ...params, documentType: 'technical' });
  const commercial = await snapshotBidAndInvalidateApprovals({ ...params, documentType: 'commercial' });
  return { technical, commercial };
}
