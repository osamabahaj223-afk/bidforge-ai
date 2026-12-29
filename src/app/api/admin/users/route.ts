import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getConfig } from '@/server/config';
import { z } from 'zod';
import { ROLES } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { hashPassword, randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { enforceLimit } from '@/server/services/subscription-gate';

const CreateUserSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(2).max(120),
  role: z.enum(ROLES),
});

const UpdateUserSchema = z
  .object({
    userId: z.string().min(1),
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
    resetPassword: z.literal(true).optional(),
    unlock: z.literal(true).optional(),
  })
  .refine((v) => v.role !== undefined || v.isActive !== undefined || v.resetPassword || v.unlock, {
    message: 'Nothing to update',
  });

/** 20 characters from an unambiguous alphabet (~117 bits). Shown to the admin exactly once. */
function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(20), (b) => alphabet[b % alphabet.length]).join('');
}

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  const users = await auth.db.query(
    `SELECT u.id, u.email, u.name, u.is_active, u.locked_until, m.role, m.created_at AS member_since
     FROM users u JOIN memberships m ON m.user_id = u.id
     WHERE m.tenant_id = ?
     ORDER BY u.name ASC`,
    [auth.session.tenantId]
  );
  return NextResponse.json({ users });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'admin_users', limit: 30, windowMs: 60_000 });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = CreateUserSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  // `users` and `memberships` are identity tables shared across tenants (no tenant RLS), so
  // every statement below is explicitly scoped by this admin's tenant.
  const seatRefusal = await enforceLimit(auth.db, auth.session.tenantId, 'users');
  if (seatRefusal) return seatRefusal;

  const root = await ensureDbReady();
  const existing = await root.queryOne<{ id: string }>(`SELECT id FROM users WHERE email = ?`, [parsed.data.email]);
  // An address on PLATFORM_OWNER_EMAILS makes its admin the platform owner, who sees every company. Only
  // whoever runs the server creates that account (CREATE-WORKSPACE, scripts/create-tenant.ts), never a
  // workspace admin: emails are not verified, so otherwise any company's admin could claim the address.
  const reservedForOwner = getConfig().platformOwnerEmails.includes(parsed.data.email);
  if (existing || reservedForOwner) {
    // Deliberately does not say which workspace the address belongs to.
    return NextResponse.json({ error: 'This email address cannot be added' }, { status: 409 });
  }

  const userId = randomId('usr');
  const temporaryPassword = generateTemporaryPassword();
  const now = new Date().toISOString();

  await root.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO users (id, email, name, password_hash, mfa_enabled, must_change_password, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, parsed.data.email, parsed.data.name, hashPassword(temporaryPassword), false, true, true, now]
    );
    await tx.execute(
      `INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`,
      [randomId('mem'), auth.session.tenantId, userId, parsed.data.role, now]
    );
  });

  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'admin.user_created',
    resourceType: 'user',
    resourceId: userId,
    metadata: { role: parsed.data.role },
  });

  return NextResponse.json(
    {
      userId,
      temporaryPassword,
      note: 'Share this password with the user through a secure channel. It is not shown again.',
    },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'admin_users', limit: 30, windowMs: 60_000 });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = UpdateUserSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;

  const root = await ensureDbReady();
  const target = await root.queryOne<{ id: string; role: string; is_active: number | boolean }>(
    `SELECT u.id, m.role, u.is_active
     FROM users u JOIN memberships m ON m.user_id = u.id
     WHERE u.id = ? AND m.tenant_id = ?`,
    [d.userId, auth.session.tenantId]
  );
  if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 });

  // Status, password and lockout live on the global user account. A workspace admin may change
  // them only for accounts that belong to this workspace alone; otherwise the change would reach
  // into other workspaces the admin does not manage.
  const touchesAccount = d.isActive !== undefined || Boolean(d.resetPassword) || Boolean(d.unlock);
  if (touchesAccount) {
    const elsewhere = await root.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM memberships WHERE user_id = ? AND tenant_id <> ?`,
      [d.userId, auth.session.tenantId]
    );
    if (Number(elsewhere?.count ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            'This account also belongs to another workspace, so its sign-in status, password and lockout can only be changed by a platform operator. You can still change its role here.',
        },
        { status: 409 }
      );
    }
  }

  const removesAdmin =
    target.role === 'admin' && Boolean(target.is_active) && ((d.role && d.role !== 'admin') || d.isActive === false);
  if (removesAdmin) {
    if (target.id === auth.session.userId) {
      return NextResponse.json(
        { error: 'You cannot remove your own admin access. Ask another admin to do it.' },
        { status: 409 }
      );
    }
    const admins = await root.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.tenant_id = ? AND m.role = 'admin' AND u.is_active = TRUE`,
      [auth.session.tenantId]
    );
    if (Number(admins?.count ?? 0) <= 1) {
      return NextResponse.json({ error: 'A workspace must keep at least one active admin' }, { status: 409 });
    }
  }

  if (d.isActive === true && !Boolean(target.is_active)) {
    const seatRefusal = await enforceLimit(auth.db, auth.session.tenantId, 'users');
    if (seatRefusal) return seatRefusal;
  }

  let temporaryPassword: string | null = null;
  await root.transaction(async (tx) => {
    if (d.role) {
      await tx.execute(`UPDATE memberships SET role = ? WHERE user_id = ? AND tenant_id = ?`, [
        d.role,
        d.userId,
        auth.session.tenantId,
      ]);
    }
    if (d.isActive !== undefined) {
      await tx.execute(`UPDATE users SET is_active = ? WHERE id = ?`, [d.isActive, d.userId]);
    }
    if (d.resetPassword) {
      temporaryPassword = generateTemporaryPassword();
      await tx.execute(`UPDATE users SET password_hash = ?, must_change_password = TRUE WHERE id = ?`, [
        hashPassword(temporaryPassword),
        d.userId,
      ]);
    }
    if (d.unlock || d.resetPassword) {
      await tx.execute(`UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?`, [d.userId]);
    }
    // Any change to role, status or password ends every session the user currently has.
    if (d.role || d.isActive !== undefined || d.resetPassword) {
      await tx.execute(`UPDATE users SET session_version = session_version + 1 WHERE id = ?`, [d.userId]);
    }
  });

  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'admin.user_updated',
    resourceType: 'user',
    resourceId: d.userId,
    metadata: {
      role: d.role ?? null,
      isActive: d.isActive ?? null,
      passwordReset: Boolean(d.resetPassword),
      unlocked: Boolean(d.unlock),
    },
  });

  return NextResponse.json({
    ok: true,
    ...(temporaryPassword
      ? { temporaryPassword, note: 'Share this password through a secure channel. It is not shown again.' }
      : {}),
  });
}
