import { NextRequest, NextResponse } from 'next/server';
import { DraftRunSchema, type ProposalDocumentType } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { runScopedDraftSectionStage } from '@/server/services/orchestrator';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';
import { enforceLimit } from '@/server/services/subscription-gate';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:run', {
    name: 'draft_run',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = DraftRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const aiRefusal = await enforceLimit(db, auth.session.tenantId, 'aiRunsPerMonth');
  if (aiRefusal) return aiRefusal;

  const scopeDocType = parsed.data.documentType;
  const sections =
    scopeDocType === 'all'
      ? await db.query<{ id: string; section_key: string; document_type: ProposalDocumentType }>(
          `SELECT id, section_key, document_type FROM draft_sections WHERE bid_id = ? AND tenant_id = ? ORDER BY document_type ASC, sort_order ASC`,
          [bidId, auth.session.tenantId]
        )
      : await db.query<{ id: string; section_key: string; document_type: ProposalDocumentType }>(
          `SELECT id, section_key, document_type FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ? ORDER BY sort_order ASC`,
          [bidId, auth.session.tenantId, scopeDocType]
        );

  const targetSections = parsed.data.sectionKeys
    ? sections.filter((s) => parsed.data.sectionKeys!.includes(s.section_key))
    : sections;

  const results = [];
  const touchedDocTypes = new Set<ProposalDocumentType>();

  for (const sec of targetSections) {
    const res = await runScopedDraftSectionStage({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      sectionId: sec.id,
      sectionKey: sec.section_key,
      documentType: sec.document_type,
      actorId: auth.session.userId,
    });
    touchedDocTypes.add(sec.document_type);
    results.push({ sectionKey: sec.section_key, ...res });
  }

  await db.execute(
    `UPDATE bids SET status = CASE WHEN status = 'intake' THEN 'drafting' ELSE status END,
                     technical_status = CASE WHEN ? = 1 AND technical_status = 'intake' THEN 'drafting' ELSE technical_status END,
                     commercial_status = CASE WHEN ? = 1 AND commercial_status = 'intake' THEN 'drafting' ELSE commercial_status END,
                     updated_at = ?
     WHERE id = ? AND tenant_id = ?`,
    [
      touchedDocTypes.has('technical') ? 1 : 0,
      touchedDocTypes.has('commercial') ? 1 : 0,
      new Date().toISOString(),
      bidId,
      auth.session.tenantId,
    ]
  );

  const snapshots: Record<string, unknown> = {};
  if (touchedDocTypes.has('technical')) {
    snapshots.technical = await snapshotBidAndInvalidateApprovals({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: 'technical',
      actorId: auth.session.userId,
      summaryNote: `Technical draft run generated ${results.filter((r) => r.documentType === 'technical').length} section(s)`,
    });
  }
  if (touchedDocTypes.has('commercial')) {
    snapshots.commercial = await snapshotBidAndInvalidateApprovals({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: 'commercial',
      actorId: auth.session.userId,
      summaryNote: `Commercial draft run generated ${results.filter((r) => r.documentType === 'commercial').length} section(s)`,
    });
  }

  const snapshot = snapshots.technical ?? snapshots.commercial ?? null;

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'draft.run_completed',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { documentType: scopeDocType, sectionKeys: targetSections.map((s) => s.section_key), runIds: results.map((r) => r.runId) },
  });

  return NextResponse.json({ runs: results, snapshot, snapshots }, { status: 201 });
}
