import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as pipelineGet, POST as pipelineStart } from '@/app/api/bids/[id]/pipeline/route';
import { DELETE as pipelineCancel } from '@/app/api/bids/[id]/pipeline/[runId]/route';
import { POST as agentPost } from '@/app/api/bids/[id]/pipeline/[runId]/agents/[agent]/route';
import { GET as intelligenceGet } from '@/app/api/bids/[id]/intelligence/route';
import { POST as bidsPost } from '@/app/api/bids/route';
import { PATCH as bidPatch } from '@/app/api/bids/[id]/route';
import {
  acceptModelSummary,
  buildComplianceMatrix,
  classifyRequirement,
  countTurns,
  daysUntil,
  deadlineAlert,
  detectKeyTenderInfo,
  parseGregorianDate,
  redactAmounts,
  type PipelineRunView,
} from '@/lib/bid-agent/pipeline';
import { vatRateOf } from '@/server/services/bid-pipeline';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';
import type { DatabaseAdapter } from '@/server/db/adapter';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const BASE = `http://localhost:3000/api/bids/${BID}`;

const TENDER_TEXT =
  'Ministry of Health. Request for proposal for a hospital information system. ' +
  'The last date for receiving enquiries is 05/01/2027. ' +
  'Bid submission deadline: 20 January 2027 at 10:00. ' +
  'Bids opening date 2027-01-21 at the ministry. ' +
  'Tender documents fee 1,500 SAR payable through Etimad. ' +
  'The contract duration is 24 months from the date of site handover. ' +
  'The contractor shall pay unlimited liability for all consequential losses.';

describe('Reading key tender information', () => {
  it('reads dates written in the common Gulf formats', () => {
    expect(parseGregorianDate('on 2027-01-21 at noon')).toBe('2027-01-21');
    expect(parseGregorianDate('by 05/01/2027')).toBe('2027-01-05');
    expect(parseGregorianDate('20 January 2027')).toBe('2027-01-20');
    expect(parseGregorianDate('January 20, 2027')).toBe('2027-01-20');
    expect(parseGregorianDate('٢٠ يناير ٢٠٢٧')).toBe('2027-01-20');
    expect(parseGregorianDate('31/02/2027')).toBeNull();
    expect(parseGregorianDate('1448/07/12')).toBeNull();
  });

  it('finds the deadlines, fee and duration with their page, and keeps enquiry and submission dates apart', () => {
    const info = detectKeyTenderInfo([
      { fileName: 'RFP.pdf', page: 3, text: TENDER_TEXT },
      { fileName: 'RFP.pdf', page: 9, text: 'Closing date for enquiries: 2027-01-02.' },
    ]);
    expect(info.clarificationDeadline?.value).toBe('2027-01-05');
    expect(info.submissionDeadline?.value).toBe('2027-01-20');
    expect(info.openingDate?.value).toBe('2027-01-21');
    expect(info.tenderFee?.value).toBe('1500');
    expect(info.contractDuration?.value).toBe('24 months');
    expect(info.submissionDeadline?.evidence).toMatchObject({ fileName: 'RFP.pdf', page: 3 });

    const onlyEnquiry = detectKeyTenderInfo([{ fileName: 'a.pdf', page: 1, text: 'Closing date for enquiries: 2027-01-02.' }]);
    expect(onlyEnquiry.submissionDeadline).toBeNull();
  });

  it('reads Arabic labels', () => {
    const info = detectKeyTenderInfo([
      { fileName: 'كراسة.pdf', page: 2, text: 'آخر موعد لتقديم العروض ٢٠٢٧/٠١/٢٠. مدة العقد ١٢ شهرا. قيمة وثائق المنافسة 500 ريال.' },
    ]);
    expect(info.submissionDeadline?.value).toBe('2027-01-20');
    expect(info.contractDuration?.value).toBe('12 months');
    expect(info.tenderFee?.value).toBe('500');
  });
});

