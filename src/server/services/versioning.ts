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
  const allReqs = await db.query<{
    stable_code: string;
    category: string;
    review_status: string;
    response_text: string;
    mandatory: number | boolean;
    mapped_section_key: string | null;
    mapped_document_type: string | null;
  }>(
    `SELECT stable_code, category, review_status, response_text, mandatory, mapped_section_key, mapped_document_type
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ? ORDER BY stable_code ASC`,
    [tenantId, bidId]
  );

  const reqs = allReqs.filter((r) => {
    const docMap = r.mapped_document_type ?? (r.category === 'Commercial' ? 'commercial' : 'technical');
    if (docMap === 'both') return true;
    return docMap === documentType;
  });

  const sections = await db.query<{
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

  const estimate =
    documentType === 'commercial'
      ? await db.queryOne<{
          total_price: string;
          delivery_cost: string;
          gross_margin_pct: string;
          tax_amount: string;
          assumptions: string;
          exclusions: string;
          line_items_json: string;
        }>(
          `SELECT total_price, delivery_cost, gross_margin_pct, tax_amount, assumptions, exclusions, line_items_json
           FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC LIMIT 1`,
          [tenantId, bidId]
        )
      : null;

  const bidMeta = await db.queryOne<{
    company_profile_id: string | null;
    technical_template_id: string | null;
    commercial_template_id: string | null;
  }>(
    `SELECT company_profile_id, technical_template_id, commercial_template_id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );

  return sha256Hex(
    JSON.stringify({
      documentType,
      companyProfileId: bidMeta?.company_profile_id ?? null,
      templateId:
        documentType === 'commercial'
          ? (bidMeta?.commercial_template_id ?? null)
          : (bidMeta?.technical_template_id ?? null),
      reqs,
      sections,
      estimate,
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
