import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET, PATCH, PUT } from '@/app/api/bids/[id]/tracking/route';
import {
  EMPTY_OUTCOME,
  KEY_DATE_KINDS,
  KEY_DATE_LABELS,
  LOSS_REASON_LABELS,
  LOSS_REASONS,
  OUTCOME_LABELS,
  OUTCOME_RESULTS,
  dateUrgency,
  parseLossReasons,
  priceGapPct,
  reviewOutcome,
  scheduleKeyDates,
  summariseOutcomes,
} from '@/lib/bid-tracking';
import { getTenantDashboardKpis } from '@/server/services/dashboard-kpis';
import { todayInRiyadh } from '@/server/services/bid-tracking';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TODAY = '2026-12-14';

describe('Bid tracking labels', () => {
  it('gives every kind, result and loss reason an English and Arabic label', () => {
    for (const k of KEY_DATE_KINDS) expect(/[؀-ۿ]/.test(KEY_DATE_LABELS[k].ar)).toBe(true);
    for (const r of OUTCOME_RESULTS) expect(/[؀-ۿ]/.test(OUTCOME_LABELS[r].ar)).toBe(true);
    for (const r of LOSS_REASONS) expect(LOSS_REASON_LABELS[r].en.length).toBeGreaterThan(2);
  });
});

describe('Key date urgency', () => {
  it('sorts dates and marks overdue, today, soon, later and done', () => {
    const items = scheduleKeyDates(
      [
        { kind: 'envelope_opening', date: '2027-01-20', label: '', done: false },
        { kind: 'enquiry_deadline', date: '2026-12-10', label: '', done: false },
        { kind: 'site_visit', date: '2026-12-14', label: 'Gate 3', done: false },
        { kind: 'pre_bid_meeting', date: '2026-12-18', label: '', done: false },
        { kind: 'other', date: '2026-12-01', label: 'Bond request', done: true },
        { kind: 'other', date: '2027-02-30', label: 'impossible date', done: false },
      ],
      TODAY
    );
    expect(items.map((i) => i.kind)).toEqual(['other', 'enquiry_deadline', 'site_visit', 'pre_bid_meeting', 'envelope_opening']);
    expect(items.map((i) => i.urgency)).toEqual(['done', 'overdue', 'today', 'soon', 'later']);
    expect(items[1]!.daysLeft).toBe(-4);
    expect(items[3]!.daysLeft).toBe(4);
  });

  it('treats a date exactly 7 days away as soon and 8 days away as later', () => {
    expect(dateUrgency('2026-12-21', TODAY, false).urgency).toBe('soon');
    expect(dateUrgency('2026-12-22', TODAY, false).urgency).toBe('later');
  });

  it('uses the calendar date in Riyadh, not UTC', () => {
    // 22:30 UTC on the 13th is already 01:30 on the 14th in Riyadh.
    expect(todayInRiyadh(new Date('2026-12-13T22:30:00Z'))).toBe('2026-12-14');
  });
});

