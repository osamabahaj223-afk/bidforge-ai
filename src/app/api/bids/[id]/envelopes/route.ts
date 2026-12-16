import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { loadChecklistItems, saveChecklistItem } from '@/server/services/saudi-submission';
import { buildEnvelopes, loadGulfSettings, saveGulfSettings } from '@/server/services/gulf-envelopes';
import { requirementByKey } from '@/lib/saudi-tender/catalogue';
import { parseIsoDate } from '@/lib/saudi-tender/dates';
import { ITEM_STATUSES } from '@/lib/saudi-tender/readiness';
import { COUNTRY_CODES, gulfDocumentByKey } from '@/lib/gulf-tender/countries';

const IsoDate = z
  .string()
  .trim()
  .refine((v) => parseIsoDate(v) !== null && /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date in YYYY-MM-DD form')
  .nullable()
  .optional()
  .transform((v) => v ?? null);

function decimalField(max: string, message: string) {
  return z
    .string()
    .trim()
    .max(30)
    .refine((v) => {
      if (v === '') return true;
      try {
        const d = new Decimal(v);
        return d.isFinite() && d.gte(0) && d.lte(max);
      } catch {
        return false;
      }
    }, message)
    .nullable()
    .optional()
    .transform((v) => (v === undefined || v === null || v === '' ? null : new Decimal(v).toFixed()));
}

const Money = decimalField('1e15', 'Use a positive amount');
const Percent = decimalField('100', 'Use a percentage between 0 and 100');

const SettingsSchema = z.object({
  country: z.enum(COUNTRY_CODES),
  openingDate: IsoDate,
  offerValue: Money,
  estimatedValue: Money,
  bidBondPct: Percent,
  bidBondAmount: Money,
  bidBondValidUntil: IsoDate,
  offerValidityDays: z.number().int().min(1).max(730).nullable().optional().transform((v) => v ?? null),
  tenderRequiresTwoEnvelopes: z.boolean().nullable().optional().transform((v) => (v === undefined ? null : v)),
});

const ItemSchema = z
  .object({
    itemKey: z
      .string()
      .min(1)
      .max(80)
      .refine((k) => requirementByKey(k) !== undefined || gulfDocumentByKey(k) !== undefined, 'Unknown checklist item'),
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
  return NextResponse.json(
    await buildEnvelopes(db, auth.session.tenantId, bid, { canSeePrices: canSeePrices(auth.session.role) })
  );
}

/** Saves the tender country and the facts used to check the envelopes. */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = SettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid envelope settings', details: parsed.error.flatten() }, { status: 400 });
  }
  const { country, ...settings } = parsed.data;
  const seesPrices = canSeePrices(auth.session.role);
  const previous = await loadGulfSettings(db, auth.session.tenantId, bid);
  // A role that may not see prices cannot read them, so it cannot overwrite them either.
  const merged = seesPrices
    ? settings
    : {
        ...settings,
        offerValue: previous.settings.offerValue,
        estimatedValue: previous.settings.estimatedValue,
        bidBondAmount: previous.settings.bidBondAmount,
      };

  await saveGulfSettings(db, { tenantId: auth.session.tenantId, bidId, userId: auth.session.userId, country, settings: merged });
  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.envelope_settings_updated',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: {
      fromCountry: previous.country,
      toCountry: country,
      openingDate: merged.openingDate,
      tenderRequiresTwoEnvelopes: merged.tenderRequiresTwoEnvelopes,
    },
  });
  return NextResponse.json(await buildEnvelopes(db, auth.session.tenantId, bid, { canSeePrices: seesPrices }));
}

/** Updates one envelope document: its status, reference number, dates and notes. */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = ItemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid envelope document', details: parsed.error.flatten() }, { status: 400 });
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
  return NextResponse.json(
    await buildEnvelopes(db, auth.session.tenantId, bid, { canSeePrices: canSeePrices(auth.session.role) })
  );
}
