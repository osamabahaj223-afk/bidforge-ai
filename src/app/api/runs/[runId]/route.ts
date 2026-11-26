import { NextRequest, NextResponse } from 'next/server';
import { withTenantAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  return withTenantAuth(
    request,
    async (session) => {
      const { runId } = await context.params;
      const db = await ensureDbReady();

      const run = await db.queryOne(`SELECT * FROM ai_runs WHERE id = ? AND tenant_id = ?`, [
        runId,
        session.tenantId,
      ]);
      if (!run) return NextResponse.json({ error: 'Run not found' }, { status: 404 });

      return NextResponse.json({ run });
    },
    'bid:read'
  );
}
