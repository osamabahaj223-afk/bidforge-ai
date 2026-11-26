import { NextRequest, NextResponse } from 'next/server';
import { CreateKnowledgeAssetSchema } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'knowledge:read');
  if (!auth.ok) return auth.response;

  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();
    const statusFilter = request.nextUrl.searchParams.get('status');

    const sql = statusFilter
      ? `SELECT ka.*, av.version_number, av.content, av.source_provenance, av.approved_by, av.approved_at
         FROM knowledge_assets ka
         JOIN asset_versions av ON av.id = ka.current_version_id AND av.tenant_id = ka.tenant_id
         WHERE ka.tenant_id = ? AND ka.lifecycle_status = ?
         ORDER BY ka.updated_at DESC`
      : `SELECT ka.*, av.version_number, av.content, av.source_provenance, av.approved_by, av.approved_at
         FROM knowledge_assets ka
         JOIN asset_versions av ON av.id = ka.current_version_id AND av.tenant_id = ka.tenant_id
         WHERE ka.tenant_id = ?
         ORDER BY ka.updated_at DESC`;

    const params = statusFilter ? [auth.session.tenantId, statusFilter] : [auth.session.tenantId];
    const assets = await db.query(sql, params);

    return NextResponse.json({ assets });
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'knowledge:write');
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = CreateKnowledgeAssetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const db = await ensureDbReady();
  const assetId = randomId('ka');
  const versionId = randomId('kav');
  const now = new Date().toISOString();
  const d = parsed.data;

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO knowledge_assets (id, tenant_id, title, category, tags_json, lifecycle_status, owner_id, confidentiality, allowed_use, expiry_date, conflict_group, current_version_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        assetId,
        auth.session.tenantId,
        d.title,
        d.category,
        JSON.stringify(d.tags),
        'draft',
        auth.session.userId,
        d.confidentiality,
        d.allowedUse,
        d.expiryDate ?? null,
        d.conflictGroup ?? null,
        versionId,
        now,
        now,
      ]
    );

    await tx.execute(
      `INSERT INTO asset_versions (id, tenant_id, asset_id, version_number, content, source_provenance, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [versionId, auth.session.tenantId, assetId, 1, d.content, d.sourceProvenance, now]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'knowledge.created',
      resourceType: 'knowledge_asset',
      resourceId: assetId,
      metadata: { title: d.title, category: d.category, lifecycleStatus: 'draft' },
    });
  }, auth.session.tenantId);

  const created = await db.queryOne(
    `SELECT ka.*, av.version_number, av.content, av.source_provenance
     FROM knowledge_assets ka
     JOIN asset_versions av ON av.id = ka.current_version_id
     WHERE ka.id = ? AND ka.tenant_id = ?`,
    [assetId, auth.session.tenantId]
  );

  return NextResponse.json({ asset: created }, { status: 201 });
}
