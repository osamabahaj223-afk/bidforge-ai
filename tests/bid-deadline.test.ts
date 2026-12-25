import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as postApproval } from '@/app/api/bids/[id]/approvals/route';
import { GET as getBidDetail, PATCH as patchBid } from '@/app/api/bids/[id]/route';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const BASE = `http://localhost:3000/api/bids/${BID}`;
const at = { params: Promise.resolve({ id: BID }) };
const req = (userId: string, url: string, method = 'GET', body?: unknown) => buildAuthedRequest({ url, method, userId, tenantId: TENANT, body });

describe('Changing the submission deadline', () => {
  let env: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    env = await setupIsolatedTestEnv();
  });
  afterEach(() => env.cleanup());

  const detail = async () => (await getBidDetail(req('usr_owner_a', BASE), at)).json();
  const change = (userId: string, deadline: string) => patchBid(req(userId, BASE, 'PATCH', { deadline }), at);

  it('saves it, records it and withdraws approvals of the old date', async () => {
    const version = (await detail()).versions.find((v: { document_type: string }) => v.document_type === 'technical');
    const approved = await postApproval(
      req('usr_owner_a', `${BASE}/approvals`, 'POST', { documentType: 'technical', stage: 'bid_owner', decision: 'approved', reason: 'Approved in this test', bidVersionId: version.id, versionHash: version.content_hash }),
      at
    );
    expect(approved.status).toBe(201);

    expect((await change('usr_owner_a', '2031-03-05T14:00:00+03:00')).status).toBe(200);
    expect(Date.parse((await detail()).bid.deadline)).toBe(Date.parse('2031-03-05T14:00:00+03:00'));
    const decisions = await env.db.query<{ decision: string }>(`SELECT decision FROM approvals WHERE bid_id = ?`, [BID]);
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.every((d) => d.decision !== 'approved')).toBe(true);
    const events = await env.db.query(`SELECT id FROM audit_events WHERE event_type = 'bid.deadline_changed' AND resource_id = ?`, [BID]);
    expect(events).toHaveLength(1);

    // Saving the same moment again changes nothing.
    expect((await change('usr_owner_a', '2031-03-05T11:00:00Z')).status).toBe(200);
    expect(await env.db.query(`SELECT id FROM audit_events WHERE event_type = 'bid.deadline_changed'`, [])).toHaveLength(1);
  });

  it('refuses a date it cannot read, and people who cannot edit the bid', async () => {
    expect((await change('usr_owner_a', 'next week')).status).toBe(400);
    expect((await change('usr_audit_a', '2031-03-05T14:00:00+03:00')).status).toBe(403);
  });
});
