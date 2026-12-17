import { NextRequest, NextResponse } from 'next/server';
import { ApprovalDecisionSchema, type ApprovalStage } from '@/lib/types';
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
  const approvals = await db.query(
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
    approvals,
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

  // Separation of duties: one person cannot sign more than one approval stage of the same
  // document version, unless an admin explicitly records an out-of-office / leave delegate override.
  if (d.decision === 'approved') {
    const otherStage = await db.queryOne<{ stage: string }>(
      `SELECT stage FROM approvals
       WHERE tenant_id = ? AND bid_id = ? AND document_type = ? AND bid_version_id = ? AND version_hash = ?
         AND reviewer_id = ? AND decision = 'approved' AND stage <> ?
       LIMIT 1`,
      [auth.session.tenantId, bidId, d.documentType, version.id, version.content_hash, auth.session.userId, d.stage]
    );
    const allowDelegate = auth.session.role === 'admin' && d.delegateOverride === true;
    if (otherStage && !allowDelegate) {
      return NextResponse.json(
        {
          error: `Separation of duties: you already approved the "${otherStage.stage}" stage for this version. A different person must sign "${d.stage}"${auth.session.role === 'admin' ? ', or tick Out-of-Office Delegate override' : ''}.`,
        },
        { status: 409 }
      );
    }
  }

  const approvalId = randomId('apr');
  const now = new Date().toISOString();
  const docStatusCol = d.documentType === 'commercial' ? 'commercial_status' : 'technical_status';

  await db.transaction(async (tx) => {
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
    }

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: d.isExceptionApproval
        ? 'approval.exception_recorded'
        : d.delegateOverride
          ? 'approval.delegate_override'
          : 'approval.recorded',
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
  }, auth.session.tenantId);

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
