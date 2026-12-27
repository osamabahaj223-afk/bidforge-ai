import { NextRequest, NextResponse } from 'next/server';
import { EditSectionSchema } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { extractCitations } from '@/server/services/grounding';
import { confirmedDetailIds } from '@/server/services/confirmation-details';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; sectionId: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId, sectionId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = EditSectionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = await tenantDb(auth.session.tenantId);
  const section = await db.queryOne<{
    id: string;
    document_type: 'technical' | 'commercial';
    section_key: string;
    title: string;
    rtl_direction: string;
  }>(`SELECT id, document_type, section_key, title, rtl_direction FROM draft_sections WHERE id = ? AND bid_id = ? AND tenant_id = ?`, [
    sectionId,
    bidId,
    auth.session.tenantId,
  ]);
  if (!section) return NextResponse.json({ error: 'Section not found' }, { status: 404 });

  const now = new Date().toISOString();

  // A human edit keeps its evidence trail: citations are re-derived from the edited text and
  // limited to assets and source files this tenant/bid can actually use. Citing anything else is
  // refused, so a reviewer cannot (even by a typo) attach a claim to evidence that does not exist.
  const [assetRows, sourceRows, teamDetailIds] = await Promise.all([
    db.query<{ id: string }>(
      `SELECT id FROM knowledge_assets WHERE tenant_id = ? AND lifecycle_status = 'approved'`,
      [auth.session.tenantId]
    ),
    db.query<{ id: string }>(`SELECT id FROM source_files WHERE tenant_id = ? AND bid_id = ?`, [
      auth.session.tenantId,
      bidId,
    ]),
    // A [Team: id] citation must name details a person confirmed for this section.
    confirmedDetailIds(db, auth.session.tenantId, sectionId),
  ]);
  const citations = extractCitations(parsed.data.content, {
    accessibleAssetIds: new Set(assetRows.map((r) => r.id)),
    accessibleSourceFileIds: new Set(sourceRows.map((r) => r.id)),
    accessibleTeamDetailIds: teamDetailIds,
  });
  if (citations.unknownIds.length > 0) {
    return NextResponse.json(
      {
        error: `The text cites evidence that is not available to this bid: ${citations.unknownIds.slice(0, 5).join(', ')}. Cite an approved knowledge asset, an uploaded source file or details confirmed for this section, or mark the statement [NEEDS CONFIRMATION].`,
      },
      { status: 400 }
    );
  }
  const needsConfirmationCount = citations.needsConfirmationCount;

  const snapshot = await db.transaction(async (tx) => {
    const maxVer = await tx.queryOne<{ max_ver: number | null }>(
      `SELECT MAX(version_number) AS max_ver FROM draft_versions WHERE section_id = ? AND tenant_id = ?`,
      [sectionId, auth.session.tenantId]
    );
    const nextVer = (maxVer?.max_ver ?? 0) + 1;
    const draftVersionId = randomId('dv');

    await tx.execute(
      `INSERT INTO draft_versions
       (id, tenant_id, section_id, version_number, content, citations_json, needs_confirmation_count, is_demo_output, model_provider, model_name, prompt_version, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        draftVersionId,
        auth.session.tenantId,
        sectionId,
        nextVer,
        parsed.data.content,
        JSON.stringify([
          ...citations.citedAssetIds.map((id) => ({ type: 'knowledge_asset', id })),
          ...citations.citedSourceFileIds.map((id) => ({ type: 'source_file', id })),
        ]),
        needsConfirmationCount,
        0,
        'human_edit',
        'human-reviewer',
        'manual-v1',
        auth.session.userId,
        now,
      ]
    );

    await tx.execute(
      `UPDATE draft_sections SET current_version_id = ?, rtl_direction = COALESCE(?, rtl_direction), updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [draftVersionId, parsed.data.rtlDirection ?? null, now, sectionId, auth.session.tenantId]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'section.edited',
      resourceType: 'draft_section',
      resourceId: sectionId,
      metadata: { bidId, sectionKey: section.section_key, draftVersionId, needsConfirmationCount },
    });

    return snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: section.document_type === 'commercial' ? 'commercial' : 'technical',
      actorId: auth.session.userId,
      summaryNote: `Section "${section.title}" edited`,
    });
  }, auth.session.tenantId);

  return NextResponse.json({ ok: true, snapshot });
}
