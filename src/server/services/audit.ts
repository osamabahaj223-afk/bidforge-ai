import type { DatabaseAdapter } from '../db/adapter';
import { canonicalJsonStringify, computeAuditEventHash, randomId } from '../security/crypto';

export interface AuditWriteInput {
  tenantId: string;
  actorId: string | null;
  eventType: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}

const GENESIS_HASH = '0'.repeat(64);

export async function recordAuditEvent(db: DatabaseAdapter, input: AuditWriteInput): Promise<string> {
  const id = randomId('aud');
  const createdAt = new Date().toISOString();
  const metadataJson = canonicalJsonStringify(input.metadata ?? {});

  const latest = await db.queryOne<{ event_hash: string }>(
    `SELECT event_hash FROM audit_events WHERE tenant_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [input.tenantId]
  );
  const prevHash = latest?.event_hash ?? GENESIS_HASH;

  const eventHash = computeAuditEventHash({
    id,
    tenantId: input.tenantId,
    actorId: input.actorId,
    eventType: input.eventType,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    metadataJson,
    prevHash,
    createdAt,
  });

  await db.execute(
    `INSERT INTO audit_events (id, tenant_id, actor_id, event_type, resource_type, resource_id, metadata_json, prev_hash, event_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.tenantId,
      input.actorId,
      input.eventType,
      input.resourceType,
      input.resourceId,
      metadataJson,
      prevHash,
      eventHash,
      createdAt,
    ]
  );

  return id;
}

export interface AuditChainVerification {
  valid: boolean;
  totalEvents: number;
  brokenAtEventId?: string;
  reason?: string;
}

export async function verifyAuditChain(
  db: DatabaseAdapter,
  tenantId: string
): Promise<AuditChainVerification> {
  const rows = await db.query<{
    id: string;
    tenant_id: string;
    actor_id: string | null;
    event_type: string;
    resource_type: string;
    resource_id: string;
    metadata_json: string | Record<string, unknown>;
    prev_hash: string;
    event_hash: string;
    created_at: string | Date;
  }>(
    `SELECT id, tenant_id, actor_id, event_type, resource_type, resource_id, metadata_json, prev_hash, event_hash, created_at
     FROM audit_events WHERE tenant_id = ? ORDER BY created_at ASC, id ASC`,
    [tenantId]
  );

  let expectedPrev = GENESIS_HASH;
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return {
        valid: false,
        totalEvents: rows.length,
        brokenAtEventId: row.id,
        reason: 'prev_hash mismatch in audit chain',
      };
    }
    const parsedMeta =
      typeof row.metadata_json === 'string'
        ? (JSON.parse(row.metadata_json || '{}') as unknown)
        : row.metadata_json ?? {};
    const metaStr = canonicalJsonStringify(parsedMeta);
    const createdStr =
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(row.created_at).toISOString();
    const recomputed = computeAuditEventHash({
      id: row.id,
      tenantId: row.tenant_id,
      actorId: row.actor_id,
      eventType: row.event_type,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      metadataJson: metaStr,
      prevHash: row.prev_hash,
      createdAt: createdStr,
    });
    if (recomputed !== row.event_hash) {
      return {
        valid: false,
        totalEvents: rows.length,
        brokenAtEventId: row.id,
        reason: 'event_hash mismatch (tampering detected)',
      };
    }
    expectedPrev = row.event_hash;
  }

  return { valid: true, totalEvents: rows.length };
}
