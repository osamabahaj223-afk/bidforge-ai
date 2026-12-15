import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as createBid } from '@/app/api/bids/route';
import { PATCH as patchBoq } from '@/app/api/bids/[id]/boq/route';
import { POST as askAssistant } from '@/app/api/bids/[id]/assistant/route';
import { getTenantDashboardKpis } from '@/server/services/dashboard-kpis';
import { tenantDb } from '@/server/db';
import { DICTIONARY } from '@/lib/i18n/dictionary';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 3: Grounded AI Assistant BOQ Citations, RBAC Cost Exclusion, Dashboard KPIs & Bilingual Nav', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('cites matching BOQ items with sheet/location and redacts internal costs for technical reviewers', async () => {
    const createRes = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          title: 'Phase 3 Assistant & KPI Bid',
          customerName: 'Riyadh Metro Demo',
          opportunityCode: 'OPP-P3-001',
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
          itemNumber: 'BOQ-901',
          section: 'Security',
          description: 'Perimeter Next-Gen Firewall Cluster',
          unit: 'unit',
          revisedQuantity: '4',
          unitRate: '32000',
        },
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );

    const astRes = await askAssistant(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bid.id}/assistant`,
        userId: 'usr_tech_a',
        tenantId: 'ten_demo_riyadh',
        body: { question: 'How many Perimeter Firewall Cluster units are in the BOQ?' },
      }),
      { params: Promise.resolve({ id: bid.id }) }
    );
    expect(astRes.status).toBe(200);
    const astJson = await astRes.json();
    expect(astJson.internalCostsRedacted).toBe(true);
    expect(astJson.answer).toContain('[BOQ: BOQ-901');
    expect(astJson.answer).toContain('4 unit');
    expect(astJson.answer).not.toContain('32000');
    expect(astJson.citations.some((c: string) => c.includes('[BOQ: BOQ-901'))).toBe(true);

    const db = await tenantDb('ten_demo_riyadh');
    const kpis = await getTenantDashboardKpis(db, 'ten_demo_riyadh');
    expect(kpis.activeTenders).toBeGreaterThanOrEqual(1);
    expect(kpis.currency).toBe('SAR');
  });

  it('maintains full EN and AR parity for 6-item nav, the 12-section workspace (D-016), and dashboard KPIs', () => {
    expect(Object.keys(DICTIONARY.en.tabs)).toHaveLength(12);
    expect(Object.keys(DICTIONARY.en.tabs)).toEqual(Object.keys(DICTIONARY.ar.tabs));
    expect(Object.keys(DICTIONARY.en.dashboard)).toEqual(Object.keys(DICTIONARY.ar.dashboard));
    expect(Object.keys(DICTIONARY.en.nav)).toEqual(Object.keys(DICTIONARY.ar.nav));
  });
});
