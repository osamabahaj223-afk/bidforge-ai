import { NextRequest, NextResponse } from 'next/server';
import { remapOrphanedRequirements } from '@/server/services/confirmation-details';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { loadGulfSettings } from '@/server/services/gulf-envelopes';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';
import { COUNTRIES, type CountryCode } from '@/lib/gulf-tender/countries';
import {
  countryFromJurisdiction,
  gulfSectionByKey,
  missingSections,
  sectionLevel,
  sectionOutlineText,
  sectionTitle,
} from '@/lib/gulf-tender/proposal-sections';

/**
 * The standard Gulf proposal sections a bid does not have yet (GET), and adding the ones the user
 * picks (POST). Adding never renames, moves or deletes a section that is already there, so written
 * text and its versions stay as they are.
 */

const AddSchema = z.object({
  documentType: z.enum(['technical', 'commercial']),
  keys: z.array(z.string().trim().min(1).max(60)).min(1).max(40),
});

interface BidRow {
  id: string;
  deadline: string;
  jurisdiction: string | null;
  response_language: string | null;
}

async function loadBid(db: DatabaseAdapter, tenantId: string, bidId: string) {
  return db.queryOne<BidRow>(
    `SELECT id, deadline, jurisdiction, response_language FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
}

/** The country saved on the submission profile, or the bid's jurisdiction when none is saved. */
async function bidCountry(db: DatabaseAdapter, tenantId: string, bid: BidRow): Promise<CountryCode> {
  const stored = await loadGulfSettings(db, tenantId, { id: bid.id, deadline: bid.deadline });
  return stored.saved ? stored.country : countryFromJurisdiction(bid.jurisdiction);
}

async function existingSections(db: DatabaseAdapter, tenantId: string, bidId: string, documentType: string) {
  return db.query<{ section_key: string; title: string; sort_order: number }>(
    `SELECT section_key, title, sort_order FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ?`,
    [bidId, tenantId, documentType]
  );
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await loadBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const country = await bidCountry(db, auth.session.tenantId, bid);
  const [tech, comm] = await Promise.all([
    existingSections(db, auth.session.tenantId, bidId, 'technical'),
    existingSections(db, auth.session.tenantId, bidId, 'commercial'),
  ]);
  return NextResponse.json({
    country: { code: country, nameEn: COUNTRIES[country].nameEn, nameAr: COUNTRIES[country].nameAr },
    technical: missingSections('technical', country, tech, bid.response_language),
    commercial: missingSections('commercial', country, comm, bid.response_language),
    disclaimer:
      'Section lists come from Gulf procurement laws, official tender booklets and common practice. The tender’s own instructions to bidders decide what your offer must contain.',
  });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = AddSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { documentType } = parsed.data;

  const unknown = parsed.data.keys.filter((k) => gulfSectionByKey(k)?.envelope !== documentType);
  if (unknown.length > 0) {
    return NextResponse.json({ error: `Not a standard ${documentType} section: ${unknown.join(', ')}` }, { status: 400 });
  }

  const tenantId = auth.session.tenantId;
  const db = await tenantDb(tenantId);
  const bid = await loadBid(db, tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const country = await bidCountry(db, tenantId, bid);
  const language = bid.response_language ?? 'en';
  const now = new Date().toISOString();

  const result = await db.transaction(async (tx) => {
    // Read inside the transaction so two clicks cannot add the same section twice.
    const existing = await existingSections(tx, tenantId, bidId, documentType);
    const stillMissing = new Set(missingSections(documentType, country, existing, language).map((m) => m.key));
    const wanted = [...new Set(parsed.data.keys)].filter((k) => stillMissing.has(k));
    // Keep the catalogue order.
    const ordered = missingSections(documentType, country, existing, language).filter((m) => wanted.includes(m.key));

    let order = existing.reduce((max, s) => Math.max(max, Number(s.sort_order) || 0), 0);
    const added: Array<{ sectionId: string; sectionKey: string; title: string }> = [];
    for (const m of ordered) {
      const def = gulfSectionByKey(m.key)!;
      order += 1;
      const level = sectionLevel(def, country);
      const optional = !(def.core || level === 'mandatory' || level === 'expected');
      const title = sectionTitle(def, language);
      const sectionId = randomId('sec');
      await tx.execute(
        `INSERT INTO draft_sections
         (id, tenant_id, bid_id, document_type, section_key, title, title_ar, description, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sectionId,
          tenantId,
          bidId,
          documentType,
          def.key,
          title,
          def.titleAr,
          sectionOutlineText(def.key, language),
          `${order}.`,
          order,
          null,
          1,
          optional ? 1 : 0,
          def.rtl || language === 'ar' ? 'rtl' : 'ltr',
          now,
        ]
      );
      added.push({ sectionId, sectionKey: def.key, title });
    }

    if (added.length === 0) return { added, snapshot: null };
    // New sections can take requirements that had no section, or whose section was removed.
    await remapOrphanedRequirements(tx, tenantId, bidId);

    await recordAuditEvent(tx, {
      tenantId,
      actorId: auth.session.userId,
      eventType: 'section.gulf_standard_added',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { documentType, country, sectionKeys: added.map((a) => a.sectionKey) },
    });

    const snapshot = await snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId,
      bidId,
      documentType,
      actorId: auth.session.userId,
      summaryNote: `Added ${added.length} standard ${documentType} section(s) for ${COUNTRIES[country].nameEn}`,
    });
    return { added, snapshot };
  }, tenantId);

  return NextResponse.json({ country, documentType, ...result }, { status: result.added.length > 0 ? 201 : 200 });
}
