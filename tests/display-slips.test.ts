import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as pipelineStart } from '@/app/api/bids/[id]/pipeline/route';
import { POST as agentPost } from '@/app/api/bids/[id]/pipeline/[runId]/agents/[agent]/route';
import { daysUntil as headerDaysUntil } from '@/components/ui/cx';
import { daysUntil as pipelineDaysUntil, deadlineAlert, riskQuestionNote, type PipelineRunView } from '@/lib/bid-agent/pipeline';
import { plural } from '@/lib/plural';
import { daysLeftInRiyadh, riyadhDate } from '@/lib/saudi-tender/dates';
import { buildBidIntelligence, type IntelligenceBid } from '@/server/services/bid-intelligence';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const BASE = `http://localhost:3000/api/bids/${BID}`;

describe('Days left to a deadline', () => {
  // 15 Dec 2026, 09:30 in Riyadh.
  const now = new Date('2026-12-15T06:30:00Z');

  it('counts calendar days in Riyadh, whatever the time of day of the deadline', () => {
    expect(daysLeftInRiyadh('2026-12-20', now)).toBe(5);
    // 14:00 in Riyadh on 20 Dec: the old rounding up of hours made this 6.
    expect(daysLeftInRiyadh('2026-12-20T11:00:00Z', now)).toBe(5);
    // 23:59 in Riyadh is still the 20th.
    expect(daysLeftInRiyadh('2026-12-20T20:59:00Z', now)).toBe(5);
    // 01:00 in Riyadh on the 21st, although it is still the 20th in UTC.
    expect(daysLeftInRiyadh('2026-12-20T22:00:00Z', now)).toBe(6);
  });

  it('uses the Riyadh date for today too', () => {
    // 01:30 on 15 Dec in Riyadh, while UTC still says 14 Dec.
    expect(daysLeftInRiyadh('2026-12-20T11:00:00Z', new Date('2026-12-14T22:30:00Z'))).toBe(5);
    // 23:30 on 15 Dec in Riyadh.
    expect(daysLeftInRiyadh('2026-12-20T11:00:00Z', new Date('2026-12-15T20:30:00Z'))).toBe(5);
  });

  it('says 0 on the day and a negative number once it has passed', () => {
    expect(daysLeftInRiyadh('2026-12-15T21:00:00Z', now)).toBe(1);
    expect(daysLeftInRiyadh('2026-12-15T20:00:00Z', now)).toBe(0);
    expect(daysLeftInRiyadh('2026-12-15T03:00:00Z', now)).toBe(0);
    expect(daysLeftInRiyadh('2026-12-13', now)).toBe(-2);
    expect(daysLeftInRiyadh(null, now)).toBeNull();
    expect(daysLeftInRiyadh('not a date', now)).toBeNull();
  });

  it('gives the bid header and Bid intelligence the same number', () => {
    const deadlines = ['2026-12-20', '2026-12-20T11:00:00Z', '2026-12-20T20:59:00Z', '2026-12-20T22:00:00Z', '2026-12-15T05:00:00Z'];
    const nows = ['2026-12-15T06:30:00Z', '2026-12-14T22:30:00Z', '2026-12-15T20:30:00Z', '2026-12-19T23:59:00Z'].map((s) => new Date(s));
    for (const deadline of deadlines) {
      for (const at of nows) {
        expect(headerDaysUntil(deadline, at)).toBe(pipelineDaysUntil(riyadhDate(at)!, riyadhDate(deadline)!));
      }
    }
    expect(deadlineAlert('The submission deadline', riyadhDate(now)!, riyadhDate('2026-12-20T11:00:00Z'))?.text).toBe(
      'The submission deadline is in 5 days, on 2026-12-20.'
    );
  });

  describe('on a saved bid', () => {
    let db: DatabaseAdapter;
    let cleanup: () => Promise<void>;
    beforeEach(async () => {
      ({ db, cleanup } = await setupIsolatedTestEnv());
    });
    afterEach(async () => {
      await cleanup();
    });

    it('shows the same count in the header and in the Bid intelligence alert', async () => {
      await db.execute(`UPDATE bids SET deadline = ? WHERE id = ? AND tenant_id = ?`, ['2026-12-20T11:00:00.000Z', BID, TENANT]);
      await db.execute(`DELETE FROM bid_key_dates WHERE bid_id = ? AND tenant_id = ?`, [BID, TENANT]);
      const bid = await db.queryOne<IntelligenceBid>(
        `SELECT id, title, deadline, customer_name, opportunity_code, reference_number, client_department, tender_fee, contract_duration, currency, created_at
           FROM bids WHERE id = ? AND tenant_id = ?`,
        [BID, TENANT]
      );
      const intelligence = await buildBidIntelligence(db, TENANT, bid!, { canSeePrices: true, now });
      const alert = intelligence.alerts.find((a) => a.text.startsWith('The submission deadline'));
      expect(alert?.text).toBe('The submission deadline is in 5 days, on 2026-12-20.');
      expect(headerDaysUntil(bid!.deadline, now)).toBe(5);
    });
  });
});

