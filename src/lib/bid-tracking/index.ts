/**
 * Bid tracking: the tender's key dates (enquiries, site visit, submission, envelope opening, award)
 * and the result once the buyer decides (won, lost, cancelled), with win-rate figures across bids.
 *
 * Pure functions only. Dates are ISO calendar dates (YYYY-MM-DD) in Riyadh time; money is a decimal
 * string handled with decimal.js, never with floating-point arithmetic.
 */

import Decimal from 'decimal.js';
import { daysBetween, parseIsoDate } from '@/lib/saudi-tender/dates';

export const KEY_DATE_KINDS = [
  'enquiry_deadline',
  'site_visit',
  'pre_bid_meeting',
  'submission_deadline',
  'envelope_opening',
  'award_expected',
  'other',
] as const;
export type KeyDateKind = (typeof KEY_DATE_KINDS)[number];

export const KEY_DATE_LABELS: Record<KeyDateKind, { en: string; ar: string }> = {
  enquiry_deadline: { en: 'Last day for enquiries', ar: 'آخر موعد لاستلام الاستفسارات' },
  site_visit: { en: 'Site visit', ar: 'زيارة الموقع' },
  pre_bid_meeting: { en: 'Pre-bid meeting', ar: 'اجتماع ما قبل تقديم العروض' },
  submission_deadline: { en: 'Submission deadline', ar: 'آخر موعد لتقديم العروض' },
  envelope_opening: { en: 'Envelope opening', ar: 'فتح المظاريف' },
  award_expected: { en: 'Expected award', ar: 'الترسية المتوقعة' },
  other: { en: 'Other', ar: 'أخرى' },
};

export const OUTCOME_RESULTS = ['in_progress', 'submitted', 'won', 'lost', 'cancelled', 'withdrawn', 'no_bid'] as const;
export type OutcomeResult = (typeof OUTCOME_RESULTS)[number];

export const OUTCOME_LABELS: Record<OutcomeResult, { en: string; ar: string }> = {
  in_progress: { en: 'Still preparing', ar: 'قيد الإعداد' },
  submitted: { en: 'Submitted, awaiting result', ar: 'مقدَّم، بانتظار النتيجة' },
  won: { en: 'Won', ar: 'تمت الترسية علينا' },
  lost: { en: 'Lost', ar: 'لم تتم الترسية علينا' },
  cancelled: { en: 'Cancelled by the buyer', ar: 'ألغتها الجهة' },
  withdrawn: { en: 'We withdrew', ar: 'انسحبنا' },
  no_bid: { en: 'Decided not to bid', ar: 'قررنا عدم التقديم' },
};

export const LOSS_REASONS = [
  'price',
  'technical_score',
  'disqualified_documents',
  'local_content',
  'delivery_timeline',
  'experience',
  'other',
] as const;
export type LossReason = (typeof LOSS_REASONS)[number];

export const LOSS_REASON_LABELS: Record<LossReason, { en: string; ar: string }> = {
  price: { en: 'Price higher than the winner', ar: 'السعر أعلى من الفائز' },
  technical_score: { en: 'Lower technical score', ar: 'درجة فنية أقل' },
  disqualified_documents: { en: 'Excluded for missing or expired documents', ar: 'استبعاد لنقص أو انتهاء المستندات' },
  local_content: { en: 'Local content score', ar: 'درجة المحتوى المحلي' },
  delivery_timeline: { en: 'Delivery timeline', ar: 'مدة التنفيذ' },
  experience: { en: 'Experience or references', ar: 'الخبرات أو المراجع' },
  other: { en: 'Other', ar: 'أخرى' },
};

/** Results that close a bid: the buyer decided, or we stopped. */
export const CLOSED_RESULTS = new Set<OutcomeResult>(['won', 'lost', 'cancelled', 'withdrawn', 'no_bid']);

export interface KeyDate {
  kind: KeyDateKind;
  date: string;
  label: string;
  done: boolean;
}

export interface BidOutcome {
  result: OutcomeResult;
  submittedOn: string | null;
  decidedOn: string | null;
  ourPriceSar: string | null;
  winningPriceSar: string | null;
  winningBidder: string;
  lossReasons: LossReason[];
  lessons: string;
}

export const EMPTY_OUTCOME: BidOutcome = {
  result: 'in_progress',
  submittedOn: null,
  decidedOn: null,
  ourPriceSar: null,
  winningPriceSar: null,
  winningBidder: '',
  lossReasons: [],
  lessons: '',
};

export type DateUrgency = 'overdue' | 'today' | 'soon' | 'later' | 'done';

export interface DatedItem extends KeyDate {
  daysLeft: number | null;
  urgency: DateUrgency;
}

