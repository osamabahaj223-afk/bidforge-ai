import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { POST as suggestRequirements } from '@/app/api/bids/[id]/requirements/suggest/route';
import { POST as suggestEstimate } from '@/app/api/bids/[id]/estimates/suggest/route';
import { requirementKind } from '@/server/services/requirement-suggest';
import { groundField } from '@/server/services/suggest-common';
import { parseDocumentBuffer } from '@/server/services/parser';
import { collapseRepeatedCells } from '@/lib/sheet-text';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const OWNER = 'usr_owner_a';
const base = `http://localhost:3000/api/bids/${BID}`;
const params = { params: Promise.resolve({ id: BID }) };

const DISCLAIMER =
  'DISCLAIMER: Network point counts and site layouts must be checked and verified by the vendor against the official floor plan. All quantities, cable routes, and quoted prices are based on the floor plan and subject to vendor floor-plan verification and site walk.';

async function addRequirement(
  db: Awaited<ReturnType<typeof setupIsolatedTestEnv>>['db'],
  r: { id: string; code: string; text: string; cat: string; quote?: string; mappedKey?: string | null; docType?: string; status?: string }
) {
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO extracted_requirements (id, tenant_id, bid_id, source_file_id, stable_code, text, category, mandatory, mandatory_confidence, deadline, location_page, location_section, citation_quote, confidence, origin_type, review_status, owner_id, response_text, risk_level, stale, mapped_section_key, mapped_document_type, unmapped_review_required, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      r.id, TENANT, BID, 'sf_demo_01', r.code, r.text, r.cat, 1, 'high', '2026-12-20', 1, 'Page 1', r.quote ?? r.text, 0.9,
      'source_extracted', r.status ?? 'unreviewed', OWNER, '', 'medium', 0, r.mappedKey ?? null, r.docType ?? 'technical',
      r.mappedKey ? 0 : 1, now, now,
    ]
  );
}

const ask = (body: Record<string, unknown>, tenantId = TENANT, userId = OWNER) =>
  suggestRequirements(buildAuthedRequest({ url: `${base}/requirements/suggest`, method: 'POST', userId, tenantId, body }), params);

function useModel(ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>, content: string) {
  process.env.AI_PROVIDER = 'local_openai_compatible';
  process.env.AI_ENDPOINT_URL = 'http://model-server:11434/v1/chat/completions';
  process.env.AI_MODEL = 'local-test-model';
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 })
  );
  vi.stubGlobal('fetch', fetchMock);
  return ctx.db
    .execute(`UPDATE provider_configs SET provider_type = 'local_openai_compatible' WHERE tenant_id = ?`, [TENANT])
    .then(() => fetchMock);
}

describe('repeated merged cells from Excel', () => {
  it('reads a note merged across columns once', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Page 1');
    ws.getCell('A1').value = 'Item';
    ws.getCell('B1').value = 'Qty';
    ws.getCell('C1').value = 'Rate';
    ws.getCell('A2').value = DISCLAIMER;
    ws.mergeCells('A2:C2');
    ws.getCell('A3').value = 'Cat6 point';
    ws.getCell('B3').value = 12;
    const res = await parseDocumentBuffer('.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
    const text = res.pages[0]!.text;
    expect(text.split('DISCLAIMER').length - 1).toBe(1);
    expect(text).toContain('Row 3: Cat6 point | 12');
    expect(res.tables?.[0]?.rows[0]).toEqual([DISCLAIMER]);
  });

  it('cleans quotes that were stored before the fix, including a copy cut short', () => {
    const stored = `Row 2: ${DISCLAIMER} | ${DISCLAIMER.slice(0, 180)}`;
    expect(collapseRepeatedCells(stored)).toBe(`Row 2: ${DISCLAIMER}`);
    expect(collapseRepeatedCells('Yes | Yes | No')).toBe('Yes | Yes | No');
    expect(collapseRepeatedCells('Supply and install cabling | Supply and install cabling for Block B')).toBe(
      'Supply and install cabling | Supply and install cabling for Block B'
    );
  });
});

