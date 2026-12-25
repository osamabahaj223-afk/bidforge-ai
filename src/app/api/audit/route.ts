import { NextRequest, NextResponse } from 'next/server';
import { auditEventsForRole } from '@/server/auth/price-visibility';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { verifyAuditChain } from '@/server/services/audit';

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'audit:read');
  if (!auth.ok) return auth.response;

  const db = await tenantDb(auth.session.tenantId);
  const eventType = request.nextUrl.searchParams.get('eventType');

  const events = eventType
    ? await db.query(
        `SELECT a.*, u.email AS actor_email
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.tenant_id = ? AND a.event_type = ?
         ORDER BY a.created_at DESC LIMIT 200`,
        [auth.session.tenantId, eventType]
      )
    : await db.query(
        `SELECT a.*, u.email AS actor_email
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.tenant_id = ?
         ORDER BY a.created_at DESC LIMIT 200`,
        [auth.session.tenantId]
      );

  const integrity = await verifyAuditChain(db, auth.session.tenantId);

  return NextResponse.json({ events: auditEventsForRole(auth.session.role, events), integrity });
}
