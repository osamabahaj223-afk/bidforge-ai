import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import type { Role, SessionContext } from '@/lib/types';
import { getConfig } from '../config';
import { ensureDbReady } from '../db';
import { runWithTenantContext } from '../db/tenant-context';
import { signSessionToken, verifySessionToken } from '../security/crypto';
import { verifyCsrfOrigin } from '../security/csrf';
import { checkRateLimit } from '../security/rate-limit';

export const SESSION_COOKIE_NAME = 'bidforge_session';

export type Permission =
  | 'bid:read'
  | 'bid:write'
  | 'file:upload'
  | 'draft:run'
  | 'draft:edit'
  | 'estimate:write'
  | 'knowledge:read'
  | 'knowledge:write'
  | 'knowledge:approve'
  | 'approve:bid_owner'
  | 'approve:technical'
  | 'approve:commercial'
  | 'approve:executive'
  | 'export:draft'
  | 'export:final'
  | 'audit:read'
  | 'admin:manage';

const ROLE_PERMISSIONS: Record<Role, Set<Permission>> = {
  admin: new Set<Permission>([
    'bid:read',
    'bid:write',
    'file:upload',
    'draft:run',
    'draft:edit',
    'estimate:write',
    'knowledge:read',
    'knowledge:write',
    'knowledge:approve',
    'approve:bid_owner',
    'approve:technical',
    'approve:commercial',
    'approve:executive',
    'export:draft',
    'export:final',
    'audit:read',
    'admin:manage',
  ]),
  bid_owner: new Set<Permission>([
    'bid:read',
    'bid:write',
    'file:upload',
    'draft:run',
    'draft:edit',
    'estimate:write',
    'knowledge:read',
    'knowledge:write',
    'approve:bid_owner',
    'export:draft',
    'export:final',
  ]),
  contributor: new Set<Permission>([
    'bid:read',
    'file:upload',
    'draft:run',
    'draft:edit',
    'knowledge:read',
    'knowledge:write',
    'export:draft',
  ]),
  technical_reviewer: new Set<Permission>([
    'bid:read',
    'draft:edit',
    'knowledge:read',
    'knowledge:approve',
    'approve:technical',
    'export:draft',
  ]),
  commercial_reviewer: new Set<Permission>([
    'bid:read',
    'estimate:write',
    'knowledge:read',
    'approve:commercial',
    'export:draft',
    'export:final',
  ]),
  executive_approver: new Set<Permission>([
    'bid:read',
    'knowledge:read',
    'knowledge:approve',
    'approve:executive',
    'export:draft',
    'export:final',
    'audit:read',
  ]),
  auditor: new Set<Permission>(['bid:read', 'knowledge:read', 'audit:read']),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export async function resolveSessionFromToken(token: string | undefined | null): Promise<SessionContext | null> {
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const db = await ensureDbReady();
  const row = await runWithTenantContext(payload.tenantId, () =>
    db.queryOne<{
      user_id: string;
      email: string;
      name: string;
      is_active: number | boolean;
      tenant_id: string;
      tenant_name: string;
      is_demo: number | boolean;
      role: Role;
    }>(
      `SELECT u.id AS user_id, u.email, u.name, u.is_active, t.id AS tenant_id, t.name AS tenant_name, t.is_demo, m.role
       FROM users u
       JOIN memberships m ON m.user_id = u.id
       JOIN tenants t ON t.id = m.tenant_id
       WHERE u.id = ? AND t.id = ?`,
      [payload.userId, payload.tenantId]
    )
  );

  if (!row || !row.is_active) return null;

  const cfg = getConfig();
  if (Boolean(row.is_demo) && !cfg.enableDemoMode) {
    return null;
  }

  return {
    userId: row.user_id,
    email: row.email,
    name: row.name,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    role: row.role,
    isDemoTenant: Boolean(row.is_demo),
  };
}

export async function getServerSession(): Promise<SessionContext | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return resolveSessionFromToken(token);
}

export async function requireApiAuth(
  request: NextRequest,
  requiredPermission?: Permission,
  rateLimitBucket?: { name: string; limit: number; windowMs: number }
): Promise<{ ok: true; session: SessionContext } | { ok: false; response: NextResponse }> {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: csrf.reason }, { status: 403 }),
    };
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await resolveSessionFromToken(token);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    };
  }

  if (rateLimitBucket) {
    const rl = checkRateLimit(
      `${rateLimitBucket.name}:${session.tenantId}:${session.userId}`,
      rateLimitBucket.limit,
      rateLimitBucket.windowMs
    );
    if (!rl.allowed) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Rate limit exceeded. Please retry shortly.' },
          { status: 429 }
        ),
      };
    }
  }

  if (requiredPermission && !hasPermission(session.role, requiredPermission)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Forbidden: role "${session.role}" lacks permission "${requiredPermission}"` },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session };
}

export async function withTenantAuth(
  request: NextRequest,
  handler: (session: SessionContext) => Promise<NextResponse>,
  requiredPermission?: Permission,
  rateLimitBucket?: { name: string; limit: number; windowMs: number }
): Promise<NextResponse> {
  const auth = await requireApiAuth(request, requiredPermission, rateLimitBucket);
  if (!auth.ok) return auth.response;
  return runWithTenantContext(auth.session.tenantId, () => handler(auth.session));
}

export function attachSessionCookie(response: NextResponse, userId: string, tenantId: string): void {
  const cfg = getConfig();
  const token = signSessionToken({ userId, tenantId });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.appBaseUrl.startsWith('https://'),
    path: '/',
    maxAge: 8 * 3600,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
