/**
 * Manpower costing (master prompt Part 7). Every figure is computed with decimal.js, rounded once at
 * the end of each line to 2 decimals (half up), and the totals are the sum of the rounded lines, so the
 * workbook, the proposal and the screen reconcile to the halala. Nothing here is computed by a model.
 *
 * Rates such as GOSI, housing and end-of-service are inputs. The defaults are the app's starting values
 * (the same as the BOQ engine's), not statements of law: each line says which values were left at the
 * default so a person confirms them for the employee's nationality, contract and the current rules.
 */
import Decimal from 'decimal.js';
import { z } from 'zod';

const Amount = z.string().trim().regex(/^\d{1,12}(\.\d{1,4})?$/, 'A positive amount with up to 4 decimals');
const Pct = z.string().trim().regex(/^\d{1,3}(\.\d{1,4})?$/, 'A percentage with up to 4 decimals');

export const MANPOWER_DEFAULTS = {
  housingPct: '25',
  transportMonthly: '0',
  otherAllowancesMonthly: '0',
  gosiEmployerPct: '11.75',
  iqamaPermitAnnual: '0',
  medicalAnnual: '0',
  eosbMonthsPerYear: '0.5',
  recruitmentOneOff: '0',
  overheadPct: '0',
  marginPct: '0',
} as const;
type DefaultKey = keyof typeof MANPOWER_DEFAULTS;

export const ManpowerRoleSchema = z.object({
  id: z.string().trim().min(1).max(60),
  title: z.string().trim().min(1).max(160),
  headcount: z.number().int().min(1).max(10000),
  months: Amount,
  basicSalaryMonthly: Amount,
  housingPct: Pct.optional(),
  transportMonthly: Amount.optional(),
  otherAllowancesMonthly: Amount.optional(),
  gosiEmployerPct: Pct.optional(),
  iqamaPermitAnnual: Amount.optional(),
  medicalAnnual: Amount.optional(),
  eosbMonthsPerYear: Pct.optional(),
  recruitmentOneOff: Amount.optional(),
  overheadPct: Pct.optional(),
  /** Margin on the selling price: sell = cost / (1 - margin). */
  marginPct: Pct.optional(),
  /** Requirement trace codes or clause this role answers. */
  sourceRef: z.string().trim().max(200).default(''),
});
export type ManpowerRole = z.infer<typeof ManpowerRoleSchema>;

export interface ManpowerLine {
  id: string;
  title: string;
  headcount: number;
  months: string;
  /** Per person per month. */
  monthlyGross: string;
  monthlyEmployerCosts: string;
  monthlyOverhead: string;
  monthlyCost: string;
  monthlySellRate: string;
  /** Whole line (all heads, all months, one-off recruitment included). */
  totalCost: string;
  totalSell: string;
  marginPct: string;
  defaultsUsed: DefaultKey[];
  sourceRef: string;
}

export interface ManpowerResult {
  lines: ManpowerLine[];
  totalCost: string;
  totalSell: string;
  marginPct: string;
  issues: Array<{ roleId: string; code: 'margin_too_high' | 'zero_salary' }>;
}

const d = (v: string | undefined, fallback: string) => new Decimal(v ?? fallback);
const money = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function computeManpower(roles: ManpowerRole[]): ManpowerResult {
  const lines: ManpowerLine[] = [];
  const issues: ManpowerResult['issues'] = [];
  for (const r of roles) {
    const defaultsUsed = (Object.keys(MANPOWER_DEFAULTS) as DefaultKey[]).filter((k) => r[k] === undefined);
    const basic = new Decimal(r.basicSalaryMonthly);
    if (basic.isZero()) issues.push({ roleId: r.id, code: 'zero_salary' });
    const housing = basic.times(d(r.housingPct, MANPOWER_DEFAULTS.housingPct)).div(100);
    const gross = basic.plus(housing).plus(d(r.transportMonthly, '0')).plus(d(r.otherAllowancesMonthly, '0'));
    const gosi = basic.plus(housing).times(d(r.gosiEmployerPct, MANPOWER_DEFAULTS.gosiEmployerPct)).div(100);
    // Same basis as the BOQ engine's computeKsaManpowerBurden: gross monthly pay.
    const eosb = gross.times(d(r.eosbMonthsPerYear, MANPOWER_DEFAULTS.eosbMonthsPerYear)).div(12);
    const employer = gosi
      .plus(d(r.iqamaPermitAnnual, '0').div(12))
      .plus(d(r.medicalAnnual, '0').div(12))
      .plus(eosb);
    const direct = gross.plus(employer);
    const overhead = direct.times(d(r.overheadPct, '0')).div(100);
    const monthlyCost = direct.plus(overhead);
    const margin = d(r.marginPct, '0').div(100);
    if (margin.gte(1)) {
      issues.push({ roleId: r.id, code: 'margin_too_high' });
      continue;
    }
    const monthlySell = money(monthlyCost.div(new Decimal(1).minus(margin)));
    const months = new Decimal(r.months);
    const heads = new Decimal(r.headcount);
    const recruitment = d(r.recruitmentOneOff, '0').times(heads);
    const totalCost = money(money(monthlyCost).times(heads).times(months).plus(recruitment));
    // Recruitment is recovered through the sell side with the same margin.
    const totalSell = money(monthlySell.times(heads).times(months).plus(recruitment.div(new Decimal(1).minus(margin))));
    lines.push({
      id: r.id,
      title: r.title,
      headcount: r.headcount,
      months: months.toString(),
      monthlyGross: money(gross).toFixed(2),
      monthlyEmployerCosts: money(employer).toFixed(2),
      monthlyOverhead: money(overhead).toFixed(2),
      monthlyCost: money(monthlyCost).toFixed(2),
      monthlySellRate: monthlySell.toFixed(2),
      totalCost: totalCost.toFixed(2),
      totalSell: totalSell.toFixed(2),
      marginPct: totalSell.isZero() ? '0.00' : money(totalSell.minus(totalCost).div(totalSell).times(100)).toFixed(2),
      defaultsUsed,
      sourceRef: r.sourceRef,
    });
  }
  const totalCost = lines.reduce((a, l) => a.plus(l.totalCost), new Decimal(0));
  const totalSell = lines.reduce((a, l) => a.plus(l.totalSell), new Decimal(0));
  return {
    lines,
    totalCost: totalCost.toFixed(2),
    totalSell: totalSell.toFixed(2),
    marginPct: totalSell.isZero() ? '0.00' : money(totalSell.minus(totalCost).div(totalSell).times(100)).toFixed(2),
    issues,
  };
}
