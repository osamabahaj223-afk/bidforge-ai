import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import {
  CLOSED_RESULTS,
  EMPTY_OUTCOME,
  parseLossReasons,
  priceGapPct,
  reviewOutcome,
  scheduleKeyDates,
  summariseOutcomes,
  type BidOutcome,
  type DatedItem,
  type KeyDate,
  type KeyDateKind,
  type OutcomeIssue,
  type OutcomeResult,
  type WinLossSummary,
} from '@/lib/bid-tracking';
import { riyadhDate } from './saudi-submission';

function flag(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 't' || v === 'true';
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

export function todayInRiyadh(now: Date = new Date()): string {
  return riyadhDate(now)!;
}

export const MAX_KEY_DATES = 20;

interface KeyDateRow {
  kind: string;
  due_date: string;
  label: string;
  done: unknown;
}

export async function loadKeyDates(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<KeyDate[]> {
  const rows = await db.query<KeyDateRow>(
    `SELECT kind, due_date, label, done FROM bid_key_dates WHERE tenant_id = ? AND bid_id = ? ORDER BY due_date, position`,
    [tenantId, bidId]
  );
  return rows.map((r) => ({ kind: r.kind as KeyDateKind, date: r.due_date, label: r.label ?? '', done: flag(r.done) }));
}

/** Replaces the bid's key dates with the given list, in one transaction. */
export async function replaceKeyDates(
  db: DatabaseAdapter,
  params: { tenantId: string; bidId: string; userId: string; dates: KeyDate[] }
): Promise<void> {
  const { tenantId, bidId, userId, dates } = params;
  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM bid_key_dates WHERE tenant_id = ? AND bid_id = ?`, [tenantId, bidId]);
    let position = 0;
    for (const d of dates) {
      await tx.execute(
        `INSERT INTO bid_key_dates (id, tenant_id, bid_id, kind, due_date, label, done, position, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [randomId('kdt'), tenantId, bidId, d.kind, d.date, d.label, d.done, position, userId, now, now]
      );
      position += 1;
    }
  });
}

interface OutcomeRow {
  result: string;
  submitted_on: string | null;
  decided_on: string | null;
  our_price_sar: string | null;
  winning_price_sar: string | null;
  winning_bidder: string;
  loss_reasons: string;
  lessons: string;
  updated_at: string | null;
}

function rowToOutcome(row: OutcomeRow): BidOutcome {
  return {
    result: row.result as OutcomeResult,
    submittedOn: str(row.submitted_on),
    decidedOn: str(row.decided_on),
    ourPriceSar: str(row.our_price_sar),
    winningPriceSar: str(row.winning_price_sar),
    winningBidder: row.winning_bidder ?? '',
    lossReasons: parseLossReasons(row.loss_reasons),
    lessons: row.lessons ?? '',
  };
}

