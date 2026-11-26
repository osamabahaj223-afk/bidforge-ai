import { NextRequest, NextResponse } from 'next/server';
import { withTenantAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { verifyAuditChain } from '@/server/services/audit';

export async function GET(request: NextRequest) {
  return withTenantAuth(
    request,
    async (session) => {
      const db = await ensureDbReady();
      const eventType = request.nextUrl.searchParams.get('eventType');

      const events = eventType
        ? await db.query(
            `SELECT a.*, u.email AS actor_email
             FROM audit_events a
             LEFT JOIN users u ON u.id = a.actor_id
             WHERE a.tenant_id = ? AND a.event_type = ?
             ORDER BY a.created_at DESC LIMIT 200`,
            [session.tenantId, eventType]
          )
        : await db.query(
            `SELECT a.*, u.email AS actor_email
             FROM audit_events a
             LEFT JOIN users u ON u.id = a.actor_id
             WHERE a.tenant_id = ?
             ORDER BY a.created_at DESC LIMIT 200`,
            [session.tenantId]
          );

      const integrity = await verifyAuditChain(db, session.tenantId);

      return NextResponse.json({ events, integrity });
    },
    'audit:read'
  );
}