describe('Compliance matrix and wording checks', () => {
  it('counts a requirement as addressed only when it is marked compliant and answered', () => {
    const base = { code: 'R1', mandatory: true, mappedDocumentType: 'technical', sectionDrafted: false };
    expect(classifyRequirement({ ...base, reviewStatus: 'compliant', responseText: 'We comply.' }).kind).toBe('addressed');
    expect(classifyRequirement({ ...base, reviewStatus: 'compliant', responseText: '' }).kind).toBe('missing');
    expect(classifyRequirement({ ...base, reviewStatus: 'not_applicable', responseText: '' }).kind).toBe('addressed');
    expect(classifyRequirement({ ...base, reviewStatus: 'unreviewed', responseText: '', sectionDrafted: true }).kind).toBe('partial');
    const m = buildComplianceMatrix([
      { ...base, reviewStatus: 'compliant', responseText: 'Yes' },
      { ...base, code: 'R2', mandatory: false, reviewStatus: 'unreviewed', responseText: '' },
      { ...base, code: 'R3', reviewStatus: 'unreviewed', responseText: '' },
    ]);
    expect(m).toMatchObject({ total: 3, addressed: 1, partial: 0, missing: 2 });
    expect(m.gaps[0]!.code).toBe('R3');
  });

  it('accepts a model summary only without amounts, links or claims that the bid is compliant', () => {
    expect(acceptModelSummary('Two mandatory requirements still have no answer, and the CR copy is missing from the technical envelope.')).not.toBeNull();
    expect(acceptModelSummary('The bid is compliant and ready to submit to the ministry without changes.')).toBeNull();
    expect(acceptModelSummary('The guarantee should be 15,000 SAR according to the tender conditions.')).toBeNull();
    expect(acceptModelSummary('See https://example.com for the missing items in the technical envelope.')).toBeNull();
    expect(acceptModelSummary('Too short.')).toBeNull();
  });

  it('hides sentences with amounts from roles that cannot see prices', () => {
    expect(redactAmounts('The bond is 15,000 SAR short.')).not.toContain('15,000');
    expect(redactAmounts('Upload the CR copy.')).toBe('Upload the CR copy.');
  });

  it('works out VAT and deadline alerts', () => {
    expect(vatRateOf('100000.00', '15000.00')).toBe('15');
    expect(vatRateOf('0', '0')).toBeNull();
    expect(daysUntil('2027-01-01', '2027-01-05')).toBe(4);
    expect(deadlineAlert('The submission deadline', '2027-01-01', '2027-01-05')?.tone).toBe('warning');
    expect(deadlineAlert('The submission deadline', '2027-01-06', '2027-01-05')?.tone).toBe('danger');
    expect(deadlineAlert('The submission deadline', '2026-12-01', '2027-01-05')).toBeNull();
    expect(countTurns([])).toBe(0);
  });
});

