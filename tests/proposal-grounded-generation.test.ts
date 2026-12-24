import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as postToc, GET as getToc } from '@/app/api/bids/[id]/toc/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { countNeedsConfirmation } from '@/server/services/grounding';
import { parseInlineRuns } from '@/lib/rich-document';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 3 — Grounded Content Generation, Evidence Placeholders & Two-Envelope Separation', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(() => {
    ctx?.cleanup();
  });

  it('inserts [REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE] when evidence-specific TOC sections lack approved assets', async () => {
    // The section library is used outside Saudi Arabia, where bids follow the government or Aramco format.
    await ctx.db.execute(`UPDATE bids SET jurisdiction = 'UAE' WHERE id = 'bid_demo_riyadh_01'`);
    // Generate Manpower TOC (includes saudization_nitaqat & key_personnel_cvs, which have no matching demo assets)
    const genRes = await postToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { action: 'generate', documentType: 'technical', industryPackKey: 'manpower' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(genRes.status).toBe(201);

    const draftRes = await runDrafts(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/draft-runs',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { documentType: 'technical', sectionKey: 'saudization_nitaqat' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(draftRes.status).toBe(201);
    const draftData = await draftRes.json();
    expect(draftData.runs.length).toBeGreaterThan(0);

    // Check stored section generation_status updated to drafted and content includes the placeholder
    const tocRes = await getToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    const tocData = await tocRes.json();
    const nitaqatSec = tocData.technicalSections.find(
      (s: { section_key: string }) => s.section_key === 'saudization_nitaqat'
    );
    expect(nitaqatSec.generation_status).toBe('drafted');

    const bidRes = await getBidDetail(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    const bidData = await bidRes.json();
    const nitaqatDetail = bidData.sections.find(
      (s: { section_key: string }) => s.section_key === 'saudization_nitaqat'
    );
    expect(nitaqatDetail.content).toContain('[REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE]');
  });

  it('counts and renders [REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE] as a confirmation badge', () => {
    const sample = '- [REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE] Missing Nitaqat certificate.';
    expect(countNeedsConfirmation(sample)).toBe(1);
    const runs = parseInlineRuns(sample);
    expect(runs.some((r) => r.type === 'needsConfirmation')).toBe(true);
  });
});
