import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, undefined, undefined, {
    allowUnchangedPassword: true,
    allowUnenrolledMfa: true,
  });
  if (auth.ok) {
    // Server-side revocation: bumping session_version invalidates every token issued to this
    // user, so a copied cookie stops working immediately instead of living out its 8 hours.
    const root = await ensureDbReady();
    await root.execute(`UPDATE users SET session_version = session_version + 1 WHERE id = ?`, [
      auth.session.userId,
    ]);
    await recordAuditEvent(auth.db, {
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
