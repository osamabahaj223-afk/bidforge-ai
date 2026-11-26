import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const UpdateRateCardSchema = z.object({
  rateCardId: z.string().min(1),
  roles: z
    .array(
      z.object({
        roleCode: z.string().min(1).max(60),
        roleName: z.string().min(1).max(120),
        unit: z.enum(['day', 'hour', 'unit', 'milestone']).default('day'),
        unitSellRate: z.string().regex(/^\d+(\.\d{1,4})?$/),
        unitCostRate: z.string().regex(/^\d+(\.\d{1,4})?$/),
      })
    )
    .min(1),
  approveImmediately: z.boolean().default(false),
});

export async function GET(request: NextRequest) {
  return withTenantAuth(
    request,
    async (session) => {
      const db = await ensureDbReady();
      const cards = await db.query(
        `SELECT rc.*, rv.id AS version_id, rv.version_number, rv.roles_json, rv.status, rv.created_at AS version_created_at
         FROM rate_cards rc
         JOIN rate_versions rv ON rv.rate_card_id = rc.id AND rv.tenant_id = rc.tenant_id
         WHERE rc.tenant_id = ?
         ORDER BY rv.version_number DESC`,
        [session.tenantId]
      );

      return NextResponse.json({ rateCards: cards });
    },
    'bid:read'
  );
}

export async function PATCH(request: NextRequest) {
  return withTenantAuth(
    request,
    async (session) => {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
      }

      const parsed = UpdateRateCardSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
      }

      const db = await ensureDbReady();
      const card = await db.queryOne(`SELECT id FROM rate_cards WHERE id = ? AND tenant_id = ?`, [
        parsed.data.rateCardId,
        session.tenantId,
      ]);
      if (!card) return NextResponse.json({ error: 'Rate card not found' }, { status: 404 });

      const maxVer = await db.queryOne<{ max_ver: number | null }>(
        `SELECT MAX(version_number) AS max_ver FROM rate_versions WHERE rate_card_id = ? AND tenant_id = ?`,
        [parsed.data.rateCardId, session.tenantId]
      );
      const nextVer = (maxVer?.max_ver ?? 0) + 1;
      const versionId = randomId('rcv');
      const now = new Date().toISOString();

      await db.execute(
        `INSERT INTO rate_versions (id, tenant_id, rate_card_id, version_number, roles_json, status, approved_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          versionId,
          session.tenantId,
          parsed.data.rateCardId,
          nextVer,
          JSON.stringify(parsed.data.roles),
          parsed.data.approveImmediately ? 'approved' : 'pending_review',
          parsed.data.approveImmediately ? session.userId : null,
          now,
        ]
      );

      await recordAuditEvent(db, {
        tenantId: session.tenantId,
        actorId: session.userId,
        eventType: 'admin.rate_card_version_created',
        resourceType: 'rate_version',
        resourceId: versionId,
        metadata: { rateCardId: parsed.data.rateCardId, versionNumber: nextVer },
      });

      return NextResponse.json({ versionId, versionNumber: nextVer }, { status: 201 });
    },
    'admin:manage'
  );
}
