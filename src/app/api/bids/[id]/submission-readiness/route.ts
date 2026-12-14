import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { canSeePrices } from '@/server/auth/price-visibility';
import { recordAuditEvent } from '@/server/services/audit';
import {
  buildSubmissionReadiness,
  redactSubmissionPrices,
  loadChecklistItems,
  saveChecklistItem,
  saveSubmissionProfile,
} from '@/server/services/saudi-submission';
import { requirementByKey } from '@/lib/saudi-tender/catalogue';
import { parseIsoDate } from '@/lib/saudi-tender/dates';
import { ITEM_STATUSES } from '@/lib/saudi-tender/readiness';

const IsoDate = z
  .string()
  .trim()
  .refine((v) => parseIsoDate(v) !== null && /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date in YYYY-MM-DD form')
  .nullable()
  .optional()
  .transform((v) => v ?? null);

const Money = z
  .string()
  .trim()
  .max(30)
  .refine((v) => {
    if (v === '') return true;
    try {
      const d = new Decimal(v);
      return d.isFinite() && d.gte(0) && d.lte('1e15');
    } catch {
      return false;
    }
  }, 'Use a positive amount')
  .nullable()
  .optional()
  .transform((v) => (v === undefined || v === null || v === '' ? null : new Decimal(v).toFixed()));

const ProfileSchema = z.object({
  sector: z.enum(['government', 'private']),
  regime: z.enum(['gtpl_1440', 'gtpl_1448']),
  announcementDate: IsoDate,
  openingDate: IsoDate,
  offerValueSar: Money,
  initialGuaranteePct: z
    .string()
    .trim()
    .refine((v) => {
      try {
        const d = new Decimal(v);
        return d.gt(0) && d.lte(100);
      } catch {
        return false;
      }
    }, 'Use a percentage between 0 and 100')
    .default('1')
    .transform((v) => new Decimal(v).toFixed()),
  isLocalSme: z.boolean().default(false),
  isForeignLicensed: z.boolean().default(false),
  requiresClassification: z.boolean().default(false),
  isContractingWorks: z.boolean().default(false),
  isEngineeringServices: z.boolean().default(false),
  localContentRequired: z.boolean().default(false),
  includesSupplyItems: z.boolean().default(false),
  notes: z.string().max(4000).default(''),
});

const ItemSchema = z
  .object({
    itemKey: z.string().min(1).max(80).refine((k) => requirementByKey(k) !== undefined, 'Unknown checklist item'),
    status: z.enum(ITEM_STATUSES),
    referenceNo: z.string().trim().max(200).default(''),
    issueDate: IsoDate,
    expiryDate: IsoDate,
    notes: z.string().max(2000).default(''),
  })
  .refine((v) => !v.issueDate || !v.expiryDate || v.issueDate <= v.expiryDate, {
    message: 'The expiry date must be on or after the issue date',
    path: ['expiryDate'],
  });

async function findBid(db: Awaited<ReturnType<typeof tenantDb>>, tenantId: string, bidId: string) {
  return db.queryOne<{ id: string; deadline: string; created_at: string | null }>(
    `SELECT id, deadline, created_at FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const payload = await buildSubmissionReadiness(db, auth.session.tenantId, bid);
  return NextResponse.json(canSeePrices(auth.session.role) ? payload : redactSubmissionPrices(payload));
}

/** Saves the tender profile (sector, law, dates, offer value and the facts that decide which documents apply). */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = ProfileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid submission profile', details: parsed.error.flatten() }, { status: 400 });
  }
  const { notes, ...submitted } = parsed.data;
  const seesPrices = canSeePrices(auth.session.role);
  // A role that may not see prices cannot read the offer value, so it keeps the saved one.
  const profile = seesPrices
    ? submitted
    : { ...submitted, offerValueSar: (await buildSubmissionReadiness(db, auth.session.tenantId, bid)).profile.offerValueSar };

  await saveSubmissionProfile(db, {
    tenantId: auth.session.tenantId,
    bidId,
    userId: auth.session.userId,
    profile,
    notes,
  });
  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.submission_profile_updated',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { sector: profile.sector, regime: profile.regime, openingDate: profile.openingDate },
  });

  const payload = await buildSubmissionReadiness(db, auth.session.tenantId, bid);
  return NextResponse.json(seesPrices ? payload : redactSubmissionPrices(payload));
}

/** Updates one checklist item: its status, reference number, dates and notes. */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = ItemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid checklist item', details: parsed.error.flatten() }, { status: 400 });
  }

  const previous = (await loadChecklistItems(db, auth.session.tenantId, bidId)).find((i) => i.itemKey === parsed.data.itemKey);
  await saveChecklistItem(db, { tenantId: auth.session.tenantId, bidId, userId: auth.session.userId, item: parsed.data });
  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.submission_item_updated',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: {
      itemKey: parsed.data.itemKey,
      fromStatus: previous?.status ?? 'pending',
      toStatus: parsed.data.status,
      expiryDate: parsed.data.expiryDate,
    },
  });

  const payload = await buildSubmissionReadiness(db, auth.session.tenantId, bid);
  return NextResponse.json(canSeePrices(auth.session.role) ? payload : redactSubmissionPrices(payload));
}
