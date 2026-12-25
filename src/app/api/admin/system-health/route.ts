import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { buildSystemHealth } from '@/server/services/system-health';
import { logEvent } from '@/server/logger';

export const dynamic = 'force-dynamic';

/** System health for administrators: database, schema, runtime role, storage, audit chain, scanning, AI. */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;
  const db = await tenantDb(auth.session.tenantId);
  const health = await buildSystemHealth(db, auth.session.tenantId);
  if (health.status === 'error') {
    logEvent('error', 'system_health.error', { tenantId: auth.session.tenantId, failing: health.checks.filter((c) => c.status === 'error').map((c) => c.key) });
  }
  return NextResponse.json(health);
}
