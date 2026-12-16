import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getToc, POST as postToc } from '@/app/api/bids/[id]/toc/route';
import { PATCH as patchRequirement } from '@/app/api/bids/[id]/requirements/[requirementId]/route';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 2 — Tender Requirement Mapping to Generated TOC', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(() => {
    ctx?.cleanup();
  });

  it('auto-maps extracted requirements to generated Technical and Commercial TOC sections with citations', async () => {
    // 1. Generate tender-specific TOC
    const genRes = await postToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { action: 'generate', documentType: 'both', industryPackKey: 'it_si' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(genRes.status).toBe(201);

    // 2. Auto-map requirements to TOC sections
    const mapRes = await postToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { action: 'map_requirements' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(mapRes.status).toBe(200);
    const mapData = await mapRes.json();
    expect(mapData.mappedCount).toBeGreaterThanOrEqual(4);
    expect(mapData.unmappedCount).toBe(0);

    // 3. Verify GET /api/bids/[id]/toc returns requirements with source citations and members
    const getRes = await getToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(getRes.status).toBe(200);
    const tocData = await getRes.json();
    expect(tocData.requirements.length).toBeGreaterThanOrEqual(4);
    expect(tocData.members.length).toBeGreaterThan(0);

    const securityReq = tocData.requirements.find((r: { stable_code: string }) => r.stable_code === 'REQ-002');
    expect(securityReq).toBeDefined();
    expect(securityReq.mapped_document_type).toBe('technical');
    expect(securityReq.source_file_name).toBeTruthy();

    // 4. Reassign a requirement to a specific TOC section manually
    const patchRes = await patchRequirement(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/bid_demo_riyadh_01/requirements/${securityReq.id}`,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          mappedDocumentType: 'technical',
          mappedSectionKey: 'infosec_cybersecurity',
          unmappedReviewRequired: false,
        },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', requirementId: securityReq.id }) }
    );
    expect(patchRes.status).toBe(200);
  });
});
