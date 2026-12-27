import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET, PATCH, PUT } from '@/app/api/bids/[id]/submission-readiness/route';
import { SAUDI_REQUIREMENTS, STANDARD_TERMS } from '@/lib/saudi-tender/catalogue';
import {
  addCalendarDays,
  addWorkingDays,
  formatDualDate,
  formatHijriNumeric,
  parseIsoDate,
  suggestRegime,
} from '@/lib/saudi-tender/dates';
import {
  DEFAULT_PROFILE,
  evaluateSubmissionReadiness,
  findTenderMentions,
  type ChecklistItemState,
  type SubmissionProfile,
} from '@/lib/saudi-tender/readiness';
import { riyadhDate } from '@/server/services/saudi-submission';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TODAY = '2026-12-14';

function profile(overrides: Partial<SubmissionProfile> = {}): SubmissionProfile {
  return { ...DEFAULT_PROFILE, openingDate: '2027-01-20', ...overrides };
}

function ready(itemKey: string, extra: Partial<ChecklistItemState> = {}): ChecklistItemState {
  return { itemKey, status: 'ready', referenceNo: 'REF', issueDate: null, expiryDate: '2027-12-31', notes: '', ...extra };
}

describe('Saudi tender catalogue', () => {
  it('gives every requirement a unique key, a source and bilingual titles', () => {
    const keys = SAUDI_REQUIREMENTS.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of SAUDI_REQUIREMENTS) {
      expect(r.sources.length).toBeGreaterThan(0);
      expect(r.titleEn.length).toBeGreaterThan(3);
      expect(/[؀-ۿ]/.test(r.titleAr)).toBe(true);
      // Stateful (global) regexes would make tender scanning skip matches.
      expect(r.tenderKeywords.global).toBe(false);
    }
  });

  it('marks every term of the new 1448H law as requiring authorized review', () => {
    expect(STANDARD_TERMS.gtpl_1448.every((t) => t.verification === 'requires_authorized_review')).toBe(true);
    expect(STANDARD_TERMS.gtpl_1440.length).toBeGreaterThan(5);
  });
});

describe('Saudi tender dates', () => {
  it('converts Gregorian dates to Umm al-Qura Hijri dates', () => {
    expect(formatHijriNumeric('2026-09-04')).toBe('22/03/1448');
    expect(formatHijriNumeric('2019-08-01')).toBe('29/11/1440');
    expect(formatDualDate('2026-09-04')).toContain('1448');
  });

  it('rejects impossible dates instead of rolling them over', () => {
    expect(parseIsoDate('2027-02-30')).toBeNull();
    expect(parseIsoDate('2027-02-28')).not.toBeNull();
    expect(addCalendarDays('2027-01-20', 90)).toBe('2027-04-20');
  });

  it('counts working days without Fridays and Saturdays', () => {
    // 2026-12-17 is a Thursday: the next working day is Sunday 20 December.
    expect(addWorkingDays('2026-12-17', 1)).toBe('2026-12-20');
    expect(addWorkingDays('2026-12-13', 5)).toBe('2026-12-20');
  });

  it('suggests the 1440H law for tenders announced before the new law takes effect', () => {
    expect(suggestRegime('2026-12-01')).toBe('gtpl_1440');
    expect(suggestRegime('2027-03-01')).toBe('gtpl_1448');
  });

  it('turns a UTC deadline into the calendar date in Riyadh', () => {
    expect(riyadhDate('2027-01-19T22:30:00.000Z')).toBe('2027-01-20');
    expect(riyadhDate('2027-01-20T09:00:00.000Z')).toBe('2027-01-20');
  });
});

