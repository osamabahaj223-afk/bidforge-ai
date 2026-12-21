import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getFrameworks } from '@/app/api/bids/[id]/frameworks/route';
import { PUT as putConfig } from '@/app/api/bids/[id]/configuration/route';
import { REGULATORY_SOURCES, selectFrameworks } from '@/lib/regulatory/registry';
import { emptyConfiguration } from '@/lib/configuration/schema';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const OWNER = 'usr_owner_a';
const TODAY = '2026-12-21';

const ids = (list: Array<{ source: { id: string } }>) => list.map((a) => a.source.id);

describe('Phase 3b: regulatory registry', () => {
  it('records only what was checked: every dated or numbered entry says how it was verified', () => {
    const seen = new Set<string>();
    for (const s of REGULATORY_SOURCES) {
      expect(seen.has(s.id)).toBe(false);
      seen.add(s.id);
      expect(s.titleAr.length).toBeGreaterThan(1);
      if (s.verification === 'not_checked') {
        // Nothing is asserted about an instrument that was not checked.
        expect(s.reference).toBeNull();
        expect(s.publishedOn).toBeNull();
        expect(s.effectiveFrom).toBeNull();
        expect(s.applies).toBe('when_cited');
      } else {
        expect(s.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
      if (s.officialUrl) expect(s.officialUrl.startsWith('https://')).toBe(true);
    }
    const law1448 = REGULATORY_SOURCES.find((s) => s.id === 'sa-gtpl-1448')!;
    expect(law1448).toMatchObject({ publishedOn: '2026-09-04', effectiveFrom: '2027-01-02', verification: 'official_text' });
    expect(law1448.effectiveBasis).toContain('Art. 111');
    const law1440 = REGULATORY_SOURCES.find((s) => s.id === 'sa-gtpl-1440')!;
    expect(law1440.effectiveTo).toBe('2027-01-01');
    // The new regulations' start rests on a secondary source until a person reads the articles.
    expect(REGULATORY_SOURCES.find((s) => s.id === 'sa-gtpl-regs-1448')!.verification).toBe('secondary_only');
  });

  it('picks the procurement law in force on the announcement date and flags a tender across the change', () => {
    const before = selectFrameworks({ jurisdictions: ['saudi'], buyerIsGovernment: true, announcedOn: '2026-11-15', submissionOn: '2026-12-20', pages: [] }, TODAY);
    expect(ids(before.byFramework.saudi)).toEqual(expect.arrayContaining(['sa-gtpl-1440', 'sa-gtpl-regs-1441', 'sa-vat']));
    expect(ids(before.byFramework.saudi)).not.toContain('sa-gtpl-1448');
    expect(before.warnings.map((w) => w.code)).not.toContain('crosses_law_change');

    const across = selectFrameworks({ jurisdictions: ['saudi'], buyerIsGovernment: true, announcedOn: '2026-12-10', submissionOn: '2027-01-20', pages: [] }, TODAY);
    expect(ids(across.byFramework.saudi)).toContain('sa-gtpl-1440');
    const cross = across.warnings.filter((w) => w.code === 'crosses_law_change');
    expect(cross.length).toBeGreaterThan(0);
    expect(cross[0]!.args).toEqual(['sa-gtpl-1440', 'sa-gtpl-1448']);

    const after = selectFrameworks({ jurisdictions: ['saudi'], buyerIsGovernment: true, announcedOn: '2027-02-01', submissionOn: '2027-03-01', pages: [] }, TODAY);
    expect(ids(after.byFramework.saudi)).toEqual(expect.arrayContaining(['sa-gtpl-1448', 'sa-gtpl-regs-1448']));
    expect(ids(after.byFramework.saudi)).not.toContain('sa-gtpl-1440');
    const codes = after.warnings.map((w) => w.code);
    expect(codes).toContain('secondary_only');
    expect(codes).toContain('law_date_unconfirmed');
  });

  it('never mixes the frameworks: international sources appear only when the tender cites them', () => {
    const pages = [
      { fileName: 'itb.pdf', page: 3, text: 'This procurement follows the World Bank Procurement Regulations for IPF Borrowers. Bidders shall hold ISO 9001 and ISO/IEC 27001.' },
      { fileName: 'conditions.pdf', page: 1, text: 'The contract is based on FIDIC conditions. Contractor shall comply with NCA ECC controls.' },
    ];
    const intl = selectFrameworks({ jurisdictions: ['international'], buyerIsGovernment: null, announcedOn: null, submissionOn: null, pages }, TODAY);
    expect(intl.frameworks).toEqual(['international']);
    expect(intl.byFramework.saudi).toEqual([]);
    expect(ids(intl.byFramework.international)).toEqual(
      expect.arrayContaining(['int-wb-procurement-regs-2025', 'int-iso-9001', 'int-iso-27001', 'int-fidic'])
    );
    expect(ids(intl.byFramework.international)).not.toContain('int-iso-14001');
    const wb = intl.byFramework.international.find((a) => a.source.id === 'int-wb-procurement-regs-2025')!;
    expect(wb.reason).toBe('cited_by_tender');
    expect(wb.citation).toMatchObject({ fileName: 'itb.pdf', page: 3 });
    expect(intl.warnings.map((w) => w.code)).toContain('no_dates');

    // A Saudi tender lists Saudi rules only, plus the Saudi standards it cites.
    const sa = selectFrameworks({ jurisdictions: ['saudi'], buyerIsGovernment: true, announcedOn: '2026-11-01', submissionOn: null, pages }, TODAY);
    expect(sa.byFramework.international).toEqual([]);
    expect(ids(sa.byFramework.saudi)).toContain('sa-nca-ecc');
    expect(ids(sa.byFramework.saudi).every((id) => id.startsWith('sa-'))).toBe(true);

    // A comparison keeps two separate lists.
    const both = selectFrameworks({ jurisdictions: ['comparison'], buyerIsGovernment: true, announcedOn: '2026-11-01', submissionOn: null, pages }, TODAY);
    expect(both.frameworks).toEqual(['saudi', 'international']);
    expect(ids(both.byFramework.saudi).every((id) => id.startsWith('sa-'))).toBe(true);
    expect(ids(both.byFramework.international).every((id) => id.startsWith('int-'))).toBe(true);
  });

  it('leaves out government procurement law for a private buyer and asks for a jurisdiction when none is set', () => {
    const priv = selectFrameworks({ jurisdictions: ['saudi'], buyerIsGovernment: false, announcedOn: '2026-11-01', submissionOn: null, pages: [] }, TODAY);
    expect(ids(priv.byFramework.saudi)).toEqual(['sa-vat']);
    const none = selectFrameworks({ jurisdictions: [], buyerIsGovernment: null, announcedOn: null, submissionOn: null, pages: [] }, TODAY);
    expect(none.frameworks).toEqual([]);
    expect(none.warnings.map((w) => w.code)).toEqual(['no_framework']);
  });
});

describe('Phase 3b: frameworks API', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const url = `http://localhost:3000/api/bids/${BID}/frameworks`;
  const params = { params: Promise.resolve({ id: BID }) };

  it('follows the project setup and keeps the tenant boundary', async () => {
    const first = await getFrameworks(buildAuthedRequest({ url, userId: OWNER, tenantId: TENANT }), params);
    expect(first.status).toBe(200);
    expect((await first.json()).warnings.map((w: { code: string }) => w.code)).toContain('no_framework');

    const cfg = emptyConfiguration();
    cfg.jurisdictions = { state: 'set', values: ['saudi'], custom: [], origin: 'user' };
    cfg.clientCategories = { state: 'set', values: ['government'], custom: [], origin: 'user' };
    const cfgUrl = `http://localhost:3000/api/bids/${BID}/configuration`;
    const saved = await putConfig(buildAuthedRequest({ url: cfgUrl, method: 'PUT', userId: OWNER, tenantId: TENANT, body: { configuration: cfg } }), params);
    expect(saved.status).toBe(200);

    const res = await getFrameworks(buildAuthedRequest({ url, userId: OWNER, tenantId: TENANT }), params);
    const body = await res.json();
    expect(body.frameworks).toEqual(['saudi']);
    expect(body.international).toEqual([]);
    const saIds = body.saudi.map((a: { source: { id: string } }) => a.source.id);
    expect(saIds.some((id: string) => id === 'sa-gtpl-1440' || id === 'sa-gtpl-1448')).toBe(true);
    expect(body.saudi[0].source.citedBy).toBeUndefined();

    const other = await getFrameworks(buildAuthedRequest({ url, userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect(other.status).toBe(404);
  });
});
