import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as changePassword } from '@/app/api/auth/change-password/route';
import { POST as mfaEnroll } from '@/app/api/auth/mfa/enroll/route';
import { POST as mfaConfirm } from '@/app/api/auth/mfa/confirm/route';
import { POST as mfaVerify } from '@/app/api/auth/mfa/verify/route';
import { POST as createUser } from '@/app/api/admin/users/route';
import { GET as listBids } from '@/app/api/bids/route';
import { SESSION_COOKIE_NAME } from '@/server/auth/session';
import { hashPassword, randomId } from '@/server/security/crypto';
import { generateTotpCode } from '@/server/security/totp';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';
import { NextRequest } from 'next/server';

function extractCookieValue(setCookieHeader: string | null, name: string): string | null {
  if (!setCookieHeader) return null;
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? match[1]! : null;
}

describe('Security: TOTP MFA for Privileged Roles, Recovery Codes & First-Login Password Change', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('forces temporary password change on first login and requires current password for self-service change', async () => {
    // Admin creates a contributor user with a temporary password
    const createRes = await createUser(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/users',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          email: 'new.contrib@demo-najd.example',
          name: 'New Contributor',
          role: 'contributor',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { userId, temporaryPassword } = await createRes.json();
    expect(temporaryPassword).toBeTruthy();

    // First login succeeds with mustChangePassword=true
    const loginRes = await login(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'new.contrib@demo-najd.example', password: temporaryPassword }),
      })
    );
    expect(loginRes.status).toBe(200);
    const loginData = await loginRes.json();
    expect(loginData.user.mustChangePassword).toBe(true);
    const firstCookie = extractCookieValue(loginRes.headers.get('set-cookie'), SESSION_COOKIE_NAME)!;

    // Workspace API is blocked until temporary password is changed
    const blockedBidsRes = await listBids(
      new NextRequest('http://localhost:3000/api/bids', {
        method: 'GET',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${firstCookie}` },
      })
    );
    expect(blockedBidsRes.status).toBe(403);
    expect((await blockedBidsRes.json()).code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Wrong current password is rejected
    const badChangeRes = await changePassword(
      new NextRequest('http://localhost:3000/api/auth/change-password', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${firstCookie}`,
        },
        body: JSON.stringify({
          currentPassword: 'WrongCurrentPassword123',
          newPassword: 'BrandNewStrongPassword!2026',
        }),
      })
    );
    expect(badChangeRes.status).toBe(401);

    // Valid current password updates password, bumps session_version, and clears must_change_password
    const goodChangeRes = await changePassword(
      new NextRequest('http://localhost:3000/api/auth/change-password', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${firstCookie}`,
        },
        body: JSON.stringify({
          currentPassword: temporaryPassword,
          newPassword: 'BrandNewStrongPassword!2026',
        }),
      })
    );
    expect(goodChangeRes.status).toBe(200);
    const freshCookie = extractCookieValue(goodChangeRes.headers.get('set-cookie'), SESSION_COOKIE_NAME)!;
    expect(freshCookie).toBeTruthy();

    // Old session cookie is revoked
    const oldSessionRes = await listBids(
      new NextRequest('http://localhost:3000/api/bids', {
        method: 'GET',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${firstCookie}` },
      })
    );
    expect(oldSessionRes.status).toBe(401);

    // Fresh session cookie can access workspace API
    const okBidsRes = await listBids(
      new NextRequest('http://localhost:3000/api/bids', {
        method: 'GET',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${freshCookie}` },
      })
    );
    expect(okBidsRes.status).toBe(200);

    const auditEvents = await ctx.db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = 'ten_demo_riyadh' AND actor_id = ?`,
      [userId]
    );
    expect(auditEvents.some((e) => e.event_type === 'auth.password_change_failed')).toBe(true);
    expect(auditEvents.some((e) => e.event_type === 'auth.password_changed')).toBe(true);
  });

  it('enforces TOTP MFA enrollment and verification with one-time recovery codes for non-demo admins/approvers', async () => {
    const tenantId = randomId('ten');
    const adminId = randomId('usr');
    const now = new Date().toISOString();
    const initialPassword = 'ProdAdminInitialPassword!2026';

    await ctx.db.execute(
      `INSERT INTO tenants (id, name, slug, jurisdiction, default_currency, is_demo, created_at)
       VALUES (?, ?, ?, 'KSA', 'SAR', ?, ?)`,
      [tenantId, 'Production Pilot Tenant', `pilot-${Date.now()}`, false, now]
    );
    await ctx.db.execute(
      `INSERT INTO users (id, email, name, password_hash, mfa_enabled, must_change_password, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [adminId, 'pilot.admin@company.example', 'Pilot Admin', hashPassword(initialPassword), false, false, true, now]
    );
    await ctx.db.execute(
      `INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES (?, ?, ?, 'admin', ?)`,
      [randomId('mem'), tenantId, adminId, now]
    );

    // Login without MFA enrolled -> session cannot access workspace API until MFA is enrolled
    const loginRes = await login(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'pilot.admin@company.example', password: initialPassword }),
      })
    );
    expect(loginRes.status).toBe(200);
    const cookie = extractCookieValue(loginRes.headers.get('set-cookie'), SESSION_COOKIE_NAME)!;

    const blockedRes = await listBids(
      new NextRequest('http://localhost:3000/api/bids', {
        method: 'GET',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
      })
    );
    expect(blockedRes.status).toBe(403);
    expect((await blockedRes.json()).code).toBe('MFA_ENROLLMENT_REQUIRED');

    // Enroll TOTP MFA
    const enrollRes = await mfaEnroll(
      new NextRequest('http://localhost:3000/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
        body: JSON.stringify({ currentPassword: initialPassword }),
      })
    );
    expect(enrollRes.status).toBe(200);
    const { secret, otpauthUri } = await enrollRes.json();
    expect(secret).toBeTruthy();
    expect(otpauthUri).toContain('otpauth://totp/');

    // Confirm with valid TOTP code -> receives 8 one-time recovery codes
    const validCode = generateTotpCode(secret);
    const confirmRes = await mfaConfirm(
      new NextRequest('http://localhost:3000/api/auth/mfa/confirm', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({ code: validCode }),
      })
    );
    expect(confirmRes.status).toBe(200);
    const { recoveryCodes } = await confirmRes.json();
    expect(recoveryCodes).toHaveLength(8);

    // Now workspace API is accessible
    const allowedRes = await listBids(
      new NextRequest('http://localhost:3000/api/bids', {
        method: 'GET',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
      })
    );
    expect(allowedRes.status).toBe(200);

    // Next login requires MFA challenge and does NOT issue a session cookie yet
    const challengeLoginRes = await login(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email: 'pilot.admin@company.example', password: initialPassword }),
      })
    );
    expect(challengeLoginRes.status).toBe(200);
    expect(challengeLoginRes.headers.get('set-cookie')).toBeNull();
    const { mfaRequired, challengeToken } = await challengeLoginRes.json();
    expect(mfaRequired).toBe(true);
    expect(challengeToken).toBeTruthy();

    // Invalid TOTP fails with 401
    const badVerifyRes = await mfaVerify(
      new NextRequest('http://localhost:3000/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ challengeToken, code: '000000' }),
      })
    );
    expect(badVerifyRes.status).toBe(401);

    // One-time recovery code succeeds once
    const recoveryVerifyRes = await mfaVerify(
      new NextRequest('http://localhost:3000/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ challengeToken, code: recoveryCodes[0] }),
      })
    );
    expect(recoveryVerifyRes.status).toBe(200);
    expect(extractCookieValue(recoveryVerifyRes.headers.get('set-cookie'), SESSION_COOKIE_NAME)).toBeTruthy();

    // Reusing the same one-time recovery code fails
    const reuseRes = await mfaVerify(
      new NextRequest('http://localhost:3000/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ challengeToken, code: recoveryCodes[0] }),
      })
    );
    expect(reuseRes.status).toBe(401);

    const events = await ctx.db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? ORDER BY created_at ASC`,
      [tenantId]
    );
    const types = events.map((e) => e.event_type);
    expect(types).toContain('auth.mfa_enrollment_started');
    expect(types).toContain('auth.mfa_enabled');
    expect(types).toContain('auth.mfa_challenge_issued');
    expect(types).toContain('auth.mfa_failed');
    expect(types).toContain('auth.mfa_recovery_used');
  });
});
