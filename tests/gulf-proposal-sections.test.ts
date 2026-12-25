import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as standardGet, POST as standardPost } from '@/app/api/bids/[id]/sections/gulf-standard/route';
import { PUT as envelopesPut } from '@/app/api/bids/[id]/envelopes/route';
import { POST as createBid } from '@/app/api/bids/route';
import { COUNTRY_CODES } from '@/lib/gulf-tender/countries';
import {
  GULF_PROPOSAL_SECTIONS,
  countryFromJurisdiction,
  defaultSectionRows,
  gulfSectionByKey,
  missingSections,
  sectionLevel,
  sectionVerification,
  sectionsForEnvelope,
  templateSectionDefs,
} from '@/lib/gulf-tender/proposal-sections';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';
import type { DatabaseAdapter } from '@/server/db/adapter';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';

describe('Gulf proposal section catalogue', () => {
  it('has unique keys, Arabic titles and a source for every section', () => {
    const keys = GULF_PROPOSAL_SECTIONS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of GULF_PROPOSAL_SECTIONS) {
      expect(/[؀-ۿ]/.test(s.titleAr), s.key).toBe(true);
      expect(s.sources.length, s.key).toBeGreaterThan(0);
      for (const src of s.sources) expect(src.ref.url ?? '', s.key).toMatch(/^https:\/\//);
    }
    expect(sectionsForEnvelope('technical').length).toBeGreaterThanOrEqual(18);
    expect(sectionsForEnvelope('commercial').length).toBeGreaterThanOrEqual(9);
  });

  it('keeps the keys that existing bids already use', () => {
    for (const key of [
      'executive_summary',
      'technical_architecture',
      'delivery_methodology',
      'technical_assumptions_risks',
      'arabic_summary',
      'commercial_pricing_schedule',
      'commercial_rate_breakdown',
      'commercial_payment_milestones',
      'commercial_assumptions',
      'arabic_commercial_summary',
    ]) {
      expect(gulfSectionByKey(key), key).toBeDefined();
    }
  });

  it('marks law-backed sections confirmed and secondary-only ones for review', () => {
    const admin = gulfSectionByKey('administrative_documents')!;
    expect(sectionLevel(admin, 'SA')).toBe('mandatory');
    expect(sectionVerification(admin, 'SA')).toBe('confirmed');

    const letter = gulfSectionByKey('offer_letter')!;
    expect(sectionLevel(letter, 'SA')).toBe('mandatory');
    expect(sectionLevel(letter, 'KW')).toBe('mandatory');
    // Qatar's offer-letter rule was read in a newspaper summary only.
    expect(sectionVerification(letter, 'QA')).toBe('requires_authorized_review');

    const qa = gulfSectionByKey('quality_assurance')!;
    expect(sectionLevel(qa, 'AE')).toBe('practice');
    expect(sectionVerification(qa, 'AE')).toBe('requires_authorized_review');

    const bond = gulfSectionByKey('bid_bond')!;
    for (const code of COUNTRY_CODES) {
      expect(['mandatory', 'if_applicable']).toContain(sectionLevel(bond, code));
    }
  });

  it('starts a Saudi proposal with the standard sections and offers the situational ones', () => {
    const tech = defaultSectionRows('technical', 'SA', 'en').map((r) => r.key);
    for (const k of ['company_profile', 'administrative_documents', 'past_experience', 'team_cvs', 'work_plan_schedule', 'technical_compliance']) {
      expect(tech, k).toContain(k);
    }
    for (const k of ['joint_venture', 'hse_plan', 'subcontractors', 'local_content_plan']) {
      expect(tech, k).not.toContain(k);
    }
    const comm = defaultSectionRows('commercial', 'SA', 'en').map((r) => r.key);
    expect(comm).toEqual(expect.arrayContaining(['offer_letter', 'priced_boq', 'bid_bond', 'commercial_payment_milestones']));
    expect(comm).not.toContain('alternative_offer');

    const rows = defaultSectionRows('technical', 'SA', 'en');
    expect(rows.map((r) => r.num)).toEqual(rows.map((_, i) => `${i + 1}.`));
    expect(defaultSectionRows('technical', 'SA', 'ar').every((r) => r.dir === 'rtl' && /[؀-ۿ]/.test(r.title))).toBe(true);
  });

  it('puts the Arabic summary in templates as optional and right to left', () => {
    const defs = templateSectionDefs('technical', 'SA');
    const ar = defs.find((d) => d.key === 'arabic_summary')!;
    expect(ar.optional).toBe(true);
    expect(ar.rtlDirection).toBe('rtl');
    expect(defs.find((d) => d.key === 'company_profile')!.required).toBe(true);
  });

  it('maps a bid jurisdiction to a country', () => {
    expect(countryFromJurisdiction('KSA')).toBe('SA');
    expect(countryFromJurisdiction('Dubai')).toBe('AE-DU');
    expect(countryFromJurisdiction('UAE')).toBe('AE');
    expect(countryFromJurisdiction('State of Qatar')).toBe('QA');
    expect(countryFromJurisdiction('Kuwait')).toBe('KW');
    expect(countryFromJurisdiction('')).toBe('SA');
  });

  it('treats a section typed by hand with the same title as already there', () => {
    const missing = missingSections('technical', 'SA', [
      { section_key: 'previous_experience_similar_projects_7', title: 'Previous experience & similar projects' },
      { section_key: 'x_8', title: 'فريق العمل والكوادر الرئيسية والسير الذاتية' },
    ]).map((m) => m.key);
    expect(missing).not.toContain('past_experience');
    expect(missing).not.toContain('team_cvs');
    expect(missing).toContain('company_profile');
  });
});

