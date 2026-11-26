import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const CreateDsrSchema = z.object({
  recordType: z.enum(['incident', 'dsr_export', 'dsr_delete']),
  subjectRef: z.string().trim().min(2).max(200),
  notes: z.string().max(2000).default(''),
});

export async function GET(request: NextRequest) {
  return withTenantAuth(
    request,
    async (session) => {
      const db = await ensureDbReady();
      const records = await db.query(
        `SELECT * FROM incidents_dsr WHERE tenant_id = ? ORDER BY created_at DESC`,
        [session.tenantId]
      );
      return NextResponse.json({ records });
    },
    'admin:manage'
  );
}

export async function POST(request: NextRequest) {
  return withTenantAuth(
    request,
    async (session) => {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
      }

      const parsed = CreateDsrSchema.safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

      const db = await ensureDbReady();
      const retention = await db.queryOne<{ legal_hold: number | boolean }>(
        `SELECT legal_hold FROM retention_policies WHERE tenant_id = ? LIMIT 1`,
        [session.tenantId]
      );

      const id = randomId('dsr');
      const now = new Date().toISOString();
      const legalHoldActive = Boolean(retention?.legal_hold);
      const status =
        parsed.data.recordType === 'dsr_delete' && legalHoldActive ? 'blocked_legal_hold' : 'open';

      await db.execute(
        `INSERT INTO incidents_dsr (id, tenant_id, record_type, subject_ref, status, details_json, legal_hold, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          session.tenantId,
          parsed.data.recordType,
          parsed.data.subjectRef,
          status,
          JSON.stringify({ notes: parsed.data.notes }),
          legalHoldActive ? 1 : 0,
          session.userId,
          now,
        ]
      );

      await recordAuditEvent(db, {
        tenantId: session.tenantId,
        actorId: session.userId,
        eventType: 'privacy.dsr_or_incident_logged',
        resourceType: 'incidents_dsr',
        resourceId: id,
        metadata: { recordType: parsed.data.recordType, status, legalHoldActive },
      });

      return NextResponse.json({ id, status, legalHoldActive }, { status: 201 });
    },
    'admin:manage'
  );
}
