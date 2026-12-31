import Decimal from 'decimal.js';
import { normalizeSectionTitle } from './boq-sections';

/**
 * Turns the cost lines of a supplier quotation into selling prices, with the margin the bid team
 * chooses. Pure and deterministic (decimal.js, no floating point), so the screen's preview and the
 * server's saved figures always agree. The server recomputes everything on apply and again when the
 * estimate is saved (AGENTS.md section 3.3).
 *
 * Margin can be given three ways:
 * - markup_pct: a percentage added on top of cost. Cost 100 at 20% sells at 120.
 * - margin_pct: the share of the selling price that is profit (gross margin). Cost 100 at 20% sells at 125.
 * - amount:     a fixed profit amount in the bid currency. Set for the whole quote, it is shared
 *               across the lines by their cost; set on one line, it is that line's profit.
 */

export type MarginMode = 'markup_pct' | 'margin_pct' | 'amount';

export interface MarginSetting {
  mode: MarginMode;
  value: string;
}

export interface QuotePricingLineInput {
  id: string;
  quantity: string;
  /** Price per unit as printed on the quote, in the quote's currency. */
  unitCost: string;
  /** A margin for this line only; when absent the quote-wide margin applies. */
  margin?: MarginSetting | null;
}

export interface QuotePricingInput {
  lines: QuotePricingLineInput[];
  margin: MarginSetting;
  /** Bid-currency units per one quote-currency unit. "1" when the quote is in the bid currency. */
  exchangeRate: string;
  /** When the quote's prices include VAT, the VAT is taken out so cost is before VAT. */
  pricesIncludeVat: boolean;
  /** VAT rate printed on (or assumed for) the quote, used only to take VAT out of VAT-inclusive prices. */
  quoteVatPct: string;
  /** VAT the bid adds on its own selling price (the tenant's tax profile). 0 when VAT is off. */
  bidVatPct: string;
}

export interface QuotePricingLine {
  id: string;
  quantity: string;
  /** Cost per unit in the bid currency, before VAT. Up to 4 decimals. */
  unitCost: string;
  /** Selling price per unit in the bid currency, before VAT. 2 decimals. */
  unitSell: string;
  lineCost: string;
  lineSell: string;
  profit: string;
  /** Gross margin of this line: profit / selling price. */
  marginPct: string;
  /** Markup of this line: profit / cost. */
  markupPct: string;
}

export interface QuotePricingResult {
  lines: QuotePricingLine[];
  totalCost: string;
  totalSell: string;
  totalProfit: string;
  marginPct: string;
  markupPct: string;
  /** VAT on the selling total at the bid's VAT rate. Shown for information; the estimate adds it on save. */
  vatAmount: string;
  totalWithVat: string;
}

export class QuotePricingError extends Error {}

const DEC = /^\d+(\.\d{1,6})?$/;

function dec(raw: string | undefined | null, label: string, opts: { allowZero?: boolean; max?: number } = {}): Decimal {
  const s = String(raw ?? '').trim();
  if (!DEC.test(s)) throw new QuotePricingError(`${label} must be a number such as 12.5`);
  const d = new Decimal(s);
  if (!opts.allowZero && d.isZero()) throw new QuotePricingError(`${label} must be more than 0`);
  if (opts.max !== undefined && d.greaterThan(opts.max)) throw new QuotePricingError(`${label} must be at most ${opts.max}`);
  return d;
}

const cents = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const fourDp = (d: Decimal) => d.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

/** 4 decimals, with trailing zeros past the second dropped: 12.5000 → 12.50, 12.3450 → 12.345. */
function trimCost(d: Decimal): string {
  return d.toFixed(4).replace(/(\.\d{2}\d*?)0+$/, '$1');
}

function pctOf(part: Decimal, whole: Decimal): string {
  return whole.isZero() ? '0.00' : cents(part.div(whole).mul(100)).toFixed(2);
}

/** Cost per unit in the bid currency, before VAT, to 4 decimals. */
export function unitCostInBidCurrency(args: {
  unitCost: string;
  exchangeRate: string;
  pricesIncludeVat: boolean;
  quoteVatPct: string;
}): string {
  const cost = dec(args.unitCost, 'Unit cost', { allowZero: true });
  const rate = dec(args.exchangeRate, 'Exchange rate');
  let exVat = cost;
  if (args.pricesIncludeVat) {
    const vat = dec(args.quoteVatPct || '0', 'Quote VAT rate', { allowZero: true, max: 100 });
    exVat = cost.div(vat.div(100).plus(1));
  }
  return fourDp(exVat.mul(rate)).toFixed(4);
}

