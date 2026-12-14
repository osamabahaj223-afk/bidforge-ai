import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { decryptMfaSecret, generateRecoveryCodes, verifyTotpCode } from '@/server/security/totp';
import { recordAuditEvent } from '@/server/services/audit';

const ConfirmSchema = z.object({
  code: z.string().trim().min(6).max(16),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(
    request,
    undefined,
    { name: 'mfa_confirm', limit: 10, windowMs: 60_000 },
    { allowUnchangedPassword: true, allowUnenrolledMfa: true }
  );
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = ConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid 6-digit authenticator code.' }, { status: 400 });
  }

  const root = await ensureDbReady();
  const user = await root.queryOne<{ mfa_secret_enc: string | null }>(
    `SELECT mfa_secret_enc FROM users WHERE id = ?`,
    [auth.session.userId]
  );
  const secret = user?.mfa_secret_enc ? decryptMfaSecret(user.mfa_secret_enc) : null;
  if (!secret) {
    return NextResponse.json({ error: 'Start MFA enrollment before confirming.' }, { status: 400 });
  }

  if (!verifyTotpCode(secret, parsed.data.code)) {
    await recordAuditEvent(auth.db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'auth.mfa_confirm_failed',
      resourceType: 'user',
      resourceId: auth.session.userId,
    });
    return NextResponse.json({ error: 'Invalid authenticator code.' }, { status: 401 });
  }

  const { plainCodes, hashedCodes } = generateRecoveryCodes(8);
  const now = new Date().toISOString();

  await root.execute(
    `UPDATE users
     SET mfa_enabled = TRUE, mfa_recovery_hashes_json = ?, mfa_enrolled_at = ?
     WHERE id = ?`,
    [JSON.stringify(hashedCodes), now, auth.session.userId]
  );

  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'auth.mfa_enabled',
    resourceType: 'user',
    resourceId: auth.session.userId,
  });

  return NextResponse.json({
    ok: true,
    mfaEnabled: true,
    recoveryCodes: plainCodes,
    note: 'Store these one-time recovery codes in a safe place. They will not be shown again.',
  });
}
