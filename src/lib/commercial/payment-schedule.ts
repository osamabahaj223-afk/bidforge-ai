/**
 * Payment schedule (master prompt Part 7). Percentages come from the tender or from a person, never
 * from a default: the schedule is built only from milestones someone entered or confirmed. Amounts are
 * decimal and reconcile exactly to the contract value: each milestone is rounded to 2 decimals and the
 * last one takes the remainder.
 */
import Decimal from 'decimal.js';
import { z } from 'zod';

const Pct = z.string().trim().regex(/^\d{1,3}(\.\d{1,4})?$/, 'A percentage with up to 4 decimals');

export const MilestoneSchema = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(200),
  pct: Pct,
  /** When it is paid: on signing, on delivery of X, monthly in arrears… in the person's words. */
  trigger: z.string().trim().max(200).default(''),
  /** Clause or file and page it comes from; empty when a person entered it without a source. */
  sourceRef: z.string().trim().max(200).default(''),
  origin: z.enum(['user', 'detected', 'confirmed']).default('user'),
});
export type Milestone = z.infer<typeof MilestoneSchema>;

export const PaymentTermsSchema = z.object({
  milestones: z.array(MilestoneSchema).max(60).default([]),
  advancePct: Pct.nullable().default(null),
  retentionPct: Pct.nullable().default(null),
  paymentDays: z.number().int().min(0).max(365).nullable().default(null),
});
export type PaymentTerms = z.infer<typeof PaymentTermsSchema>;

export interface ScheduledMilestone extends Milestone {
  gross: string;
  retention: string;
  advanceRecovery: string;
  net: string;
}

export interface PaymentScheduleResult {
  contractValue: string;
  milestones: ScheduledMilestone[];
  advance: string;
  totalPct: string;
  issues: Array<{ code: 'pct_not_100' | 'no_milestones' | 'unconfirmed_detected' | 'pct_over_100'; args?: string[] }>;
}

const money = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/**
 * Splits the contract value over the milestones. An advance is paid first and recovered pro rata from
 * each milestone; retention is held back from each milestone. Gross amounts always add up to the
 * contract value, and nets add up to the value less the advance and the retention.
 */
export function buildPaymentSchedule(contractValue: string, terms: PaymentTerms): PaymentScheduleResult {
  const value = new Decimal(contractValue);
  const issues: PaymentScheduleResult['issues'] = [];
  const totalPct = terms.milestones.reduce((a, m) => a.plus(m.pct), new Decimal(0));
  if (terms.milestones.length === 0) issues.push({ code: 'no_milestones' });
  else if (totalPct.gt(100)) issues.push({ code: 'pct_over_100', args: [totalPct.toString()] });
  else if (!totalPct.eq(100)) issues.push({ code: 'pct_not_100', args: [totalPct.toString()] });
  const detected = terms.milestones.filter((m) => m.origin === 'detected').map((m) => m.label);
  if (detected.length) issues.push({ code: 'unconfirmed_detected', args: detected });

  const advance = money(value.times(terms.advancePct ?? '0').div(100));
  const retentionRate = new Decimal(terms.retentionPct ?? '0').div(100);
  const out: ScheduledMilestone[] = [];
  const scheduled = money(value.times(totalPct).div(100));
  // The advance is recovered in proportion to each milestone's share of what is scheduled.
  const toRecover = totalPct.isZero() ? new Decimal(0) : money(advance.times(Decimal.min(totalPct, 100)).div(100));
  let grossSoFar = new Decimal(0);
  let recoveredSoFar = new Decimal(0);
  terms.milestones.forEach((m, i) => {
    const last = i === terms.milestones.length - 1;
    // The last milestone takes the remainder, so the columns add up exactly.
    const gross = last ? scheduled.minus(grossSoFar) : money(value.times(m.pct).div(100));
    const recovery = last ? toRecover.minus(recoveredSoFar) : money(toRecover.times(m.pct).div(totalPct));
    const retention = money(gross.times(retentionRate));
    grossSoFar = grossSoFar.plus(gross);
    recoveredSoFar = recoveredSoFar.plus(recovery);
    out.push({
      ...m,
      gross: gross.toFixed(2),
      retention: retention.toFixed(2),
      advanceRecovery: recovery.toFixed(2),
      net: gross.minus(retention).minus(recovery).toFixed(2),
    });
  });
  return { contractValue: money(value).toFixed(2), milestones: out, advance: advance.toFixed(2), totalPct: totalPct.toString(), issues };
}

export interface DetectedTerm {
  kind: 'advance' | 'retention' | 'milestone' | 'payment_days';
  value: string;
  excerpt: string;
}

const AR_DIGITS: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '٫': '.' };
const latin = (s: string) => s.replace(/[٠-٩٫]/g, (c) => AR_DIGITS[c] ?? c);

/**
 * Reads percentages and payment periods from a payment clause, with the words around them, so a
 * person can confirm them. It never fills the schedule by itself.
 */
export function detectPaymentTerms(clauseText: string): DetectedTerm[] {
  const text = latin(clauseText).replace(/\s+/g, ' ');
  const out: DetectedTerm[] = [];
  // The sentence a figure stands in decides what it is, so a nearby sentence does not colour it.
  const around = (i: number, len: number) => {
    const start = Math.max(text.lastIndexOf('. ', i) + 1, text.lastIndexOf('؛', i) + 1, 0);
    const stops = ['. ', '؛'].map((p) => text.indexOf(p, i + len)).filter((x) => x !== -1);
    const end = stops.length ? Math.min(...stops) + 1 : text.length;
    return text.slice(start, Math.min(end, start + 300)).trim();
  };
  for (const m of text.matchAll(/(\d{1,3}(?:\.\d{1,2})?)\s*(?:%|٪|per ?cent|بالمائة|في المائة)/gi)) {
    const ctx = around(m.index!, m[0].length).toLowerCase();
    const pct = m[1]!;
    const kind: DetectedTerm['kind'] = /advance|down ?payment|دفعة مقدمة|الدفعة المقدمة/.test(ctx)
      ? 'advance'
      : /retention|retain|محتجز|الاحتجاز|ضمان الأعمال/.test(ctx)
        ? 'retention'
        : 'milestone';
    out.push({ kind, value: pct, excerpt: around(m.index!, m[0].length) });
  }
  for (const m of text.matchAll(/(\d{1,3})\s*(?:calendar |working )?(?:days|يوم(?:ًا|ا)?|أيام)/gi)) {
    const ctx = around(m.index!, m[0].length).toLowerCase();
    if (/pay|invoice|صرف|دفع|سداد|فاتورة|المستخلص/.test(ctx)) out.push({ kind: 'payment_days', value: m[1]!, excerpt: around(m.index!, m[0].length) });
  }
  return out;
}
