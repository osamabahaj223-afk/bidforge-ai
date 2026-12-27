import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { computeRequirementSectionMappings } from '@/server/services/template-analyzer';
import { snapshotAllDocumentsOnSharedChange } from '@/server/services/versioning';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const [reqs, sections] = await Promise.all([
    db.query<{ id: string; text: string; category: string; location_section: string | null; citation_quote: string | null }>(
      `SELECT id, text, category, location_section, citation_quote FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ?`,
      [bidId, auth.session.tenantId]
    ),
    db.query<{ section_key: string; title: string; document_type: 'technical' | 'commercial' }>(
      `SELECT section_key, title, document_type FROM draft_sections WHERE bid_id = ? AND tenant_id = ? ORDER BY sort_order ASC`,
      [bidId, auth.session.tenantId]
    ),
  ]);

  const mappings = computeRequirementSectionMappings(reqs, sections);
  const now = new Date().toISOString();

  // Mapping decides which document each requirement appears in, so it is controlled content:
  // apply it atomically, then re-snapshot both documents (which invalidates stale approvals).
  const snapshots = await db.transaction(async (tx) => {
    for (const m of mappings) {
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
          auth.session.tenantId,
        ]
      );
    }
    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'requirements.remapped',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { requirementCount: mappings.length },
    });
    return snapshotAllDocumentsOnSharedChange({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      actorId: auth.session.userId,
      summaryNote: 'Requirements re-mapped to proposal sections',
    });
  }, auth.session.tenantId);

  return NextResponse.json({
    snapshots,
    mappedCount: mappings.filter((m) => !m.unmappedReviewRequired).length,
    unmappedCount: mappings.filter((m) => m.unmappedReviewRequired).length,
    mappings,
  });
}
