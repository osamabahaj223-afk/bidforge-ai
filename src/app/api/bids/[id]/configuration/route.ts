import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { buildConfigurationView, saveConfiguration } from '@/server/services/project-configuration';

async function bidExists(db: Awaited<ReturnType<typeof tenantDb>>, tenantId: string, bidId: string) {
  return Boolean(await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, tenantId]));
}

/** The bid's project setup: current configuration, its history, parties, open questions and suggestions. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  if (!(await bidExists(db, auth.session.tenantId, bidId))) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  return NextResponse.json(await buildConfigurationView(db, auth.session.tenantId, bidId));
}

const PutSchema = z.object({
  configuration: z.unknown(),
  changeNote: z.string().max(500).default(''),
  confirmLanguageChange: z.boolean().default(false),
});

/** Saves a new configuration version. Each save is kept; a save that changes nothing keeps the version. */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid_configuration', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = PutSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  if (!(await bidExists(db, auth.session.tenantId, bidId))) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const result = await saveConfiguration({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    actorId: auth.session.userId,
    input: parsed.data.configuration ?? {},
    changeNote: parsed.data.changeNote,
    confirmLanguageChange: parsed.data.confirmLanguageChange,
  });
  if (!result.ok && result.status === 400) {
    return NextResponse.json({ error: 'The configuration has values that do not belong in their section.', code: 'invalid_configuration', issues: result.issues }, { status: 400 });
  }
  if (!result.ok && result.status === 409) {
    return NextResponse.json(
      {
        error: 'Changing the output language of an approved document needs your confirmation. Its approvals will be invalidated.',
        code: result.code,
        documents: result.documents,
      },
      { status: 409 }
    );
  }
  const view = await buildConfigurationView(db, auth.session.tenantId, bidId);
  return NextResponse.json({ saved: result, ...view });
}
