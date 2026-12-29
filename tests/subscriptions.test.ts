import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as bidsPost, GET as bidsGet } from '@/app/api/bids/route';
import { POST as agentStart } from '@/app/api/bids/[id]/agent/route';
import { POST as usersPost } from '@/app/api/admin/users/route';
import { GET as subGet, POST as subPost } from '@/app/api/subscription/route';
import { GET as noticeGet } from '@/app/api/subscription/notice/route';
import { GET as platformGet } from '@/app/api/platform/subscriptions/route';
import { PATCH as platformPatch, POST as platformPost } from '@/app/api/platform/subscriptions/[tenantId]/route';
import { PLANS, planLimits } from '@/lib/subscriptions/plans';
import {
  addCycle,
  checkAllowance,
  invoiceAmounts,
  prorationSubtotal,
  resolveState,
  riyadhMonthStart,
  usageMeters,
  type SubscriptionRecord,
} from '@/lib/subscriptions/state';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const A = 'ten_demo_riyadh';
const B = 'ten_demo_jeddah';
const API = 'http://localhost:3000/api';

function record(over: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    tenantId: 't',
    planCode: 'starter',
    status: 'active',
    billingCycle: 'yearly',
    trialEndsAt: null,
    currentPeriodStart: '2027-01-01T00:00:00.000Z',
    currentPeriodEnd: '2028-01-01T00:00:00.000Z',
    cancelAtPeriodEnd: false,
    pendingPlanCode: null,
    discountPct: '0',
    priceOverrideSar: null,
    limitOverrides: {},
    paymentProvider: 'manual',
    notes: '',
    updatedAt: null,
    ...over,
  };
}

describe('Plans', () => {
  it('charges launch prices and keeps the deck’s prices and limits', () => {
    // Launch prices are charged; the deck's prices stay as the standard prices shown beside them.
    expect(PLANS.starter).toMatchObject({ yearlyPriceSar: '9000', monthlyPriceSar: '900', yearlyPriceUsd: '2400' });
    expect(PLANS.starter).toMatchObject({ standardYearlyPriceSar: '18000', standardMonthlyPriceSar: '1500', standardYearlyPriceUsd: '4800' });
    expect(PLANS.professional).toMatchObject({ yearlyPriceSar: '24000', yearlyPriceUsd: '6400', standardYearlyPriceSar: '45000', monthlyPriceSar: null });
    expect(PLANS.enterprise).toMatchObject({ yearlyPriceSar: '60000', standardYearlyPriceSar: '120000', priceIsFrom: true, selfServe: false });
    expect(planLimits(PLANS.starter)).toMatchObject({ users: 3, bidsPerMonth: 5 });
    expect(planLimits(PLANS.professional)).toMatchObject({ users: 10, bidsPerMonth: null });
    expect(planLimits(PLANS.enterprise).users).toBeNull();
    // Values the deck does not give are flagged as examples, so the screens can say so.
    expect(PLANS.starter.limits.aiRunsPerMonth.example).toBe(true);
    expect(PLANS.starter.limits.users.example).toBe(false);
  });
});

