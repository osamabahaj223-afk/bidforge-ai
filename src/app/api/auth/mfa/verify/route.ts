import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { attachSessionCookie, clientAddress, MFA_REQUIRED_ROLES } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { verifyCsrfOrigin } from '@/server/security/csrf';
import { checkRateLimit } from '@/server/security/rate-limit';
import {
  claimTotpStep,
  consumeRecoveryCode,
  decryptMfaSecret,
  matchTotpStep,
  verifyMfaChallengeToken,
} from '@/server/security/totp';
import { recordAuditEvent } from '@/server/services/audit';

const VerifyMfaSchema = z.object({
  challengeToken: z.string().min(10).max(2048),
  code: z.string().trim().min(6).max(32),
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const byAddress = await checkRateLimit(`mfa:addr:${clientAddress(request)}`, 20, 60_000);
  if (!byAddress.allowed) {
    return NextResponse.json({ error: 'Too many verification attempts. Try again shortly.' }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = VerifyMfaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid verification payload' }, { status: 400 });
  }

  const challenge = verifyMfaChallengeToken(parsed.data.challengeToken);
  if (!challenge) {
    return NextResponse.json({ error: 'MFA challenge expired or invalid. Sign in again.' }, { status: 401 });
  }

  const db = await ensureDbReady();
  const user = await db.queryOne<{
    id: string;
    email: string;
    name: string;
    is_active: number | boolean;
    failed_login_count: number;
    locked_until: string | null;
    session_version: number;
    mfa_enabled: number | boolean;
    mfa_secret_enc: string | null;
    mfa_recovery_hashes_json: string | null;
    must_change_password: number | boolean;
  }>(
    `SELECT id, email, name, is_active, failed_login_count, locked_until, session_version,
            mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json, must_change_password
     FROM users WHERE id = ?`,
    [challenge.userId]
  );

  const membership = await db.queryOne<{
    tenant_id: string;
    role: string;
    tenant_name: string;
    is_demo: number | boolean;
  }>(
    `SELECT m.tenant_id, m.role, t.name AS tenant_name, t.is_demo
     FROM memberships m JOIN tenants t ON t.id = m.tenant_id
     WHERE m.user_id = ? AND m.tenant_id = ?`,
    [challenge.userId, challenge.tenantId]
  );

  const now = new Date();
  const locked = user?.locked_until ? new Date(user.locked_until).getTime() > now.getTime() : false;
  const demoBlocked = membership ? Boolean(membership.is_demo) && !getConfig().enableDemoMode : false;

  if (
    !user ||
    !membership ||
    !user.is_active ||
    locked ||
    demoBlocked ||
    !Boolean(user.mfa_enabled) ||
    Number(user.session_version) !== challenge.sv
  ) {
    return NextResponse.json({ error: 'Authentication failed' }, { status: 401 });
  }

  const secret = user.mfa_secret_enc ? decryptMfaSecret(user.mfa_secret_enc) : null;
  const step = secret ? matchTotpStep(secret, parsed.data.code) : null;
  // A code already used to sign in is refused the second time.
  const totpOk = step !== null && (await claimTotpStep(db, user.id, step));
  let recoveryOk = false;
  if (!totpOk) {
    const consumed = consumeRecoveryCode(user.mfa_recovery_hashes_json, parsed.data.code);
    if (consumed.matched) {
      recoveryOk = true;
      await db.execute(`UPDATE users SET mfa_recovery_hashes_json = ? WHERE id = ?`, [
        consumed.remainingJson,
        user.id,
      ]);
    }
  }

  if (!totpOk && !recoveryOk) {
    const failures = Number(user.failed_login_count) + 1;
    const lockUntil =
      failures >= MAX_FAILED_ATTEMPTS ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000).toISOString() : null;
    await db.execute(`UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?`, [
      lockUntil ? 0 : failures,
      lockUntil,
      user.id,
    ]);
    await recordAuditEvent(db.forTenant(membership.tenant_id), {
      tenantId: membership.tenant_id,
      actorId: user.id,
      eventType: lockUntil ? 'auth.account_locked' : 'auth.mfa_failed',
      resourceType: 'user',
      resourceId: user.id,
      metadata: lockUntil ? { lockedUntil: lockUntil } : { consecutiveFailures: failures },
    });
    return NextResponse.json({ error: 'Invalid authentication code' }, { status: 401 });
  }

  if (Number(user.failed_login_count) !== 0 || user.locked_until !== null) {
    await db.execute(`UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?`, [user.id]);
  }

  if (recoveryOk) {
    await recordAuditEvent(db.forTenant(membership.tenant_id), {
      tenantId: membership.tenant_id,
      actorId: user.id,
      eventType: 'auth.mfa_recovery_used',
      resourceType: 'user',
      resourceId: user.id,
    });
  }

  await recordAuditEvent(db.forTenant(membership.tenant_id), {
    tenantId: membership.tenant_id,
    actorId: user.id,
    eventType: 'auth.login',
    resourceType: 'user',
    resourceId: user.id,
    metadata: { role: membership.role, mfaMethod: totpOk ? 'totp' : 'recovery_code' },
  });

  const response = NextResponse.json({
    user: {
      userId: user.id,
      email: user.email,
      name: user.name,
      tenantId: membership.tenant_id,
      tenantName: membership.tenant_name,
      role: membership.role,
      isDemoTenant: Boolean(membership.is_demo),
      mfaEnabled: true,
      mfaRequired: MFA_REQUIRED_ROLES.has(membership.role as Parameters<typeof MFA_REQUIRED_ROLES.has>[0]),
      mustChangePassword: Boolean(user.must_change_password),
    },
  });
  attachSessionCookie(response, user.id, membership.tenant_id, Number(user.session_version));
  return response;
}
