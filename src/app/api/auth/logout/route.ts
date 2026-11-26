import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (auth.ok) {
    const db = await ensureDbReady();
    await recordAuditEvent(db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'auth.logout',
      resourceType: 'user',
      resourceId: auth.session.userId,
    });
  }
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
