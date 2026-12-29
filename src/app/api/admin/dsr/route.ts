import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { eraseSubjectAccount, exportSubjectData, findSubjectAccount } from '@/server/services/privacy';
import { breachNoticeDueAt, dsrDueAt, recordDeadline } from '@/lib/privacy/deadlines';

const CreateDsrSchema = z.object({
  recordType: z.enum(['incident', 'dsr_export', 'dsr_delete']),
  subjectRef: z.string().trim().min(2).max(200),
  notes: z.string().max(2000).default(''),
  /** For an incident: when the company became aware of it. The 72-hour notice to SDAIA counts from here. */
  detectedAt: z.string().datetime({ offset: true }).optional(),
});

const UpdateDsrSchema = z.object({
  id: z.string().min(1),
  // fulfil: run the export / erasure for the account named in the request and close it.
  // in_progress / rejected / closed: record a manual status change with a note.
  action: z.enum(['fulfil', 'in_progress', 'rejected', 'closed']),
  resolutionNote: z.string().trim().min(3).max(2000),
  /** For an incident: SDAIA has been told / the people affected have been told (recorded once, with the time). */
  authorityNotified: z.boolean().optional(),
  subjectsNotified: z.boolean().optional(),
});

const OPEN_STATUSES = new Set(['open', 'in_progress']);

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  const records = await auth.db.query(
    `SELECT * FROM incidents_dsr WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 500`,
    [auth.session.tenantId]
  );
  return NextResponse.json({
    records: (records as Array<Record<string, unknown> & { record_type: string; status: string }>).map((r) => ({
      ...r,
      deadline: recordDeadline(r as Parameters<typeof recordDeadline>[0]),
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'dsr', limit: 30, windowMs: 60_000 });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = CreateDsrSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = auth.db;
  const retention = await db.queryOne<{ legal_hold: number | boolean }>(
    `SELECT legal_hold FROM retention_policies WHERE tenant_id = ? LIMIT 1`,
    [auth.session.tenantId]
  );

  const id = randomId('dsr');
  const now = new Date().toISOString();
  const legalHoldActive = Boolean(retention?.legal_hold);
  const status =
    parsed.data.recordType === 'dsr_delete' && legalHoldActive ? 'blocked_legal_hold' : 'open';

  const isIncident = parsed.data.recordType === 'incident';
  const detectedAt = isIncident ? (parsed.data.detectedAt ? new Date(parsed.data.detectedAt).toISOString() : now) : null;
  const dueAt = isIncident ? breachNoticeDueAt(detectedAt!) : dsrDueAt(now);

  await db.execute(
    `INSERT INTO incidents_dsr (id, tenant_id, record_type, subject_ref, status, details_json, legal_hold, created_by, created_at, due_at, detected_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      auth.session.tenantId,
      parsed.data.recordType,
      parsed.data.subjectRef,
      status,
      JSON.stringify({ notes: parsed.data.notes }),
      legalHoldActive ? 1 : 0,
      auth.session.userId,
      now,
      dueAt,
      detectedAt,
    ]
  );

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'privacy.dsr_or_incident_logged',
    resourceType: 'incidents_dsr',
    resourceId: id,
    metadata: { recordType: parsed.data.recordType, status, legalHoldActive },
  });

  return NextResponse.json({ id, status, legalHoldActive, dueAt }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'dsr', limit: 30, windowMs: 60_000 });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = UpdateDsrSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  const tenantId = auth.session.tenantId;
  const db = auth.db;

  const record = await db.queryOne<{
    id: string;
    record_type: string;
    subject_ref: string;
    status: string;
    details_json: string;
    authority_notified_at: string | null;
    subjects_notified_at: string | null;
  }>(`SELECT id, record_type, subject_ref, status, details_json, authority_notified_at, subjects_notified_at FROM incidents_dsr WHERE id = ? AND tenant_id = ?`, [
    d.id,
    tenantId,
  ]);
  if (!record) return NextResponse.json({ error: 'Record not found' }, { status: 404 });
  if (!OPEN_STATUSES.has(record.status) && !(record.status === 'blocked_legal_hold' && d.action !== 'fulfil')) {
    return NextResponse.json({ error: `Record is already ${record.status}` }, { status: 409 });
  }

  const now = new Date().toISOString();
  const details = { ...(JSON.parse(record.details_json || '{}') as Record<string, unknown>) };
  let exportPayload: unknown = null;
  let newStatus: string = d.action;

  if (d.action === 'fulfil') {
    if (record.record_type === 'incident') {
      return NextResponse.json({ error: 'Incidents are closed manually, not fulfilled' }, { status: 400 });
    }
    const retention = await db.queryOne<{ legal_hold: number | boolean }>(
      `SELECT legal_hold FROM retention_policies WHERE tenant_id = ? LIMIT 1`,
      [tenantId]
    );
    if (record.record_type === 'dsr_delete' && Boolean(retention?.legal_hold)) {
      return NextResponse.json({ error: 'Erasure is blocked while a legal hold is active' }, { status: 409 });
    }

    const root = await ensureDbReady();
    const subject = await findSubjectAccount(root, tenantId, record.subject_ref);
    if (!subject) {
      return NextResponse.json(
        {
          error:
            'No account in this workspace matches the subject reference. Personal data inside uploaded documents is handled by deleting those files or assets; record that manually and close the request.',
        },
        { status: 404 }
      );
    }

    if (record.record_type === 'dsr_export') {
      exportPayload = await exportSubjectData(db, tenantId, subject);
    } else {
      if (subject.id === auth.session.userId) {
        return NextResponse.json({ error: 'You cannot erase your own account' }, { status: 409 });
      }
      if ((await eraseSubjectAccount(root, tenantId, subject)) === 'shared') {
        return NextResponse.json(
          {
            error:
              'This account also belongs to another workspace, so it cannot be erased from here. A platform operator must remove it from the other workspaces first. The request stays open.',
          },
          { status: 409 }
        );
      }
      // Do not keep the identifier in the request record after erasure.
      await db.execute(`UPDATE incidents_dsr SET subject_ref = ? WHERE id = ? AND tenant_id = ?`, [
        `erased:${subject.id}`,
        d.id,
        tenantId,
      ]);
    }
    newStatus = 'completed';
  }

  if (record.record_type === 'incident') {
    if (d.authorityNotified && !record.authority_notified_at) {
      await db.execute(`UPDATE incidents_dsr SET authority_notified_at = ? WHERE id = ? AND tenant_id = ?`, [now, d.id, tenantId]);
    }
    if (d.subjectsNotified && !record.subjects_notified_at) {
      await db.execute(`UPDATE incidents_dsr SET subjects_notified_at = ? WHERE id = ? AND tenant_id = ?`, [now, d.id, tenantId]);
    }
  }

  details.resolutionNote = d.resolutionNote;
  details.resolvedBy = auth.session.userId;
  const closing = newStatus !== 'in_progress';

  await db.execute(
    `UPDATE incidents_dsr SET status = ?, details_json = ?, resolved_at = ? WHERE id = ? AND tenant_id = ?`,
    [newStatus, JSON.stringify(details), closing ? now : null, d.id, tenantId]
  );

  await recordAuditEvent(db, {
    tenantId,
    actorId: auth.session.userId,
    eventType: 'privacy.dsr_or_incident_updated',
    resourceType: 'incidents_dsr',
    resourceId: d.id,
    metadata: {
      recordType: record.record_type,
      action: d.action,
      status: newStatus,
      ...(d.authorityNotified ? { authorityNotified: true } : {}),
      ...(d.subjectsNotified ? { subjectsNotified: true } : {}),
    },
  });

  return NextResponse.json({ id: d.id, status: newStatus, ...(exportPayload ? { export: exportPayload } : {}) });
}
