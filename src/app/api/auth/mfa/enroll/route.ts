import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { verifyPassword } from '@/server/security/crypto';
import {
  buildOtpAuthUri,
  claimTotpStep,
  consumeRecoveryCode,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpSecret,
  matchTotpStep,
} from '@/server/security/totp';
import { recordAuditEvent } from '@/server/services/audit';

const EnrollSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  /** Needed only to replace an authenticator that is already active: its code, or a recovery code. */
  code: z.string().trim().max(32).optional(),
});

/**
 * Starts authenticator enrollment. A session alone is not enough: whoever holds a stolen or unattended
 * session could otherwise replace the second factor. The new secret stays pending until it is confirmed.
 */
export async function POST(request: NextRequest) {
  // A tight limit, because this route tells a caller whether a password or code is right.
  const auth = await requireApiAuth(
    request,
    undefined,
    { name: 'mfa_enroll', limit: 5, windowMs: 15 * 60_000 },
    { allowUnchangedPassword: true, allowUnenrolledMfa: true }
  );
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Enter your current password.' }, { status: 400 });
  }
  const parsed = EnrollSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Enter your current password.' }, { status: 400 });

  const root = await ensureDbReady();
  const user = await root.queryOne<{
    password_hash: string;
    mfa_enabled: number | boolean;
    mfa_secret_enc: string | null;
    mfa_recovery_hashes_json: string | null;
  }>(`SELECT password_hash, mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json FROM users WHERE id = ?`, [
    auth.session.userId,
  ]);

  const refuse = async (reason: 'password' | 'code', error: string) => {
    await recordAuditEvent(auth.db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'auth.mfa_enrollment_refused',
      resourceType: 'user',
      resourceId: auth.session.userId,
      metadata: { reason },
    });
    return NextResponse.json({ error }, { status: 401 });
  };

  if (!user || !verifyPassword(parsed.data.currentPassword, user.password_hash)) {
    return refuse('password', 'Current password is incorrect.');
  }

  if (Boolean(user.mfa_enabled)) {
    const code = parsed.data.code ?? '';
    const active = user.mfa_secret_enc ? decryptMfaSecret(user.mfa_secret_enc) : null;
    const step = active ? matchTotpStep(active, code) : null;
    let proven = step !== null && (await claimTotpStep(root, auth.session.userId, step));
    if (!proven) {
      const recovery = consumeRecoveryCode(user.mfa_recovery_hashes_json, code);
      if (recovery.matched) {
        // Compare-and-set, so one recovery code cannot be spent by two requests at once.
        const spent = await root.execute(
          `UPDATE users SET mfa_recovery_hashes_json = ? WHERE id = ? AND mfa_recovery_hashes_json = ?`,
          [recovery.remainingJson, auth.session.userId, user.mfa_recovery_hashes_json]
        );
        proven = spent.changes === 1;
      }
    }
    if (!proven) {
      return refuse('code', 'Enter a valid code from your current authenticator app, or a recovery code.');
    }
  }

  const secret = generateTotpSecret();
  await root.execute(`UPDATE users SET mfa_pending_secret_enc = ? WHERE id = ?`, [
    encryptMfaSecret(secret),
    auth.session.userId,
  ]);

  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'auth.mfa_enrollment_started',
    resourceType: 'user',
    resourceId: auth.session.userId,
  });

  return NextResponse.json({
    secret,
    otpauthUri: buildOtpAuthUri({ secret, email: auth.session.email }),
    note: 'Scan or enter the secret in your authenticator app, then confirm with a 6-digit code.',
  });
}