/**
 * Prices every line. Throws QuotePricingError with a plain message when an input is not usable
 * (for example a gross margin of 100% or more, which has no selling price).
 */
export function priceQuoteLines(input: QuotePricingInput): QuotePricingResult {
  const checkMargin = (m: MarginSetting, label: string) => {
    if (m.mode === 'margin_pct') {
      const v = dec(m.value || '0', `${label} gross margin`, { allowZero: true });
      if (v.greaterThanOrEqualTo(100)) throw new QuotePricingError(`${label} gross margin must be below 100%`);
    } else if (m.mode === 'markup_pct') {
      dec(m.value || '0', `${label} markup`, { allowZero: true, max: 1000 });
    } else {
      dec(m.value || '0', `${label} margin amount`, { allowZero: true });
    }
  };
  checkMargin(input.margin, 'The');
  const bidVat = dec(input.bidVatPct || '0', 'VAT rate', { allowZero: true, max: 100 });

  const base = input.lines.map((l, i) => {
    if (l.margin) checkMargin(l.margin, `Line ${i + 1}`);
    const qty = dec(l.quantity, `Line ${i + 1} quantity`);
    const unitCost = new Decimal(
      unitCostInBidCurrency({
        unitCost: l.unitCost,
        exchangeRate: input.exchangeRate,
        pricesIncludeVat: input.pricesIncludeVat,
        quoteVatPct: input.quoteVatPct,
      })
    );
    return { line: l, qty, unitCost, lineCost: cents(qty.mul(unitCost)) };
  });

  // A quote-wide amount is shared across the lines that use it, by their cost.
  const sharing = base.filter((b) => !b.line.margin && input.margin.mode === 'amount');
  const sharedCost = sharing.reduce((s, b) => s.plus(b.lineCost), new Decimal(0));
  const sharedAmount = input.margin.mode === 'amount' ? new Decimal(input.margin.value || '0') : new Decimal(0);
  let amountLeft = sharedAmount;
  const lastSharing = sharing[sharing.length - 1];

  const lines: QuotePricingLine[] = base.map((b) => {
    const m = b.line.margin ?? input.margin;
    const v = new Decimal(m.value || '0');
    let unitSell: Decimal;
    if (m.mode === 'markup_pct') {
      unitSell = b.unitCost.mul(v.div(100).plus(1));
    } else if (m.mode === 'margin_pct') {
      unitSell = b.unitCost.div(new Decimal(1).minus(v.div(100)));
    } else {
      let lineAmount: Decimal;
      if (b.line.margin) lineAmount = v;
      else if (b === lastSharing) lineAmount = amountLeft;
      else {
        lineAmount = sharedCost.isZero()
          ? cents(sharedAmount.div(sharing.length))
          : cents(sharedAmount.mul(b.lineCost).div(sharedCost));
        amountLeft = amountLeft.minus(lineAmount);
      }
      unitSell = b.lineCost.plus(lineAmount).div(b.qty);
    }
    const unitSellRounded = cents(unitSell);
    const lineSell = cents(b.qty.mul(unitSellRounded));
    const profit = lineSell.minus(b.lineCost);
    return {
      id: b.line.id,
      quantity: b.qty.toString(),
      unitCost: trimCost(b.unitCost),
      unitSell: unitSellRounded.toFixed(2),
      lineCost: b.lineCost.toFixed(2),
      lineSell: lineSell.toFixed(2),
      profit: profit.toFixed(2),
      marginPct: pctOf(profit, lineSell),
      markupPct: pctOf(profit, b.lineCost),
    };
  });

  const totalCost = lines.reduce((s, l) => s.plus(l.lineCost), new Decimal(0));
  const totalSell = lines.reduce((s, l) => s.plus(l.lineSell), new Decimal(0));
  const totalProfit = totalSell.minus(totalCost);
  const vatAmount = cents(totalSell.mul(bidVat).div(100));

  return {
    lines,
    totalCost: totalCost.toFixed(2),
    totalSell: totalSell.toFixed(2),
    totalProfit: totalProfit.toFixed(2),
    marginPct: pctOf(totalProfit, totalSell),
    markupPct: pctOf(totalProfit, totalCost),
    vatAmount: vatAmount.toFixed(2),
    totalWithVat: totalSell.plus(vatAmount).toFixed(2),
  };
}

