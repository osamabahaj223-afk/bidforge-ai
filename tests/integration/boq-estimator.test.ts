import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { POST as createBid } from '@/app/api/bids/route';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as processFile } from '@/app/api/bids/[id]/files/[fileId]/process/route';
import { POST as extractBoq } from '@/app/api/bids/[id]/boq/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

describe('Integration: BOQ Reader & Price Estimator Completeness', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('reads Excel BOQ sheets and uncovered mandatory requirements into Price Estimator line items', async () => {
    const createRes = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          title: 'Hospital Network & BOQ Bid',
          customerName: 'Riyadh Health Group',
          opportunityCode: 'OPP-BOQ-01',
          deadline: '2026-12-30T14:00:00+03:00',
          responseLanguage: 'en',
          currency: 'SAR',
          bidType: 'IT_SI',
          confidentiality: 'confidential',
          crmNotes: '',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { bid } = await createRes.json();

    // 1. Upload an XLSX BOQ file with 3 items
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('BOQ');
    sheet.addRow(['Item No', 'Description', 'Unit', 'Quantity']);
    sheet.addRow(['1.1', 'Core Network Switches (Redundant Pair)', 'unit', 2]);
    sheet.addRow(['1.2', 'Implementation & Cutover Engineering', 'day', 15]);
    sheet.addRow(['1.3', '24x7 Managed NOC Support (12 Months)', 'milestone', 1]);
    sheet.addRow(['', 'Total', '', '']);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const fdBoq = new FormData();
    fdBoq.append(
      'file',
      new File([xlsxBuf], 'Tender_BOQ.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );
    const upBoq = await uploadFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/files`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        formData: fdBoq,
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(upBoq.status).toBe(201);
    const boqFile = (await upBoq.json()).file;

    await processFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/files/${boqFile.id}/process`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id, fileId: boqFile.id }) }
    );

    // 2. Upload an RFP text file with an additional mandatory requirement not in the Excel BOQ
    const rfpText = [
      '1. Mandatory Security Deliverable',
      'The contractor SHALL provide an independent penetration test and remediation report prior to go-live.',
    ].join('\n');
    const fdRfp = new FormData();
    fdRfp.append('file', new File([rfpText], 'RFP_Requirements.txt', { type: 'text/plain' }));
    const upRfp = await uploadFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/files`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        formData: fdRfp,
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(upRfp.status).toBe(201);
    const rfpFile = (await upRfp.json()).file;

    await processFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/files/${rfpFile.id}/process`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id, fileId: rfpFile.id }) }
    );

    // 3. Call POST /api/bids/[id]/boq -> must list all 3 BOQ items and keep the mandatory requirement separate in obligations_register
    const boqRes = await extractBoq(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/boq`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(boqRes.status).toBe(200);
    const boqData = await boqRes.json();
    expect(boqData.fromTables).toBe(3);
    expect(boqData.fromMandatoryReqs).toBe(0);
    expect(boqData.totalExtracted).toBe(3);
    expect(boqData.lineItems[0].roleName).toContain('Core Network Switches');
    expect(boqData.lineItems[0].quantity).toBe('2');
    expect(boqData.lineItems[0].unit).toBe('unit');
    expect(boqData.obligations.some((o: { description: string }) => o.description.includes('penetration test'))).toBe(true);

    // 4. GET /api/bids/[id] includes derivedBoqItems automatically
    const detailRes = await getBidDetail(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.derivedBoqItems).toHaveLength(3);
  });
});
