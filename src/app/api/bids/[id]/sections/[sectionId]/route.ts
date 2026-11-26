import { NextRequest, NextResponse } from 'next/server';
import { EditSectionSchema } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; sectionId: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId, sectionId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = EditSectionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = await ensureDbReady();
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
  const needsConfirmationCount = (parsed.data.content.match(/\[NEEDS CONFIRMATION\]/g) ?? []).length;

  const snapshot = await db.transaction(async (tx) => {
    const maxVer = await tx.queryOne<{ max_ver: number | null }>(
      `SELECT MAX(version_number) AS max_ver FROM draft_versions WHERE section_id = ? AND tenant_id = ?`,
      [sectionId, auth.session.tenantId]
    );
    const nextVer = (maxVer?.max_ver ?? 0) + 1;
    const draftVersionId = randomId('dv');

    const [accessibleFiles, accessibleAssets] = await Promise.all([
      tx.query<{ id: string }>(`SELECT id FROM source_files WHERE tenant_id = ? AND bid_id = ?`, [
        auth.session.tenantId,
        bidId,
      ]),
      tx.query<{ id: string }>(
        `SELECT id FROM knowledge_assets WHERE tenant_id = ? AND lifecycle_status = 'approved'`,
        [auth.session.tenantId]
      ),
    ]);
    const citations = [
      ...accessibleAssets
        .filter((a) => parsed.data.content.includes(a.id))
        .map((a) => ({ type: 'knowledge_asset', id: a.id })),
      ...accessibleFiles
        .filter((f) => parsed.data.content.includes(f.id))
        .map((f) => ({ type: 'source_file', id: f.id })),
    ];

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
        JSON.stringify(citations),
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
  });
}
