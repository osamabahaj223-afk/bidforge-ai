import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { subscriptionSnapshot } from '@/server/services/subscriptions';

/**
 * What every signed-in person should know about the company's plan: a trial or a renewal coming up,
 * work paused because the plan ended, or a limit nearly used. No prices or invoices: those are for admins.
 */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const snap = await subscriptionSnapshot(auth.db, auth.session.tenantId);
  return NextResponse.json({
    configured: snap.state.configured,
    status: snap.state.status,
    planCode: snap.record?.planCode ?? null,
    daysLeft: snap.state.daysLeft,
    keyDate: snap.state.keyDate,
    canCreateWork: snap.state.canCreateWork,
    limits: snap.meters.filter((m) => m.level !== 'ok').map((m) => ({ key: m.key, level: m.level, used: m.used, limit: m.limit })),
    isAdmin: auth.session.role === 'admin',
  });
}
