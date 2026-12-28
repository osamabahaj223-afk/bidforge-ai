import { NextResponse } from 'next/server';
import type { FeatureKey, LimitKey } from '@/lib/subscriptions/plans';
import type { GateRefusal } from '@/lib/subscriptions/state';
import type { DatabaseAdapter } from '../db/adapter';
import { featureRefusal, subscriptionRefusal } from './subscriptions';

function refusalResponse(refusal: GateRefusal): NextResponse {
  // 402 Payment Required: the request is valid, the company's plan does not cover it.
  return NextResponse.json({ error: refusal.message, code: refusal.code, limit: refusal.limit ?? null }, { status: 402 });
}

/**
 * Call before adding a user, a bid, an AI run or a file. Returns the response to send when the
 * company's plan does not allow it, or null to go on. Companies with no plan assigned are not limited.
 */
export async function enforceLimit(db: DatabaseAdapter, tenantId: string, key: LimitKey, amount = 1): Promise<NextResponse | null> {
  const refusal = await subscriptionRefusal(db, tenantId, key, amount);
  return refusal ? refusalResponse(refusal) : null;
}

export async function enforceFeature(db: DatabaseAdapter, tenantId: string, feature: FeatureKey): Promise<NextResponse | null> {
  const refusal = await featureRefusal(db, tenantId, feature);
  return refusal ? refusalResponse(refusal) : null;
}