describe('Saudi submission readiness evaluation', () => {
  it('lists the core government documents as required and blocks until they are ready', () => {
    const r = evaluateSubmissionReadiness({ profile: profile(), items: [], today: TODAY });
    const mandatory = r.items.filter((i) => i.applicability === 'mandatory').map((i) => i.key);
    expect(mandatory).toEqual(
      expect.arrayContaining([
        'commercial_registration',
        'zakat_tax_certificate',
        'gosi_certificate',
        'chamber_membership',
        'saudization_certificate',
        'initial_guarantee',
        'technical_offer',
        'financial_offer',
        'tender_booklet_purchased',
      ])
    );
    expect(mandatory).not.toContain('classification_certificate');
    expect(r.readinessPct).toBe(0);
    expect(r.counts.blockers).toBe(r.counts.mandatory);
  });

  it('treats other documents the booklet asks for as optional: no blocker, and no warning when marked not applicable', () => {
    const open = evaluateSubmissionReadiness({ profile: profile(), items: [], today: TODAY });
    const item = open.items.find((i) => i.key === 'tender_specific_documents')!;
    expect(item.applicability).toBe('recommended');
    expect(item.optional).toBe(true);
    expect(open.issues.filter((i) => i.itemKey === 'tender_specific_documents')).toEqual([]);
    const na = evaluateSubmissionReadiness({
      profile: profile(),
      items: [{ itemKey: 'tender_specific_documents', status: 'not_applicable', referenceNo: '', issueDate: null, expiryDate: null, notes: '' }],
      today: TODAY,
    });
    expect(na.issues.filter((i) => i.itemKey === 'tender_specific_documents')).toEqual([]);
  });

  it('adds optional items only when the tender calls for them', () => {
    const r = evaluateSubmissionReadiness({
      profile: profile({ requiresClassification: true, localContentRequired: true, includesSupplyItems: true }),
      items: [],
      today: TODAY,
    });
    const byKey = Object.fromEntries(r.items.map((i) => [i.key, i.applicability]));
    expect(byKey.classification_certificate).toBe('mandatory');
    expect(byKey.local_content_target).toBe('mandatory');
    expect(byKey.national_products_share).toBe('mandatory');
  });

  it('blocks a document that expires before the bid opening date', () => {
    const r = evaluateSubmissionReadiness({
      profile: profile(),
      items: [ready('gosi_certificate', { expiryDate: '2027-01-10' })],
      today: TODAY,
    });
    const gosi = r.items.find((i) => i.key === 'gosi_certificate')!;
    expect(gosi.issues.some((i) => i.severity === 'blocker' && /before the bid opening/.test(i.message))).toBe(true);
  });

  it('treats the Saudization certificate as valid for 90 days from issue', () => {
    const stale = evaluateSubmissionReadiness({
      profile: profile(),
      items: [ready('saudization_certificate', { issueDate: '2026-10-01', expiryDate: null })],
      today: TODAY,
    });
    const s1 = stale.items.find((i) => i.key === 'saudization_certificate')!;
    expect(s1.effectiveExpiry).toBe('2026-12-30');
    expect(s1.issues.some((i) => i.severity === 'blocker')).toBe(true);

    const fresh = evaluateSubmissionReadiness({
      profile: profile(),
      items: [ready('saudization_certificate', { issueDate: '2026-12-10', expiryDate: null })],
      today: TODAY,
    });
    const s2 = fresh.items.find((i) => i.key === 'saudization_certificate')!;
    expect(s2.issues.some((i) => i.severity === 'blocker')).toBe(false);
  });

  it('requires the initial guarantee to run 90 days past opening', () => {
    const short = evaluateSubmissionReadiness({
      profile: profile(),
      items: [ready('initial_guarantee', { expiryDate: '2027-03-01' })],
      today: TODAY,
    });
    expect(short.items.find((i) => i.key === 'initial_guarantee')!.issues.some((i) => i.severity === 'blocker')).toBe(true);
    expect(short.keyDates.initialGuaranteeMinExpiry).toBe('2027-04-20');

    const ok = evaluateSubmissionReadiness({
      profile: profile(),
      items: [ready('initial_guarantee', { expiryDate: '2027-04-20' })],
      today: TODAY,
    });
    expect(ok.items.find((i) => i.key === 'initial_guarantee')!.issues).toHaveLength(0);
  });

  it('calculates guarantee amounts with exact decimal arithmetic', () => {
    const r = evaluateSubmissionReadiness({
      profile: profile({ offerValueSar: '1234567.89', initialGuaranteePct: '2' }),
      items: [],
      today: TODAY,
    });
    expect(r.guarantees.initialAmountSar).toBe('24691.36');
    expect(r.guarantees.finalAmountSar).toBe('61728.40');
    expect(r.guarantees.finalMayBeExempt).toBe(false);
    expect(r.twoFilesRequired).toBeNull();

    const big = evaluateSubmissionReadiness({ profile: profile({ offerValueSar: '5000000' }), items: [], today: TODAY });
    expect(big.twoFilesRequired).toBe(true);
    expect(big.guarantees.initialAmountSar).toBe('50000.00');
  });

  it('warns when the initial guarantee percentage is outside 1% to 2%', () => {
    const r = evaluateSubmissionReadiness({ profile: profile({ initialGuaranteePct: '5' }), items: [], today: TODAY });
    expect(r.issues.some((i) => i.itemKey === 'initial_guarantee' && /1% to 2%/.test(i.message))).toBe(true);
  });

  it('exempts local SMEs from the initial guarantee only', () => {
    const r = evaluateSubmissionReadiness({
      profile: profile({ isLocalSme: true, offerValueSar: '200000' }),
      items: [],
      today: TODAY,
    });
    expect(r.items.find((i) => i.key === 'initial_guarantee')!.applicability).toBe('not_applicable');
    expect(r.items.find((i) => i.key === 'sme_evidence')!.applicability).toBe('mandatory');
    expect(r.guarantees.initialRequired).toBe(false);
    expect(r.guarantees.finalAmountSar).toBe('10000.00');
  });

  it('computes offer validity from the opening date under each law', () => {
    const old = evaluateSubmissionReadiness({ profile: profile(), items: [], today: TODAY });
    expect(old.keyDates.offerValidUntil).toBe('2027-04-20');
    expect(old.keyDates.offerValidityApproximate).toBe(false);

    const next = evaluateSubmissionReadiness({ profile: profile({ regime: 'gtpl_1448' }), items: [], today: TODAY });
    expect(next.keyDates.offerValidityApproximate).toBe(true);
    expect(next.keyDates.offerValidUntil! > old.keyDates.offerValidUntil!).toBe(true);
    expect(next.guarantees.finalExemptionThresholdSar).toBe('300000');
  });

  it('treats private tenders as guidance, without government terms', () => {
    const r = evaluateSubmissionReadiness({ profile: profile({ sector: 'private' }), items: [], today: TODAY });
    expect(r.terms).toHaveLength(0);
    expect(r.items.find((i) => i.key === 'commercial_registration')!.applicability).toBe('recommended');
    expect(r.items.find((i) => i.key === 'tender_booklet_purchased')!.applicability).toBe('not_applicable');
    expect(r.guarantees.initialRequired).toBe(false);
  });

  it('reaches 100% only when every required item is ready and valid', () => {
    const base = evaluateSubmissionReadiness({ profile: profile(), items: [], today: TODAY });
    const items = base.items
      .filter((i) => i.applicability === 'mandatory')
      .map((i) =>
        i.key === 'saudization_certificate'
          ? ready(i.key, { issueDate: '2026-12-10', expiryDate: null })
          : ready(i.key, { expiryDate: '2027-12-31' })
      );
    const r = evaluateSubmissionReadiness({ profile: profile(), items, today: TODAY });
    expect(r.readinessPct).toBe(100);
    expect(r.counts.blockers).toBe(0);
  });

  it('finds where the tender pack asks for each document, skipping superseded files', () => {
    const mentions = findTenderMentions([
      {
        id: 'sf_1',
        original_name: 'booklet.pdf',
        superseded_by: null,
        extracted_pages_json: JSON.stringify([
          { page: 4, text: 'The bidder shall attach a valid Saudization certificate and GOSI certificate.' },
          { page: 7, text: 'يجب تقديم الضمان الابتدائي بنسبة ٢٪ من قيمة العرض' },
        ]),
      },
      {
        id: 'sf_old',
        original_name: 'old.pdf',
        superseded_by: 'sf_1',
        extracted_pages_json: JSON.stringify([{ page: 1, text: 'Chamber of Commerce certificate' }]),
      },
      { id: 'sf_bad', original_name: 'bad.pdf', superseded_by: null, extracted_pages_json: 'not json' },
    ]);
    expect(mentions.saudization_certificate?.[0]).toEqual({ fileId: 'sf_1', fileName: 'booklet.pdf', page: 4 });
    expect(mentions.gosi_certificate?.[0]?.page).toBe(4);
    expect(mentions.initial_guarantee?.[0]?.page).toBe(7);
    expect(mentions.chamber_membership).toBeUndefined();
  });

  it('does not warn about missing expiry dates on optional (not_applicable) items', () => {
    const r = evaluateSubmissionReadiness({
      profile: profile(),
      items: [
        ready('classification_certificate', { expiryDate: null }),
        ready('contractors_authority_membership', { expiryDate: null }),
        ready('engineers_council_membership', { expiryDate: null }),
        ready('investment_licence', { expiryDate: null }),
      ],
      today: TODAY,
    });
    for (const key of ['classification_certificate', 'contractors_authority_membership', 'engineers_council_membership', 'investment_licence']) {
      const item = r.items.find((i) => i.key === key)!;
      expect(item.applicability).toBe('not_applicable');
      expect(item.issues.filter((i) => i.severity === 'warning')).toHaveLength(0);
    }
  });
});

