import type { DatabaseAdapter } from '../db/adapter';
import { computeAuditEventHash, randomId } from '../security/crypto';

export interface AuditWriteInput {
  tenantId: string;
  actorId: string | null;
  eventType: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}

const GENESIS_HASH = '0'.repeat(64);

/**
 * Deterministic JSON: object keys sorted recursively. PostgreSQL JSONB does not preserve key
 * order, so the hash must not depend on it; this form is identical before and after a round trip.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

function advisoryKey(tenantId: string): number {
  // Stable 31-bit key for pg_advisory_xact_lock.
  let h = 0;
  for (let i = 0; i < tenantId.length; i++) h = (h * 31 + tenantId.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export async function recordAuditEvent(db: DatabaseAdapter, input: AuditWriteInput): Promise<string> {
  const id = randomId('aud');
  const metadataJson = canonicalJson(input.metadata ?? {});

  // Appending to the chain is read-latest-then-insert, so it must be serialised per tenant;
  // otherwise two concurrent requests would both link to the same predecessor and fork the chain.
  await db.transaction(async (tx) => {
    if (tx.dialect === 'postgres') {
      await tx.query(`SELECT pg_advisory_xact_lock(?, ?)`, [727002, advisoryKey(input.tenantId)]);
    }

    const latest = await tx.queryOne<{ event_hash: string; created_at: string }>(
      `SELECT event_hash, created_at FROM audit_events WHERE tenant_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
      [input.tenantId]
    );
    const prevHash = latest?.event_hash ?? GENESIS_HASH;

    // Timestamps are strictly increasing within a tenant, so ordering by created_at is total and
    // verification replays events in exactly the order they were chained.
    let createdMs = Date.now();
    if (latest) {
      const lastMs = new Date(latest.created_at).getTime();
      if (Number.isFinite(lastMs) && createdMs <= lastMs) createdMs = lastMs + 1;
    }
    const createdAt = new Date(createdMs).toISOString();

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

    await tx.execute(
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
  }, input.tenantId);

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
    created_at: string;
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
    let metaStr: string;
    try {
      metaStr = canonicalJson(
        typeof row.metadata_json === 'string' ? JSON.parse(row.metadata_json) : row.metadata_json
      );
    } catch {
      return {
        valid: false,
        totalEvents: rows.length,
        brokenAtEventId: row.id,
        reason: 'metadata is not valid JSON (tampering detected)',
      };
    }
    const createdStr = new Date(row.created_at).toISOString();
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
