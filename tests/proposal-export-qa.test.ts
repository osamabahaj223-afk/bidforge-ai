import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { GET as downloadExport } from '@/app/api/bids/[id]/exports/[exportId]/download/route';
import { PATCH as editSection } from '@/app/api/bids/[id]/sections/[sectionId]/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import {
  inspectCommercialConfidentiality,
  inspectTechnicalPriceLeakage,
} from '@/server/services/leakage-guard';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 4 — Export, Automatic TOC & Two-Envelope Quality Assurance', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(() => {
    ctx?.cleanup();
  });

  it('distinguishes technical model identifiers from monetary leaks and flags commercial internal cost leaks', () => {
    const cleanTech =
      'Deploy Cisco SAR-400 router with 1000W redundant PSU, ISO 27001 controls, and 10Gbps uplink.';
    expect(inspectTechnicalPriceLeakage(cleanTech).hasLeakage).toBe(false);

    const leakyTech = 'Supply Cisco SAR-400 router at SAR 125,000 total price.';
    const techReport = inspectTechnicalPriceLeakage(leakyTech);
    expect(techReport.hasLeakage).toBe(true);
    expect(techReport.findings.some((f) => f.excerpt.includes('125,000'))).toBe(true);

    const cleanCommercial = 'Total Selling Price: SAR 450,000 excluding 15% VAT.';
    expect(inspectCommercialConfidentiality(cleanCommercial).hasLeakage).toBe(false);

    const leakyCommercial = 'Internal cost: 320000 with gross margin: 28% and monthly salary 18000.';
    const commReport = inspectCommercialConfidentiality(leakyCommercial);
    expect(commReport.hasLeakage).toBe(true);
    expect(commReport.findings.length).toBeGreaterThanOrEqual(2);
  });

  it('generates automatic Table of Contents in both DOCX and PDF Technical and Commercial exports', async () => {
    await runDrafts(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/draft-runs',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );

    // 1. Technical DOCX includes Table of Contents
    const techDocxRes = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'docx', mode: 'draft_preview', documentType: 'technical' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(techDocxRes.status).toBe(201);
    const techDocxMeta = await techDocxRes.json();
    const techDl = await downloadExport(
      buildAuthedRequest({
        url: `http://localhost:3000${techDocxMeta.downloadUrl}`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', exportId: techDocxMeta.exportId }) }
    );
    const zip = await JSZip.loadAsync(Buffer.from(await techDl.arrayBuffer()));
    const xml = await zip.file('word/document.xml')?.async('string');
    expect(xml).toContain('Table of Contents');
    expect(xml).toContain('Technical Architecture &amp; Security');

    // 2. Commercial PDF includes Table of Contents
    const commPdfRes = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'pdf', mode: 'draft_preview', documentType: 'commercial' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(commPdfRes.status).toBe(201);
    const commPdfMeta = await commPdfRes.json();
    const commDl = await downloadExport(
      buildAuthedRequest({
        url: `http://localhost:3000${commPdfMeta.downloadUrl}`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', exportId: commPdfMeta.exportId }) }
    );
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdfProxy = await getDocumentProxy(new Uint8Array(await commDl.arrayBuffer()));
    const extracted = await extractText(pdfProxy, { mergePages: true });
    const pdfText = Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text ?? '');
    expect(pdfText).toContain('Table of Contents');
    expect(pdfText).toContain('Commercial Summary');
  });

  it('blocks final Technical export when price leakage is injected into a Technical section', async () => {
    await editSection(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/sections/sec_demo_executive_summary',
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { content: 'Technical summary with leaked price SAR 950,000 total.' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', sectionId: 'sec_demo_executive_summary' }) }
    );

    const finalRes = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'pdf', mode: 'final', documentType: 'technical' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(finalRes.status).toBe(403);
    const errData = await finalRes.json();
    expect(JSON.stringify(errData)).toContain('Two-Envelope Price Leakage');
  });
});