export async function loadOutcome(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string
): Promise<BidOutcome & { saved: boolean; updatedAt: string | null }> {
  const row = await db.queryOne<OutcomeRow>(
    `SELECT result, submitted_on, decided_on, our_price_sar, winning_price_sar, winning_bidder, loss_reasons, lessons, updated_at
     FROM bid_outcomes WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  if (!row) return { ...EMPTY_OUTCOME, saved: false, updatedAt: null };
  return { ...rowToOutcome(row), saved: true, updatedAt: row.updated_at ? String(row.updated_at) : null };
}

export async function saveOutcome(
  db: DatabaseAdapter,
  params: { tenantId: string; bidId: string; userId: string; outcome: BidOutcome }
): Promise<void> {
  const { tenantId, bidId, userId, outcome } = params;
  const now = new Date().toISOString();
  const values = [
    outcome.result,
    outcome.submittedOn,
    outcome.decidedOn,
    outcome.ourPriceSar,
    outcome.winningPriceSar,
    outcome.winningBidder,
    outcome.lossReasons.join(','),
    outcome.lessons,
    userId,
    now,
  ];
  const existing = await db.queryOne<{ id: string }>(`SELECT id FROM bid_outcomes WHERE tenant_id = ? AND bid_id = ?`, [
    tenantId,
    bidId,
  ]);
  if (existing) {
    await db.execute(
      `UPDATE bid_outcomes SET result = ?, submitted_on = ?, decided_on = ?, our_price_sar = ?, winning_price_sar = ?,
         winning_bidder = ?, loss_reasons = ?, lessons = ?, updated_by = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [...values, existing.id, tenantId]
    );
    return;
  }
  await db.execute(
    `INSERT INTO bid_outcomes (result, submitted_on, decided_on, our_price_sar, winning_price_sar, winning_bidder,
       loss_reasons, lessons, updated_by, updated_at, id, tenant_id, bid_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [...values, randomId('out'), tenantId, bidId, now]
  );
}

export interface BidTrackingView {
  today: string;
  /** The bid's own deadline, as a Riyadh calendar date, shown beside the key dates. */
  bidDeadline: string | null;
  keyDates: DatedItem[];
  outcome: BidOutcome & { saved: boolean; updatedAt: string | null };
  priceGapPct: string | null;
  issues: OutcomeIssue[];
  closed: boolean;
}

export async function buildBidTracking(
  db: DatabaseAdapter,
  tenantId: string,
  bid: { id: string; deadline: string },
  now: Date = new Date()
): Promise<BidTrackingView> {
  const today = todayInRiyadh(now);
  const [dates, outcome] = await Promise.all([loadKeyDates(db, tenantId, bid.id), loadOutcome(db, tenantId, bid.id)]);
  return {
    today,
    bidDeadline: riyadhDate(bid.deadline),
    keyDates: scheduleKeyDates(dates, today),
    outcome,
    priceGapPct: priceGapPct(outcome.ourPriceSar, outcome.winningPriceSar),
    issues: outcome.saved ? reviewOutcome(outcome) : [],
    closed: CLOSED_RESULTS.has(outcome.result),
  };
}

export interface UpcomingDate extends DatedItem {
  bidId: string;
  bidTitle: string;
}

export interface TenantTracking {
  winLoss: WinLossSummary;
  /** Open key dates that are overdue or due within `windowDays`, across bids that are still open. */
  upcoming: UpcomingDate[];
}

export async function getTenantTracking(
  db: DatabaseAdapter,
  tenantId: string,
  options: { now?: Date; windowDays?: number; limit?: number } = {}
): Promise<TenantTracking> {
  const today = todayInRiyadh(options.now);
  const windowDays = options.windowDays ?? 14;
  const [outcomeRows, dateRows] = await Promise.all([
    db.query<{ bid_id: string; result: string; our_price_sar: string | null; loss_reasons: string }>(
      `SELECT bid_id, result, our_price_sar, loss_reasons FROM bid_outcomes WHERE tenant_id = ?`,
      [tenantId]
    ),
    db.query<{ bid_id: string; title: string; kind: string; due_date: string; label: string; done: unknown }>(
      `SELECT k.bid_id, b.title, k.kind, k.due_date, k.label, k.done
       FROM bid_key_dates k
       JOIN bids b ON b.id = k.bid_id AND b.tenant_id = k.tenant_id
       WHERE k.tenant_id = ?
       ORDER BY k.due_date, k.position`,
      [tenantId]
    ),
  ]);

  const closedBids = new Set(
    outcomeRows.filter((o) => CLOSED_RESULTS.has(o.result as OutcomeResult)).map((o) => o.bid_id)
  );

  const upcoming: UpcomingDate[] = [];
  for (const r of dateRows) {
    if (closedBids.has(r.bid_id) || flag(r.done)) continue;
    const [item] = scheduleKeyDates([{ kind: r.kind as KeyDateKind, date: r.due_date, label: r.label ?? '', done: false }], today);
    if (!item || item.daysLeft === null || item.daysLeft > windowDays) continue;
    upcoming.push({ ...item, bidId: r.bid_id, bidTitle: r.title });
  }

  return {
    winLoss: summariseOutcomes(
      outcomeRows.map((o) => ({
        result: o.result as OutcomeResult,
        ourPriceSar: str(o.our_price_sar),
        lossReasons: parseLossReasons(o.loss_reasons),
      }))
    ),
    upcoming: upcoming.slice(0, options.limit ?? 10),
  };
}
