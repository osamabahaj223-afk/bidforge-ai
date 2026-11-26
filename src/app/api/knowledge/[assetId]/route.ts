import { NextRequest, NextResponse } from 'next/server';
import { UpdateKnowledgeAssetSchema } from '@/lib/types';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ assetId: string }> }
) {
  const auth = await requireApiAuth(request, 'knowledge:read');
  if (!auth.ok) return auth.response;

  const { assetId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = UpdateKnowledgeAssetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  if (d.content !== undefined && !hasPermission(auth.session.role, 'knowledge:write')) {
    return NextResponse.json(
      { error: `Role "${auth.session.role}" cannot edit knowledge content` },
      { status: 403 }
    );
  }
  if (d.lifecycleStatus === 'approved' && !hasPermission(auth.session.role, 'knowledge:approve')) {
    return NextResponse.json(
      { error: `Role "${auth.session.role}" cannot approve knowledge assets` },
      { status: 403 }
    );
  }
  if (
    !hasPermission(auth.session.role, 'knowledge:write') &&
    !hasPermission(auth.session.role, 'knowledge:approve')
  ) {
    return NextResponse.json(
      { error: `Role "${auth.session.role}" cannot modify knowledge assets` },
      { status: 403 }
    );
  }

  const db = await ensureDbReady();
  const existing = await db.queryOne<{
    id: string;
    current_version_id: string;
    lifecycle_status: string;
  }>(`SELECT id, current_version_id, lifecycle_status FROM knowledge_assets WHERE id = ? AND tenant_id = ?`, [
    assetId,
    auth.session.tenantId,
  ]);
  if (!existing) {
    return NextResponse.json({ error: 'Knowledge asset not found' }, { status: 404 });
  }

  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    let currentVersionId = existing.current_version_id;

    if (d.content !== undefined) {
      const maxVer = await tx.queryOne<{ max_ver: number | null }>(
        `SELECT MAX(version_number) AS max_ver FROM asset_versions WHERE asset_id = ? AND tenant_id = ?`,
        [assetId, auth.session.tenantId]
      );
      const nextVer = (maxVer?.max_ver ?? 0) + 1;
      currentVersionId = randomId('kav');
      await tx.execute(
        `INSERT INTO asset_versions (id, tenant_id, asset_id, version_number, content, source_provenance, approved_by, approved_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          currentVersionId,
          auth.session.tenantId,
          assetId,
          nextVer,
          d.content,
          d.sourceProvenance ?? 'Updated via Knowledge Console',
          d.lifecycleStatus === 'approved' ? auth.session.userId : null,
          d.lifecycleStatus === 'approved' ? now : null,
          now,
        ]
      );
    } else if (d.lifecycleStatus === 'approved') {
      await tx.execute(
        `UPDATE asset_versions SET approved_by = ?, approved_at = ? WHERE id = ? AND tenant_id = ?`,
        [auth.session.userId, now, currentVersionId, auth.session.tenantId]
      );
    }

    const newStatus = d.lifecycleStatus ?? existing.lifecycle_status;
    await tx.execute(
      `UPDATE knowledge_assets
       SET lifecycle_status = ?, current_version_id = ?, expiry_date = COALESCE(?, expiry_date), updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [newStatus, currentVersionId, d.expiryDate ?? null, now, assetId, auth.session.tenantId]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'knowledge.updated',
      resourceType: 'knowledge_asset',
      resourceId: assetId,
      metadata: { lifecycleStatus: newStatus, currentVersionId },
    });
  }, auth.session.tenantId);

  const updated = await db.queryOne(
    `SELECT ka.*, av.version_number, av.content, av.source_provenance, av.approved_by, av.approved_at
     FROM knowledge_assets ka
     JOIN asset_versions av ON av.id = ka.current_version_id
     WHERE ka.id = ? AND ka.tenant_id = ?`,
    [assetId, auth.session.tenantId]
  );

  return NextResponse.json({ asset: updated });
}