describe('Gulf standard sections API', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const url = `http://localhost:3000/api/bids/${BID}/sections/gulf-standard`;
  const params = { params: Promise.resolve({ id: BID }) };

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    await cleanup();
  });

  function req(userId: string, method = 'GET', body?: unknown, u = url) {
    return buildAuthedRequest({ url: u, method, userId, tenantId: TENANT, body });
  }

  async function sectionRows(documentType: string) {
    return db.query<{ id: string; section_key: string; title: string; sort_order: number; current_version_id: string | null }>(
      `SELECT id, section_key, title, sort_order, current_version_id FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ? ORDER BY sort_order`,
      [BID, TENANT, documentType]
    );
  }

  it('lists the missing sections and adds the picked ones without touching existing ones', async () => {
    const before = await sectionRows('technical');
    expect(before.length).toBeGreaterThan(0);

    const list = await standardGet(req('usr_owner_a'), params);
    expect(list.status).toBe(200);
    const json = await list.json();
    expect(json.country.code).toBe('SA');
    const techKeys = json.technical.map((m: { key: string }) => m.key);
    expect(techKeys).toContain('company_profile');
    expect(techKeys).not.toContain('executive_summary');
    expect(json.commercial.map((m: { key: string }) => m.key)).toContain('offer_letter');

    const add = await standardPost(
      req('usr_owner_a', 'POST', { documentType: 'technical', keys: ['team_cvs', 'company_profile'] }),
      params
    );
    expect(add.status).toBe(201);
    const out = await add.json();
    // Catalogue order, not click order.
    expect(out.added.map((a: { sectionKey: string }) => a.sectionKey)).toEqual(['company_profile', 'team_cvs']);

    const after = await sectionRows('technical');
    for (const row of before) {
      const same = after.find((a) => a.id === row.id)!;
      expect(same).toEqual(row);
    }
    const added = after.filter((a) => !before.some((b) => b.id === a.id));
    expect(added.map((a) => a.title)).toEqual(['Company Profile & Bidder Information', 'Project Team, Key Personnel & CVs']);
    const maxBefore = Math.max(...before.map((b) => Number(b.sort_order)));
    expect(added.every((a) => Number(a.sort_order) > maxBefore)).toBe(true);

    const again = await standardPost(
      req('usr_owner_a', 'POST', { documentType: 'technical', keys: ['company_profile'] }),
      params
    );
    expect(again.status).toBe(200);
    expect((await again.json()).added).toEqual([]);

    const audit = await db.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM audit_events WHERE tenant_id = ? AND event_type = 'section.gulf_standard_added'`,
      [TENANT]
    );
    expect(Number(audit?.count)).toBe(1);
  });

  it('refuses keys from the other envelope, unknown keys and users who cannot edit drafts', async () => {
    const wrong = await standardPost(req('usr_owner_a', 'POST', { documentType: 'technical', keys: ['offer_letter'] }), params);
    expect(wrong.status).toBe(400);
    const unknown = await standardPost(req('usr_owner_a', 'POST', { documentType: 'commercial', keys: ['made_up'] }), params);
    expect(unknown.status).toBe(400);
    const auditor = await standardPost(req('usr_audit_a', 'POST', { documentType: 'commercial', keys: ['offer_letter'] }), params);
    expect(auditor.status).toBe(403);
  });

  it('follows the country saved on the submission profile', async () => {
    const put = await envelopesPut(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${BID}/envelopes`,
        method: 'PUT',
        userId: 'usr_owner_a',
        tenantId: TENANT,
        body: { country: 'KW', openingDate: '2027-02-10' },
      }),
      params
    );
    expect(put.status).toBe(200);
    const json = await (await standardGet(req('usr_owner_a'), params)).json();
    expect(json.country.code).toBe('KW');
    const equipment = json.technical.find((m: { key: string }) => m.key === 'equipment_resources');
    expect(equipment.level).toBe('expected');
    expect(equipment.suggested).toBe(true);
  });

  it('gives a new Saudi bid the government format', async () => {
    const res = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: TENANT,
        body: { title: 'Ministry ERP', customerName: 'Demo Ministry', opportunityCode: 'OPP-GULF-1', deadline: '2027-01-31' },
      })
    );
    expect(res.status).toBe(201);
    const { bid } = await res.json();
    const rows = await db.query<{ section_key: string; document_type: string }>(
      `SELECT section_key, document_type FROM draft_sections WHERE bid_id = ? AND tenant_id = ?`,
      [bid.id, TENANT]
    );
    const tech = rows.filter((r) => r.document_type === 'technical').map((r) => r.section_key);
    const comm = rows.filter((r) => r.document_type === 'commercial').map((r) => r.section_key);
    expect(tech).toEqual(expect.arrayContaining(['company_profile', 'administrative_documents', 'saudization_plan', 'team_cvs']));
    expect(comm).toEqual(expect.arrayContaining(['offer_letter', 'priced_boq', 'bid_bond']));
  });
});