describe('Subscription rules', () => {
  const now = new Date('2027-06-01T09:00:00.000Z');

  it('reads trials, renewals, the grace period and cancellations from their dates', () => {
    expect(resolveState(null, now)).toMatchObject({ status: 'not_configured', canCreateWork: true });
    expect(resolveState(record({ status: 'trialing', trialEndsAt: '2027-06-08T09:00:00.000Z' }), now)).toMatchObject({ status: 'trialing', daysLeft: 7 });
    expect(resolveState(record({ status: 'trialing', trialEndsAt: '2027-05-31T00:00:00.000Z' }), now)).toMatchObject({ status: 'trial_ended', canCreateWork: false });
    expect(resolveState(record(), now)).toMatchObject({ status: 'active', canCreateWork: true });
    expect(resolveState(record({ cancelAtPeriodEnd: true }), now).status).toBe('ending');
    const ended = { currentPeriodStart: '2026-05-25T00:00:00.000Z', currentPeriodEnd: '2027-05-25T00:00:00.000Z' };
    expect(resolveState(record(ended), now)).toMatchObject({ status: 'renewal_due', canCreateWork: true });
    expect(resolveState(record({ ...ended, cancelAtPeriodEnd: true }), now)).toMatchObject({ status: 'cancelled', canCreateWork: false });
    expect(resolveState(record({ currentPeriodEnd: '2027-05-01T00:00:00.000Z' }), now)).toMatchObject({ status: 'expired', canCreateWork: false });
  });

  it('applies contract limits over the plan and warns near a limit', () => {
    const state = resolveState(record({ limitOverrides: { users: 5, bidsPerMonth: null } }), now);
    expect(state.limits).toMatchObject({ users: 5, bidsPerMonth: null });
    const meters = usageMeters({ users: 4, bidsPerMonth: 40, aiRunsPerMonth: 60, storageMb: 1 }, state.limits);
    expect(meters.find((m) => m.key === 'users')?.level).toBe('warning');
    expect(meters.find((m) => m.key === 'aiRunsPerMonth')?.level).toBe('at_limit');
    expect(checkAllowance(state, { users: 5, bidsPerMonth: 40, aiRunsPerMonth: 0, storageMb: 0 }, 'users')?.code).toBe('limit_reached');
    expect(checkAllowance(state, { users: 4, bidsPerMonth: 999, aiRunsPerMonth: 0, storageMb: 0 }, 'bidsPerMonth')).toBeNull();
  });

  it('computes invoices with decimal maths, VAT at 15% and the founding discount', () => {
    expect(invoiceAmounts('45000', '40')).toEqual({ subtotalSar: '45000.00', discountSar: '18000.00', vatSar: '4050.00', totalSar: '31050.00' });
    expect(invoiceAmounts('1500', '0')).toEqual({ subtotalSar: '1500.00', discountSar: '0.00', vatSar: '225.00', totalSar: '1725.00' });
    // Half way through a Starter year, Professional costs half the difference: (24,000 - 9,000) / 2.
    const half = prorationSubtotal(record({ currentPeriodStart: '2027-01-01T00:00:00.000Z', currentPeriodEnd: '2028-01-01T00:00:00.000Z' }), 'professional', new Date('2027-07-02T12:00:00.000Z'));
    expect(half.toFixed(2)).toBe('7500.00');
  });

  it('counts months from the 1st in Riyadh time and keeps month ends when renewing', () => {
    expect(riyadhMonthStart(new Date('2027-02-28T22:30:00.000Z'))).toBe('2027-02-28T21:00:00.000Z');
    expect(riyadhMonthStart(new Date('2027-02-10T10:00:00.000Z'))).toBe('2027-01-31T21:00:00.000Z');
    expect(addCycle('2027-01-31T00:00:00.000Z', 'monthly')).toBe('2027-02-28T00:00:00.000Z');
    expect(addCycle('2028-02-29T00:00:00.000Z', 'yearly')).toBe('2029-02-28T00:00:00.000Z');
  });
});

