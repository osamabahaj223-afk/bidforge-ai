import Decimal from 'decimal.js';
import type { BoqItemRecord } from './boq';

export interface CostBreakdownSummary {
  materials: string;
  labour: string;
  equipment: string;
  subcontractors: string;
  logistics: string;
  directCost: string;
  overheads: string;
  contingency: string;
  riskAllowance: string;
  totalCost: string;
}

export interface MarginScenarioRow {
  targetGrossMarginPct: string;
  equivalentMarkupPct: string;
  sellingPriceExclVat: string;
  grossProfit: string;
  vatAmount: string;
  sellingPriceInclVat: string;
}

function dec(val: string | number | null | undefined): Decimal {
  try {
    const clean = String(val ?? '0').replace(/,/g, '').trim();
    return clean ? new Decimal(clean) : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

export function computeCostBreakdown(items: BoqItemRecord[]): CostBreakdownSummary {
  let materials = new Decimal(0);
  let labour = new Decimal(0);
  let equipment = new Decimal(0);
  let subcontractors = new Decimal(0);
  let logistics = new Decimal(0);
  let overheads = new Decimal(0);
  let contingency = new Decimal(0);
  let riskAllowance = new Decimal(0);

  for (const item of items) {
    materials = materials.plus(dec(item.materialCost));
    labour = labour.plus(dec(item.labourCost));
    equipment = equipment.plus(dec(item.equipmentCost));
    subcontractors = subcontractors.plus(dec(item.subcontractorCost));
    logistics = logistics.plus(dec(item.logisticsCost));
    overheads = overheads.plus(dec(item.overheads));
    contingency = contingency.plus(dec(item.contingency));
    riskAllowance = riskAllowance.plus(dec(item.riskAllowance));
  }

  const directCost = materials.plus(labour).plus(equipment).plus(subcontractors).plus(logistics);
  const totalCost = directCost.plus(overheads).plus(contingency).plus(riskAllowance);

  return {
    materials: materials.toFixed(2),
    labour: labour.toFixed(2),
    equipment: equipment.toFixed(2),
    subcontractors: subcontractors.toFixed(2),
    logistics: logistics.toFixed(2),
    directCost: directCost.toFixed(2),
    overheads: overheads.toFixed(2),
    contingency: contingency.toFixed(2),
    riskAllowance: riskAllowance.toFixed(2),
    totalCost: totalCost.toFixed(2),
  };
}

export function computeMarginScenarios(
  totalCostInput: string,
  vatPctInput = '15',
  targetMarginsPct: string[] = ['5', '7.5', '10', '15', '20']
): MarginScenarioRow[] {
  const totalCost = dec(totalCostInput);
  const vatRate = dec(vatPctInput).div(100);

  return targetMarginsPct.map((marginStr) => {
    const marginPct = dec(marginStr);
    const marginRatio = marginPct.div(100);
    if (marginRatio.gte(1) || marginRatio.lt(0)) {
      throw new Error(`Invalid target gross margin percentage: ${marginStr}`);
    }

    // Gross Margin formula: Selling Price = Total Cost / (1 - Target Gross Margin)
    const sellingPrice = totalCost.gt(0)
      ? totalCost.div(new Decimal(1).minus(marginRatio)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0);
    const grossProfit = sellingPrice.minus(totalCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const markupPct = totalCost.gt(0)
      ? grossProfit.div(totalCost).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0);
    const vatAmount = sellingPrice.times(vatRate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const sellingInclVat = sellingPrice.plus(vatAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    return {
      targetGrossMarginPct: marginPct.toFixed(1),
      equivalentMarkupPct: markupPct.toFixed(2),
      sellingPriceExclVat: sellingPrice.toFixed(2),
      grossProfit: grossProfit.toFixed(2),
      vatAmount: vatAmount.toFixed(2),
      sellingPriceInclVat: sellingInclVat.toFixed(2),
    };
  });
}
