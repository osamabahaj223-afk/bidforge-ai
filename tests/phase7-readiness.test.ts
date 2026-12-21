import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getReadiness } from '@/app/api/bids/[id]/readiness/route';
import { evaluateReadiness, type ReadinessFacts } from '@/lib/readiness/indicators';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const base = `http://localhost:3000/api/bids/${BID}`;
const params = { params: Promise.resolve({ id: BID }) };

/** A bid where every check is met. */
function readyFacts(): ReadinessFacts {
  return {
    requirements: [
      { code: 'TR-001', mandatory: true, status: 'compliant', hasResponse: true, hasEvidence: true },
      { code: 'CR-001', mandatory: false, status: 'exception', hasResponse: true, hasEvidence: false },
    ],
    staleRequirements: 0,
    sections: [
      { documentType: 'technical', title: 'Executive Summary', content: 'We deliver the service desk.' },
      { documentType: 'commercial', title: 'Commercial Summary', content: 'Prices are in the schedule.' },
    ],
    boq: { items: [{ ref: '1.1', quantity: '3', rate: '100.10', total: '300.30' }] },
    pricing: { hasEstimate: true, estimateNeedsConfirmation: false, belowFloorWithoutException: false, manpowerLines: 0, manpowerLinesOnDefaults: 0, manpowerIssues: 0, scheduleIssues: 0 },
    collaboration: { openCritical: 0, reviewed: { technical: 'current', commercial: 'current' } },
    legal: { analysed: true, openHigh: 0, open: 0, sourcesToConfirm: 0 },
    technicalPriceLeakage: 0,
    languages: { technical: 'en', commercial: 'en' },
    submission: { checklist: 'gulf', mandatory: 4, readyMandatory: 4, blockers: 0 },
    approvals: { technical: { missingStages: [], contentChanged: false }, commercial: { missingStages: [], contentChanged: false } },
  };
}
const status = (r: ReturnType<typeof evaluateReadiness>, key: string) => r.indicators.find((i) => i.key === key)!;