describe('Submission readiness API', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  const bidId = 'bid_demo_riyadh_01';
  const url = `http://localhost:3000/api/bids/${bidId}/submission-readiness`;
  const params = { params: Promise.resolve({ id: bidId }) };

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('returns defaults from the bid, saves the profile and items, and audits the changes', async () => {
    const res = await GET(buildAuthedRequest({ url, userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh' }), params);
    expect(res.status).toBe(200);
    const initial = await res.json();
    expect(initial.profile.saved).toBe(false);
    expect(initial.profile.openingDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(initial.readiness.items.length).toBe(SAUDI_REQUIREMENTS.length);

    const putRes = await PUT(
      buildAuthedRequest({
        url,
        method: 'PUT',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          sector: 'government',
          regime: 'gtpl_1440',
          announcementDate: '2026-12-01',
          openingDate: '2027-01-20',
          offerValueSar: '2500000',
          initialGuaranteePct: '1',
          requiresClassification: true,
          notes: 'Booklet section 3 lists the documents.',
        },
      }),
      params
    );
    expect(putRes.status).toBe(200);
    const saved = await putRes.json();
    expect(saved.profile.saved).toBe(true);
    expect(saved.profile.requiresClassification).toBe(true);
    expect(saved.profile.isLocalSme).toBe(false);
    expect(saved.readiness.guarantees.initialAmountSar).toBe('25000.00');

    // Expiry dates are optional until the company turns the check on in its profile.
    await ctx.db.execute(`UPDATE company_profiles SET check_document_expiry = ? WHERE tenant_id = ?`, [true, 'ten_demo_riyadh']);

    const patchRes = await PATCH(
      buildAuthedRequest({
        url,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'gosi_certificate', status: 'ready', referenceNo: 'G-1', issueDate: '2026-12-01', expiryDate: '2027-01-10' },
      }),
      params
    );
    expect(patchRes.status).toBe(200);
    const afterItem = await patchRes.json();
    const gosi = afterItem.readiness.items.find((i: { key: string }) => i.key === 'gosi_certificate');
    expect(gosi.state.status).toBe('ready');
    expect(gosi.issues.some((i: { severity: string }) => i.severity === 'blocker')).toBe(true);

    // Updating the same item again changes the row in place.
    const again = await PATCH(
      buildAuthedRequest({
        url,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'gosi_certificate', status: 'ready', referenceNo: 'G-2', expiryDate: '2027-06-30' },
      }),
      params
    );
    const againJson = await again.json();
    const gosi2 = againJson.readiness.items.find((i: { key: string }) => i.key === 'gosi_certificate');
    expect(gosi2.state.referenceNo).toBe('G-2');
    expect(gosi2.issues).toHaveLength(0);

    const rows = await ctx.db.query<{ n: number | string }>(
      `SELECT COUNT(*) AS n FROM bid_submission_items WHERE tenant_id = ? AND bid_id = ?`,
      ['ten_demo_riyadh', bidId]
    );
    expect(Number(rows[0]!.n)).toBe(1);

    const audits = await ctx.db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? AND resource_id = ? AND event_type LIKE 'bid.submission_%'`,
      ['ten_demo_riyadh', bidId]
    );
    expect(audits.map((a) => a.event_type).sort()).toEqual([
      'bid.submission_item_updated',
      'bid.submission_item_updated',
      'bid.submission_profile_updated',
    ]);
  });

  it('rejects invalid input', async () => {
    const badItem = await PATCH(
      buildAuthedRequest({
        url,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'not_a_real_item', status: 'ready' },
      }),
      params
    );
    expect(badItem.status).toBe(400);

    const badDates = await PATCH(
      buildAuthedRequest({
        url,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'gosi_certificate', status: 'ready', issueDate: '2027-02-01', expiryDate: '2027-01-01' },
      }),
      params
    );
    expect(badDates.status).toBe(400);

    const badProfile = await PUT(
      buildAuthedRequest({
        url,
        method: 'PUT',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { sector: 'government', regime: 'gtpl_1440', offerValueSar: '-5', openingDate: '2027-02-30' },
      }),
      params
    );
    expect(badProfile.status).toBe(400);
  });

  it('lets reviewers read but not change the checklist', async () => {
    const res = await PATCH(
      buildAuthedRequest({
        url,
        method: 'PATCH',
        userId: 'usr_tech_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'gosi_certificate', status: 'ready' },
      }),
      params
    );
    expect(res.status).toBe(403);
  });

  it('does not reveal or change another tenant’s bid', async () => {
    const read = await GET(buildAuthedRequest({ url, userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect(read.status).toBe(404);

    const write = await PUT(
      buildAuthedRequest({
        url,
        method: 'PUT',
        userId: 'usr_owner_b',
        tenantId: 'ten_demo_jeddah',
        body: { sector: 'private', regime: 'gtpl_1440' },
      }),
      params
    );
    expect(write.status).toBe(404);

    const rows = await ctx.db.query<{ n: number | string }>(`SELECT COUNT(*) AS n FROM bid_submission_profiles`, []);
    expect(Number(rows[0]!.n)).toBe(0);
  });
});