describe('Three-agent pipeline API', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const params = { params: Promise.resolve({ id: BID }) };

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
    await db.execute(`UPDATE source_files SET extracted_pages_json = ? WHERE id = 'sf_demo_01' AND tenant_id = ?`, [
      JSON.stringify([{ page: 3, text: TENDER_TEXT }]),
      TENANT,
    ]);
  });
  afterEach(async () => {
    await cleanup();
  });

  function req(userId: string, method = 'GET', body?: unknown, url = `${BASE}/pipeline`, tenantId = TENANT) {
    return buildAuthedRequest({ url, method, userId, tenantId, body });
  }
  function agentParams(runId: string, agent: string) {
    return { params: Promise.resolve({ id: BID, runId, agent }) };
  }
  async function act(runId: string, agent: string, body: unknown, userId = 'usr_owner_a') {
    return agentPost(req(userId, 'POST', body, `${BASE}/pipeline/${runId}/agents/${agent}`), agentParams(runId, agent));
  }
  async function start(): Promise<PipelineRunView> {
    const res = await pipelineStart(req('usr_owner_a', 'POST', {}), params);
    expect(res.status).toBe(201);
    return (await res.json()).run;
  }

  async function addEstimate() {
    const bid = await db.queryOne<{ current_version_id: string }>(`SELECT current_version_id FROM bids WHERE id = ?`, [BID]);
    const lines = [{ id: 'l1', roleCode: 'PM', roleName: 'Project manager', quantity: '10', unit: 'day', unitSellRate: '4000', unitCostRate: '2500', discountPct: '0' }];
    await db.execute(
      `INSERT INTO estimates (id, tenant_id, bid_id, bid_version_id, currency, line_items_json, subtotal, discount_total, taxable_amount, tax_amount, total_price,
         delivery_cost, gross_margin_pct, markup_pct, margin_floor_pct, below_floor, requires_confirmation, updated_by, updated_at)
       VALUES ('est_pipe', ?, ?, ?, 'SAR', ?, '40000.00', '0.00', '40000.00', '6000.00', '46000.00', '25000.00', '37.5', '60', '20', ?, ?, 'usr_owner_a', ?)`,
      [TENANT, BID, bid!.current_version_id, JSON.stringify(lines), false, false, new Date().toISOString()]
    );
  }

  it('runs the three agents in sequence, keeps a discussion, and saves only the facts accepted', async () => {
    const empty = await (await pipelineGet(req('usr_owner_a'), params)).json();
    expect(empty.run).toBeNull();
    expect(empty.models).toEqual([{ id: 'rules', label: 'Built-in rules (no model)' }]);
    expect(empty.modelNote).toMatch(/No model is connected/);

    const run = await start();
    expect(run.agents.map((a) => [a.key, a.status])).toEqual([
      ['tender_analyst', 'idle'],
      ['proposal_writer', 'idle'],
      ['compliance_reviewer', 'idle'],
    ]);
    expect(run.messages).toEqual([]);

    // Deciding before running is refused.
    expect((await act(run.id, 'tender_analyst', { action: 'accept' })).status).toBe(409);

    const analysed = (await (await act(run.id, 'tender_analyst', { action: 'run', model: 'rules' })).json()).run as PipelineRunView;
    const analyst = analysed.agents.find((a) => a.key === 'tender_analyst')!;
    expect(analyst.status).toBe('proposed');
    const facts = Object.fromEntries(analyst.output!.facts!.map((f) => [f.key, f.value]));
    expect(facts).toMatchObject({
      submissionDeadline: '2027-01-20',
      clarificationDeadline: '2027-01-05',
      openingDate: '2027-01-21',
      tenderFee: '1500',
      contractDuration: '24 months',
    });
    expect(analyst.output!.references.length).toBeGreaterThan(0);
    expect(analyst.output!.risks!.some((r) => r.level === 'high' || r.level === 'critical')).toBe(true);
    expect(analysed.messages.some((m) => m.from === 'tender_analyst' && m.to === 'proposal_writer')).toBe(true);

    const accepted = await act(run.id, 'tender_analyst', { action: 'accept', applyFacts: ['submissionDeadline', 'tenderFee'] });
    expect(accepted.status).toBe(200);
    const bid = await db.queryOne<{ deadline: string; tender_fee: string | null; contract_duration: string }>(
      `SELECT deadline, tender_fee, contract_duration FROM bids WHERE id = ?`,
      [BID]
    );
    expect(new Date(bid!.deadline).toISOString()).toBe('2027-01-20T11:00:00.000Z');
    expect(bid!.tender_fee).toBe('1500');
    expect(bid!.contract_duration).toBe('');
    const dates = await db.query<{ kind: string; due_date: string }>(`SELECT kind, due_date FROM bid_key_dates WHERE bid_id = ? AND tenant_id = ?`, [BID, TENANT]);
    expect(dates.find((d) => d.kind === 'submission_deadline')?.due_date).toBe('2027-01-20');
    expect(dates.find((d) => d.kind === 'enquiry_deadline')).toBeUndefined();
    // A second decision on the same agent is refused.
    expect((await act(run.id, 'tender_analyst', { action: 'accept' })).status).toBe(409);

    await addEstimate();
    const written = (await (await act(run.id, 'proposal_writer', { action: 'run', model: 'rules' })).json()).run as PipelineRunView;
    const writer = written.agents.find((a) => a.key === 'proposal_writer')!;
    expect(writer.status).toBe('proposed');
    expect(writer.output!.sections!.length).toBeGreaterThan(0);
    expect(writer.output!.pricing).toMatchObject({ hidden: false, total: '46000.00', vatRatePct: '15', lineCount: 1 });
    expect(written.messages.some((m) => m.from === 'proposal_writer' && m.to === 'compliance_reviewer')).toBe(true);
    // Accepting the writer saves nothing by itself; ticked sections are drafted by the normal drafting step.
    const sectionKey = writer.output!.sections![0]!.sectionKey;
    expect((await act(run.id, 'proposal_writer', { action: 'accept', draftSections: [sectionKey, 'made_up'] })).status).toBe(200);

    const reviewed = (await (await act(run.id, 'compliance_reviewer', { action: 'run', model: 'rules' })).json()).run as PipelineRunView;
    const reviewer = reviewed.agents.find((a) => a.key === 'compliance_reviewer')!;
    expect(reviewer.output!.matrix!.total).toBeGreaterThan(0);
    expect(reviewer.output!.summary).not.toMatch(/\bis compliant\b/i);
    expect(reviewed.messages.some((m) => m.from === 'compliance_reviewer')).toBe(true);
    const done = (await (await act(run.id, 'compliance_reviewer', { action: 'skip', note: 'Later' })).json()).run as PipelineRunView;
    expect(done.status).toBe('completed');
    expect(done.messages.filter((m) => m.from === 'user')).toHaveLength(3);

    const audit = await db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? AND event_type LIKE 'ai.pipeline%'`,
      [TENANT]
    );
    const types = audit.map((a) => a.event_type);
    expect(types).toContain('ai.pipeline_started');
    expect(types).toContain('ai.pipeline_agent_ran');
    expect(types).toContain('ai.pipeline_agent_accepted');
    expect(types).toContain('ai.pipeline_completed');

    // A finished run cannot be run again.
    expect((await act(run.id, 'tender_analyst', { action: 'run' })).status).toBe(409);
  });

  it('hides prices from roles that cannot see them', async () => {
    await addEstimate();
    const run = await start();
    await act(run.id, 'proposal_writer', { action: 'run' });
    const asTech = (await (await pipelineGet(req('usr_tech_a'), params)).json()).run as PipelineRunView;
    const pricing = asTech.agents.find((a) => a.key === 'proposal_writer')!.output!.pricing!;
    expect(pricing).toMatchObject({ hidden: true, total: null, vatAmount: null, subtotal: null });
    expect(JSON.stringify(asTech)).not.toContain('46000');
    const asOwner = (await (await pipelineGet(req('usr_owner_a'), params)).json()).run as PipelineRunView;
    expect(asOwner.agents.find((a) => a.key === 'proposal_writer')!.output!.pricing!.total).toBe('46000.00');
  });

  it('refuses reviewers, other tenants, unknown agents and models that are not connected', async () => {
    const run = await start();
    expect((await pipelineStart(req('usr_tech_a', 'POST', {}), params)).status).toBe(403);
    expect((await act(run.id, 'tender_analyst', { action: 'run' }, 'usr_tech_a')).status).toBe(403);
    expect((await act(run.id, 'made_up_agent', { action: 'run' })).status).toBe(404);
    expect((await act(run.id, 'tender_analyst', { action: 'run', model: 'model:gpt-anything' })).status).toBe(400);
    expect((await act(run.id, 'tender_analyst', { action: 'apply' })).status).toBe(400);
    expect((await act('bpr_missing', 'tender_analyst', { action: 'run' })).status).toBe(404);

    expect((await pipelineGet(req('usr_owner_b', 'GET', undefined, `${BASE}/pipeline`, 'ten_demo_jeddah'), params)).status).toBe(404);
    expect((await pipelineStart(req('usr_owner_b', 'POST', {}, `${BASE}/pipeline`, 'ten_demo_jeddah'), params)).status).toBe(404);
    const cross = await agentPost(
      req('usr_owner_b', 'POST', { action: 'run' }, `${BASE}/pipeline/${run.id}/agents/tender_analyst`, 'ten_demo_jeddah'),
      agentParams(run.id, 'tender_analyst')
    );
    expect(cross.status).toBe(404);
    expect((await intelligenceGet(req('usr_owner_b', 'GET', undefined, `${BASE}/intelligence`, 'ten_demo_jeddah'), params)).status).toBe(404);
  });

  it('cancels a run, and a new run cancels the one in progress', async () => {
    const first = await start();
    const second = await start();
    expect((await act(first.id, 'tender_analyst', { action: 'run' })).status).toBe(409);
    const cancelled = await pipelineCancel(req('usr_owner_a', 'DELETE', undefined, `${BASE}/pipeline/${second.id}`), {
      params: Promise.resolve({ id: BID, runId: second.id }),
    });
    expect(cancelled.status).toBe(200);
    expect((await cancelled.json()).run.status).toBe('cancelled');
  });

  it('fills the bid intelligence panel', async () => {
    const before = (await (await intelligenceGet(req('usr_owner_a', 'GET', undefined, `${BASE}/intelligence`), params)).json()).intelligence;
    expect(before.missing).toBeNull();
    const info = Object.fromEntries(before.keyInfo.map((k: { key: string; value: string | null }) => [k.key, k.value]));
    expect(info.tenderNumber).toBeTruthy();
    expect(info.currencyVat).toBe('SAR · 15%');

    const run = await start();
    await act(run.id, 'tender_analyst', { action: 'run' });
    await act(run.id, 'tender_analyst', { action: 'accept', applyFacts: ['clarificationDeadline', 'contractDuration'] });
    await act(run.id, 'compliance_reviewer', { action: 'run' });

    const after = (await (await intelligenceGet(req('usr_owner_a', 'GET', undefined, `${BASE}/intelligence`), params)).json()).intelligence;
    const infoAfter = Object.fromEntries(after.keyInfo.map((k: { key: string; value: string | null }) => [k.key, k.value]));
    expect(infoAfter.clarificationDeadline).toBe('2027-01-05');
    expect(infoAfter.contractDuration).toBe('24 months');
    expect(Array.isArray(after.missing)).toBe(true);
    expect(after.references.length).toBeGreaterThan(0);
    expect(after.matchCount).toBe(after.knowledge.length);
  });
});

describe('Bid details', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    await cleanup();
  });

  it('saves the reference number and department on a new bid, and edits the tender fee', async () => {
    const res = await bidsPost(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        method: 'POST',
        userId: 'usr_owner_a',
        tenantId: TENANT,
        body: {
          title: 'Hospital information system',
          customerName: 'Ministry of Health',
          opportunityCode: '250139008574',
          deadline: '2027-01-20T14:00:00+03:00',
          referenceNumber: 'BID-2026-014',
          clientDepartment: 'Procurement',
        },
      })
    );
    expect(res.status).toBe(201);
    const { bid } = await res.json();
    const row = await db.queryOne<{ reference_number: string; client_department: string }>(
      `SELECT reference_number, client_department FROM bids WHERE id = ?`,
      [bid.id]
    );
    expect(row).toMatchObject({ reference_number: 'BID-2026-014', client_department: 'Procurement' });

    const url = `http://localhost:3000/api/bids/${bid.id}`;
    const p = { params: Promise.resolve({ id: bid.id }) };
    const patch = (body: unknown, userId = 'usr_owner_a') => bidPatch(buildAuthedRequest({ url, method: 'PATCH', userId, tenantId: TENANT, body }), p);
    expect((await patch({ tenderFee: '1500.00', contractDuration: '24 months' })).status).toBe(200);
    expect((await patch({ tenderFee: '15 SAR' })).status).toBe(400);
    expect((await patch({ tenderFee: '1' }, 'usr_tech_a')).status).toBe(403);
    const saved = await db.queryOne<{ tender_fee: string; contract_duration: string }>(`SELECT tender_fee, contract_duration FROM bids WHERE id = ?`, [bid.id]);
    expect(saved).toMatchObject({ tender_fee: '1500.00', contract_duration: '24 months' });
    expect((await patch({ tenderFee: null })).status).toBe(200);
    const cleared = await db.queryOne<{ tender_fee: string | null }>(`SELECT tender_fee FROM bids WHERE id = ?`, [bid.id]);
    expect(cleared!.tender_fee).toBeNull();
  });
});