describe('Counts in agent wording', () => {
  it('uses the singular for one item', () => {
    expect(plural(1, 'fact', 'facts')).toBe('1 fact');
    expect(plural(0, 'fact', 'facts')).toBe('0 facts');
    expect(riskQuestionNote(1, 1)).toBe('1 risk goes to the risk register and 1 question to Clarifications.');
    expect(riskQuestionNote(3, 0)).toBe('3 risks go to the risk register and 0 questions to Clarifications.');
  });

  describe('Agent summaries', () => {
    let db: DatabaseAdapter;
    let cleanup: () => Promise<void>;
    const params = { params: Promise.resolve({ id: BID }) };
    beforeEach(async () => {
      ({ db, cleanup } = await setupIsolatedTestEnv());
    });
    afterEach(async () => {
      await cleanup();
    });

    async function analyse(text: string, agent: 'tender_analyst' | 'compliance_reviewer' = 'tender_analyst') {
      await db.execute(`UPDATE source_files SET extracted_pages_json = ? WHERE id = 'sf_demo_01' AND tenant_id = ?`, [
        JSON.stringify([{ page: 2, text }]),
        TENANT,
      ]);
      const req = (method: string, url: string, body?: unknown) =>
        buildAuthedRequest({ url, method, userId: 'usr_owner_a', tenantId: TENANT, body });
      const started = await pipelineStart(req('POST', `${BASE}/pipeline`, {}), params);
      const run = (await started.json()).run as PipelineRunView;
      const res = await agentPost(req('POST', `${BASE}/pipeline/${run.id}/agents/${agent}`, { action: 'run', model: 'rules' }), {
        params: Promise.resolve({ id: BID, runId: run.id, agent }),
      });
      const view = (await res.json()).run as PipelineRunView;
      return view.agents.find((a) => a.key === agent)!.output!;
    }

    it('says "1 fact with its page" for one fact', async () => {
      const output = await analyse('The contract duration is 24 months from the date of site handover.');
      expect(output.facts).toHaveLength(1);
      expect(output.summary).toContain('found 1 fact with its page,');
      expect(output.summary).not.toMatch(/\b1 (facts|risks|clarification questions)\b/);
    });

    it('says "1 of 4 requirements has" in the Compliance Reviewer summary', async () => {
      const output = await analyse('The contract duration is 24 months.', 'compliance_reviewer');
      expect(output.matrix!.missing).toBe(1);
      expect(output.summary).toMatch(/\b1 of \d+ requirements (still )?has no answer\b/);
    });

    it('keeps the plural for several facts', async () => {
      const output = await analyse('Tender documents fee 1,500 SAR. Bid submission deadline: 20 January 2027. The contract duration is 24 months.');
      expect(output.facts!.length).toBeGreaterThan(1);
      expect(output.summary).toContain(`found ${output.facts!.length} facts with their pages,`);
    });
  });
});
