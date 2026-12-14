import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { buildOtpAuthUri, encryptMfaSecret, generateTotpSecret } from '@/server/security/totp';
import { recordAuditEvent } from '@/server/services/audit';

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(
    request,
    undefined,
    { name: 'mfa_enroll', limit: 10, windowMs: 60_000 },
    { allowUnchangedPassword: true, allowUnenrolledMfa: true }
  );
  if (!auth.ok) return auth.response;

  const secret = generateTotpSecret();
  const encrypted = encryptMfaSecret(secret);
  const otpauthUri = buildOtpAuthUri({ secret, email: auth.session.email });

  const root = await ensureDbReady();
  await root.execute(
    `UPDATE users SET mfa_secret_enc = ?, mfa_enabled = FALSE WHERE id = ?`,
    [encrypted, auth.session.userId]
  );

  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'auth.mfa_enrollment_started',
    resourceType: 'user',
    resourceId: auth.session.userId,
  });

  return NextResponse.json({
    secret,
    otpauthUri,
    note: 'Scan or enter the secret in your authenticator app, then confirm with a 6-digit code.',
  });
}