describe('Phase 7: readiness rules (Part 15)', () => {
  it('is ready only when every check is met', () => {
    const r = evaluateReadiness(readyFacts());
    expect(r.overall).toBe('ready');
    expect(r.blocking).toEqual([]);
    expect(r.indicators).toHaveLength(11);
    expect(r.score).toBe(100);
  });

  it('does not count not-applicable requirements as covered, and counts no requirements as a failure', () => {
    const f = readyFacts();
    f.requirements.push({ code: 'TR-002', mandatory: true, status: 'not_applicable', hasResponse: false, hasEvidence: false });
    const r = evaluateReadiness(f);
    const cov = status(r, 'requirement_coverage');
    expect(cov.status).toBe('pass');
    expect(cov.total).toBe(2);
    expect(cov.messages.some((m) => m.key.includes('not applicable'))).toBe(true);

    const none = evaluateReadiness({ ...readyFacts(), requirements: [] });
    expect(status(none, 'requirement_coverage').status).toBe('fail');
    expect(none.overall).toBe('not_ready');
  });

  it('fails evidence when a requirement is marked compliant without evidence or an evidence marker is left', () => {
    const f = readyFacts();
    f.requirements[0]!.hasEvidence = false;
    expect(status(evaluateReadiness(f), 'evidence_traceability')).toMatchObject({ status: 'fail', items: ['TR-001'] });
    const g = readyFacts();
    g.sections[0]!.content = 'Certified. [REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE]';
    expect(status(evaluateReadiness(g), 'evidence_traceability').status).toBe('fail');
  });

  it('fails mandatory compliance for a partial or unreviewed mandatory requirement', () => {
    const f = readyFacts();
    f.requirements[0]!.status = 'partial';
    const r = evaluateReadiness(f);
    expect(status(r, 'mandatory_compliance').status).toBe('fail');
    expect(r.blocking).toContain('mandatory_compliance');
  });

  it('checks BOQ lines with exact decimals and accepts a manpower-priced bid without a BOQ', () => {
    const f = readyFacts();
    f.boq = { items: [{ ref: '1.1', quantity: '3', rate: '100.10', total: '300.00' }, { ref: '1.2', quantity: '2', rate: '0', total: '0' }] };
    expect(status(evaluateReadiness(f), 'boq_reconciliation')).toMatchObject({ status: 'fail', items: ['1.1', '1.2'], done: 0, total: 2 });

    const g = readyFacts();
    g.boq = null;
    expect(status(evaluateReadiness(g), 'boq_reconciliation').status).toBe('fail');
    g.pricing.manpowerLines = 3;
    expect(status(evaluateReadiness(g), 'boq_reconciliation').status).toBe('not_applicable');
  });

  it('fails consistency when the agents have not reviewed the current content or a critical topic is open', () => {
    const f = readyFacts();
    f.collaboration.reviewed.commercial = 'outdated';
    expect(status(evaluateReadiness(f), 'technical_commercial_consistency').status).toBe('fail');
    const g = readyFacts();
    g.collaboration.openCritical = 1;
    expect(evaluateReadiness(g).overall).toBe('not_ready');
  });

  it('flags legal uncertainty for a person and fails on open high risks', () => {
    const f = readyFacts();
    f.legal.sourcesToConfirm = 2;
    const r = evaluateReadiness(f);
    expect(status(r, 'legal_risk').status).toBe('attention');
    expect(r.overall).toBe('needs_attention');
    f.legal.openHigh = 1;
    f.legal.open = 1;
    expect(evaluateReadiness(f).overall).toBe('not_ready');
  });

  it('fails document quality on confirmation markers, empty sections and prices in the technical proposal', () => {
    for (const change of [
      (f: ReadinessFacts) => (f.sections[0]!.content = 'Uptime is 99.9% [NEEDS CONFIRMATION]'),
      (f: ReadinessFacts) => (f.sections[1]!.content = null),
      (f: ReadinessFacts) => (f.technicalPriceLeakage = 1),
    ]) {
      const f = readyFacts();
      change(f);
      expect(status(evaluateReadiness(f), 'document_quality').status).toBe('fail');
    }
  });

  it('checks the language of an Arabic or bilingual document and always asks for a native reviewer', () => {
    const f = readyFacts();
    f.languages.technical = 'ar';
    expect(status(evaluateReadiness(f), 'language_consistency').status).toBe('fail');
    f.sections[0]!.content = 'نقدم خدمة مكتب الدعم.';
    const r = evaluateReadiness(f);
    expect(status(r, 'language_consistency').status).toBe('attention');
    f.languages.commercial = 'bilingual';
    expect(status(evaluateReadiness(f), 'language_consistency').items).toEqual(['Commercial Summary']);
  });

  it('needs every submission document and every approval on the current content', () => {
    const f = readyFacts();
    f.submission.readyMandatory = 3;
    expect(status(evaluateReadiness(f), 'submission_completeness').status).toBe('fail');
    const g = readyFacts();
    g.approvals.commercial = { missingStages: ['executive_approver'], contentChanged: true };
    const r = evaluateReadiness(g);
    expect(status(r, 'human_approval')).toMatchObject({ status: 'fail', items: ['commercial:executive_approver'] });
    expect(r.overall).toBe('not_ready');
  });

  it('leaves an international tender without a built-in checklist to a person', () => {
    const f = readyFacts();
    f.submission = { checklist: 'none', mandatory: 0, readyMandatory: 0, blockers: 0 };
    expect(status(evaluateReadiness(f), 'submission_completeness').status).toBe('attention');
  });
});

describe('Phase 7: readiness route', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  it('reports the demo bid as not ready, with the reasons, and changes nothing', async () => {
    const before = await ctx.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_events WHERE tenant_id = ?`, [TENANT]);
    const res = await getReadiness(buildAuthedRequest({ url: `${base}/readiness`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }), params);
    expect(res.status).toBe(200);
    const r = await res.json();
    expect(r.overall).toBe('not_ready');
    expect(r.indicators).toHaveLength(11);
    // The demo has an empty section and REQ-003 has no response.
    expect(r.blocking).toEqual(expect.arrayContaining(['requirement_coverage', 'document_quality', 'human_approval']));
    const after = await ctx.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_events WHERE tenant_id = ?`, [TENANT]);
    expect(Number(after!.n)).toBe(Number(before!.n));
  });

  it('shows no amounts to a role that may not see prices', async () => {
    const res = await getReadiness(buildAuthedRequest({ url: `${base}/readiness`, method: 'GET', userId: 'usr_tech_a', tenantId: TENANT }), params);
    expect(res.status).toBe(200);
    const { checkedAt: _when, ...body } = await res.json();
    expect(JSON.stringify(body)).not.toMatch(/\d[\d,]*\.\d{2}|SAR\s*\d/);
  });

  it('another company cannot read it', async () => {
    const res = await getReadiness(buildAuthedRequest({ url: `${base}/readiness`, method: 'GET', userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect(res.status).toBe(404);
  });
});
