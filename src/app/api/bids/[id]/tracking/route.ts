import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import type { SessionContext } from '@/lib/types';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { buildBidTracking, loadOutcome, MAX_KEY_DATES, replaceKeyDates, saveOutcome } from '@/server/services/bid-tracking';
import { KEY_DATE_KINDS, LOSS_REASONS, OUTCOME_RESULTS } from '@/lib/bid-tracking';
import { parseIsoDate } from '@/lib/saudi-tender/dates';

const IsoDate = z
  .string()
  .trim()
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && parseIsoDate(v) !== null, 'Use a date in YYYY-MM-DD form');

const OptionalIsoDate = IsoDate.nullable()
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

const KeyDatesSchema = z.object({
  dates: z
    .array(
      z.object({
        kind: z.enum(KEY_DATE_KINDS),
        date: IsoDate,
        label: z.string().trim().max(200).default(''),
        done: z.boolean().default(false),
      })
    )
    .max(MAX_KEY_DATES, `Keep the list to ${MAX_KEY_DATES} dates`),
});

const OutcomeSchema = z
  .object({
    result: z.enum(OUTCOME_RESULTS),
    submittedOn: OptionalIsoDate,
    decidedOn: OptionalIsoDate,
    ourPriceSar: Money,
    winningPriceSar: Money,
    winningBidder: z.string().trim().max(200).default(''),
    lossReasons: z.array(z.enum(LOSS_REASONS)).max(LOSS_REASONS.length).default([]),
    lessons: z.string().max(4000).default(''),
  })
  .transform((v) =>
    // Loss reasons and the winner's details only mean something for a lost bid.
    v.result === 'lost'
      ? { ...v, lossReasons: [...new Set(v.lossReasons)] }
      : { ...v, lossReasons: [], winningBidder: '', winningPriceSar: null }
  );

/** Prices follow the same rule as BOQ internal costs: only commercial, executive and admin roles see them. */
function canSeePrices(session: Pick<SessionContext, 'role'>): boolean {
  return (
    hasPermission(session.role, 'estimate:write') ||
    hasPermission(session.role, 'approve:commercial') ||
    hasPermission(session.role, 'approve:executive') ||
    hasPermission(session.role, 'admin:manage')
  );
}

function present(view: Awaited<ReturnType<typeof buildBidTracking>>, session: Pick<SessionContext, 'role'>) {
  if (canSeePrices(session)) return { ...view, pricesRedacted: false };
  return {
    ...view,
    outcome: { ...view.outcome, ourPriceSar: null, winningPriceSar: null },
    priceGapPct: null,
    issues: view.issues.filter((i) => i.field !== 'ourPriceSar' && i.field !== 'winningPriceSar'),
    pricesRedacted: true,
  };
}

async function findBid(db: Awaited<ReturnType<typeof tenantDb>>, tenantId: string, bidId: string) {
  return db.queryOne<{ id: string; deadline: string }>(`SELECT id, deadline FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    tenantId,
  ]);
}

/** Key dates (with days left) and the recorded result of the bid. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  return NextResponse.json(present(await buildBidTracking(db, auth.session.tenantId, bid), auth.session));
}

/** Replaces the tender's key dates (enquiries, site visit, submission, opening, award). */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = KeyDatesSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid key dates', details: parsed.error.flatten() }, { status: 400 });
  }

  await replaceKeyDates(db, { tenantId: auth.session.tenantId, bidId, userId: auth.session.userId, dates: parsed.data.dates });
  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.key_dates_updated',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { count: parsed.data.dates.length, kinds: parsed.data.dates.map((d) => d.kind) },
  });

  return NextResponse.json(present(await buildBidTracking(db, auth.session.tenantId, bid), auth.session));
}

/** Records the bid's result: submitted, won, lost (with reasons and the winning price), cancelled and so on. */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = OutcomeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid bid result', details: parsed.error.flatten() }, { status: 400 });
  }

  const previous = await loadOutcome(db, auth.session.tenantId, bidId);
  // A role that cannot see prices never sent them, so keep what is stored instead of clearing it.
  const outcome = canSeePrices(auth.session)
    ? parsed.data
    : {
        ...parsed.data,
        ourPriceSar: previous.ourPriceSar,
        winningPriceSar: parsed.data.result === 'lost' ? previous.winningPriceSar : null,
      };
  await saveOutcome(db, { tenantId: auth.session.tenantId, bidId, userId: auth.session.userId, outcome });
  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.outcome_recorded',
    resourceType: 'bid',
    resourceId: bidId,
    // Prices stay out of the audit metadata; the record itself holds them under tenant isolation.
    metadata: { fromResult: previous.result, toResult: outcome.result, lossReasons: outcome.lossReasons },
  });

  return NextResponse.json(present(await buildBidTracking(db, auth.session.tenantId, bid), auth.session));
}
