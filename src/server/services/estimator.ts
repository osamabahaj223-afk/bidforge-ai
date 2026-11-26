import Decimal from 'decimal.js';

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
  subtotal: string;
  discountTotal: string;
  taxableAmount: string;
  taxAmount: string;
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
function parsePositiveDecimal(raw: string, fieldName: string, lineId: string): Decimal {
  try {
    const val = new Decimal(raw);
    if (!val.isFinite()) {
      throw new Error(`${fieldName} must be finite (line ${lineId})`);
    }
    return val;
  } catch {
    throw new Error(`Invalid decimal value for ${fieldName} (line ${lineId})`);
  }
}

export function calculateEstimate(params: {
  lineItems: EstimateLineInput[];
  overallDiscountPct: string;
  taxProfile: TaxProfileInput;
  marginFloorPct: string;
}): ComputedEstimateResult {
  if (!params.lineItems || params.lineItems.length === 0) {
    throw new Error('At least one estimate line item is required');
  }

  let subtotal = new Decimal(0);
  let lineDiscountSum = new Decimal(0);
  let deliveryCost = new Decimal(0);

  const computedLines: ComputedEstimateLine[] = params.lineItems.map((item) => {
    const qty = parsePositiveDecimal(item.quantity, 'quantity', item.id);
    const sellRate = parsePositiveDecimal(item.unitSellRate, 'unitSellRate', item.id);
    const costRate = parsePositiveDecimal(item.unitCostRate, 'unitCostRate', item.id);
    const lineDiscPct = parsePositiveDecimal(item.discountPct || '0', 'discountPct', item.id);

    if (qty.isNegative() || sellRate.isNegative() || costRate.isNegative()) {
      throw new Error(`Negative quantities or rates are not permitted (line ${item.id})`);
    }
    if (lineDiscPct.isNegative() || lineDiscPct.greaterThan(100)) {
      throw new Error(`Line discount must be between 0% and 100% (line ${item.id})`);
    }

    const grossSell = qty.mul(sellRate);
    const lineDiscount = grossSell.mul(lineDiscPct).div(100);
    const netSell = grossSell.minus(lineDiscount);
    const lineCost = qty.mul(costRate);

    subtotal = subtotal.plus(grossSell);
    lineDiscountSum = lineDiscountSum.plus(lineDiscount);
    deliveryCost = deliveryCost.plus(lineCost);

    return {
      ...item,
      unitCostRate: costRate.toFixed(2),
      grossSell: grossSell.toFixed(2),
      lineDiscount: lineDiscount.toFixed(2),
      netSell: netSell.toFixed(2),
      lineCost: lineCost.toFixed(2),
    };
  });

  const overallDiscPct = new Decimal(params.overallDiscountPct || '0');
  if (!overallDiscPct.isFinite() || overallDiscPct.isNegative() || overallDiscPct.greaterThan(100)) {
    throw new Error('Overall discount must be between 0% and 100%');
  }

  const afterLineDiscounts = subtotal.minus(lineDiscountSum);
  const overallDiscount = afterLineDiscounts.mul(overallDiscPct).div(100);
  const totalDiscount = lineDiscountSum.plus(overallDiscount).toDecimalPlaces(2);
  const taxableAmount = afterLineDiscounts.minus(overallDiscount).toDecimalPlaces(2);

  const vatRate = params.taxProfile.vatEnabled
    ? new Decimal(params.taxProfile.vatRatePct || '0')
    : new Decimal(0);
  if (!vatRate.isFinite() || vatRate.isNegative() || vatRate.greaterThan(100)) {
    throw new Error('Tax VAT rate must be between 0% and 100%');
  }
  const taxAmount = taxableAmount.mul(vatRate).div(100).toDecimalPlaces(2);
  const totalPrice = taxableAmount.plus(taxAmount).toDecimalPlaces(2);

  // Gross margin is computed on pre-tax net selling price vs server-trusted delivery cost.
  // When taxableAmount is zero but deliveryCost > 0 (e.g., 100% discount), margin is -100% and strictly below floor.
  const grossProfit = taxableAmount.minus(deliveryCost);
  const grossMarginPct = taxableAmount.isZero()
    ? deliveryCost.greaterThan(0)
      ? new Decimal(-100)
      : new Decimal(0)
    : grossProfit.div(taxableAmount).mul(100);

  const markupPct = deliveryCost.isZero()
    ? new Decimal(0)
    : grossProfit.div(deliveryCost).mul(100);

  const floor = new Decimal(params.marginFloorPct);
  const belowFloor = grossMarginPct.lessThan(floor);

  return {
    lineItems: computedLines,
    subtotal: subtotal.toFixed(2),
    discountTotal: totalDiscount.toFixed(2),
    taxableAmount: taxableAmount.toFixed(2),
    taxAmount: taxAmount.toFixed(2),
    totalPrice: totalPrice.toFixed(2),
    deliveryCost: deliveryCost.toFixed(2),
    grossMarginPct: grossMarginPct.toFixed(2),
    markupPct: markupPct.toFixed(2),
    marginFloorPct: floor.toFixed(2),
    belowFloor,
    requiresConfirmation: params.taxProfile.requiresConfirmation,
  };
}
