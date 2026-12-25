import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getCollab, POST as runReview } from '@/app/api/bids/[id]/collaboration/route';
import { POST as topicAction } from '@/app/api/bids/[id]/collaboration/topics/[topicId]/route';
import { POST as addParty } from '@/app/api/bids/[id]/parties/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { detectTopics, resourcesIn, type CollaborationSnapshot } from '@/lib/collaboration/triggers';
import { CLAUSE_IMPLICATION, CLAUSE_LABEL, COLLAB_TEXT } from '@/lib/collaboration/messages';
import { hasArabic } from '@/lib/i18n/translate';
import { evaluateExportGate } from '@/server/services/exporter';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const OWNER = 'usr_owner_a';
const base = `http://localhost:3000/api/bids/${BID}`;
const params = { params: Promise.resolve({ id: BID }) };

const emptySnapshot = (): CollaborationSnapshot => ({
  requirements: [],
  technicalSections: [],
  estimate: null,
  clauses: [],
  parties: [],
  lawChange: null,
  priceLeakExcerpt: null,
  pages: [],
});

describe('Phase 4: controller rules', () => {
  it('opens no topic when nothing needs the agents to talk', () => {
    expect(detectTopics(emptySnapshot())).toEqual([]);
  });

  it('finds staff and items named in technical text, in English and Arabic', () => {
    expect(resourcesIn('Two Senior Network Engineers and a firewall licence; 3 servers.')).toEqual(
      expect.arrayContaining(['senior network engineer', 'firewall', 'licence', 'server'])
    );
    expect(resourcesIn('يتولى مهندس شبكات ومدير مشروع')).toEqual(expect.arrayContaining(['مهندس', 'مدير مشروع']));
  });

  it('every message and clause text has its Arabic, so the discussion language can be Arabic', () => {
    for (const t of [...Object.values(COLLAB_TEXT), ...Object.values(CLAUSE_IMPLICATION), ...Object.values(CLAUSE_LABEL)]) {
      expect(hasArabic(t), t).toBe(true);
    }
  });
});

