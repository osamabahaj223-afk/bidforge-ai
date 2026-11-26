import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { computeRequirementSectionMappings } from '@/server/services/template-analyzer';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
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

  for (const m of mappings) {
    await db.execute(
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

  return NextResponse.json({
    mappedCount: mappings.filter((m) => !m.unmappedReviewRequired).length,
    unmappedCount: mappings.filter((m) => m.unmappedReviewRequired).length,
    mappings,
  });
}
