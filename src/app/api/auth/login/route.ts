import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { attachSessionCookie, clientAddress, MFA_REQUIRED_ROLES } from '@/server/auth/session';
import { verifyPassword, verifyPasswordAgainstDummy } from '@/server/security/crypto';
import { verifyCsrfOrigin } from '@/server/security/csrf';
import { checkRateLimit } from '@/server/security/rate-limit';
import {
  claimTotpStep,
  consumeRecoveryCode,
  decryptMfaSecret,
  matchTotpStep,
  signMfaChallengeToken,
} from '@/server/security/totp';
import { recordAuditEvent } from '@/server/services/audit';

const LoginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(1024),
  totpCode: z.string().max(32).optional(),
  recoveryCode: z.string().max(32).optional(),
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const GENERIC_FAILURE = { error: 'Invalid email or password' };

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid credentials format' }, { status: 400 });
  }
  const email = parsed.data.email.toLowerCase();

  // Two independent buckets: per source address (only meaningful behind a trusted proxy) and
  // per target account, so rotating a spoofed header cannot buy unlimited guesses.
  const byAddress = await checkRateLimit(`login:addr:${clientAddress(request)}`, 30, 60_000);
  const byAccount = await checkRateLimit(`login:acct:${email}`, 10, 60_000);
  if (!byAddress.allowed || !byAccount.allowed) {
    return NextResponse.json({ error: 'Too many login attempts. Try again in a minute.' }, { status: 429 });
  }

  const db = await ensureDbReady();
  const user = await db.queryOne<{
    id: string;
    email: string;
    name: string;
    password_hash: string;
    is_active: number | boolean;
    failed_login_count: number;
    locked_until: string | null;
    session_version: number;
    mfa_enabled: number | boolean;
    mfa_secret_enc: string | null;
    mfa_recovery_hashes_json: string | null;
    must_change_password: number | boolean;
  }>(
    `SELECT id, email, name, password_hash, is_active, failed_login_count, locked_until, session_version,
            mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json, must_change_password
     FROM users WHERE email = ?`,
    [email]
  );

  if (!user) {
    // Spend the same password-hashing work so timing does not reveal which e-mails exist.
    verifyPasswordAgainstDummy(parsed.data.password);
    return NextResponse.json(GENERIC_FAILURE, { status: 401 });
  }

  const membership = await db.queryOne<{
    tenant_id: string;
    role: string;
    tenant_name: string;
    is_demo: number | boolean;
  }>(
    `SELECT m.tenant_id, m.role, t.name AS tenant_name, t.is_demo
     FROM memberships m
     JOIN tenants t ON t.id = m.tenant_id
     WHERE m.user_id = ? ORDER BY m.created_at ASC LIMIT 1`,
    [user.id]
  );

  const now = new Date();
  const locked = user.locked_until !== null && new Date(user.locked_until).getTime() > now.getTime();
  const passwordOk = verifyPassword(parsed.data.password, user.password_hash);
  const demoBlocked = membership ? Boolean(membership.is_demo) && !getConfig().enableDemoMode : false;

  if (locked || !passwordOk || !user.is_active || !membership || demoBlocked) {
    // Count the miss and lock the account after repeated failures. The response stays generic so
    // a locked or disabled account cannot be told apart from a wrong password.
    if (!locked && !passwordOk) {
      const failures = Number(user.failed_login_count) + 1;
      const lockUntil =
        failures >= MAX_FAILED_ATTEMPTS ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000).toISOString() : null;
      await db.execute(`UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?`, [
        lockUntil ? 0 : failures,
        lockUntil,
        user.id,
      ]);
      if (membership) {
        await recordAuditEvent(db.forTenant(membership.tenant_id), {
          tenantId: membership.tenant_id,
          actorId: user.id,
          eventType: lockUntil ? 'auth.account_locked' : 'auth.login_failed',
          resourceType: 'user',
          resourceId: user.id,
          metadata: lockUntil ? { lockedUntil: lockUntil } : { consecutiveFailures: failures },
        });
      }
    }
    return NextResponse.json(GENERIC_FAILURE, { status: 401 });
  }

  let mfaMethod: 'none' | 'totp' | 'recovery_code' = 'none';
  if (Boolean(user.mfa_enabled)) {
    const suppliedTotp = parsed.data.totpCode?.trim() ?? '';
    const suppliedRecovery = parsed.data.recoveryCode?.trim() ?? '';
    if (!suppliedTotp && !suppliedRecovery) {
      const challengeToken = signMfaChallengeToken({
        userId: user.id,
        tenantId: membership.tenant_id,
        sv: Number(user.session_version),
      });
      await recordAuditEvent(db.forTenant(membership.tenant_id), {
        tenantId: membership.tenant_id,
        actorId: user.id,
        eventType: 'auth.mfa_challenge_issued',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { role: membership.role },
      });
      return NextResponse.json({
        mfaRequired: true,
        challengeToken,
      });
    }

    const secret = user.mfa_secret_enc ? decryptMfaSecret(user.mfa_secret_enc) : null;
    const step = suppliedTotp && secret ? matchTotpStep(secret, suppliedTotp) : null;
    // A code already used to sign in (here or on the MFA step) is refused the second time.
    const totpOk = step !== null && (await claimTotpStep(db, user.id, step));
    let recoveryOk = false;
    if (!totpOk && suppliedRecovery) {
      const consumed = consumeRecoveryCode(user.mfa_recovery_hashes_json, suppliedRecovery);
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
    mfaMethod = totpOk ? 'totp' : 'recovery_code';
    if (mfaMethod === 'recovery_code') {
      await recordAuditEvent(db.forTenant(membership.tenant_id), {
        tenantId: membership.tenant_id,
        actorId: user.id,
        eventType: 'auth.mfa_recovery_used',
        resourceType: 'user',
        resourceId: user.id,
      });
    }
  }

  if (Number(user.failed_login_count) !== 0 || user.locked_until !== null) {
    await db.execute(`UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?`, [user.id]);
  }

  await recordAuditEvent(db.forTenant(membership.tenant_id), {
    tenantId: membership.tenant_id,
    actorId: user.id,
    eventType: 'auth.login',
    resourceType: 'user',
    resourceId: user.id,
    metadata: { role: membership.role, mfaMethod },
  });

  const mfaRequiredForRole = MFA_REQUIRED_ROLES.has(membership.role as Parameters<typeof MFA_REQUIRED_ROLES.has>[0]);
  const response = NextResponse.json({
    user: {
      userId: user.id,
      email: user.email,
      name: user.name,
      tenantId: membership.tenant_id,
      tenantName: membership.tenant_name,
      role: membership.role,
      isDemoTenant: Boolean(membership.is_demo),
      mfaEnabled: Boolean(user.mfa_enabled),
      mfaRequired: mfaRequiredForRole,
      mustChangePassword: Boolean(user.must_change_password),
    },
  });
  attachSessionCookie(response, user.id, membership.tenant_id, Number(user.session_version));
  return response;
}
