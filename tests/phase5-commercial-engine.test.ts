import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import Decimal from 'decimal.js';
import { GET as getModel, PUT as putModel } from '@/app/api/bids/[id]/commercial-model/route';
import { GET as exportXlsx } from '@/app/api/bids/[id]/boq/export-xlsx/route';
import { computeManpower, type ManpowerRole } from '@/lib/commercial/manpower';
import { buildPaymentSchedule, detectPaymentTerms } from '@/lib/commercial/payment-schedule';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const base = `http://localhost:3000/api/bids/${BID}`;
const params = { params: Promise.resolve({ id: BID }) };

const engineer: ManpowerRole = {
  id: 'r1',
  title: 'Senior Network Engineer',
  headcount: 2,
  months: '12',
  basicSalaryMonthly: '12000',
  housingPct: '25',
  transportMonthly: '1000',
  gosiEmployerPct: '11.75',
  iqamaPermitAnnual: '0',
  medicalAnnual: '6000',
  eosbMonthsPerYear: '0.5',
  overheadPct: '10',
  marginPct: '20',
  sourceRef: 'TR-001',
};

describe('Phase 5: manpower costing', () => {
  it('builds the monthly cost and price from salary, allowances and employer costs, exactly', () => {
    const r = computeManpower([engineer]);
    const l = r.lines[0]!;
    // gross = 12000 + 3000 housing + 1000 transport = 16000
    expect(l.monthlyGross).toBe('16000.00');
    // employer = GOSI 11.75% of 15000 (1762.50) + medical 500 + EOSB 16000*0.5/12 (666.666…) = 2929.17
    expect(l.monthlyEmployerCosts).toBe('2929.17');
    // overhead 10% of 18929.1666… = 1892.92; cost 20822.08; sell = cost / 0.8 = 26027.60
    expect(l.monthlyOverhead).toBe('1892.92');
    expect(l.monthlyCost).toBe('20822.08');
    expect(l.monthlySellRate).toBe('26027.60');
    expect(l.totalSell).toBe(new Decimal('26027.60').times(24).toFixed(2));
    expect(l.defaultsUsed).toEqual(['otherAllowancesMonthly', 'recruitmentOneOff']);
  });

  it('totals are the sum of the rounded lines and flag what was left at the default', () => {
    const r = computeManpower([engineer, { id: 'r2', title: 'Helpdesk Technician', headcount: 3, months: '12', basicSalaryMonthly: '4000.33', sourceRef: '' }]);
    expect(r.totalSell).toBe(new Decimal(r.lines[0]!.totalSell).plus(r.lines[1]!.totalSell).toFixed(2));
    expect(r.lines[1]!.defaultsUsed).toContain('gosiEmployerPct');
    expect(computeManpower([{ ...engineer, marginPct: '100' }]).issues).toEqual([{ roleId: 'r1', code: 'margin_too_high' }]);
  });
});

describe('Phase 5: payment schedule', () => {
  it('splits the value exactly, recovers the advance and holds retention', () => {
    const s = buildPaymentSchedule('1000000.01', {
      milestones: [
        { id: 'm1', label: 'Design approved', pct: '33.3333', trigger: '', sourceRef: 'Clause 9', origin: 'confirmed' },
        { id: 'm2', label: 'Go-live', pct: '33.3333', trigger: '', sourceRef: '', origin: 'user' },
        { id: 'm3', label: 'Acceptance', pct: '33.3334', trigger: '', sourceRef: '', origin: 'user' },
      ],
      advancePct: '10',
      retentionPct: '5',
      paymentDays: 30,
    });
    expect(s.issues).toEqual([]);
    const sum = (k: 'gross' | 'retention' | 'advanceRecovery' | 'net') => s.milestones.reduce((a, m) => a.plus(m[k]), new Decimal(0));
    expect(sum('gross').toFixed(2)).toBe('1000000.01');
    expect(sum('advanceRecovery').toFixed(2)).toBe(s.advance);
    expect(sum('net').plus(sum('retention')).plus(s.advance).toFixed(2)).toBe('1000000.01');
  });

  it('never fills percentages itself: a schedule that does not add up says so, and detected terms only suggest', () => {
    expect(buildPaymentSchedule('100', { milestones: [], advancePct: null, retentionPct: null, paymentDays: null }).issues).toEqual([{ code: 'no_milestones' }]);
    const short = buildPaymentSchedule('100', { milestones: [{ id: 'a', label: 'A', pct: '60', trigger: '', sourceRef: '', origin: 'detected' }], advancePct: null, retentionPct: null, paymentDays: null });
    expect(short.issues.map((i) => i.code)).toEqual(['pct_not_100', 'unconfirmed_detected']);
    const found = detectPaymentTerms('An advance payment of 10% against a bank guarantee. 5% retention is held until final acceptance. Invoices are paid within 60 days.');
    expect(found).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'advance', value: '10' }),
        expect.objectContaining({ kind: 'retention', value: '5' }),
        expect.objectContaining({ kind: 'payment_days', value: '60' }),
      ])
    );
    expect(detectPaymentTerms('دفعة مقدمة بنسبة ١٠٪ من قيمة العقد')[0]).toMatchObject({ kind: 'advance', value: '10' });
  });
});

