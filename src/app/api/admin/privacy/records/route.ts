import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { recordAuditEvent } from '@/server/services/audit';
import { buildProcessingRecord } from '@/server/services/data-protection';

/** A first draft of the workspace's record of processing activities, as JSON, for counsel to complete. */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;
  const record = await buildProcessingRecord(auth.db, auth.session.tenantId);
  await recordAuditEvent(auth.db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'privacy.processing_record_exported',
    resourceType: 'tenant',
    resourceId: auth.session.tenantId,
    metadata: {},
  });
  return NextResponse.json(record);
}
