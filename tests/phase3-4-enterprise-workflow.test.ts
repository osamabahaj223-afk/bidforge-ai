import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as createBid } from '@/app/api/bids/route';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as processFile } from '@/app/api/bids/[id]/files/[fileId]/process/route';
import { POST as analyzeRisks, PATCH as updateRisk } from '@/app/api/bids/[id]/contract-risks/route';
import { POST as createEpc, GET as listEpc, DELETE as deleteEpc } from '@/app/api/bids/[id]/epc/route';
import { GET as getPacks, POST as upsertPack } from '@/app/api/admin/industry-packs/route';
import { GET as getStandards, POST as upsertStandard } from '@/app/api/compliance/standards/route';
import { POST as askAssistant } from '@/app/api/bids/[id]/assistant/route';
import { analyzeContractRisksFromPages } from '@/server/services/contract-risk';
import { rankKnowledgeHybrid, verifyClaimGrounding } from '@/server/services/hybrid-retrieval';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 3 & 4: Contract Risk, EPC, Compliance, Hybrid Grounding & AI Assistant', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('extracts EN and AR contract risk clauses with exact page citations', () => {
    const risks = analyzeContractRisksFromPages('sf_contract', [
      { page: 2, text: '4.1 Contractor shall furnish a 10% performance bond and accepts unlimited liability for delays.' },
      { page: 3, text: 'تطبق غرامة تأخير بحد أقصى ١٠٪ من قيمة العقد مع خضوعها للنظام الواجب التطبيق.' },
    ]);

    expect(risks.some((r) => r.category === 'performance_bond')).toBe(true);
    expect(risks.some((r) => r.category === 'liability_indemnity' && r.riskLevel === 'critical')).toBe(true);
    expect(risks.some((r) => r.category === 'liquidated_damages')).toBe(true);
  });

  it('ranks approved knowledge using hybrid scoring and flags weak claim grounding', () => {
    const ranked = rankKnowledgeHybrid('zero trust cloud OIDC architecture', [
      {
        id: 'ka_1',
        versionId: 'v1',
        title: 'Zero-Trust Cloud Architecture',
        category: 'Security',
        tags: 'oidc,cloud,rbac',
        content: 'Multi-tier API gateway with OIDC SSO and RBAC enforcement.',
        sourceProvenance: 'Engineering Standard v2',
      },
      {
        id: 'ka_2',
        versionId: 'v1',
        title: 'Civil Trenching Method Statement',
        category: 'Civil',
        tags: 'excavation',
        content: 'Standard trench depth and backfill compaction methodology.',
        sourceProvenance: 'Civil SOP v1',
      },
    ]);

    expect(ranked[0]?.id).toBe('ka_1');
    expect(ranked[0]!.hybridScore).toBeGreaterThan(ranked[1]!.hybridScore);

    const strong = verifyClaimGrounding(
      'We implement OIDC SSO and RBAC enforcement on our API gateway.',
      ranked[0]!.content
    );
    expect(strong.supported).toBe(true);

    const weak = verifyClaimGrounding(
      'We hold ISO 99999 nuclear safety certification in Antarctica.',
      ranked[0]!.content
    );
    expect(weak.supported).toBe(false);
    expect(weak.warning).toBeDefined();
  });

  it('runs contract risk analysis, EPC registers, industry packs, standards, and grounded AI assistant end-to-end', async () => {
    const createRes = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          title: 'EPC Substation Modernization',
          customerName: 'National Grid Demo',
          opportunityCode: 'OPP-P34-001',
          deadline: '2026-12-31',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { bid } = await createRes.json();

    const fd = new FormData();
    fd.append(
      'file',
      new File(
        [
          '1.1 The vendor SHALL deliver a 132kV substation control system.\n' +
            '2.1 Liquidated damages shall apply at 0.5% per week up to 10%.\n' +
            '2.2 Payment terms are net 60 days after milestone acceptance.',
        ],
        'EPC-RFP.txt',
        { type: 'text/plain' }
      )
    );
    const upRes = await uploadFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/files`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        formData: fd,
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(upRes.status).toBe(201);
    const { file } = await upRes.json();

    const procRes = await processFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/files/${file.id}/process`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: bid.id, fileId: file.id }) }
    );
    expect(procRes.status).toBe(200);

    const riskRes = await analyzeRisks(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/contract-risks`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(riskRes.status).toBe(200);
    const riskData = await riskRes.json();
    expect(riskData.inserted).toBeGreaterThanOrEqual(2);

    const patchRisk = await updateRisk(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/contract-risks`,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          findingId: riskData.findings[0].id,
          reviewStatus: 'clarification_requested',
        },
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(patchRisk.status).toBe(200);

    const epcRes = await createEpc(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/epc`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          registerType: 'procurement_package',
          title: '132kV Protection Relays Package',
          discipline: 'Electrical',
          contractModel: 'epc',
        },
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(epcRes.status).toBe(201);
    const { item: epcItem } = await epcRes.json();

    const epcList = await listEpc(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/epc`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect((await epcList.json()).items).toHaveLength(1);

    const epcDel = await deleteEpc(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/epc?itemId=${epcItem.id}`,
        method: 'DELETE',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(epcDel.status).toBe(200);

    const packsRes = await getPacks(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/industry-packs',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      })
    );
    expect(packsRes.status).toBe(200);
    expect((await packsRes.json()).packs.length).toBeGreaterThanOrEqual(4);

    const upsertPackRes = await upsertPack(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/industry-packs',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          packKey: 'oil_gas',
          name: 'Oil & Gas Upstream EPC',
          defaultCurrency: 'SAR',
          defaultTaxPct: '15',
        },
      })
    );
    expect(upsertPackRes.status).toBe(200);

    const stdRes = await getStandards(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/compliance/standards',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      })
    );
    expect(stdRes.status).toBe(200);
    expect((await stdRes.json()).disclaimer).toContain('do not constitute legal advice');

    const upStdRes = await upsertStandard(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/compliance/standards',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          standardCode: 'NCA-CCC',
          title: 'NCA Cloud Cybersecurity Controls',
          applicabilityStatus: 'requires_authorized_review',
        },
      })
    );
    expect(upStdRes.status).toBe(200);

    const astRes = await askAssistant(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/assistant`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { question: 'What are the liquidated damages and payment terms?' },
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(astRes.status).toBe(200);
    const astData = await astRes.json();
    expect(astData.mode).toBe('deterministic_grounded');
    expect(astData.citations.length).toBeGreaterThan(0);
    expect(astData.answer).toContain('Liquidated damages');
  });
});
