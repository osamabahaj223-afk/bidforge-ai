import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { CONFIRMATION_DETAILS_MAX } from '@/lib/confirmations';
import { hasUnfilledPlaceholder } from '@/lib/draft-placeholders';
import { listSectionConfirmationDetails, saveConfirmationDetails } from '@/server/services/confirmation-details';

const SaveSchema = z.object({
  items: z
    .array(
      z.object({
        statement: z.string().trim().min(1).max(2000),
        details: z.string().max(CONFIRMATION_DETAILS_MAX),
        confirm: z.boolean(),
      })
    )
    .min(1)
    .max(100),
});

async function loadSection(tenantId: string, bidId: string, sectionId: string) {
  const db = await tenantDb(tenantId);
  const section = await db.queryOne<{ id: string }>(
    `SELECT id FROM draft_sections WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [sectionId, bidId, tenantId]
  );
  return { db, section };
}

/** The details saved against this section's "needs confirmation" statements. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string; sectionId: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId, sectionId } = await context.params;
  const { db, section } = await loadSection(auth.session.tenantId, bidId, sectionId);
  if (!section) return NextResponse.json({ error: 'Section not found' }, { status: 404 });
  const details = await listSectionConfirmationDetails(db, auth.session.tenantId, bidId, sectionId);
  return NextResponse.json({ details });
}

/**
 * Saves details for statements of this section, and confirms them when asked. The section text itself is
 * saved separately (PATCH on the section), after these rows exist, so its [Team: id] citations resolve.
 */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string; sectionId: string }> }) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;
  const { id: bidId, sectionId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = SaveSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  // A suggested draft keeps [ADD: …] placeholders for facts nobody has supplied yet. It can be saved, but
  // a statement is only confirmed once a person has filled them in.
  if (parsed.data.items.some((i) => i.confirm && hasUnfilledPlaceholder(i.details))) {
    return NextResponse.json(
      { error: 'Replace each [ADD: …] placeholder with the real detail before you confirm.' },
      { status: 422 }
    );
  }
  const { db, section } = await loadSection(auth.session.tenantId, bidId, sectionId);
  if (!section) return NextResponse.json({ error: 'Section not found' }, { status: 404 });
  const saved = await saveConfirmationDetails({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    sectionId,
    actorId: auth.session.userId,
    items: parsed.data.items,
  });
  return NextResponse.json({ details: saved });
}