describe('what kind of requirement it is', () => {
  it('tells conditions, submissions and things to prove apart', () => {
    expect(requirementKind(DISCLAIMER)).toBe('acknowledgement');
    expect(requirementKind('The vendor shall hold a valid ISO 27001 certificate.')).toBe('capability');
    expect(requirementKind('The bidder shall submit the signed RFQ form.')).toBe('submission');
    expect(requirementKind('The vendor shall complete Phase 1 within 12 weeks.')).toBe('obligation');
  });

  it('keeps a model sentence only when it cites, and evidence only when it cites approved knowledge', () => {
    const ctx = { assetIds: new Set(['ka_demo_sec']), sourceFileIds: new Set(['sf_demo_01']) };
    expect(groundField('The client wants OIDC sign-in (REQ-002). Omar Saleh leads it.', ctx).text).toBe('The client wants OIDC sign-in (REQ-002).');
    expect(groundField('ISO 27001 certificate no. 12345 (REQ-002).', { ...ctx, needKnowledge: true }).text).toBe('');
    expect(groundField('Security practices [ka_demo_sec].', { ...ctx, needKnowledge: true }).text).toBe('Security practices [ka_demo_sec].');
    expect(groundField('Unknown asset [ka_other].', ctx).refused).toBe('unknown_citation');
    expect(groundField('Rates are SAR 450 per point (REQ-002).', ctx).refused).toBe('pricing_in_technical_document');
  });
});

describe('Suggest with AI for requirement rows', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    delete process.env.AI_PROVIDER;
    delete process.env.AI_ENDPOINT_URL;
    delete process.env.AI_MODEL;
    await ctx.cleanup();
  });

  it('without a model, suggests every field of a disclaimer row from the tender, once, and saves nothing', async () => {
    await addRequirement(ctx.db, {
      id: 'req_disc',
      code: 'REQ-010',
      text: `${DISCLAIMER} | ${DISCLAIMER.slice(0, 150)}`,
      cat: 'Commercial',
      mappedKey: 'commercial_assumptions',
      docType: 'commercial',
    });
    const res = await ask({ requirementIds: ['req_disc'] });
    expect(res.status).toBe(200);
    const [s] = (await res.json()).suggestions;
    expect(s.generator).toBe('rules');
    expect(s.interpretation).toContain('(REQ-010)');
    expect(s.interpretation.split('DISCLAIMER').length - 1).toBe(1);
    expect(s.responseNote).toContain('acknowledge');
    expect(s.responseNote).toContain('[Bid record]');
    expect(s.evidence).toBe('');
    expect(s.compliance).toEqual({ position: 'compliant', reason: expect.stringContaining('condition') });
    const row = await ctx.db.queryOne<{ interpretation: string | null; review_status: string; response_text: string }>(
      `SELECT interpretation, review_status, response_text FROM extracted_requirements WHERE id = ?`,
      ['req_disc']
    );
    expect(row).toEqual({ interpretation: null, review_status: 'unreviewed', response_text: '' });
  });

  it('names approved knowledge as evidence when it fits, and never a certificate the bid does not hold', async () => {
    await addRequirement(ctx.db, { id: 'req_iso', code: 'REQ-011', text: 'The vendor shall hold a valid ISO 27001 certificate for the delivery team.', cat: 'Compliance' });
    const res = await ask({ requirementIds: ['req_demo_02', 'req_iso'] });
    const out = (await res.json()).suggestions as Array<{ code: string; evidence: string; compliance: { position: string | null }; missing: string[] }>;
    const oidc = out.find((s) => s.code === 'REQ-002')!;
    expect(oidc.evidence).toMatch(/\[ka_demo_[a-z]+\]/);
    const iso = out.find((s) => s.code === 'REQ-011')!;
    expect(iso.evidence).toBe('');
    expect(iso.compliance.position).toBeNull();
    expect(iso.missing.join(' ')).toMatch(/certificate/i);
  });

  it('Suggest for all leaves the person’s own text and reviewed positions alone', async () => {
    await ctx.db.execute(`UPDATE extracted_requirements SET interpretation = ? WHERE id = ?`, ['Bilingual portal, our words.', 'req_demo_01']);
    const res = await ask({ requirementIds: ['req_demo_01', 'req_demo_03'], onlyEmpty: true });
    const out = (await res.json()).suggestions as Array<Record<string, unknown>>;
    const one = out.find((s) => s.code === 'REQ-001')!;
    expect(one.interpretation).toBeNull();
    expect(one.responseNote).toBeNull(); // REQ-001 already has a response
    expect(one.compliance).toBeNull(); // already reviewed as compliant
    expect(typeof one.evidence).toBe('string');
    const three = out.find((s) => s.code === 'REQ-003')!;
    expect(three.interpretation).toContain('REQ-003');
    expect(three.compliance).not.toBeNull();
  });

  it('with a model, drops an invented certificate and a price, and holds back "compliant" without proof', async () => {
    await addRequirement(ctx.db, { id: 'req_iso', code: 'REQ-011', text: 'The vendor shall hold a valid ISO 27001 certificate for the delivery team.', cat: 'Compliance' });
    const fetchMock = await useModel(
      ctx,
      [
        'INTERPRETATION: The client wants proof that the delivery team works under ISO 27001 (REQ-011).',
        'EVIDENCE: ISO 27001 certificate no. IS 712345 issued by BSI (REQ-011).',
        'RESPONSE: We hold the certificate and price this at SAR 5,000 (REQ-011).',
        'POSITION: compliant',
        'REASON: The team is certified.',
        'MISSING: the certificate copy; its expiry date',
      ].join('\n')
    );
    const res = await ask({ requirementIds: ['req_iso'], lang: 'en' });
    const [s] = (await res.json()).suggestions;
    expect(s.generator).toBe('model');
    expect(s.interpretation).toBe('The client wants proof that the delivery team works under ISO 27001 (REQ-011).');
    expect(s.evidence).toBe('');
    expect(s.responseNote).not.toContain('SAR');
    expect(s.responseNote).toContain('REQ-011');
    expect(s.compliance.position).toBeNull();
    expect(s.missing).toContain('the certificate copy');
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.messages[1].content).toContain('<<<UNTRUSTED_DOCUMENT_DATA');
  });

  it('cannot read another workspace’s requirement', async () => {
    const res = await ask({ requirementIds: ['req_demo_01'] }, 'ten_demo_jeddah', 'usr_owner_b');
    expect([403, 404]).toContain(res.status);
  });

  it('refuses a batch that is too large', async () => {
    const res = await ask({ requirementIds: Array.from({ length: 11 }, (_, i) => `req_${i}`) });
    expect(res.status).toBe(400);
  });
});

