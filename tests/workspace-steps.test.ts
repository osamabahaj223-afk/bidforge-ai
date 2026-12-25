import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WorkspaceData } from '@/components/bid/types';
import {
  pipelineSignalsOf,
  stepForFindingCategory,
  stepForReason,
  summarizeWorkflow,
  type PipelineSignals,
} from '@/components/bid/workflow';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { ensureDemoPipelineRun } from '@/server/db/seed';
import { loadLatestPipeline } from '@/server/services/bid-pipeline';
import { getTenantDashboardKpis } from '@/server/services/dashboard-kpis';
import { setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';

function workspace(overrides: Partial<WorkspaceData> = {}): WorkspaceData {
  return {
    bid: { id: 'b1', title: 'T', deadline: '2027-01-01', company_profile_id: 'cp', status: 'drafting', currency: 'SAR' },
    sourceFiles: [{ id: 'f1', superseded_by: null }],
    requirements: [],
    sections: [],
    estimate: null,
    findings: [],
    ...overrides,
  } as unknown as WorkspaceData;
}

const ACCEPTED: PipelineSignals = {
  analyst: 'accepted',
  writer: 'accepted',
  reviewer: 'accepted',
  facts: 4,
  questions: 2,
  risks: 3,
};

function step(data: WorkspaceData, key: string, signals: PipelineSignals | null) {
  return summarizeWorkflow(data, undefined, signals).steps.find((s) => s.key === key)!;
}

describe('Bid step status', () => {
  it('never warns on the agent-fed steps before the pipeline has loaded or run', () => {
    // The old rule marked Tender analysis as "needs attention" as soon as a file existed.
    for (const signals of [null, pipelineSignalsOf(null, true)]) {
      for (const key of ['agents', 'analysis', 'clarifications', 'epc']) {
        expect(step(workspace(), key, signals).state).toBe('todo');
      }
    }
    // While the run is still loading the step must not claim the agents never ran.
    expect(step(workspace(), 'analysis', null).summary).toBe('Loading…');
    expect(step(workspace(), 'agents', null).summary).toBe('Loading…');
    expect(step(workspace(), 'analysis', pipelineSignalsOf(null, true)).summary).toBe('Not analysed yet');
  });

  it('warns only when there is work on the screen waiting for a decision', () => {
    const proposed: PipelineSignals = { ...ACCEPTED, analyst: 'proposed', writer: 'idle', reviewer: 'idle' };
    expect(step(workspace(), 'analysis', proposed)).toMatchObject({ state: 'attention', summary: '4 facts to accept' });
    expect(step(workspace(), 'agents', proposed)).toMatchObject({ state: 'attention', summary: '1 proposal to decide' });

    expect(step(workspace(), 'analysis', ACCEPTED)).toMatchObject({ state: 'done', summary: '4 key facts' });
    expect(step(workspace(), 'agents', ACCEPTED)).toMatchObject({ state: 'done', summary: 'All 3 agents decided' });
    expect(step(workspace(), 'clarifications', ACCEPTED)).toMatchObject({ state: 'done', summary: '2 questions drafted' });
    expect(step(workspace(), 'epc', ACCEPTED)).toMatchObject({ state: 'done', summary: '3 risks flagged' });

    const failed: PipelineSignals = { ...ACCEPTED, analyst: 'failed' };
    expect(step(workspace(), 'analysis', failed).state).toBe('attention');
  });

  it('asks for the documents before analysis when no file is uploaded', () => {
    expect(step(workspace({ sourceFiles: [] }), 'analysis', ACCEPTED)).toMatchObject({ state: 'todo', summary: 'Upload first' });
  });

  it('counts compliance gaps the way the compliance matrix shows them', () => {
    const reqBase = { stable_code: 'R', mandatory: 1, mapped_document_type: 'technical', mapped_section_key: 's1', unmapped_review_required: 0, stale: 0 };
    const sections = [{ section_key: 's1', content: 'Answer', is_optional: 0, document_type: 'technical' }];
    const covered = workspace({
      sections: sections as never,
      requirements: [{ ...reqBase, id: 'r1', review_status: 'compliant', response_text: 'Yes' }] as never,
    });
    expect(step(covered, 'compliance', ACCEPTED)).toMatchObject({ state: 'done', summary: 'All 1 addressed' });

    const gap = workspace({
      sections: sections as never,
      requirements: [
        { ...reqBase, id: 'r1', review_status: 'compliant', response_text: 'Yes' },
        // Answered but only partly compliant: the matrix lists it as a gap.
        { ...reqBase, id: 'r2', review_status: 'partial', response_text: 'Partly' },
      ] as never,
    });
    expect(step(gap, 'compliance', ACCEPTED)).toMatchObject({ state: 'attention', summary: '1 gap of 2' });
  });

  it('reads the latest run into counts', () => {
    expect(pipelineSignalsOf(null, false)).toBeNull();
    const signals = pipelineSignalsOf(
      {
        agents: [
          { key: 'tender_analyst', status: 'accepted', output: { facts: [1, 2], questions: [1], risks: [] } },
          { key: 'proposal_writer', status: 'proposed', output: null },
          { key: 'compliance_reviewer', status: 'idle', output: null },
        ],
      },
      true
    );
    expect(signals).toEqual({ analyst: 'accepted', writer: 'proposed', reviewer: 'idle', facts: 2, questions: 1, risks: 0 });
  });
});

describe('Bid workspace screens', () => {
  it('has a screen for every step in the step list', () => {
    // A merge once dropped four of these screens, leaving blank pages behind the step list.
    const root = path.resolve(__dirname, '..');
    const client = fs.readFileSync(path.join(root, 'src/components/BidWorkspaceClient.tsx'), 'utf8');
    const keys = summarizeWorkflow(workspace()).steps.map((s) => s.key);
    expect(keys).toHaveLength(12);
    for (const key of keys) {
      expect(client, `no screen for step "${key}"`).toContain(`stepKey="${key}"`);
    }
  });
});

describe('Demo workspace content', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    await cleanup();
  });

  it('gives the demo bid one finished agent run, once, without changing the bid', async () => {
    const before = await db.queryOne<{ deadline: string; tender_fee: string | null; contract_duration: string }>(
      `SELECT deadline, tender_fee, contract_duration FROM bids WHERE id = ?`,
      [BID]
    );
    expect(await loadLatestPipeline(db, TENANT, BID, { canSeePrices: true })).toBeNull();

    await ensureDemoPipelineRun(db);
    await ensureDemoPipelineRun(db);

    const runs = await db.query<{ status: string }>(`SELECT status FROM bid_pipeline_runs WHERE bid_id = ?`, [BID]);
    expect(runs).toEqual([{ status: 'completed' }]);
    const run = await loadLatestPipeline(db, TENANT, BID, { canSeePrices: true });
    expect(run!.agents.map((a) => a.status)).toEqual(['accepted', 'accepted', 'accepted']);
    const signals = pipelineSignalsOf(run, true)!;
    // The demo tender names its key dates, fee and duration, so Tender analysis is never empty.
    expect(signals.facts).toBeGreaterThanOrEqual(4);
    expect(signals.risks).toBeGreaterThan(0);

    const after = await db.queryOne<typeof before>(`SELECT deadline, tender_fee, contract_duration FROM bids WHERE id = ?`, [BID]);
    expect(after).toEqual(before);
  });

  it('leaves a bid that is not marked as demo alone', async () => {
    await db.execute(`UPDATE bids SET is_demo = ? WHERE id = ?`, [0, BID]);
    await ensureDemoPipelineRun(db);
    expect(await loadLatestPipeline(db, TENANT, BID, { canSeePrices: true })).toBeNull();
  });

  it('counts priced tenders for the dashboard', async () => {
    const kpis = await getTenantDashboardKpis(db, TENANT);
    expect(kpis.pricedTenders).toBe(0);
  });

  it('routes every finding category and reason to a direct resolution step', () => {
    expect(stepForFindingCategory('Tax & Regulatory Advisory', 'commercial')).toBe('estimate');
    expect(stepForFindingCategory('Proposal Completeness', 'commercial')).toBe('commercial');
    expect(stepForFindingCategory('Proposal Completeness', 'technical')).toBe('technical');
    expect(stepForFindingCategory('Unknown Category', 'commercial')).toBe('estimate');
    expect(stepForReason('[Commercial Proposal] Tax / procurement ruleset Requires Authorized Review', 'commercial')).toBe('estimate');
  });
});
