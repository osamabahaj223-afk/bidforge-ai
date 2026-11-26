import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { runWithLoginLookupContext, runWithTenantContext } from '@/server/db/tenant-context';
import { attachSessionCookie } from '@/server/auth/session';
import { verifyPassword } from '@/server/security/crypto';
import { verifyCsrfOrigin } from '@/server/security/csrf';
import {
  checkAccountLockout,
  checkRateLimit,
  clearLoginFailures,
  recordLoginFailure,
} from '@/server/security/rate-limit';
import { recordAuditEvent } from '@/server/services/audit';

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(256),
});

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'local';
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit(`login:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts from this network. Retry later.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.resetAfterMs / 1000)) } }
    );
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

  const email = parsed.data.email.trim().toLowerCase();
  const acctRl = checkRateLimit(`login_acct:${email}`, 10, 60_000);
  if (!acctRl.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts for this account. Retry shortly.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(acctRl.resetAfterMs / 1000)) } }
    );
  }

  const lockout = checkAccountLockout(email);
  if (lockout.locked) {
    return NextResponse.json(
      { error: 'Account temporarily locked due to repeated failed login attempts.' },
      { status: 429, headers: { 'Retry-After': String(lockout.retryAfterSeconds) } }
    );
  }

  const db = await ensureDbReady();
  const user = await db.queryOne<{
    id: string;
    email: string;
    name: string;
    password_hash: string;
    is_active: number | boolean;
  }>(`SELECT id, email, name, password_hash, is_active FROM users WHERE email = ?`, [email]);

  if (!user || !user.is_active || !verifyPassword(parsed.data.password, user.password_hash)) {
    const failure = recordLoginFailure(email);
    if (user) {
      const mem = await runWithLoginLookupContext(user.id, () =>
        db.queryOne<{ tenant_id: string }>(
          `SELECT tenant_id FROM memberships WHERE user_id = ? LIMIT 1`,
          [user.id]
        )
      );
      if (mem) {
        await runWithTenantContext(mem.tenant_id, () =>
          recordAuditEvent(db, {
            tenantId: mem.tenant_id,
            actorId: user.id,
            eventType: failure.lockedNow ? 'auth.account_locked' : 'auth.login_failed',
            resourceType: 'user',
            resourceId: user.id,
            metadata: { ip, failuresInWindow: failure.failuresInWindow },
          })
        );
      }
    }
    if (failure.lockedNow) {
      return NextResponse.json(
        { error: 'Account temporarily locked due to repeated failed login attempts.' },
        { status: 429, headers: { 'Retry-After': String(failure.retryAfterSeconds) } }
      );
    }
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  }

  const membership = await runWithLoginLookupContext(user.id, () =>
    db.queryOne<{
      tenant_id: string;
      role: string;
      tenant_name: string;
      is_demo: number | boolean;
    }>(
      `SELECT m.tenant_id, m.role, t.name AS tenant_name, t.is_demo
       FROM memberships m
       JOIN tenants t ON t.id = m.tenant_id
       WHERE m.user_id = ? LIMIT 1`,
      [user.id]
    )
  );

  if (!membership) {
    return NextResponse.json({ error: 'User has no active tenant membership' }, { status: 403 });
  }

  const cfg = getConfig();
  if (Boolean(membership.is_demo) && !cfg.enableDemoMode) {
    return NextResponse.json({ error: 'Demo tenant login is disabled' }, { status: 403 });
  }

  clearLoginFailures(email);

  await runWithTenantContext(membership.tenant_id, () =>
    recordAuditEvent(db, {
      tenantId: membership.tenant_id,
      actorId: user.id,
      eventType: 'auth.login',
      resourceType: 'user',
      resourceId: user.id,
      metadata: { role: membership.role, ip },
    })
  );

  const response = NextResponse.json({
    user: {
      userId: user.id,
      email: user.email,
      name: user.name,
      tenantId: membership.tenant_id,
      tenantName: membership.tenant_name,
      role: membership.role,
      isDemoTenant: Boolean(membership.is_demo),
    },
  });
  attachSessionCookie(response, user.id, membership.tenant_id);
  return response;
}
