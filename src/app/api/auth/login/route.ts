import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { attachSessionCookie } from '@/server/auth/session';
import { verifyPassword } from '@/server/security/crypto';
import { verifyCsrfOrigin } from '@/server/security/csrf';
import { checkRateLimit } from '@/server/security/rate-limit';
import { recordAuditEvent } from '@/server/services/audit';

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const ip = request.headers.get('x-forwarded-for') ?? 'local';
  const rl = checkRateLimit(`login:${ip}`, 25, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many login attempts' }, { status: 429 });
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

  const db = await ensureDbReady();
  const user = await db.queryOne<{
    id: string;
    email: string;
    name: string;
    password_hash: string;
    is_active: number | boolean;
  }>(`SELECT id, email, name, password_hash, is_active FROM users WHERE email = ?`, [
    parsed.data.email.toLowerCase(),
  ]);

  if (!user || !user.is_active || !verifyPassword(parsed.data.password, user.password_hash)) {
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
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
     WHERE m.user_id = ? LIMIT 1`,
    [user.id]
  );

  if (!membership) {
    return NextResponse.json({ error: 'User has no active tenant membership' }, { status: 403 });
  }

  const cfg = getConfig();
  if (Boolean(membership.is_demo) && !cfg.enableDemoMode) {
    return NextResponse.json({ error: 'Demo tenant login is disabled' }, { status: 403 });
  }

  await recordAuditEvent(db, {
    tenantId: membership.tenant_id,
    actorId: user.id,
    eventType: 'auth.login',
    resourceType: 'user',
    resourceId: user.id,
    metadata: { role: membership.role },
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
    },
  });
  attachSessionCookie(response, user.id, membership.tenant_id);
  return response;
}
