import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { POST as createBid } from '@/app/api/bids/route';
import { POST as readQuote } from '@/app/api/bids/[id]/quotes/read/route';
import { POST as applyQuote } from '@/app/api/bids/[id]/quotes/apply/route';
import { GET as listQuotes } from '@/app/api/bids/[id]/quotes/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const OWNER = 'usr_owner_a';

async function quoteWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Quotation');
  sheet.addRow(['Gulf Network Trading Co.']);
  sheet.addRow(['Quotation No: GNT-2026-118']);
  sheet.addRow(['S.No', 'Description', 'Qty', 'Unit', 'Unit Price (SAR)', 'Total (SAR)']);
  sheet.addRow([1, 'Core switch 48 port', 2, 'Nos', 18500, 37000]);
  sheet.addRow([2, 'Fibre patch cords 3m', 40, 'Pcs', 35, 1400]);
  sheet.addRow(['', 'Sub Total', '', '', '', 38400]);
  sheet.addRow(['', 'VAT 15%', '', '', '', 5760]);
  sheet.addRow(['', 'Grand Total', '', '', '', 44160]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('Integration: supplier quotation upload fills the estimate with a margin', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  let bidId: string;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
    const res = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: OWNER,
        tenantId: TENANT,
        body: {
          title: 'Campus network refresh',
          customerName: 'Eastern Province Schools',
          opportunityCode: 'OPP-QUOTE-01',
          deadline: '2027-01-30T14:00:00+03:00',
          responseLanguage: 'en',
          currency: 'SAR',
          bidType: 'IT_SI',
          confidentiality: 'confidential',
          crmNotes: '',
        },
      })
    );
    expect(res.status).toBe(201);
    bidId = (await res.json()).bid.id;
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  async function upload(userId: string, name: string, data: Buffer | string, type: string) {
    const fd = new FormData();
    fd.append('file', new File([typeof data === 'string' ? data : new Uint8Array(data)], name, { type }));
    return readQuote(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${bidId}/quotes/read`, userId, tenantId: TENANT, formData: fd }),
      { params: Promise.resolve({ id: bidId }) }
    );
  }

  it('reads the quote, records the reviewed lines with the margin, and the estimate keeps the quoted cost', async () => {
    const readRes = await upload(OWNER, 'GNT quotation.xlsx', await quoteWorkbook(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(readRes.status).toBe(201);
    const read = await readRes.json();
    expect(read.draft.method).toBe('table');
    expect(read.draft.lines).toHaveLength(2);
    expect(read.draft.lines[0]).toMatchObject({ description: 'Core switch 48 port', quantity: '2', unitCost: '18500', check: 'ok' });
    expect(read.draft.currency).toBe('SAR');
    expect(read.draft.pricesIncludeVat).toBe(false);
    expect(read.draft.quoteReference).toBe('GNT-2026-118');
    expect(read.bidCurrency).toBe('SAR');

    const applyRes = await applyQuote(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/quotes/apply`,
        userId: OWNER,
        tenantId: TENANT,
        body: {
          quoteFileId: read.file.id,
          newSupplierName: 'Gulf Network Trading Co.',
          quoteReference: read.draft.quoteReference,
          currency: 'SAR',
          exchangeRate: '1',
          pricesIncludeVat: false,
          quoteVatPct: '15',
          margin: { mode: 'markup_pct', value: '20' },
          lines: [
            { ...read.draft.lines[0], margin: null, targetLineId: null },
            // The reviewer corrected the second line's unit cost and gave it its own margin.
            { ...read.draft.lines[1], unitCost: '36', margin: { mode: 'margin_pct', value: '25' }, targetLineId: null },
          ],
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(applyRes.status).toBe(201);
    const applied = await applyRes.json();
    expect(applied.supplier.created).toBe(true);
    expect(applied.lines.map((l: { unitCostRate: string; unitSellRate: string }) => [l.unitCostRate, l.unitSellRate])).toEqual([
      ['18500.00', '22200.00'],
      ['36.00', '48.00'],
    ]);
    expect(applied.pricing.totalCost).toBe('38440.00');
    expect(applied.pricing.totalSell).toBe('46320.00');

    const quotesRes = await listQuotes(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${bidId}/quotes`, userId: OWNER, tenantId: TENANT }),
      { params: Promise.resolve({ id: bidId }) }
    );
    const { quotes } = await quotesRes.json();
    expect(quotes).toHaveLength(2);
    expect(quotes.every((q: { selected_for_pricing: unknown }) => Boolean(q.selected_for_pricing))).toBe(true);
    expect(quotes.map((q: { supplier_name: string }) => q.supplier_name)).toContain('Gulf Network Trading Co.');

    // The browser sends a lower cost; the server keeps the cost from the stored quote.
    const estimateRes = await saveEstimate(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/estimates`,
        userId: OWNER,
        tenantId: TENANT,
        body: {
          overallDiscountPct: '0',
          lineItems: applied.lines.map((l: { supplierQuoteId: string; description: string; quantity: string; unit: string; unitSellRate: string; sourceRef: string }, i: number) => ({
            id: `line_${i}`,
            roleCode: `QUOTE-${i + 1}`,
            roleName: l.description,
            quantity: l.quantity,
            unit: l.unit,
            unitSellRate: l.unitSellRate,
            unitCostRate: '1.00',
            discountPct: '0',
            sourceRef: l.sourceRef,
            supplierQuoteId: l.supplierQuoteId,
          })),
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(estimateRes.status).toBe(201);
    const saved = await estimateRes.json();
    expect(saved.manualCostLineCount).toBe(0);
    expect(saved.computed.lineItems.map((l: { unitCostRate: string; costSource: string }) => [l.unitCostRate, l.costSource])).toEqual([
      ['18500.00', 'supplier_quote'],
      ['36.00', 'supplier_quote'],
    ]);
    expect(saved.computed.deliveryCost).toBe('38440.00');
    expect(saved.computed.subtotal).toBe('46320.00');
  });

  it('does not accept a quote id from another bid as a cost basis', async () => {
    const res = await saveEstimate(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/estimates`,
        userId: OWNER,
        tenantId: TENANT,
        body: {
          overallDiscountPct: '0',
          lineItems: [
            {
              id: 'l1',
              roleCode: 'X-1',
              roleName: 'Router',
              quantity: '1',
              unit: 'unit',
              unitSellRate: '100',
              unitCostRate: '10',
              discountPct: '0',
              sourceRef: 'x',
              supplierQuoteId: 'sq_not_this_bid',
            },
          ],
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(res.status).toBe(201);
    const saved = await res.json();
    expect(saved.computed.lineItems[0].costSource).toBe('manual');
    expect(saved.manualCostLineCount).toBe(1);
  });

  it('converts a foreign-currency quote at the rate the person enters', async () => {
    const readRes = await upload(
      OWNER,
      'usd-quote.csv',
      'Description,Qty,Unit Price,Total\nFirewall appliance,1,"2,000.00","2,000.00"\nPrices in USD',
      'text/csv'
    );
    const read = await readRes.json();
    expect(read.draft.lines).toHaveLength(1);
    const applyRes = await applyQuote(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/quotes/apply`,
        userId: OWNER,
        tenantId: TENANT,
        body: {
          quoteFileId: read.file.id,
          newSupplierName: 'Desert Secure LLC',
          currency: 'USD',
          exchangeRate: '3.75',
          pricesIncludeVat: false,
          margin: { mode: 'amount', value: '1500' },
          lines: [{ ...read.draft.lines[0], margin: null, targetLineId: null }],
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(applyRes.status).toBe(201);
    const applied = await applyRes.json();
    expect(applied.lines[0].unitCostRate).toBe('7500.00');
    expect(applied.lines[0].unitSellRate).toBe('9000.00');
  });

  it('refuses roles that cannot price and file types that are not quotations', async () => {
    const tech = await upload('usr_tech_a', 'q.csv', 'Description,Qty,Unit Price\nItem,1,10', 'text/csv');
    expect(tech.status).toBe(403);
    const dxf = await upload(OWNER, 'drawing.dxf', '0\nSECTION\n', 'image/vnd.dxf');
    expect(dxf.status).toBe(415);
  });

  it('refuses a gross margin of 100% with a plain message', async () => {
    const res = await applyQuote(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/quotes/apply`,
        userId: OWNER,
        tenantId: TENANT,
        body: {
          newSupplierName: 'Any Supplier',
          currency: 'SAR',
          exchangeRate: '1',
          pricesIncludeVat: false,
          margin: { mode: 'margin_pct', value: '100' },
          lines: [{ description: 'Cable tray', quantity: '1', unit: 'm', unitCost: '10' }],
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/below 100%/);
  });
});