describe('Phase 5: API and workbook', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });
  const put = (body: unknown, userId = 'usr_comm_a') => putModel(buildAuthedRequest({ url: `${base}/commercial-model`, method: 'PUT', userId, tenantId: TENANT, body }), params);
  const get = (userId: string) => getModel(buildAuthedRequest({ url: `${base}/commercial-model`, userId, tenantId: TENANT }), params);
  const model = {
    manpower: [engineer],
    paymentTerms: {
      milestones: [
        { id: 'm1', label: 'Monthly in arrears, months 1-6', pct: '50', trigger: 'Monthly', sourceRef: 'Clause 9.2', origin: 'confirmed' },
        { id: 'm2', label: 'Monthly in arrears, months 7-12', pct: '50', trigger: 'Monthly', sourceRef: 'Clause 9.2', origin: 'confirmed' },
      ],
      advancePct: null,
      retentionPct: '5',
      paymentDays: 30,
    },
    contractValueSource: 'manpower',
  };

  it('saves versions, hides costs from roles that may not see prices, and audits without figures', async () => {
    const res = await put({ model, changeNote: 'First costing' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.version).toBe(1);
    expect(body.contractValue).toBe(body.manpower.totalSell);
    expect(body.schedule.milestones).toHaveLength(2);
    expect((await (await put({ model })).json()).saved).toBe(false);

    const tech = await (await get('usr_tech_a')).json();
    expect(tech.canSeePrices).toBe(false);
    expect(JSON.stringify(tech)).not.toContain('12000');
    expect(tech.contractValue).toBeNull();
    expect(tech.manpower.lines[0]).toEqual({ id: 'r1', title: 'Senior Network Engineer', headcount: 2, months: '12', sourceRef: 'TR-001' });

    expect((await put({ model }, 'usr_tech_a')).status).toBe(403);
    const audit = await ctx.db.query<{ metadata_json: string }>(`SELECT metadata_json FROM audit_events WHERE tenant_id = ? AND event_type = 'bid.commercial_model_saved'`, [TENANT]);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata_json).not.toContain('12000');
  });

  it('the workbook takes VAT from the tax profile, writes the manpower and schedule sheets, and locks them', async () => {
    await put({ model });
    await ctx.db.execute(`UPDATE rule_versions SET tax_profile_json = ?, review_status = 'approved' WHERE tenant_id = ?`, [
      JSON.stringify({ profileName: 'KSA VAT', vatEnabled: true, vatRatePct: '15', withholdingTaxPct: '0' }),
      TENANT,
    ]);
    const res = await exportXlsx(buildAuthedRequest({ url: `${base}/boq/export-xlsx`, userId: 'usr_comm_a', tenantId: TENANT }), params);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as any);
    expect(wb.worksheets.map((s) => s.name)).toEqual(['Summary', 'Client Pricing BOQ', 'Manpower', 'Payment Schedule']);
    const manpower = wb.getWorksheet('Manpower')!;
    expect(manpower.getRow(1).values).not.toContain('Total cost');
    expect(manpower.getCell('D2').value).toBe(26027.6);
    const pricing = wb.getWorksheet('Client Pricing BOQ')!;
    const vatRow = pricing.getColumn(6).values.findIndex((v) => typeof v === 'string' && v.startsWith('VAT (15%'));
    expect(vatRow).toBeGreaterThan(0);
    expect(String(pricing.getCell(`F${vatRow}`).value)).toBe('VAT (15%)');
    expect((pricing.getCell(`G${vatRow}`).value as { formula: string }).formula).toContain('*15/100');
    // ExcelJS keeps sheet protection on load as the sheetProtection model.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((manpower as any).sheetProtection?.sheet).toBe(true);

    // Without an enabled tax profile, no VAT is added and the sheet says so.
    await ctx.db.execute(`UPDATE rule_versions SET tax_profile_json = ? WHERE tenant_id = ?`, [JSON.stringify({ vatEnabled: false }), TENANT]);
    const res2 = await exportXlsx(buildAuthedRequest({ url: `${base}/boq/export-xlsx`, userId: 'usr_comm_a', tenantId: TENANT }), params);
    const wb2 = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb2.xlsx.load(Buffer.from(await res2.arrayBuffer()) as any);
    expect(wb2.getWorksheet('Client Pricing BOQ')!.getColumn(6).values).toContain('VAT not set in the tax profile');
  });
});
