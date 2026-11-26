import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { recordAuditEvent } from '@/server/services/audit';

const ToggleSchema = z.object({
  assetId: z.string().min(1),
  disabled: z.boolean(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = ToggleSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = await ensureDbReady();
  const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const asset = await db.queryOne(`SELECT id FROM knowledge_assets WHERE id = ? AND tenant_id = ?`, [
    parsed.data.assetId,
    auth.session.tenantId,
  ]);
  if (!asset) return NextResponse.json({ error: 'Knowledge asset not found' }, { status: 404 });

  const now = new Date().toISOString();
  if (parsed.data.disabled) {
    await db.execute(
      `INSERT INTO bid_disabled_assets (tenant_id, bid_id, asset_id, disabled_by, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (bid_id, asset_id) DO NOTHING`,
      [auth.session.tenantId, bidId, parsed.data.assetId, auth.session.userId, now]
    );
  } else {
    await db.execute(
      `DELETE FROM bid_disabled_assets WHERE tenant_id = ? AND bid_id = ? AND asset_id = ?`,
      [auth.session.tenantId, bidId, parsed.data.assetId]
    );
  }

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: parsed.data.disabled ? 'bid.asset_disabled' : 'bid.asset_enabled',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { assetId: parsed.data.assetId },
  });

  return NextResponse.json({ ok: true, assetId: parsed.data.assetId, disabled: parsed.data.disabled });
  });
}