describe('Subscriptions in the app', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;

  const req = (userId: string, tenantId: string, url: string, method = 'GET', body?: unknown) =>
    buildAuthedRequest({ url: `${API}${url}`, method, userId, tenantId, body });

  async function newBid(userId: string, tenantId: string, title: string) {
    return bidsPost(
      req(userId, tenantId, '/bids', 'POST', {
        title,
        customerName: 'Synthetic buyer',
        opportunityCode: `T-${title.replace(/\W/g, '')}`,
        deadline: '2027-03-20T14:00:00+03:00',
      })
    );
  }

  beforeAll(async () => {
    process.env.PLATFORM_OWNER_EMAILS = 'admin@demo-najd.example';
    ({ db, cleanup } = await setupIsolatedTestEnv());
    // Red Sea (Starter trial) has no admin in the demo seed; add one for these tests.
    await db.execute(`INSERT INTO users (id, email, name, password_hash, mfa_enabled, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      'usr_admin_b',
      'admin@demo-redsea.example',
      'Red Sea Admin',
      'x',
      false,
      true,
      new Date().toISOString(),
    ]);
    await db.execute(`INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`, ['mem_admin_b', B, 'usr_admin_b', 'admin', new Date().toISOString()]);
  });

  afterAll(async () => {
    delete process.env.PLATFORM_OWNER_EMAILS;
    await cleanup();
  });

  it('shows the plan, usage and billing history to the company admin only', async () => {
    const res = await subGet(req('usr_admin_a', A, '/subscription'));
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.record.planCode).toBe('professional');
    expect(d.state.status).toBe('active');
    expect(d.invoices[0]).toMatchObject({ status: 'paid', total_sar: '27600.00' });
    expect(d.meters.map((m: { key: string }) => m.key)).toEqual(['users', 'bidsPerMonth', 'aiRunsPerMonth', 'storageMb']);
    expect((await subGet(req('usr_owner_a', A, '/subscription'))).status).toBe(403);
    const notice = await (await noticeGet(req('usr_owner_a', A, '/subscription/notice'))).json();
    expect(notice).toMatchObject({ configured: true, status: 'active', isAdmin: false });
    expect(notice.invoices).toBeUndefined();
  });

  it('stops new users at the plan’s seat limit', async () => {
    // Starter allows 3 active users; Red Sea has 2 (owner and admin).
    const add = (n: number) => usersPost(req('usr_admin_b', B, '/admin/users', 'POST', { email: `user${n}@demo-redsea.example`, name: `User ${n}`, role: 'contributor' }));
    expect((await add(1)).status).toBe(201);
    const refused = await add(2);
    expect(refused.status).toBe(402);
    expect((await refused.json()).code).toBe('limit_reached');
  });

  it('stops new bids at the monthly limit and keeps the six-step agent for higher plans', async () => {
    // The demo seed already created this month's sample bids for Red Sea.
    const seeded = await db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM bids WHERE tenant_id = ?`, [B]);
    for (let i = Number(seeded?.count ?? 0) + 1; i <= 5; i++) expect((await newBid('usr_owner_b', B, `Starter bid ${i}`)).status).toBe(201);
    const sixth = await newBid('usr_owner_b', B, 'Starter bid 6');
    expect(sixth.status).toBe(402);
    expect((await sixth.json()).error).toMatch(/5 new bids a month/);

    const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1`, [B]);
    const agent = await agentStart(req('usr_owner_b', B, `/bids/${bid!.id}/agent`, 'POST', {}), { params: Promise.resolve({ id: bid!.id }) });
    expect(agent.status).toBe(402);
    expect((await agent.json()).code).toBe('feature_not_in_plan');
  });

  it('lets the admin pick a plan in the trial, then start paying, with an invoice', async () => {
    const trial = await subPost(req('usr_admin_b', B, '/subscription', 'POST', { action: 'change_plan', planCode: 'professional' }));
    expect(trial.status).toBe(200);
    expect((await trial.json()).record).toMatchObject({ planCode: 'professional', status: 'trialing' });
    // Professional has no monthly price.
    expect((await subPost(req('usr_admin_b', B, '/subscription', 'POST', { action: 'start_subscription', planCode: 'professional', billingCycle: 'monthly' }))).status).toBe(400);
    const start = await subPost(req('usr_admin_b', B, '/subscription', 'POST', { action: 'start_subscription', planCode: 'professional', billingCycle: 'yearly' }));
    const d = await start.json();
    expect(start.status).toBe(200);
    expect(d.state.status).toBe('active');
    expect(d.invoice).toMatchObject({ kind: 'subscription', subtotal_sar: '24000.00', vat_sar: '3600.00', total_sar: '27600.00', status: 'issued' });
    // Enterprise is set by the platform owner under a contract.
    expect((await subPost(req('usr_admin_b', B, '/subscription', 'POST', { action: 'change_plan', planCode: 'enterprise' }))).status).toBe(409);
    // Downgrading at renewal is refused while the company has more users than Starter allows.
    await usersPost(req('usr_admin_b', B, '/admin/users', 'POST', { email: 'user9@demo-redsea.example', name: 'User 9', role: 'contributor' }));
    const down = await subPost(req('usr_admin_b', B, '/subscription', 'POST', { action: 'change_plan', planCode: 'starter' }));
    expect(down.status).toBe(409);
  });

  it('pauses new work when the trial ends but keeps bids readable', async () => {
    await db.execute(`UPDATE tenant_subscriptions SET status = 'trialing', trial_ends_at = ? WHERE tenant_id = ?`, ['2026-01-01T00:00:00.000Z', B]);
    const res = await newBid('usr_owner_b', B, 'After the trial');
    expect(res.status).toBe(402);
    expect((await res.json()).code).toBe('subscription_inactive');
    expect((await bidsGet(req('usr_owner_b', B, '/bids'))).status).toBe(200);
  });

  it('gives the platform owner every company and full control, and nobody else', async () => {
    expect((await platformGet(req('usr_admin_b', B, '/platform/subscriptions'))).status).toBe(403);
    const list = await platformGet(req('usr_admin_a', A, '/platform/subscriptions'));
    expect(list.status).toBe(200);
    const d = await list.json();
    expect(d.companies.map((c: { tenantId: string }) => c.tenantId).sort()).toEqual([A, B].sort());
    expect(d.summary.companies).toBe(2);

    const params = { params: Promise.resolve({ tenantId: B }) };
    const patch = await platformPatch(
      req('usr_admin_a', A, `/platform/subscriptions/${B}`, 'PATCH', {
        planCode: 'enterprise',
        status: 'active',
        priceOverrideSar: '150000',
        discountPct: '10',
        limitOverrides: { users: 40 },
        currentPeriodStart: '2027-01-01T00:00:00+03:00',
        currentPeriodEnd: '2027-12-31T00:00:00+03:00',
      }),
      params
    );
    expect(patch.status).toBe(200);
    const snap = (await patch.json()).snapshot;
    expect(snap.record).toMatchObject({ planCode: 'enterprise', priceOverrideSar: expect.stringMatching(/^150000/) });
    expect(snap.state.limits.users).toBe(40);

    const renew = await platformPost(req('usr_admin_a', A, `/platform/subscriptions/${B}`, 'POST', { action: 'renew' }), params);
    const renewed = (await renew.json()).snapshot;
    const inv = renewed.invoices.find((i: { kind: string }) => i.kind === 'renewal');
    // 150,000 less 10% = 135,000, plus 15% VAT = 155,250.
    expect(inv).toMatchObject({ subtotal_sar: '150000.00', discount_sar: '15000.00', total_sar: '155250.00', status: 'issued' });

    const paid = await platformPost(req('usr_admin_a', A, `/platform/subscriptions/${B}`, 'POST', { action: 'mark_paid', invoiceId: inv.id, reference: 'TRF-1' }), params);
    const after = (await paid.json()).snapshot.invoices.find((i: { id: string }) => i.id === inv.id);
    expect(after).toMatchObject({ status: 'paid', payment_reference: 'TRF-1' });

    // Changes are written to the company's own audit trail.
    const audit = await db.query<{ event_type: string }>(`SELECT event_type FROM audit_events WHERE tenant_id = ? AND event_type LIKE 'subscription.%'`, [B]);
    expect(audit.map((a) => a.event_type)).toEqual(expect.arrayContaining(['subscription.updated_by_platform_owner', 'subscription.renewed', 'subscription.invoice_paid']));
  });
});