describe('Phase 4: acceptance tests through the API', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const review = (userId = OWNER) => runReview(buildAuthedRequest({ url: `${base}/collaboration`, method: 'POST', userId, tenantId: TENANT, body: {} }), params);
  const view = async () => (await getCollab(buildAuthedRequest({ url: `${base}/collaboration`, userId: OWNER, tenantId: TENANT }), params)).json();
  const act = (topicId: string, body: unknown, userId = OWNER) =>
    topicAction(buildAuthedRequest({ url: `${base}/collaboration/topics/${topicId}`, method: 'POST', userId, tenantId: TENANT, body }), {
      params: Promise.resolve({ id: BID, topicId }),
    });
  type Topic = { id: string; trigger: string; status: string; severity: string; agents: string[]; owner: string; messages: Array<{ author: string; kind: string; key: string | null; args: unknown[] }>; resolution: string | null };
  const topic = (v: { topics: Topic[] }, trigger: string, extra?: (t: Topic) => boolean) => v.topics.find((t) => t.trigger === trigger && (!extra || extra(t)));

  async function writeTechnicalSection(content: string) {
    const now = new Date().toISOString();
    await ctx.db.execute(
      `INSERT INTO draft_versions (id, tenant_id, section_id, version_number, content, model_provider, model_name, prompt_version, created_by, created_at)
       VALUES (?, ?, ?, 1, ?, 'manual', 'manual', 'test', ?, ?)`,
      ['dv_collab_1', TENANT, 'sec_demo_delivery_methodology', content, OWNER, now]
    );
    await ctx.db.execute(`UPDATE draft_sections SET current_version_id = 'dv_collab_1' WHERE id = 'sec_demo_delivery_methodology'`);
  }

  async function estimateWith(lines: Array<{ roleName: string; roleCode: string }>, assumptions = 'Standard working hours') {
    const res = await saveEstimate(
      buildAuthedRequest({
        url: `${base}/estimates`,
        method: 'POST',
        userId: OWNER,
        tenantId: TENANT,
        body: {
          overallDiscountPct: '0',
          assumptions,
          exclusions: '',
          lineItems: lines.map((l, i) => ({ id: `l${i}`, roleCode: l.roleCode, roleName: l.roleName, quantity: '10', unit: 'day', unitSellRate: '3000.00', unitCostRate: '2500.00', discountPct: '0', sourceRef: 'Phase 1' })),
        },
      }),
      params
    );
    expect(res.status).toBeLessThan(300);
  }

  it('Test C: technical needs resources, commercial finds missing costs, compliance raises a clause; they resolve what they can and ask the person for the rest', async () => {
    await ctx.db.execute(`UPDATE extracted_requirements SET text = ?, trace_code = 'TR-001', requirement_type = 'technical', responsible_agent = 'technical' WHERE bid_id = ? AND stable_code = 'REQ-002'`, [
      'The bidder shall assign a Senior Network Engineer to integrate the OIDC Identity Provider.',
      BID,
    ]);
    await writeTechnicalSection('Our team includes a Senior Network Engineer on site and a firewall licence for the integration zone.');
    await estimateWith([{ roleName: 'Principal Solution Architect', roleCode: 'SOL_ARCH' }]);
    await ctx.db.execute(
      `INSERT INTO contract_risk_findings (id, tenant_id, bid_id, clause_ref, category, source_location, evidence_excerpt, risk_level, review_status, created_at, updated_at)
       VALUES ('crisk_c1', ?, ?, 'Clause 14.2', 'liquidated_damages', 'conditions.pdf p.7', 'Delay penalty of 0.5% per day up to 10% of the contract value.', 'high', 'needs_review', ?, ?)`,
      [TENANT, BID, new Date().toISOString(), new Date().toISOString()]
    );

    const res = await review();
    expect(res.status).toBe(200);
    const v = await res.json();

    const resources = topic(v, 'resources_without_cost')!;
    expect(resources.agents).toEqual(['technical', 'commercial']);
    expect(resources.messages.map((m) => `${m.author}:${m.kind}`)).toEqual(['commercial:challenge', 'technical:answer', 'commercial:agreement']);
    expect(String(resources.messages[0]!.args[0])).toContain('senior network engineer');
    expect(resources.status).toBe('revision_required');
    expect(resources.owner).toBe('commercial');

    const clause = topic(v, 'price_affecting_clause')!;
    expect(clause.messages.map((m) => m.author)).toEqual(['commercial', 'compliance', 'commercial', 'compliance']);
    expect(clause.status).toBe('user_input_required');
    expect(clause.severity).toBe('critical');
    expect(topic(v, 'mandatory_unanswered')).toBeTruthy(); // REQ-003 has no answer

    // Critical topics hold the final export.
    const gate = await evaluateExportGate({ db: ctx.db, tenantId: TENANT, bidId: BID, documentType: 'technical' });
    expect(gate.reasons.some((r) => r.startsWith('Open critical agent topic: Technical items with no cost line'))).toBe(true);

    // The person answers the clause question; the next review validates and closes it.
    expect((await act(clause.id, { action: 'answer', text: 'Price a 3% delay contingency; ask the buyer to confirm the cap.' })).status).toBe(200);
    expect(topic(await view(), 'price_affecting_clause')!.status).toBe('validating');

    // Commercial adds the cost lines the technical side needs: that topic closes on its own.
    await estimateWith([
      { roleName: 'Principal Solution Architect', roleCode: 'SOL_ARCH' },
      { roleName: 'Senior Network Engineer', roleCode: 'NET_ENG' },
      { roleName: 'Firewall licence (annual)', roleCode: 'FW_LIC' },
    ]);
    const after = await (await review()).json();
    expect(topic(after, 'price_affecting_clause')).toMatchObject({ status: 'agreed', resolution: 'answered' });
    const closed = topic(after, 'resources_without_cost')!;
    expect(closed).toMatchObject({ status: 'agreed', resolution: 'cleared' });
    expect(closed.messages.at(-1)).toMatchObject({ author: 'controller', key: 'cleared' });

    // Nothing new: a second review writes no messages (no artificial chatter on closed topics).
    const counts = Object.fromEntries(after.topics.map((t: Topic) => [t.id, t.messages.length]));
    const again = await (await review()).json();
    for (const t of again.topics as Topic[]) {
      if (t.status === 'agreed') expect(t.messages.length).toBe(counts[t.id]);
    }

    const audit = await ctx.db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? AND event_type IN ('bid.collaboration_reviewed', 'bid.collaboration_decision')`,
      [TENANT]
    );
    expect(audit.filter((a) => a.event_type === 'bid.collaboration_decision')).toHaveLength(1);
  });

  it('bounds the exchange: an open topic with nothing new goes to the person after three reviews', async () => {
    await writeTechnicalSection('A Senior Network Engineer is assigned.');
    await ctx.db.execute(`UPDATE extracted_requirements SET text = 'Assign a Senior Network Engineer.', requirement_type = 'technical' WHERE bid_id = ? AND stable_code = 'REQ-002'`, [BID]);
    await estimateWith([{ roleName: 'Principal Solution Architect', roleCode: 'SOL_ARCH' }]);
    await review();
    await review();
    const third = await (await review()).json();
    const t = topic(third, 'resources_without_cost')!;
    expect(t.status).toBe('blocked');
    expect(t.messages.at(-1)).toMatchObject({ author: 'controller', kind: 'escalation', key: 'escalated' });
    const fourth = await (await review()).json();
    expect(topic(fourth, 'resources_without_cost')!.messages.length).toBe(t.messages.length);

    // The bid owner accepts it as a deviation with a reason; the gate releases it.
    expect((await act(t.id, { action: 'accept_deviation', reason: 'Client provides the engineer.' }, 'usr_tech_a')).status).toBe(403);
    expect((await act(t.id, { action: 'accept_deviation', reason: 'Client provides the engineer.' })).status).toBe(200);
    const gate = await evaluateExportGate({ db: ctx.db, tenantId: TENANT, bidId: BID, documentType: 'technical' });
    expect(gate.reasons.some((r) => r.includes('Technical items with no cost line'))).toBe(false);
  });

  it('Test B: parent, subsidiary and subcontractor: all three agents weigh in before documents, and nothing is assumed', async () => {
    const party = (body: unknown) => addParty(buildAuthedRequest({ url: `${base}/parties`, method: 'POST', userId: OWNER, tenantId: TENANT, body }), params);
    expect((await party({ name: 'Najd Holding', roles: ['related_company'], relationship: 'parent' })).status).toBe(201);
    expect((await party({ name: 'Najd Digital', roles: ['bidding_company'], relationship: 'self' })).status).toBe(201);
    expect(
      (await party({ name: 'Gulf Cabling Co.', roles: ['subcontractor'], relationship: 'independent', responsibilities: 'Structured cabling at the two data centres' })).status
    ).toBe(201);
    await ctx.db.execute(`UPDATE source_files SET extracted_pages_json = ? WHERE id = 'sf_demo_01'`, [
      JSON.stringify([{ page: 4, text: 'General conditions. The contractor shall not subcontract more than 30% of the works without written approval. Other terms apply.' }]),
    ]);

    const v = await (await review()).json();
    expect(topic(v, 'bidder_unknown')).toBeUndefined();

    const parent = topic(v, 'party_implications', (t) => t.messages.some((m) => m.args[0] === 'Najd Holding'))!;
    expect(new Set(parent.messages.map((m) => m.author))).toEqual(new Set(['technical', 'commercial', 'compliance']));
    const keys = parent.messages.map((m) => m.key);
    expect(keys).toContain('partyRelatedUnconfirmed');
    expect(keys).toContain('partyCredentialsOwn');
    expect(parent.status).toBe('user_input_required');
    expect(parent.severity).toBe('critical');

    const sub = topic(v, 'party_implications', (t) => t.messages.some((m) => m.args[0] === 'Gulf Cabling Co.'))!;
    expect(sub.messages.map((m) => m.key)).toEqual(expect.arrayContaining(['partyTechDelivers', 'partyCommAsk', 'partySubcontractClause']));
    const clauseMsg = sub.messages.find((m) => m.key === 'partySubcontractClause')!;
    expect(String(clauseMsg.args[0])).toContain('30%');

    // The bidding company itself is not a topic: it is the bidder.
    expect(v.topics.some((t: Topic) => t.messages.some((m) => m.args[0] === 'Najd Digital'))).toBe(false);

    // An auditor can read but not take part.
    expect((await act(parent.id, { action: 'answer', text: 'x' }, 'usr_audit_a')).status).toBe(403);
    // Another workspace cannot see or touch the topics.
    const other = await getCollab(buildAuthedRequest({ url: `${base}/collaboration`, userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect(other.status).toBe(404);
  });

  it('final export needs the agents to have reviewed the content as it is now', async () => {
    const reasons = async () => (await evaluateExportGate({ db: ctx.db, tenantId: TENANT, bidId: BID, documentType: 'technical' })).reasons;
    expect((await reasons()).some((r) => r.startsWith('The agents have not reviewed the Technical Proposal yet'))).toBe(true);
    expect((await view()).reviewCurrent).toEqual({ technical: false, commercial: false });

    await review();
    expect((await reasons()).some((r) => r.includes('agents'))).toBe(false);
    expect((await view()).reviewCurrent).toEqual({ technical: true, commercial: true });

    await writeTechnicalSection('Updated delivery plan.');
    expect((await reasons()).some((r) => r.startsWith('The Technical Proposal changed after the agents\' last review'))).toBe(true);
    expect((await view()).reviewCurrent.technical).toBe(false);
  });
});
