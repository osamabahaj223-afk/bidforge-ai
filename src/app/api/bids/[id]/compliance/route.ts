import { NextRequest, NextResponse } from 'next/server';
import { withTenantAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runComplianceEvaluation } from '@/server/services/compliance';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return withTenantAuth(
    request,
    async (session) => {
      const { id: bidId } = await context.params;
      const db = await ensureDbReady();
      const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
        bidId,
        session.tenantId,
      ]);
      if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

      const body = await request.json().catch(() => ({}));
      const docType = body?.documentType === 'commercial' ? 'commercial' : body?.documentType === 'technical' ? 'technical' : null;

      if (docType) {
        const summary = await runComplianceEvaluation({
          db,
          tenantId: session.tenantId,
          bidId,
          documentType: docType,
        });
        return NextResponse.json(summary);
      }

      const [technical, commercial] = await Promise.all([
        runComplianceEvaluation({ db, tenantId: session.tenantId, bidId, documentType: 'technical' }),
        runComplianceEvaluation({ db, tenantId: session.tenantId, bidId, documentType: 'commercial' }),
      ]);

      return NextResponse.json({
        technical,
        commercial,
        findings: [...technical.findings, ...commercial.findings],
        blockerCount: technical.blockerCount + commercial.blockerCount,
        warningCount: technical.warningCount + commercial.warningCount,
        readinessPct: Math.round((technical.readinessPct + commercial.readinessPct) / 2),
      });
    },
    'bid:read'
  );
}
