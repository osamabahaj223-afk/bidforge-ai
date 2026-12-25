import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { canSeePrices, PRICES_FORBIDDEN } from '@/server/auth/price-visibility';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { tenantDb } from '@/server/db';
import { verifyShortLivedFileToken } from '@/server/security/crypto';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; exportId: string }> }
) {
  const auth = await requireApiAuth(request, 'export:draft');
  if (!auth.ok) return auth.response;

  const { id: bidId, exportId } = await context.params;
  const token = request.nextUrl.searchParams.get('token');
  if (!token || !verifyShortLivedFileToken(token, auth.session.tenantId, 'export', exportId)) {
    return NextResponse.json({ error: 'Invalid or expired download token' }, { status: 403 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const artifact = await db.queryOne<{
    id: string;
    document_type: string;
    format: string;
    storage_key: string;
    is_draft_watermark: number | boolean;
  }>(
    `SELECT id, document_type, format, storage_key, is_draft_watermark FROM export_artifacts WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [exportId, bidId, auth.session.tenantId]
  );

  if (!artifact) {
    return NextResponse.json({ error: 'Export artifact not found' }, { status: 404 });
  }

  if (artifact.document_type === 'commercial' && !canSeePrices(auth.session.role)) {
    return NextResponse.json({ error: PRICES_FORBIDDEN }, { status: 403 });
  }

  const cfg = getConfig();
  const fullPath = path.join(cfg.storageRoot, artifact.storage_key);
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: 'Artifact file missing' }, { status: 404 });
  }

  const bytes = fs.readFileSync(fullPath);
  const contentType =
    artifact.format === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  const docSlug = artifact.document_type === 'commercial' ? 'commercial' : 'technical';
  const fileName = `${bidId}-${docSlug}-${artifact.id}${Boolean(artifact.is_draft_watermark) ? '-DRAFT' : ''}.${artifact.format}`;

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
