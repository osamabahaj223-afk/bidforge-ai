import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextRequest, NextResponse } from 'next/server';
import type { Role, SessionContext } from '@/lib/types';
import { getConfig } from '../config';
import { ensureDbReady } from '../db';
import type { DatabaseAdapter } from '../db/adapter';
import { signSessionToken, verifySessionToken } from '../security/crypto';
import { verifyCsrfOrigin } from '../security/csrf';
import { checkRateLimit } from '../security/rate-limit';

export const SESSION_COOKIE_NAME = 'bidforge_session';

export const MFA_REQUIRED_ROLES = new Set<Role>([
  'admin',
  'bid_owner',
  'technical_reviewer',
  'commercial_reviewer',
  'executive_approver',
]);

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
  const row = await db.queryOne<{
    user_id: string;
    email: string;
    name: string;
    is_active: number | boolean;
    session_version: number;
    mfa_enabled: number | boolean;
    must_change_password: number | boolean;
    preferred_language: string | null;
    tenant_id: string;
    tenant_name: string;
    is_demo: number | boolean;
    role: Role;
  }>(
    `SELECT u.id AS user_id, u.email, u.name, u.is_active, u.session_version, u.mfa_enabled, u.must_change_password, u.preferred_language, t.id AS tenant_id, t.name AS tenant_name, t.is_demo, m.role
     FROM users u
     JOIN memberships m ON m.user_id = u.id
     JOIN tenants t ON t.id = m.tenant_id
     WHERE u.id = ? AND t.id = ?`,
    [payload.userId, payload.tenantId]
  );

  if (!row || !row.is_active) return null;
  // Logout and admin deactivation bump session_version, which revokes previously issued tokens.
  if (Number(row.session_version) !== payload.sv) return null;
  // Demo tenants are only reachable while demo mode is explicitly enabled.
  if (Boolean(row.is_demo) && !getConfig().enableDemoMode) return null;

  return {
    userId: row.user_id,
    email: row.email,
    name: row.name,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    role: row.role,
    isDemoTenant: Boolean(row.is_demo),
    preferredLanguage: row.preferred_language === 'ar' ? 'ar' : 'en',
    mfaEnabled: Boolean(row.mfa_enabled),
    mfaRequired: MFA_REQUIRED_ROLES.has(row.role),
    mustChangePassword: Boolean(row.must_change_password),
    isPlatformOwner: row.role === 'admin' && getConfig().platformOwnerEmails.includes(row.email.trim().toLowerCase()),
  };
}

export async function getServerSession(): Promise<SessionContext | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return resolveSessionFromToken(token);
}

/** What the account holder must still do before any workspace data is shown to them, if anything. */
export function pendingAccountSetup(session: SessionContext): 'password' | 'mfa' | null {
  if (session.mustChangePassword) return 'password';
  if (!session.isDemoTenant && session.mfaRequired && !session.mfaEnabled) return 'mfa';
  return null;
}

/**
 * The session for a page that shows workspace data. Pages load data on the server without going through
 * requireApiAuth, so they need the same rule: no session goes to sign-in, and a temporary password or a
 * missing authenticator goes to the account page first.
 */
export async function requirePageSession(): Promise<SessionContext> {
  const session = await getServerSession();
  if (!session) redirect('/login');
  if (pendingAccountSetup(session)) redirect('/account');
  return session;
}

export async function requireApiAuth(
  request: NextRequest,
  requiredPermission?: Permission,
  rateLimitBucket?: { name: string; limit: number; windowMs: number },
  options?: { allowUnchangedPassword?: boolean; allowUnenrolledMfa?: boolean }
): Promise<{ ok: true; session: SessionContext; db: DatabaseAdapter } | { ok: false; response: NextResponse }> {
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

  if (session.mustChangePassword && !options?.allowUnchangedPassword) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Password change required before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' },
        { status: 403 }
      ),
    };
  }

  if (!session.isDemoTenant && session.mfaRequired && !session.mfaEnabled && !options?.allowUnenrolledMfa) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Multi-factor authentication enrollment is required for this role.', code: 'MFA_ENROLLMENT_REQUIRED' },
        { status: 403 }
      ),
    };
  }

  if (rateLimitBucket) {
    const rl = await checkRateLimit(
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

  const db = (await ensureDbReady()).forTenant(session.tenantId);
  return { ok: true, session, db };
}

/**
 * Client address for rate limiting. X-Forwarded-For is attacker-controlled unless a trusted
 * proxy sets it, so it is honoured only for the configured number of trusted hops
 * (TRUSTED_PROXY_HOPS). With 0 hops the header is ignored and callers rely on per-account limits.
 */
export function clientAddress(request: NextRequest): string {
  const hops = getConfig().trustedProxyHops;
  if (hops <= 0) return 'direct';
  const chain = (request.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  // The right-most `hops` entries were appended by our own proxies; the one before them is the client.
  const candidate = chain[chain.length - hops];
  return candidate && candidate.length <= 64 ? candidate : 'direct';
}

export function attachSessionCookie(
  response: NextResponse,
  userId: string,
  tenantId: string,
  sessionVersion: number
): void {
  const cfg = getConfig();
  const token = signSessionToken({ userId, tenantId, sv: sessionVersion });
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
    secure: getConfig().appBaseUrl.startsWith('https://'),
    path: '/',
    maxAge: 0,
  });
}