describe('Pipeline with a connected model', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const realFetch = globalThis.fetch;
  const params = { params: Promise.resolve({ id: BID }) };

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
    process.env.AI_PROVIDER = 'local_openai_compatible';
    process.env.AI_ENDPOINT_URL = 'http://127.0.0.1:11434/v1/chat/completions';
    process.env.AI_MODEL = 'test-model';
    await db.execute(`DELETE FROM provider_configs WHERE tenant_id = ?`, [TENANT]);
    await db.execute(
      `INSERT INTO provider_configs (id, tenant_id, provider_type, model_name, updated_at)
       VALUES ('pc_test', ?, 'local_openai_compatible', 'test-model', ?)`,
      [TENANT, new Date().toISOString()]
    );
  });
  afterEach(async () => {
    globalThis.fetch = realFetch;
    delete process.env.AI_PROVIDER;
    delete process.env.AI_ENDPOINT_URL;
    delete process.env.AI_MODEL;
    await cleanup();
  });

  function modelSays(text: string) {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }), { status: 200 })
    ) as unknown as typeof fetch;
  }
  const req = (body: unknown, url: string) => buildAuthedRequest({ url, method: body ? 'POST' : 'GET', userId: 'usr_owner_a', tenantId: TENANT, body });

  async function runReviewer() {
    const list = await (await pipelineGet(req(undefined, `${BASE}/pipeline`), params)).json();
    const model = list.models.find((m: { id: string }) => m.id !== 'rules');
    expect(model).toEqual({ id: 'ai-keys', label: 'test-model (Your server)' });
    // With no workspace key, every agent uses the model this server is set up with.
    expect(list.agentModels.every((i: { source: string; providerLabel: string; model: string }) => i.source === 'server' && i.providerLabel === 'Your server' && i.model === 'test-model')).toBe(true);
    const run = (await (await pipelineStart(req({}, `${BASE}/pipeline`), params)).json()).run as PipelineRunView;
    const url = `${BASE}/pipeline/${run.id}/agents/compliance_reviewer`;
    const res = await agentPost(req({ action: 'run', model: model.id }, url), { params: Promise.resolve({ id: BID, runId: run.id, agent: 'compliance_reviewer' }) });
    expect(res.status).toBe(200);
    return ((await res.json()).run as PipelineRunView).agents.find((a) => a.key === 'compliance_reviewer')!;
  }

  it('offers the connected model and uses its wording when it passes the checks', async () => {
    modelSays('Several mandatory requirements still have no answer, and the technical envelope is missing required documents.');
    const reviewer = await runReviewer();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(reviewer.output!.wording).toBe('model');
    expect(reviewer.model).toBe('model:test-model');
  });

  it('keeps the built-in wording when the model claims the bid is ready or adds amounts', async () => {
    modelSays('The bid is fully compliant and ready to submit. The guarantee is 20,000 SAR.');
    const reviewer = await runReviewer();
    expect(reviewer.output!.wording).toBe('deterministic');
    expect(reviewer.output!.summary).not.toContain('20,000');
  });
});
