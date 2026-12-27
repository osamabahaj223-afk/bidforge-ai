import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { REQUIREMENT_SUGGEST_BATCH, suggestRequirementFields } from '@/server/services/requirement-suggest';

const Schema = z.object({
  requirementIds: z.array(z.string().trim().min(1).max(80)).min(1).max(REQUIREMENT_SUGGEST_BATCH),
  onlyEmpty: z.boolean().default(false),
  lang: z.enum(['en', 'ar']).default('en'),
});

/**
 * Suggested interpretation, evidence, response note and compliance position for up to ten requirement rows,
 * from the tender, the bid record and approved knowledge only. Nothing is saved: the person uses or edits
 * each suggestion, and that goes through the normal requirement update.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'draft:run', { name: 'requirement_suggest', limit: 30, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  const out = await suggestRequirementFields({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    requirementIds: parsed.data.requirementIds,
    onlyEmpty: parsed.data.onlyEmpty,
    lang: parsed.data.lang,
    actorId: auth.session.userId,
  });
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json({ suggestions: out.results });
}
