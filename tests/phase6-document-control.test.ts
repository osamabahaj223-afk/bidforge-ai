import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { GET as downloadExport } from '@/app/api/bids/[id]/exports/[exportId]/download/route';
import { PUT as putModel } from '@/app/api/bids/[id]/commercial-model/route';
import { PUT as putConfig } from '@/app/api/bids/[id]/configuration/route';
import { emptyConfiguration } from '@/lib/configuration/schema';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const base = `http://localhost:3000/api/bids/${BID}`;
const params = { params: Promise.resolve({ id: BID }) };

describe('Phase 6: Word and PDF document control', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
    await runDrafts(buildAuthedRequest({ url: `${base}/draft-runs`, userId: 'usr_owner_a', tenantId: TENANT, body: {} }), params);
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  async function exportFile(documentType: 'technical' | 'commercial', format: 'docx' | 'pdf'): Promise<Buffer> {
    const res = await postExport(
      buildAuthedRequest({ url: `${base}/exports`, userId: 'usr_owner_a', tenantId: TENANT, body: { format, mode: 'draft_preview', documentType } }),
      params
    );
    expect(res.status).toBe(201);
    const meta = await res.json();
    const dl = await downloadExport(
      buildAuthedRequest({ url: `http://localhost:3000${meta.downloadUrl}`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }),
      { params: Promise.resolve({ id: BID, exportId: meta.exportId }) }
    );
    return Buffer.from(await dl.arrayBuffer());
  }
  const docxParts = async (buf: Buffer) => {
    const zip = await JSZip.loadAsync(buf);
    const files = Object.keys(zip.files);
    const read = async (re: RegExp) => (await Promise.all(files.filter((f) => re.test(f)).map((f) => zip.file(f)!.async('string')))).join('\n');
    return { document: await read(/^word\/document\.xml$/), footers: await read(/^word\/footer\d*\.xml$/), headers: await read(/^word\/header\d*\.xml$/), settings: await read(/^word\/settings\.xml$/) };
  };

  it('Word: document control, revision history, a real table of contents and page numbers', async () => {
    const { document, footers, headers, settings } = await docxParts(await exportFile('technical', 'docx'));
    expect(document).toContain('Document control');
    expect(document).toContain('Content fingerprint');
    expect(document).toContain('Draft, not approved for submission');
    // A Word TOC field over heading levels 1 and 2 with links, plus a page reference for each entry.
    expect(document).toContain('TOC \\h \\o &quot;1-2&quot;');
    expect(document).toMatch(/PAGEREF _Toc\d+ \\h/);
    expect(document).toContain('Table of Contents');
    expect(footers).toMatch(/PAGE/);
    expect(footers).toMatch(/NUMPAGES/);
    expect(headers).toContain('CONFIDENTIAL');
    expect(settings).toContain('updateFields');
  });

  it('Test E (output): each document uses its own output language, and Arabic runs are right-to-left', async () => {
    const cfg = emptyConfiguration();
    cfg.languages.technicalOutput = { state: 'set', value: 'ar', origin: 'user' };
    cfg.languages.commercialOutput = { state: 'set', value: 'en', origin: 'user' };
    const saved = await putConfig(buildAuthedRequest({ url: `${base}/configuration`, method: 'PUT', userId: 'usr_owner_a', tenantId: TENANT, body: { configuration: cfg } }), params);
    expect(saved.status).toBe(200);

    const tech = await docxParts(await exportFile('technical', 'docx'));
    expect(tech.document).toContain('ضبط الوثيقة');
    expect(tech.document).toContain('<w:rtl/>');
    expect(tech.document).toContain('<w:bidiVisual/>');
    expect(tech.footers).toContain('الصفحة');

    const comm = await docxParts(await exportFile('commercial', 'docx'));
    expect(comm.document).toContain('Document control');
    expect(comm.document).not.toContain('ضبط الوثيقة');
  });

  it('commercial documents carry the manpower rates and payment schedule, never costs or margin', async () => {
    const res = await putModel(
      buildAuthedRequest({
        url: `${base}/commercial-model`,
        method: 'PUT',
        userId: 'usr_comm_a',
        tenantId: TENANT,
        body: {
          model: {
            manpower: [{ id: 'r1', title: 'Senior Network Engineer', headcount: 2, months: '12', basicSalaryMonthly: '12345', overheadPct: '10', marginPct: '20', sourceRef: '' }],
            paymentTerms: {
              milestones: [
                { id: 'm1', label: 'Mobilisation', pct: '40', trigger: 'On signing', sourceRef: '', origin: 'user' },
                { id: 'm2', label: 'Acceptance', pct: '60', trigger: 'On acceptance', sourceRef: '', origin: 'user' },
              ],
              advancePct: null,
              retentionPct: '5',
              paymentDays: 30,
            },
            contractValueSource: 'manpower',
          },
        },
      }),
      params
    );
    expect(res.status).toBe(200);
    const { document } = await docxParts(await exportFile('commercial', 'docx'));
    expect(document).toContain('Manpower rates');
    expect(document).toContain('Senior Network Engineer');
    expect(document).toContain('Payment schedule');
    expect(document).toContain('Mobilisation');
    expect(document).not.toContain('12345');
    expect(document).not.toMatch(/margin/i);

    const tech = await docxParts(await exportFile('technical', 'docx'));
    expect(tech.document).not.toContain('Manpower rates');

    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await extractText(await getDocumentProxy(new Uint8Array(await exportFile('commercial', 'pdf'))), { mergePages: true });
    const text = Array.isArray(pdf.text) ? pdf.text.join('\n') : String(pdf.text ?? '');
    expect(text).toContain('Payment Schedule');
    expect(text).not.toMatch(/Gross Margin/i);
    expect(text).not.toContain('12,345');
  });
});