/** Maps a quote's unit word onto the estimate's units. */
export function estimateUnitFor(raw: string): 'day' | 'hour' | 'unit' | 'milestone' {
  const u = (raw ?? '').trim().toLowerCase();
  if (/^(day|days|man-?days?|يوم|أيام)$/.test(u)) return 'day';
  if (/^(hour|hours|hrs?|man-?hours?|ساعة|ساعات)$/.test(u)) return 'hour';
  if (/^(ls|l\.s\.?|lump\s*sum|lot|job|milestone|package|مقطوعية|دفعة|مرحلة)$/.test(u)) return 'milestone';
  return 'unit';
}

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !/^(the|and|for|with|of|supply|installation|install|item|nos|pcs|unit|units|من|في|على|توريد|تركيب)$/.test(w))
  );
}

/**
 * Suggests which existing estimate line a quote line prices, by shared words in the two
 * descriptions. Returns the line id, or null when nothing is a clear match (the quote line then
 * becomes a new estimate line). Each estimate line is suggested for at most one quote line.
 */
export function suggestEstimateTargets(
  quoteLines: Array<{ id: string; description: string }>,
  estimateLines: Array<{ id: string; roleName: string }>
): Record<string, string | null> {
  const scored: Array<{ q: string; e: string; score: number }> = [];
  const eWords = estimateLines.map((e) => ({ id: e.id, w: words(e.roleName) }));
  for (const q of quoteLines) {
    const qw = words(q.description);
    if (qw.size === 0) continue;
    for (const e of eWords) {
      if (e.w.size === 0) continue;
      let shared = 0;
      for (const w of qw) if (e.w.has(w)) shared++;
      const score = shared / Math.min(qw.size, e.w.size);
      if (shared >= 2 || (shared === 1 && score >= 1)) scored.push({ q: q.id, e: e.id, score: score + shared / 100 });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const out: Record<string, string | null> = Object.fromEntries(quoteLines.map((q) => [q.id, null]));
  const used = new Set<string>();
  for (const s of scored) {
    if (s.score < 0.5 || out[s.q] || used.has(s.e)) continue;
    out[s.q] = s.e;
    used.add(s.e);
  }
  return out;
}

export interface QuotedEstimateLine {
  supplierQuoteId: string;
  targetLineId: string | null;
  itemCode: string;
  description: string;
  quantity: string;
  unit: string;
  unitCostRate: string;
  unitSellRate: string;
  sourceRef: string;
  /** Heading the line sat under on the quotation; new estimate lines are grouped under it (D-047). */
  section?: string;
}

interface MergeableLine {
  id: string;
  roleCode: string;
  roleName: string;
  quantity: string;
  unit: string;
  unitSellRate: string;
  unitCostRate: string;
  discountPct: string;
  sourceRef: string;
  supplierQuoteId?: string | null;
  costSource?: 'rate_card' | 'supplier_quote' | 'manual';
  section?: string;
}

/**
 * Puts priced quote lines into the estimate. A line aimed at an existing estimate line keeps that
 * line's name and quantity (what the tender asks for) and takes the quote's unit cost and the new
 * selling price; any other line is added at the end with the quote's quantity.
 */
export function mergeQuotedLines<T extends MergeableLine>(current: T[], quoted: QuotedEstimateLine[], idSeed: string): T[] {
  const byTarget = new Map(quoted.filter((q) => q.targetLineId).map((q) => [q.targetLineId!, q]));
  const next = current.map((line) => {
    const q = byTarget.get(line.id);
    if (!q) return line;
    return {
      ...line,
      unitCostRate: q.unitCostRate,
      unitSellRate: q.unitSellRate,
      sourceRef: q.sourceRef,
      supplierQuoteId: q.supplierQuoteId,
      costSource: undefined,
    };
  });
  const existingCodes = new Set(next.map((l) => l.roleCode));
  let n = 0;
  for (const q of quoted) {
    if (q.targetLineId && current.some((l) => l.id === q.targetLineId)) continue;
    n += 1;
    let code = q.itemCode ? `Q-${q.itemCode}`.slice(0, 60) : `QUOTE-${String(n).padStart(3, '0')}`;
    while (existingCodes.has(code)) code = `${code.slice(0, 54)}-${n}`;
    existingCodes.add(code);
    next.push({
      id: `quote_${idSeed}_${n}`,
      roleCode: code,
      roleName: q.description.slice(0, 120),
      quantity: q.quantity,
      unit: q.unit,
      unitSellRate: q.unitSellRate,
      unitCostRate: q.unitCostRate,
      discountPct: '0',
      sourceRef: q.sourceRef,
      supplierQuoteId: q.supplierQuoteId,
      ...(normalizeSectionTitle(q.section) ? { section: normalizeSectionTitle(q.section) } : {}),
    } as T);
  }
  return next;
}