/** How close a date is, compared with today (both ISO dates). "Soon" is within `soonDays`. */
export function dateUrgency(date: string, today: string, done: boolean, soonDays = 7): { daysLeft: number | null; urgency: DateUrgency } {
  const daysLeft = daysBetween(today, date);
  if (done) return { daysLeft, urgency: 'done' };
  if (daysLeft === null) return { daysLeft, urgency: 'later' };
  if (daysLeft < 0) return { daysLeft, urgency: 'overdue' };
  if (daysLeft === 0) return { daysLeft, urgency: 'today' };
  if (daysLeft <= soonDays) return { daysLeft, urgency: 'soon' };
  return { daysLeft, urgency: 'later' };
}

/** Key dates in date order, each with its days left and urgency. */
export function scheduleKeyDates(dates: KeyDate[], today: string): DatedItem[] {
  return [...dates]
    .filter((d) => parseIsoDate(d.date) !== null)
    .sort((a, b) => (a.date === b.date ? KEY_DATE_KINDS.indexOf(a.kind) - KEY_DATE_KINDS.indexOf(b.kind) : a.date < b.date ? -1 : 1))
    .map((d) => ({ ...d, ...dateUrgency(d.date, today, d.done) }));
}

export interface OutcomeIssue {
  field: keyof BidOutcome;
  message: string;
}

/** Consistency checks a person can act on. They are shown as warnings; they never block saving. */
export function reviewOutcome(outcome: BidOutcome): OutcomeIssue[] {
  const issues: OutcomeIssue[] = [];
  if (outcome.result === 'lost' && outcome.lossReasons.length === 0) {
    issues.push({ field: 'lossReasons', message: 'Record at least one reason the bid was lost, so the next bid can learn from it.' });
  }
  if ((outcome.result === 'won' || outcome.result === 'lost') && !outcome.decidedOn) {
    issues.push({ field: 'decidedOn', message: 'Add the award date from the buyer’s notice.' });
  }
  if (outcome.result === 'won' && !outcome.ourPriceSar) {
    issues.push({ field: 'ourPriceSar', message: 'Add the awarded price so the won value is counted.' });
  }
  if (outcome.result === 'lost' && outcome.ourPriceSar && !outcome.winningPriceSar) {
    issues.push({ field: 'winningPriceSar', message: 'Add the winning price if the buyer published it, to see the price gap.' });
  }
  if (outcome.submittedOn && outcome.decidedOn && outcome.decidedOn < outcome.submittedOn) {
    issues.push({ field: 'decidedOn', message: 'The award date is earlier than the submission date.' });
  }
  return issues;
}

/**
 * How far our price was from the winning price, as a percentage of the winning price.
 * Positive means we were more expensive. Null when either price is missing or the winner's is zero.
 */
export function priceGapPct(ourPriceSar: string | null, winningPriceSar: string | null): string | null {
  if (!ourPriceSar || !winningPriceSar) return null;
  try {
    const ours = new Decimal(ourPriceSar);
    const winner = new Decimal(winningPriceSar);
    if (winner.isZero()) return null;
    return ours.minus(winner).dividedBy(winner).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1);
  } catch {
    return null;
  }
}

export interface WinLossSummary {
  decided: number;
  won: number;
  lost: number;
  /** Won as a share of won plus lost, one decimal place; null before any bid is decided. */
  winRatePct: string | null;
  /** Null when hidden from a role that may not see prices. */
  wonValueSar: string | null;
  awaitingResult: number;
  /** Count of each loss reason across lost bids, most common first. */
  topLossReasons: Array<{ reason: LossReason; count: number }>;
}

export function summariseOutcomes(outcomes: Array<Pick<BidOutcome, 'result' | 'ourPriceSar' | 'lossReasons'>>): WinLossSummary {
  let won = 0;
  let lost = 0;
  let awaiting = 0;
  let wonValue = new Decimal(0);
  const reasons = new Map<LossReason, number>();
  for (const o of outcomes) {
    if (o.result === 'won') {
      won += 1;
      if (o.ourPriceSar) {
        try {
          wonValue = wonValue.plus(new Decimal(o.ourPriceSar));
        } catch {
          // A malformed stored amount is skipped rather than breaking the summary.
        }
      }
    } else if (o.result === 'lost') {
      lost += 1;
      for (const r of o.lossReasons) reasons.set(r, (reasons.get(r) ?? 0) + 1);
    } else if (o.result === 'submitted') {
      awaiting += 1;
    }
  }
  const decided = won + lost;
  return {
    decided,
    won,
    lost,
    winRatePct: decided === 0 ? null : new Decimal(won).dividedBy(decided).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1),
    wonValueSar: wonValue.toFixed(2),
    awaitingResult: awaiting,
    topLossReasons: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count || LOSS_REASONS.indexOf(a.reason) - LOSS_REASONS.indexOf(b.reason)),
  };
}

/** Stored loss reasons are a comma-separated list; unknown values are dropped. */
export function parseLossReasons(value: string | null | undefined): LossReason[] {
  if (!value) return [];
  const allowed = new Set<string>(LOSS_REASONS);
  const out: LossReason[] = [];
  for (const part of value.split(',')) {
    const r = part.trim();
    if (allowed.has(r) && !out.includes(r as LossReason)) out.push(r as LossReason);
  }
  return out;
}
