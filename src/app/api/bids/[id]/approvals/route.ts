import { NextRequest, NextResponse } from 'next/server';
import { ApprovalDecisionSchema, type ApprovalStage } from '@/lib/types';
import { latestDecisions, type StageDecision } from '@/lib/approvals';
import { stripEstimateFigures } from '@/lib/estimate-figures';
import { canSeePrices } from '@/server/auth/price-visibility';
import { hasPermission, requireApiAuth, type Permission } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { getOrCaptureBidBrandingSnapshot } from '@/server/services/branding';
import { evaluateExportGate } from '@/server/services/exporter';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

const STAGE_PERMISSION_MAP: Record<ApprovalStage, Permission> = {
  bid_owner: 'approve:bid_owner',
  technical_reviewer: 'approve:technical',
  commercial_reviewer: 'approve:commercial',
  executive_approver: 'approve:executive',
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const docType = request.nextUrl.searchParams.get('documentType') === 'commercial' ? 'commercial' : 'technical';
  const db = await tenantDb(auth.session.tenantId);
  const approvals = await db.query<{ reason: string }>(
    `SELECT a.*, u.name AS reviewer_name
     FROM approvals a
     LEFT JOIN users u ON u.id = a.reviewer_id
     WHERE a.bid_id = ? AND a.tenant_id = ?
     ORDER BY a.decided_at DESC`,
    [bidId, auth.session.tenantId]
  );
  const [gate, technicalGate, commercialGate] = await Promise.all([
    evaluateExportGate({ db, tenantId: auth.session.tenantId, bidId, documentType: docType }),
    evaluateExportGate({ db, tenantId: auth.session.tenantId, bidId, documentType: 'technical' }),
    evaluateExportGate({ db, tenantId: auth.session.tenantId, bidId, documentType: 'commercial' }),
  ]);
  return NextResponse.json({
    approvals: canSeePrices(auth.session.role)
      ? approvals
      : approvals.map((a) => ({ ...a, reason: stripEstimateFigures(a.reason) })),
    exportGate: gate,
    technicalExportGate: technicalGate,
    commercialExportGate: commercialGate,
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = ApprovalDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const neededPermission = STAGE_PERMISSION_MAP[d.stage];
  if (!hasPermission(auth.session.role, neededPermission)) {
    return NextResponse.json(
      { error: `Role "${auth.session.role}" is not authorized to sign stage "${d.stage}"` },
      { status: 403 }
    );
  }

  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{
    id: string;
    current_version_id: string | null;
    technical_version_id: string | null;
    commercial_version_id: string | null;
    company_profile_id: string | null;
  }>(
    `SELECT id, current_version_id, technical_version_id, commercial_version_id, company_profile_id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  // Bring the snapshot up to date with the live content before anything is signed. If the
  // content moved since the reviewer loaded the page, a new version is created here and the
  // version check below rejects the stale signature with 409.
  const current = await db.transaction(
    (tx) =>
      snapshotBidAndInvalidateApprovals({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        documentType: d.documentType,
        actorId: auth.session.userId,
        summaryNote: 'Content changed since last snapshot',
      }),
    auth.session.tenantId
  );
  const expectedVerId = current.bidVersionId;

  const version = await db.queryOne<{ id: string; content_hash: string }>(
    `SELECT id, content_hash FROM bid_versions WHERE id = ? AND bid_id = ? AND tenant_id = ? AND document_type = ?`,
    [d.bidVersionId, bidId, auth.session.tenantId, d.documentType]
  );
  if (!version || version.id !== expectedVerId || version.content_hash !== d.versionHash) {
    return NextResponse.json(
      { error: `Version mismatch for ${d.documentType} proposal: content changed since you loaded it. Refresh and review the latest version.` },
      { status: 409 }
    );
  }

  const approvalId = randomId('apr');
  const now = new Date().toISOString();
  const docStatusCol = d.documentType === 'commercial' ? 'commercial_status' : 'technical_status';

  const signedStage = await db.transaction(async (tx) => {
    // Separation of duties (D-033): one person signs one stage of a document version. No role can
    // override this. The bid row is locked so two requests at once cannot each see no other signature.
    if (d.decision === 'approved') {
      if (tx.dialect === 'postgres') {
        await tx.query(`SELECT id FROM bids WHERE id = ? AND tenant_id = ? FOR UPDATE`, [bidId, auth.session.tenantId]);
      }
      const decisions = await tx.query<StageDecision>(
        `SELECT stage, decision, reviewer_id FROM approvals
         WHERE tenant_id = ? AND bid_id = ? AND document_type = ? AND bid_version_id = ? AND version_hash = ?
         ORDER BY decided_at DESC, CASE WHEN decision = 'approved' THEN 1 ELSE 0 END ASC`,
        [auth.session.tenantId, bidId, d.documentType, version.id, version.content_hash]
      );
      const other = latestDecisions(decisions).find(
        (a) => a.decision === 'approved' && a.reviewer_id === auth.session.userId && a.stage !== d.stage
      );
      if (other) return other.stage;
    }

    await tx.execute(
      `INSERT INTO approvals (id, tenant_id, bid_id, document_type, bid_version_id, version_hash, stage, reviewer_id, decision, reason, is_exception_approval, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        approvalId,
        auth.session.tenantId,
        bidId,
        d.documentType,
        version.id,
        version.content_hash,
        d.stage,
        auth.session.userId,
        d.decision,
        d.reason,
        d.isExceptionApproval ? 1 : 0,
        now,
      ]
    );

    if (d.decision === 'approved') {
      await tx.execute(
        `UPDATE bids SET ${docStatusCol} = 'in_review', status = CASE WHEN status IN ('intake','drafting') THEN 'in_review' ELSE status END, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [now, bidId, auth.session.tenantId]
      );
      await getOrCaptureBidBrandingSnapshot({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        bidVersionId: version.id,
        companyProfileId: bid.company_profile_id,
        freezeNew: true,
      });
    } else {
      // The document is no longer approved, so neither it nor the bid may keep saying so.
      await tx.execute(
        `UPDATE bids SET ${docStatusCol} = CASE WHEN ${docStatusCol} IN ('approved','exported') THEN 'in_review' ELSE ${docStatusCol} END,
                status = CASE WHEN status IN ('approved','exported') THEN 'in_review' ELSE status END, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [now, bidId, auth.session.tenantId]
      );
    }

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: d.isExceptionApproval ? 'approval.exception_recorded' : 'approval.recorded',
      resourceType: 'approval',
      resourceId: approvalId,
      metadata: {
        bidId,
        documentType: d.documentType,
        bidVersionId: version.id,
        versionHash: version.content_hash,
        stage: d.stage,
        decision: d.decision,
        isExceptionApproval: d.isExceptionApproval,
      },
    });
    return null;
  }, auth.session.tenantId);
  if (signedStage) {
    return NextResponse.json(
      {
        error: `Separation of duties: you already approved the "${signedStage}" stage for this version. A different person must sign "${d.stage}".`,
      },
      { status: 409 }
    );
  }

  const [gate, otherGate] = await Promise.all([
    evaluateExportGate({ db, tenantId: auth.session.tenantId, bidId, documentType: d.documentType }),
    evaluateExportGate({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: d.documentType === 'commercial' ? 'technical' : 'commercial',
    }),
  ]);
  if (gate.canExportFinal) {
    await db.execute(
      `UPDATE bids SET ${docStatusCol} = 'approved', status = CASE WHEN ? = 1 THEN 'approved' ELSE status END, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [otherGate.canExportFinal ? 1 : 0, now, bidId, auth.session.tenantId]
    );
  }

  return NextResponse.json(
    {
      approvalId,
      documentType: d.documentType,
      exportGate: gate,
      technicalExportGate: d.documentType === 'technical' ? gate : otherGate,
      commercialExportGate: d.documentType === 'commercial' ? gate : otherGate,
    },
    { status: 201 }
  );
}
