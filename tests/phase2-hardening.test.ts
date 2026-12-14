import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as createBid } from '@/app/api/bids/route';
import { PATCH as patchBoq, GET as getBoq } from '@/app/api/bids/[id]/boq/route';
import { GET as getScenarios } from '@/app/api/bids/[id]/scenarios/route';
import { GET as getQuotes } from '@/app/api/bids/[id]/quotes/route';
import { GET as exportBoqXlsx } from '@/app/api/bids/[id]/boq/export-xlsx/route';
import { computeKsaManpowerBurden } from '@/server/services/boq';
import { diffDocumentPages } from '@/server/services/addendum-diff';
import { inspectTechnicalPriceLeakage } from '@/server/services/leakage-guard';
import { enforceGrounding } from '@/server/services/grounding';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 2 Hardening: KSA Manpower, Addendum Diff, Leakage Metadata, RBAC Cost Isolation & Grounding', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('computes KSA manpower burdened cost (housing, GOSI, Iqama, medical, EOSB) deterministically', () => {
    const res = computeKsaManpowerBurden({
      basicSalaryMonthly: '10000',
      housingPct: '25',
      transportMonthly: '1000',
      gosiEmployerPct: '11.75',
      iqamaPermitAnnual: '9600',
      medicalAnnual: '2400',
      eosbMonthsPerYear: '0.5',
      months: '12',
    });
    // monthlyGross = 10000 + 2500 + 1000 = 13500
    // gosi = 12500 * 0.1175 = 1468.75; iqama = 800; medical = 200; eosb = 13500 * 0.5 / 12 = 562.50
    // monthlyBurdened = 13500 + 1468.75 + 800 + 200 + 562.50 = 16531.25
    expect(res.monthlyGross).toBe('13500.00');
    expect(res.monthlyBurdenedCost).toBe('16531.25');
    expect(res.totalPeriodCost).toBe('198375.00');
  });

  it('diffs tender addendum pages for added and removed clauses', () => {
    const diff = diffDocumentPages(
      [{ page: 1, text: 'Clause 1.1 Deliver 10 switches.\nClause 1.2 Old SLA is 99.0%.' }],
      [{ page: 1, text: 'Clause 1.1 Deliver 10 switches.\nClause 1.2 Revised SLA is 99.9%.' }]
    );
    expect(diff.addedCount).toBe(1);
    expect(diff.removedCount).toBe(1);
    expect(diff.changes.some((c) => c.changeType === 'added' && c.currentText?.includes('99.9%'))).toBe(true);
  });

  it('detects price leakage in Technical Proposal metadata headers and titles', () => {
    const res = inspectTechnicalPriceLeakage('Standard technical methodology.', {
      documentTitle: 'Technical Proposal - Total Price SAR 450,000',
      headers: ['Architecture Overview'],
    });
    expect(res.hasLeakage).toBe(true);
    expect(res.findings[0]?.category).toBe('currency_amount');
  });

  it('enforces RBAC internal-cost isolation across BOQ, scenarios, quotes, and XLSX export', async () => {
    const createRes = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          title: 'RBAC Cost Isolation Test Bid',
          customerName: 'Saudi Energy Co',
          opportunityCode: 'OPP-RBAC-01',
          deadline: '2026-12-31',
        },
      })
    );
    const { bid } = await createRes.json();

    await patchBoq(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/boq`,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          action: 'add_item',
          description: 'Core Firewall Appliance',
          revisedQuantity: '2',
          unitRate: '45000',
        },
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );

    // Technical reviewer (no estimate:write / commercial approval) must receive redacted internal costs
    const auditorBoq = await getBoq(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/boq`,
        method: 'GET',
        userId: 'usr_tech_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(auditorBoq.status).toBe(200);
    const auditorBoqJson = await auditorBoq.json();
    expect(auditorBoqJson.internalCostsRedacted).toBe(true);
    expect(auditorBoqJson.items[0].materialCost).toBe('[REDACTED]');
    expect(auditorBoqJson.items[0].profit).toBe('[REDACTED]');

    // Technical reviewer must be blocked (403) from margin scenarios, supplier quotes, and internal XLSX
    const auditorScenarios = await getScenarios(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/scenarios`,
        method: 'GET',
        userId: 'usr_tech_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(auditorScenarios.status).toBe(403);

    const auditorQuotes = await getQuotes(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/quotes`,
        method: 'GET',
        userId: 'usr_tech_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(auditorQuotes.status).toBe(403);

    const auditorInternalXlsx = await exportBoqXlsx(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/boq/export-xlsx?internal=true`,
        method: 'GET',
        userId: 'usr_tech_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(auditorInternalXlsx.status).toBe(403);
  });

  it('flags a cited claim with [NEEDS CONFIRMATION] when semantic overlap fails verifyClaimGrounding', () => {
    const outcome = enforceGrounding(
      'We operate a Tier-4 nuclear data center in Antarctica with 100% uptime [ka_cloud].',
      {
        accessibleAssetIds: new Set(['ka_cloud']),
        accessibleSourceFileIds: new Set(),
        allowPricing: false,
        citedTextsById: new Map([
          ['ka_cloud', 'Standard OIDC single sign-on and role-based access control pattern.'],
        ]),
      }
    );
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.addedMarkers).toBe(1);
      expect(outcome.content).toContain('[NEEDS CONFIRMATION]');
    }
  });
});
