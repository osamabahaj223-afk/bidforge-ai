import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { recordAuditEvent } from '@/server/services/audit';
import { runScopedDraftSectionStage } from '@/server/services/orchestrator';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; sectionId: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:run', {
    name: 'section_regen',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId, sectionId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();

  const section = await db.queryOne<{
    id: string;
    document_type: 'technical' | 'commercial';
    section_key: string;
    title: string;
    current_version_id: string | null;
  }>(`SELECT id, document_type, section_key, title, current_version_id FROM draft_sections WHERE id = ? AND bid_id = ? AND tenant_id = ?`, [
    sectionId,
    bidId,
    auth.session.tenantId,
  ]);
  if (!section) return NextResponse.json({ error: 'Section not found' }, { status: 404 });

  const prevVersion = section.current_version_id
    ? await db.queryOne<{ content: string }>(
        `SELECT content FROM draft_versions WHERE id = ? AND tenant_id = ?`,
        [section.current_version_id, auth.session.tenantId]
      )
    : null;

  const docType = section.document_type === 'commercial' ? 'commercial' : 'technical';
  const result = await runScopedDraftSectionStage({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    sectionId: section.id,
    sectionKey: section.section_key,
    documentType: docType,
    actorId: auth.session.userId,
  });

  const newVersion = await db.queryOne<{ content: string; version_number: number }>(
    `SELECT content, version_number FROM draft_versions WHERE id = ? AND tenant_id = ?`,
    [result.draftVersionId, auth.session.tenantId]
  );

  const snapshot = await snapshotBidAndInvalidateApprovals({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    documentType: docType,
    actorId: auth.session.userId,
    summaryNote: `Section "${section.title}" regenerated`,
  });

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'section.regenerated',
    resourceType: 'draft_section',
    resourceId: sectionId,
    metadata: { bidId, sectionKey: section.section_key, runId: result.runId },
  });

  return NextResponse.json({
    ...result,
    previousContent: prevVersion?.content ?? '',
    newContent: newVersion?.content ?? '',
    versionNumber: newVersion?.version_number ?? 1,
    snapshot,
  });
  });
}