describe('Bid outcome checks', () => {
  it('asks for loss reasons, the award date and the winning price on a lost bid', () => {
    const issues = reviewOutcome({ ...EMPTY_OUTCOME, result: 'lost', ourPriceSar: '1000000' });
    expect(issues.map((i) => i.field).sort()).toEqual(['decidedOn', 'lossReasons', 'winningPriceSar']);
  });

  it('flags an award date before the submission date', () => {
    const issues = reviewOutcome({
      ...EMPTY_OUTCOME,
      result: 'won',
      ourPriceSar: '500',
      submittedOn: '2026-12-10',
      decidedOn: '2026-12-01',
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.field).toBe('decidedOn');
  });

  it('has nothing to say about a bid still in progress', () => {
    expect(reviewOutcome(EMPTY_OUTCOME)).toEqual([]);
  });

  it('works out the price gap with exact decimals', () => {
    expect(priceGapPct('1150000', '1000000')).toBe('15.0');
    expect(priceGapPct('950000', '1000000')).toBe('-5.0');
    expect(priceGapPct('0.1', '0.3')).toBe('-66.7');
    expect(priceGapPct(null, '1000000')).toBeNull();
    expect(priceGapPct('100', '0')).toBeNull();
  });

  it('summarises win rate, won value and the most common loss reasons', () => {
    const summary = summariseOutcomes([
      { result: 'won', ourPriceSar: '1000000.50', lossReasons: [] },
      { result: 'won', ourPriceSar: '250000', lossReasons: [] },
      { result: 'lost', ourPriceSar: null, lossReasons: ['price', 'local_content'] },
      { result: 'submitted', ourPriceSar: null, lossReasons: [] },
      { result: 'no_bid', ourPriceSar: null, lossReasons: [] },
    ]);
    expect(summary).toMatchObject({ decided: 3, won: 2, lost: 1, winRatePct: '66.7', wonValueSar: '1250000.50', awaitingResult: 1 });
    expect(summary.topLossReasons.map((r) => r.reason)).toEqual(['price', 'local_content']);
    expect(summariseOutcomes([]).winRatePct).toBeNull();
  });

  it('drops unknown and repeated loss reasons from stored values', () => {
    expect(parseLossReasons('price, made_up,price,experience')).toEqual(['price', 'experience']);
    expect(parseLossReasons('')).toEqual([]);
  });
});

describe('Bid tracking API', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  const bidId = 'bid_demo_riyadh_01';
  const url = `http://localhost:3000/api/bids/${bidId}/tracking`;
  const params = { params: Promise.resolve({ id: bidId }) };

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  function owner(method: 'PUT' | 'PATCH', body: unknown) {
    return buildAuthedRequest({ url, method, userId: 'usr_owner_a', tenantId: 'ten_demo_riyadh', body });
  }

  it('saves key dates and a lost result, and audits both without prices', async () => {
    const empty = await GET(buildAuthedRequest({ url, userId: 'usr_owner_a', tenantId: 'ten_demo_riyadh' }), params);
    expect(empty.status).toBe(200);
    const initial = await empty.json();
    expect(initial.keyDates).toEqual([]);
    expect(initial.outcome.saved).toBe(false);
    expect(initial.outcome.result).toBe('in_progress');
    expect(initial.bidDeadline).toBe('2026-12-20');

    const put = await PUT(
      owner('PUT', {
        dates: [
          { kind: 'envelope_opening', date: '2027-01-20' },
          { kind: 'enquiry_deadline', date: '2026-12-16', label: 'Questions through Etimad', done: false },
        ],
      }),
      params
    );
    expect(put.status).toBe(200);
    const withDates = await put.json();
    expect(withDates.keyDates.map((d: { kind: string }) => d.kind)).toEqual(['enquiry_deadline', 'envelope_opening']);
    expect(withDates.keyDates[0].label).toBe('Questions through Etimad');

    // Saving the list again replaces it rather than adding to it.
    const replaced = await (await PUT(owner('PUT', { dates: [{ kind: 'site_visit', date: '2026-12-15', done: true }] }), params)).json();
    expect(replaced.keyDates).toHaveLength(1);
    expect(replaced.keyDates[0].urgency).toBe('done');

    const patch = await PATCH(
      owner('PATCH', {
        result: 'lost',
        submittedOn: '2026-12-20',
        decidedOn: '2027-02-01',
        ourPriceSar: '1150000',
        winningPriceSar: '1000000',
        winningBidder: 'Example Contracting Co.',
        lossReasons: ['price', 'price'],
        lessons: 'Labour rates were above market.',
      }),
      params
    );
    expect(patch.status).toBe(200);
    const lost = await patch.json();
    expect(lost.outcome).toMatchObject({ saved: true, result: 'lost', lossReasons: ['price'], ourPriceSar: '1150000' });
    expect(lost.priceGapPct).toBe('15.0');
    expect(lost.closed).toBe(true);
    expect(lost.issues).toEqual([]);
    expect(lost.pricesRedacted).toBe(false);

    // Changing the result to won clears the winner's details, which only belong to a lost bid.
    const won = await (await PATCH(owner('PATCH', { ...lost.outcome, result: 'won' }), params)).json();
    expect(won.outcome).toMatchObject({ result: 'won', winningBidder: '', winningPriceSar: null, lossReasons: [] });

    const rows = await ctx.db.query<{ n: number | string }>(`SELECT COUNT(*) AS n FROM bid_outcomes WHERE tenant_id = ?`, [
      'ten_demo_riyadh',
    ]);
    expect(Number(rows[0]!.n)).toBe(1);

    const audits = await ctx.db.query<{ event_type: string; metadata_json: string }>(
      `SELECT event_type, metadata_json FROM audit_events
       WHERE tenant_id = ? AND resource_id = ? AND event_type IN ('bid.key_dates_updated', 'bid.outcome_recorded')`,
      ['ten_demo_riyadh', bidId]
    );
    expect(audits.map((a) => a.event_type).sort()).toEqual([
      'bid.key_dates_updated',
      'bid.key_dates_updated',
      'bid.outcome_recorded',
      'bid.outcome_recorded',
    ]);
    for (const a of audits) {
      expect(String(a.metadata_json)).not.toContain('1150000');
      expect(String(a.metadata_json)).not.toContain('1000000');
    }
  });

  it('rejects invalid input', async () => {
    const badDate = await PUT(owner('PUT', { dates: [{ kind: 'site_visit', date: '2027-02-30' }] }), params);
    expect(badDate.status).toBe(400);

    const badKind = await PUT(owner('PUT', { dates: [{ kind: 'party', date: '2027-01-01' }] }), params);
    expect(badKind.status).toBe(400);

    const tooMany = await PUT(
      owner('PUT', { dates: Array.from({ length: 21 }, () => ({ kind: 'other', date: '2027-01-01' })) }),
      params
    );
    expect(tooMany.status).toBe(400);

    const badPrice = await PATCH(owner('PATCH', { result: 'won', ourPriceSar: '-5' }), params);
    expect(badPrice.status).toBe(400);

    const badReason = await PATCH(owner('PATCH', { result: 'lost', lossReasons: ['bad_luck'] }), params);
    expect(badReason.status).toBe(400);

    const notJson = await PATCH(owner('PATCH', null), params);
    expect(notJson.status).toBe(400);
  });

  it('lets reviewers read without prices but not change anything', async () => {
    await PATCH(
      owner('PATCH', { result: 'lost', ourPriceSar: '1150000', winningPriceSar: '1000000', lossReasons: ['price'], decidedOn: '2027-02-01' }),
      params
    );

    const read = await GET(buildAuthedRequest({ url, userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh' }), params);
    expect(read.status).toBe(200);
    const view = await read.json();
    expect(view.pricesRedacted).toBe(true);
    expect(view.outcome.ourPriceSar).toBeNull();
    expect(view.outcome.winningPriceSar).toBeNull();
    expect(view.priceGapPct).toBeNull();
    expect(view.outcome.lossReasons).toEqual(['price']);

    const write = await PUT(
      buildAuthedRequest({ url, method: 'PUT', userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh', body: { dates: [] } }),
      params
    );
    expect(write.status).toBe(403);

    const result = await PATCH(
      buildAuthedRequest({ url, method: 'PATCH', userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh', body: { result: 'won' } }),
      params
    );
    expect(result.status).toBe(403);
  });

  it('does not reveal or change another tenant’s bid', async () => {
    const read = await GET(buildAuthedRequest({ url, userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect(read.status).toBe(404);

    const write = await PATCH(
      buildAuthedRequest({ url, method: 'PATCH', userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah', body: { result: 'won' } }),
      params
    );
    expect(write.status).toBe(404);

    const dates = await PUT(
      buildAuthedRequest({
        url,
        method: 'PUT',
        userId: 'usr_owner_b',
        tenantId: 'ten_demo_jeddah',
        body: { dates: [{ kind: 'other', date: '2027-01-01' }] },
      }),
      params
    );
    expect(dates.status).toBe(404);

    const rows = await ctx.db.query<{ n: number | string }>(
      `SELECT (SELECT COUNT(*) FROM bid_outcomes) + (SELECT COUNT(*) FROM bid_key_dates) AS n`,
      []
    );
    expect(Number(rows[0]!.n)).toBe(0);
  });

  it('feeds win rate, overdue counts and upcoming key dates into the dashboard', async () => {
    const now = new Date('2026-12-14T09:00:00+03:00');
    const before = await getTenantDashboardKpis(ctx.db, 'ten_demo_riyadh', now);
    expect(before.winLoss.winRatePct).toBeNull();
    expect(before.upcomingKeyDates).toEqual([]);
    // The demo bid closes on 20 December, inside the 14-day window and not overdue.
    expect(before.overdueDeadlines).toBe(0);
    expect(before.upcomingDeadlines14d).toBeGreaterThanOrEqual(1);

    const later = await getTenantDashboardKpis(ctx.db, 'ten_demo_riyadh', new Date('2026-12-25T09:00:00+03:00'));
    expect(later.overdueDeadlines).toBeGreaterThanOrEqual(1);
    expect(later.upcomingDeadlines14d).toBeLessThan(before.upcomingDeadlines14d);

    await PUT(
      owner('PUT', {
        dates: [
          { kind: 'enquiry_deadline', date: '2026-12-12' },
          { kind: 'site_visit', date: '2026-12-16' },
          { kind: 'award_expected', date: '2027-03-01' },
          { kind: 'pre_bid_meeting', date: '2026-12-15', done: true },
        ],
      }),
      params
    );
    const withDates = await getTenantDashboardKpis(ctx.db, 'ten_demo_riyadh', now);
    expect(withDates.upcomingKeyDates.map((d) => [d.kind, d.urgency])).toEqual([
      ['enquiry_deadline', 'overdue'],
      ['site_visit', 'soon'],
    ]);
    expect(withDates.upcomingKeyDates[0]!.bidId).toBe(bidId);

    await PATCH(owner('PATCH', { result: 'won', ourPriceSar: '2000000', decidedOn: '2026-12-14' }), params);
    const afterWin = await getTenantDashboardKpis(ctx.db, 'ten_demo_riyadh', now);
    expect(afterWin.winLoss).toMatchObject({ decided: 1, won: 1, winRatePct: '100.0' });
    // A won bid is closed, so its open key dates no longer show as upcoming.
    expect(afterWin.upcomingKeyDates).toEqual([]);

    // The other tenant's dashboard does not see any of it.
    const other = await getTenantDashboardKpis(ctx.db, 'ten_demo_jeddah', now);
    expect(other.winLoss.decided).toBe(0);
    expect(other.upcomingKeyDates).toEqual([]);
  });
});
