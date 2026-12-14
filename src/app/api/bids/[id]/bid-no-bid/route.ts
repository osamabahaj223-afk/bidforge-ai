import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const ScoreSchema = z.object({
  strategicFitScore: z.number().int().min(1).max(5),
  technicalCapabilityScore: z.number().int().min(1).max(5),
  commercialViabilityScore: z.number().int().min(1).max(5),
  resourceAvailabilityScore: z.number().int().min(1).max(5),
  riskExposureScore: z.number().int().min(1).max(5),
  rationale: z.string().max(4000).default(''),
  conditions: z.string().max(4000).default(''),
});

const DecisionSchema = z.object({
  decision: z.enum(['approved_bid', 'approved_no_bid']),
  rationale: z.string().trim().min(3).max(4000),
  conditions: z.string().max(4000).default(''),
});

function computeWeightedAssessment(input: z.infer<typeof ScoreSchema>) {
  // Each criterion is 1-5 (max 25 total -> scaled to 0-100)
  const rawSum =
    input.strategicFitScore +
    input.technicalCapabilityScore +
    input.commercialViabilityScore +
    input.resourceAvailabilityScore +
    input.riskExposureScore;
  const totalWeightedScore = rawSum * 4;
  const recommendation: 'bid' | 'conditional_bid' | 'no_bid' =
    totalWeightedScore >= 70 ? 'bid' : totalWeightedScore >= 50 ? 'conditional_bid' : 'no_bid';
  return { totalWeightedScore, recommendation };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM bid_no_bid_assessments WHERE tenant_id = ? AND bid_id = ?`,
    [auth.session.tenantId, bidId]
  );

  return NextResponse.json({ assessment: row ?? null });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = ScoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid Bid/No-Bid scores', details: parsed.error.flatten() }, { status: 400 });
  }

  const { totalWeightedScore, recommendation } = computeWeightedAssessment(parsed.data);
  const now = new Date().toISOString();

  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM bid_no_bid_assessments WHERE tenant_id = ? AND bid_id = ?`,
    [auth.session.tenantId, bidId]
  );

  const id = existing?.id ?? randomId('bnb');
  if (existing) {
    await db.execute(
      `UPDATE bid_no_bid_assessments
       SET strategic_fit_score = ?, technical_capability_score = ?, commercial_viability_score = ?,
           resource_availability_score = ?, risk_exposure_score = ?, total_weighted_score = ?,
           recommendation = ?, rationale = ?, conditions = ?, decision = 'pending', updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        parsed.data.strategicFitScore,
        parsed.data.technicalCapabilityScore,
        parsed.data.commercialViabilityScore,
        parsed.data.resourceAvailabilityScore,
        parsed.data.riskExposureScore,
        totalWeightedScore,
        recommendation,
        parsed.data.rationale,
        parsed.data.conditions,
        now,
        id,
        auth.session.tenantId,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO bid_no_bid_assessments (
         id, tenant_id, bid_id, strategic_fit_score, technical_capability_score,
         commercial_viability_score, resource_availability_score, risk_exposure_score,
         total_weighted_score, recommendation, decision, rationale, conditions, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      [
        id,
        auth.session.tenantId,
        bidId,
        parsed.data.strategicFitScore,
        parsed.data.technicalCapabilityScore,
        parsed.data.commercialViabilityScore,
        parsed.data.resourceAvailabilityScore,
        parsed.data.riskExposureScore,
        totalWeightedScore,
        recommendation,
        parsed.data.rationale,
        parsed.data.conditions,
        now,
        now,
      ]
    );
  }

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.bid_no_bid_scored',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { id, totalWeightedScore, recommendation },
  });

  const saved = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM bid_no_bid_assessments WHERE id = ? AND tenant_id = ?`,
    [id, auth.session.tenantId]
  );
  return NextResponse.json({ assessment: saved });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'approve:bid_owner');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const body = await request.json().catch(() => null);
  const parsed = DecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid Bid/No-Bid decision', details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM bid_no_bid_assessments WHERE tenant_id = ? AND bid_id = ?`,
    [auth.session.tenantId, bidId]
  );
  if (!existing) {
    return NextResponse.json({ error: 'Score the Bid/No-Bid assessment before recording a decision' }, { status: 404 });
  }

  const now = new Date().toISOString();
  await db.execute(
    `UPDATE bid_no_bid_assessments
     SET decision = ?, rationale = ?, conditions = ?, decided_by = ?, decided_at = ?, updated_at = ?
     WHERE id = ? AND tenant_id = ?`,
    [
      parsed.data.decision,
      parsed.data.rationale,
      parsed.data.conditions,
      auth.session.userId,
      now,
      now,
      existing.id,
      auth.session.tenantId,
    ]
  );

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.bid_no_bid_decided',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { decision: parsed.data.decision },
  });

  const saved = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM bid_no_bid_assessments WHERE id = ? AND tenant_id = ?`,
    [existing.id, auth.session.tenantId]
  );
  return NextResponse.json({ assessment: saved });
}
