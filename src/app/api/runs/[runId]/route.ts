import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { runId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const run = await db.queryOne(`SELECT * FROM ai_runs WHERE id = ? AND tenant_id = ?`, [
    runId,
    auth.session.tenantId,
  ]);
  if (!run) return NextResponse.json({ error: 'Run not found' }, { status: 404 });

  return NextResponse.json({ run });
}
