import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeCostBreakdown, computeMarginScenarios } from '@/server/services/commercial-scenarios';
import { inspectTechnicalPriceLeakage } from '@/server/services/leakage-guard';
import { POST as createBid } from '@/app/api/bids/route';
import { POST as scoreBidNoBid, PATCH as decideBidNoBid } from '@/app/api/bids/[id]/bid-no-bid/route';
import { POST as createSupplier, GET as listSuppliers } from '@/app/api/suppliers/route';
import { POST as createQuote, GET as listQuotes, PATCH as selectQuote } from '@/app/api/bids/[id]/quotes/route';
import { GET as getScenarios } from '@/app/api/bids/[id]/scenarios/route';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 2: Commercial Scenarios, Two-Envelope Leakage Gate, Bid/No-Bid & Suppliers', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });
  it('computes deterministic cost breakdown and gross-margin scenarios with Decimal.js', () => {
    const breakdown = computeCostBreakdown([
      {
        id: '1',
        revisionId: 'r1',
        itemNumber: '1.1',
        section: 'IT',
        subsection: '',
        description: 'Servers',
        specification: '',
        unit: 'unit',
        originalQuantity: '2',
        revisedQuantity: '2',
        unitRate: '50000',
        totalAmount: '100000.00',
        currency: 'SAR',
        materialCost: '60000',
        labourCost: '15000',
        equipmentCost: '5000',
        subcontractorCost: '0',
        logisticsCost: '2000',
        overheads: '3000',
        contingency: '5000',
        riskAllowance: '0',
        profit: '10000',
        sellingPrice: '100000.00',
        assumptions: '',
        exclusions: '',
        sourcePage: 1,
        sourceSheet: null,
        sourceCell: null,
        reviewStatus: 'confirmed',
        sortOrder: 1,
      },
    ]);

    expect(breakdown.directCost).toBe('82000.00');
    expect(breakdown.totalCost).toBe('90000.00');

    const scenarios = computeMarginScenarios(breakdown.totalCost, '15', ['10', '20']);
    // 90,000 / (1 - 0.10) = 100,000.00
    expect(scenarios[0]?.sellingPriceExclVat).toBe('100000.00');
    expect(scenarios[0]?.grossProfit).toBe('10000.00');
    expect(scenarios[0]?.vatAmount).toBe('15000.00');
    expect(scenarios[0]?.sellingPriceInclVat).toBe('115000.00');
    // 90,000 / (1 - 0.20) = 112,500.00
    expect(scenarios[1]?.sellingPriceExclVat).toBe('112500.00');
    expect(scenarios[1]?.equivalentMarkupPct).toBe('25.00');
  });

  it('detects price leakage in Technical Proposal text (EN & AR) and passes clean technical text', () => {
    const leaky = inspectTechnicalPriceLeakage(
      'Our proposed unit rate is SAR 4,500 per day with a gross margin: 18% and monthly salary 12000.'
    );
    expect(leaky.hasLeakage).toBe(true);
    expect(leaky.findings.map((f) => f.category)).toContain('currency_amount');
    expect(leaky.findings.map((f) => f.category)).toContain('margin_or_markup');

    const clean = inspectTechnicalPriceLeakage(
      'We propose an active-active cluster deployed in Riyadh with ISO 27001 aligned controls and 99.95% availability SLA.'
    );
    expect(clean.hasLeakage).toBe(false);
  });

  it('does not read a content fingerprint that starts with "aed" and a digit as a price', () => {
    // A rendered document prints its version hash; a hash such as aed9... once failed a final export.
    expect(inspectTechnicalPriceLeakage('Version v3 (aed9c41b07f2) | Content fingerprint aed90f3c1b2e4d5a').hasLeakage).toBe(false);
    expect(inspectTechnicalPriceLeakage('The fee is AED15000 a month.').hasLeakage).toBe(true);
    expect(inspectTechnicalPriceLeakage('The fee is aed 15000.').hasLeakage).toBe(true);
  });

  it('scores Bid/No-Bid qualification, records manager approval, and manages supplier quotes', async () => {
    const createRes = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          title: 'Phase 2 Commercial & Supplier Test',
          customerName: 'Riyadh Infra Authority',
          opportunityCode: 'OPP-P2-001',
          deadline: '2026-12-30',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { bid } = await createRes.json();
    const bidId = bid.id;

    const scoreRes = await scoreBidNoBid(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/bid-no-bid`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          strategicFitScore: 5,
          technicalCapabilityScore: 4,
          commercialViabilityScore: 4,
          resourceAvailabilityScore: 4,
          riskExposureScore: 3,
          rationale: 'Strong alignment with core Riyadh cloud capabilities.',
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(scoreRes.status).toBe(200);
    const scored = await scoreRes.json();
    expect(scored.assessment.total_weighted_score).toBe(80);
    expect(scored.assessment.recommendation).toBe('bid');

    const decideRes = await decideBidNoBid(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/bid-no-bid`,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          decision: 'approved_bid',
          rationale: 'Approved for technical & commercial drafting.',
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(decideRes.status).toBe(200);
    const decided = await decideRes.json();
    expect(decided.assessment.decision).toBe('approved_bid');

    const supRes = await createSupplier(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/suppliers',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          name: 'Al-Yamamah Network Integrators',
          category: 'Networking',
          country: 'KSA',
        },
      })
    );
    expect(supRes.status).toBe(201);
    const { supplier } = await supRes.json();

    const listSupRes = await listSuppliers(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/suppliers',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      })
    );
    expect(listSupRes.status).toBe(200);
    const supList = await listSupRes.json();
    expect(supList.suppliers.some((s: { id: string }) => s.id === supplier.id)).toBe(true);

    const qRes = await createQuote(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/quotes`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          supplierId: supplier.id,
          quantity: '4',
          unitPrice: '12500.00',
          currency: 'SAR',
          leadTimeDays: 21,
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(qRes.status).toBe(201);
    const { quote } = await qRes.json();
    expect(quote.total_price).toBe('50000.00');

    const selRes = await selectQuote(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/quotes`,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { quoteId: quote.id, applyToBoqItem: false },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(selRes.status).toBe(200);

    const qListRes = await listQuotes(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/quotes`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(qListRes.status).toBe(200);

    const scRes = await getScenarios(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/scenarios`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(scRes.status).toBe(200);
    const scJson = await scRes.json();
    expect(scJson.scenarios).toHaveLength(5);
  });
});
