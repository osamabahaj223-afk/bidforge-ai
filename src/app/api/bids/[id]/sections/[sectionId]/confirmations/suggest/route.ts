import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { suggestConfirmationDetails } from '@/server/services/confirmation-suggest';

const Schema = z.object({ statement: z.string().trim().min(1).max(2000) });

/**
 * A suggested text for one statement's details box, from the tender, approved knowledge and the bid
 * record only. Nothing is saved: the person edits the text and then saves or confirms it.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; sectionId: string }> }) {
  const auth = await requireApiAuth(request, 'draft:run', { name: 'confirmation_suggest', limit: 30, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, sectionId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  const out = await suggestConfirmationDetails({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    sectionId,
    statement: parsed.data.statement,
    actorId: auth.session.userId,
  });
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json(out.result);
}
