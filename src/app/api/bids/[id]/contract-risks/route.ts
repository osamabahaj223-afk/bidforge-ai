import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { analyzeContractRisksFromPages } from '@/server/services/contract-risk';

const PatchRiskSchema = z.object({
  findingId: z.string().min(1),
  reviewStatus: z.enum(['needs_review', 'accepted', 'clarification_requested', 'deviation_proposed', 'resolved']).optional(),
  recommendedMitigation: z.string().max(2000).optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const findings = await db.query<Record<string, unknown>>(
    `SELECT * FROM contract_risk_findings WHERE tenant_id = ? AND bid_id = ? ORDER BY created_at ASC`,
    [auth.session.tenantId, bidId]
  );

  return NextResponse.json({ findings });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:write', {
    name: 'contract_risk_analyze',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const sources = await db.query<{ id: string; extracted_pages_json: string | null }>(
    `SELECT id, extracted_pages_json FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND parse_status != 'failed'`,
    [auth.session.tenantId, bidId]
  );

  await db.execute(
    `DELETE FROM contract_risk_findings WHERE tenant_id = ? AND bid_id = ? AND review_status = 'needs_review'`,
    [auth.session.tenantId, bidId]
  );

  const now = new Date().toISOString();
  let inserted = 0;

  for (const sf of sources) {
    if (!sf.extracted_pages_json) continue;
    let pages: Array<{ page: number; text: string }> = [];
    try {
      pages = JSON.parse(sf.extracted_pages_json) as Array<{ page: number; text: string }>;
    } catch {
      continue;
    }

    const risks = analyzeContractRisksFromPages(sf.id, pages);
    for (const r of risks) {
      await db.execute(
        `INSERT INTO contract_risk_findings (
           id, tenant_id, bid_id, source_file_id, clause_ref, category, source_location,
           evidence_excerpt, risk_level, financial_exposure, recommended_mitigation,
           review_status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'needs_review', ?, ?)`,
        [
          randomId('crisk'),
          auth.session.tenantId,
          bidId,
          r.sourceFileId,
          r.clauseRef,
          r.category,
          r.sourceLocation,
          r.evidenceExcerpt,
          r.riskLevel,
          r.financialExposure,
          r.recommendedMitigation,
          now,
          now,
        ]
      );
      inserted += 1;
    }
  }

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.contract_risks_analyzed',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { inserted },
  });

  const findings = await db.query<Record<string, unknown>>(
    `SELECT * FROM contract_risk_findings WHERE tenant_id = ? AND bid_id = ? ORDER BY created_at ASC`,
    [auth.session.tenantId, bidId]
  );

  return NextResponse.json({ findings, inserted });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const body = await request.json().catch(() => null);
  const parsed = PatchRiskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid contract risk update', details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await db.queryOne<{ review_status: string; recommended_mitigation: string }>(
    `SELECT review_status, recommended_mitigation FROM contract_risk_findings WHERE id = ? AND tenant_id = ? AND bid_id = ?`,
    [parsed.data.findingId, auth.session.tenantId, bidId]
  );
  if (!existing) return NextResponse.json({ error: 'Finding not found' }, { status: 404 });

  await db.execute(
    `UPDATE contract_risk_findings SET review_status = ?, recommended_mitigation = ?, updated_at = ?
     WHERE id = ? AND tenant_id = ?`,
    [
      parsed.data.reviewStatus ?? existing.review_status,
      parsed.data.recommendedMitigation ?? existing.recommended_mitigation,
      new Date().toISOString(),
      parsed.data.findingId,
      auth.session.tenantId,
    ]
  );

  const findings = await db.query<Record<string, unknown>>(
    `SELECT * FROM contract_risk_findings WHERE tenant_id = ? AND bid_id = ? ORDER BY created_at ASC`,
    [auth.session.tenantId, bidId]
  );
  return NextResponse.json({ findings });
}