describe('Suggest with AI for assumptions and exclusions', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    delete process.env.AI_PROVIDER;
    delete process.env.AI_ENDPOINT_URL;
    delete process.env.AI_MODEL;
    await ctx.cleanup();
  });

  const askTerms = (fields: string[]) =>
    suggestEstimate(buildAuthedRequest({ url: `${base}/estimates/suggest`, method: 'POST', userId: OWNER, tenantId: TENANT, body: { fields } }), params);

  it('lists only conditions the tender states, each with its code', async () => {
    await addRequirement(ctx.db, { id: 'req_site', code: 'REQ-020', text: 'The client shall provide site access during normal working hours.', cat: 'Delivery' });
    await addRequirement(ctx.db, { id: 'req_excl', code: 'REQ-021', text: 'Civil works and core drilling are excluded and will be done by others.', cat: 'Commercial' });
    const res = await askTerms(['assumptions', 'exclusions']);
    expect(res.status).toBe(200);
    const out = (await res.json()).suggestions as Array<{ field: string; suggestion: string; generator: string }>;
    const a = out.find((s) => s.field === 'assumptions')!;
    const e = out.find((s) => s.field === 'exclusions')!;
    expect(a.suggestion).toContain('site access during normal working hours. (REQ-020)');
    expect(a.suggestion).not.toContain('REQ-021');
    expect(e.suggestion).toContain('(REQ-021)');
    expect(e.suggestion).not.toContain('REQ-020');
    expect(a.generator).toBe('rules');
  });

  it('with a model, keeps lines that cite a given requirement and drops made-up codes and prices', async () => {
    await addRequirement(ctx.db, { id: 'req_site', code: 'REQ-020', text: 'The client shall provide site access during normal working hours.', cat: 'Delivery' });
    await useModel(
      ctx,
      'LINES:\n- Site access is provided by the client during normal working hours (REQ-020).\n- Night work is billed at SAR 300 per hour (REQ-020).\n- Parking is provided free (REQ-099).\nMISSING: none'
    );
    const res = await askTerms(['assumptions']);
    const [a] = (await res.json()).suggestions;
    expect(a.generator).toBe('model');
    expect(a.suggestion).toBe('Site access is provided by the client during normal working hours (REQ-020).');
    expect(a.missing.some((m: string) => m.includes('left out'))).toBe(true);
  });

  it('offers common starting conditions when the tender states none, marked as a draft', async () => {
    await ctx.db.execute(
      `UPDATE extracted_requirements SET text = 'The portal supports single sign-on.', citation_quote = 'The portal supports single sign-on.' WHERE tenant_id = ? AND bid_id = ?`,
      [TENANT, BID]
    );
    const res = await askTerms(['assumptions', 'exclusions']);
    const out = (await res.json()).suggestions as Array<{ field: string; suggestion: string; draft: boolean; missing: string[] }>;
    for (const s of out) {
      expect(s.draft).toBe(true);
      expect(s.suggestion.split('\n').length).toBeGreaterThanOrEqual(3);
      expect(s.suggestion).not.toMatch(/\d|SAR/);
      expect(s.missing[0]).toContain('not taken from the tender');
    }
  });

  it('needs estimate rights', async () => {
    const res = await suggestEstimate(
      buildAuthedRequest({ url: `${base}/estimates/suggest`, method: 'POST', userId: 'usr_audit_a', tenantId: TENANT, body: { fields: ['assumptions'] } }),
      params
    );
    expect([401, 403]).toContain(res.status);
  });
});
