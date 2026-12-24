import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { attachSessionCookie, requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { hashPassword, verifyPassword } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: z.string().min(12).max(1024),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(
    request,
    undefined,
    { name: 'change_password', limit: 10, windowMs: 60_000 },
    { allowUnchangedPassword: true, allowUnenrolledMfa: true }
  );
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = ChangePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'New password must be at least 12 characters.' },
      { status: 400 }
    );
  }

  if (parsed.data.currentPassword === parsed.data.newPassword) {
    return NextResponse.json(
      { error: 'New password must differ from your current password.' },
      { status: 400 }
    );
  }

  const root = await ensureDbReady();
  const user = await root.queryOne<{ id: string; password_hash: string; session_version: number }>(
    `SELECT id, password_hash, session_version FROM users WHERE id = ?`,
    [auth.session.userId]
  );
  if (!user || !verifyPassword(parsed.data.currentPassword, user.password_hash)) {
    await recordAuditEvent(auth.db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'auth.password_change_failed',
      resourceType: 'user',
      resourceId: auth.session.userId,
    });
    return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 401 });
  }

  const now = new Date().toISOString();
  const nextSessionVersion = Number(user.session_version) + 1;
  await root.execute(
    `UPDATE users
     SET password_hash = ?, must_change_password = FALSE, password_changed_at = ?, session_version = ?,
         mfa_pending_secret_enc = NULL
     WHERE id = ?`,
    [hashPassword(parsed.data.newPassword), now, nextSessionVersion, user.id]
  );

  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'auth.password_changed',
    resourceType: 'user',
    resourceId: auth.session.userId,
  });

  const response = NextResponse.json({ ok: true, mustChangePassword: false });
  attachSessionCookie(response, auth.session.userId, auth.session.tenantId, nextSessionVersion);
  return response;
}
