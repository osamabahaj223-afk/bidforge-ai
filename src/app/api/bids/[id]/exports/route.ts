import { NextRequest, NextResponse } from 'next/server';
import { ExportRequestSchema } from '@/lib/types';
import { canSeePrices, PRICES_FORBIDDEN } from '@/server/auth/price-visibility';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { signShortLivedFileToken } from '@/server/security/crypto';
import { generateBidExport } from '@/server/services/exporter';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'export:draft', {
    name: 'bid_export',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = ExportRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  if (parsed.data.mode === 'final' && !hasPermission(auth.session.role, 'export:final')) {
    return NextResponse.json(
      { error: `Role "${auth.session.role}" cannot perform final export` },
      { status: 403 }
    );
  }

  const seesPrices = canSeePrices(auth.session.role);
  if (parsed.data.documentType === 'commercial' && !seesPrices) {
    return NextResponse.json({ error: PRICES_FORBIDDEN }, { status: 403 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const result = await generateBidExport({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    documentType: parsed.data.documentType,
    actorId: auth.session.userId,
    format: parsed.data.format,
    mode: parsed.data.mode,
    includePrices: seesPrices,
  });

  if (!result.ok) {
    return NextResponse.json({ error: 'Export gate blocked', reasons: result.reasons }, { status: result.status });
  }

  const token = signShortLivedFileToken({
    tenantId: auth.session.tenantId,
    resourceType: 'export',
    resourceId: result.exportId,
    ttlSeconds: 300,
  });

  return NextResponse.json(
    {
      ...result,
      downloadUrl: `/api/bids/${bidId}/exports/${result.exportId}/download?token=${encodeURIComponent(token)}`,
    },
    { status: 201 }
  );
}
