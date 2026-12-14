import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { runComplianceEvaluation } from '@/server/services/compliance';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const docType = body?.documentType === 'commercial' ? 'commercial' : body?.documentType === 'technical' ? 'technical' : null;

  if (docType) {
    const summary = await runComplianceEvaluation({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: docType,
    });
    return NextResponse.json(summary);
  }

  const [technical, commercial] = await Promise.all([
    runComplianceEvaluation({ db, tenantId: auth.session.tenantId, bidId, documentType: 'technical' }),
    runComplianceEvaluation({ db, tenantId: auth.session.tenantId, bidId, documentType: 'commercial' }),
  ]);

  return NextResponse.json({
    technical,
    commercial,
    findings: [...technical.findings, ...commercial.findings],
    blockerCount: technical.blockerCount + commercial.blockerCount,
    warningCount: technical.warningCount + commercial.warningCount,
    readinessPct: Math.round((technical.readinessPct + commercial.readinessPct) / 2),
  });
}
