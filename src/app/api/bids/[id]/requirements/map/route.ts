import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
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
  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();

  const [reqs, sections] = await Promise.all([
    db.query<{ id: string; text: string; category: string }>(
      `SELECT id, text, category FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ?`,
      [bidId, auth.session.tenantId]
    ),
    db.query<{ section_key: string; title: string; document_type: 'technical' | 'commercial' }>(
      `SELECT section_key, title, document_type FROM draft_sections WHERE bid_id = ? AND tenant_id = ? ORDER BY sort_order ASC`,
      [bidId, auth.session.tenantId]
    ),
  ]);

  const mappings = computeRequirementSectionMappings(reqs, sections);
  const now = new Date().toISOString();

  const snapshot = await db.transaction(async (tx) => {
    for (const m of mappings) {
      await tx.execute(
        `UPDATE extracted_requirements
         SET mapped_section_key = ?, mapped_document_type = ?, suggested_section_title = ?, unmapped_review_required = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          m.mappedSectionKey,
          m.mappedDocumentType,
          m.suggestedSectionTitle,
          m.unmappedReviewRequired ? 1 : 0,
          now,
          m.requirementId,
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
      metadata: {
        mappedCount: mappings.filter((m) => !m.unmappedReviewRequired).length,
        unmappedCount: mappings.filter((m) => m.unmappedReviewRequired).length,
      },
    });

    return snapshotAllDocumentsOnSharedChange({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      actorId: auth.session.userId,
      summaryNote: 'Requirements remapped across proposal sections',
    });
  }, auth.session.tenantId);

  return NextResponse.json({
    mappedCount: mappings.filter((m) => !m.unmappedReviewRequired).length,
    unmappedCount: mappings.filter((m) => m.unmappedReviewRequired).length,
    mappings,
    snapshot: snapshot.technical,
    snapshots: snapshot,
  });
  });
}
