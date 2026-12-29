import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { exportSubjectData, findSubjectAccount } from '@/server/services/privacy';
import { dsrDueAt } from '@/lib/privacy/deadlines';

/**
 * A signed-in person's own data rights (PDPL: to know, to get a copy, to correct, to ask for deletion).
 * GET: a copy of what BidForge holds about the account, as JSON.
 * PATCH: correct the name on the account.
 * POST: ask for the account to be deleted. This logs a request in the workspace's privacy register for an
 * admin to fulfil, because erasure is irreversible and a legal hold may apply.
 */

const RATE = { name: 'my_data', limit: 20, windowMs: 60_000 };

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, undefined, RATE);
  if (!auth.ok) return auth.response;
  const root = await ensureDbReady();
  const subject = await findSubjectAccount(root, auth.session.tenantId, auth.session.userId);
  if (!subject) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  const payload = await exportSubjectData(auth.db, auth.session.tenantId, subject);
  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'privacy.self_export',
    resourceType: 'user',
    resourceId: auth.session.userId,
    metadata: {},
  });
  return NextResponse.json(payload);
}

const CorrectSchema = z.object({ name: z.string().trim().min(2).max(120) });

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, undefined, RATE);
  if (!auth.ok) return auth.response;
  const parsed = CorrectSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Enter your name (2 to 120 characters).' }, { status: 400 });
  await auth.db.execute(`UPDATE users SET name = ? WHERE id = ?`, [parsed.data.name, auth.session.userId]);
  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'privacy.self_correction',
    resourceType: 'user',
    resourceId: auth.session.userId,
    metadata: { field: 'name' },
  });
  return NextResponse.json({ name: parsed.data.name });
}

const EraseSchema = z.object({ note: z.string().trim().max(1000).default('') });

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, undefined, { name: 'my_data_erase', limit: 5, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const parsed = EraseSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'The note is too long.' }, { status: 400 });

  const { tenantId, userId } = auth.session;
  const open = await auth.db.queryOne<{ id: string }>(
    `SELECT id FROM incidents_dsr WHERE tenant_id = ? AND record_type = 'dsr_delete' AND subject_ref = ? AND status IN ('open','in_progress','blocked_legal_hold')`,
    [tenantId, userId]
  );
  if (open) return NextResponse.json({ id: open.id, status: 'already_requested' });

  const retention = await auth.db.queryOne<{ legal_hold: number | boolean }>(`SELECT legal_hold FROM retention_policies WHERE tenant_id = ? LIMIT 1`, [
    tenantId,
  ]);
  const legalHold = Boolean(retention?.legal_hold);
  const id = randomId('dsr');
  const now = new Date().toISOString();
  const status = legalHold ? 'blocked_legal_hold' : 'open';
  await auth.db.execute(
    `INSERT INTO incidents_dsr (id, tenant_id, record_type, subject_ref, status, details_json, legal_hold, created_by, created_at, due_at, raised_by_subject)
     VALUES (?, ?, 'dsr_delete', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, tenantId, userId, status, JSON.stringify({ notes: parsed.data.note, raisedBy: 'the account holder' }), legalHold ? 1 : 0, userId, now, dsrDueAt(now), 1]
  );
  await recordAuditEvent(auth.db, {
    tenantId,
    actorId: userId,
    eventType: 'privacy.self_erasure_requested',
    resourceType: 'incidents_dsr',
    resourceId: id,
    metadata: { status },
  });
  return NextResponse.json({ id, status, dueAt: dsrDueAt(now) }, { status: 201 });
}
