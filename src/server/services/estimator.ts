import Decimal from 'decimal.js';
import { sectionFigures, type SectionFigures } from '@/lib/commercial/boq-sections';

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export interface EstimateLineInput {
  id: string;
  roleCode: string;
  roleName: string;
  quantity: string;
  unit: 'day' | 'hour' | 'unit' | 'milestone';
  unitSellRate: string;
  unitCostRate: string;
  discountPct: string;
  sourceRef: string;
  /** Where the cost rate came from. Set by the server, never trusted from the client. */
  costSource?: 'rate_card' | 'supplier_quote' | 'manual';
  /** The stored supplier quote the cost was taken from (costSource 'supplier_quote'). */
  supplierQuoteId?: string | null;
  /** BOQ section heading the line sits under (D-047). Never affects the figures. */
  section?: string;
}

export interface TaxProfileInput {
  profileName: string;
  vatEnabled: boolean;
  vatRatePct: string;
  withholdingTaxPct: string;
  requiresConfirmation: boolean;
}

export interface ComputedEstimateLine extends EstimateLineInput {
  grossSell: string;
  lineDiscount: string;
  netSell: string;
  lineCost: string;
}

export interface ComputedEstimateResult {
  lineItems: ComputedEstimateLine[];
  /** Totals per BOQ section, in order; one untitled entry when the lines have no headings. */
  sections: SectionFigures[];
  subtotal: string;
  discountTotal: string;
  taxableAmount: string;
  taxAmount: string;
  /** Informational only: withholding tax the customer may deduct at payment. Not part of the price. */
  withholdingTaxAmount: string;
  totalPrice: string;
  deliveryCost: string;
  grossMarginPct: string;
  markupPct: string;
  marginFloorPct: string;
  belowFloor: boolean;
  requiresConfirmation: boolean;
}

/**
 * Deterministic server-side pricing, tax, gross margin, and markup calculation.
 * Gross margin = (Net Selling Price - Delivery Cost) / Net Selling Price * 100
 * Markup       = (Net Selling Price - Delivery Cost) / Delivery Cost * 100
 */
export function calculateEstimate(params: {
  lineItems: EstimateLineInput[];
  overallDiscountPct: string;
  taxProfile: TaxProfileInput;
  marginFloorPct: string;
}): ComputedEstimateResult {
  // Every line amount is rounded to the cent first and totals are sums of those rounded
  // amounts, so the printed lines always add up exactly to the printed subtotal and total.
  const cents = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const pct = (raw: string | undefined, label: string) => {
    const v = new Decimal(raw || '0');
    if (!v.isFinite() || v.isNegative() || v.greaterThan(100)) {
      throw new Error(`${label} must be between 0% and 100%`);
    }
    return v;
  };

  let subtotal = new Decimal(0);
  let lineDiscountSum = new Decimal(0);
  let deliveryCost = new Decimal(0);

  const computedLines: ComputedEstimateLine[] = params.lineItems.map((item) => {
    const qty = new Decimal(item.quantity);
    const sellRate = new Decimal(item.unitSellRate);
    const costRate = new Decimal(item.unitCostRate);
    const lineDiscPct = new Decimal(item.discountPct || '0');

    if (qty.isNegative() || sellRate.isNegative() || costRate.isNegative()) {
      throw new Error(`Negative quantities or rates are not permitted (line ${item.id})`);
    }
    if (lineDiscPct.isNegative() || lineDiscPct.greaterThan(100)) {
      throw new Error(`Line discount must be between 0% and 100% (line ${item.id})`);
    }

    const grossSell = cents(qty.mul(sellRate));
    const lineDiscount = cents(grossSell.mul(lineDiscPct).div(100));
    const netSell = grossSell.minus(lineDiscount);
    const lineCost = cents(qty.mul(costRate));

    subtotal = subtotal.plus(grossSell);
    lineDiscountSum = lineDiscountSum.plus(lineDiscount);
    deliveryCost = deliveryCost.plus(lineCost);

    return {
      ...item,
      grossSell: grossSell.toFixed(2),
      lineDiscount: lineDiscount.toFixed(2),
      netSell: netSell.toFixed(2),
      lineCost: lineCost.toFixed(2),
    };
  });

  const overallDiscPct = new Decimal(params.overallDiscountPct || '0');
  if (overallDiscPct.isNegative() || overallDiscPct.greaterThan(100)) {
    throw new Error('Overall discount must be between 0% and 100%');
  }

  const afterLineDiscounts = subtotal.minus(lineDiscountSum);
  const overallDiscount = cents(afterLineDiscounts.mul(overallDiscPct).div(100));
  const totalDiscount = lineDiscountSum.plus(overallDiscount);
  const taxableAmount = afterLineDiscounts.minus(overallDiscount);

  const vatRate = params.taxProfile.vatEnabled ? pct(params.taxProfile.vatRatePct, 'VAT rate') : new Decimal(0);
  const taxAmount = cents(taxableAmount.mul(vatRate).div(100));
  const totalPrice = taxableAmount.plus(taxAmount);
  const withholdingRate = pct(params.taxProfile.withholdingTaxPct, 'Withholding tax rate');
  const withholdingTaxAmount = cents(taxableAmount.mul(withholdingRate).div(100));

  // Gross margin is computed on pre-tax net selling price vs delivery cost.
  const grossProfit = taxableAmount.minus(deliveryCost);
  // With no revenue there is no margin to speak of: a fully discounted bid that still carries
  // delivery cost is a 100% loss, not "0% margin".
  const grossMarginRaw = taxableAmount.isZero()
    ? deliveryCost.isZero()
      ? new Decimal(0)
      : new Decimal(-100)
    : grossProfit.div(taxableAmount).mul(100);
  // Compare what is displayed: a margin shown as 22.00% must not be flagged below a 22.00% floor.
  const grossMarginPct = grossMarginRaw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const markupPct = deliveryCost.isZero()
    ? new Decimal(0)
    : grossProfit.div(deliveryCost).mul(100);

  const floor = new Decimal(params.marginFloorPct);
  if (!floor.isFinite() || floor.isNegative() || floor.greaterThan(100)) {
    throw new Error('Margin floor must be between 0% and 100%');
  }
  // Losing money is always below floor, even when the configured floor is 0%.
  const belowFloor = grossMarginPct.lessThan(floor) || grossProfit.isNegative();

  return {
    lineItems: computedLines,
    sections: sectionFigures(computedLines),
    subtotal: subtotal.toFixed(2),
    discountTotal: totalDiscount.toFixed(2),
    taxableAmount: taxableAmount.toFixed(2),
    taxAmount: taxAmount.toFixed(2),
    withholdingTaxAmount: withholdingTaxAmount.toFixed(2),
    totalPrice: totalPrice.toFixed(2),
    deliveryCost: deliveryCost.toFixed(2),
    grossMarginPct: grossMarginPct.toFixed(2),
    markupPct: markupPct.toFixed(2),
    marginFloorPct: floor.toFixed(2),
    belowFloor,
    requiresConfirmation: params.taxProfile.requiresConfirmation,
  };
}
