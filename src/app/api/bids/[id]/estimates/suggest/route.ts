import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { suggestEstimateTerms } from '@/server/services/estimate-suggest';

const Schema = z.object({
  fields: z.array(z.enum(['assumptions', 'exclusions'])).min(1).max(2),
  lang: z.enum(['en', 'ar']).default('en'),
});

/**
 * Suggested assumptions and exclusions for the estimate, listed from the tender's own conditions with their
 * requirement codes. Nothing is saved: the text goes into the form for the person to edit and save.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'estimate:write', { name: 'estimate_terms_suggest', limit: 20, windowMs: 60_000 });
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
  const out = await suggestEstimateTerms({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    fields: parsed.data.fields,
    lang: parsed.data.lang,
    actorId: auth.session.userId,
  });
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json({ suggestions: out.results });
}
