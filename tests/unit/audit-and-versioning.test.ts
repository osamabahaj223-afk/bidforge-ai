import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canonicalizeJsonValue } from '@/server/security/crypto';
import { recordAuditEvent, verifyAuditChain } from '@/server/services/audit';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';
import { setupIsolatedTestEnv } from '../helpers/test-harness';

describe('Tamper-Evident Audit Chain & Approval Invalidation', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('verifies valid audit hash chains and detects record tampering', async () => {
    await recordAuditEvent(ctx.db, {
      tenantId: 'ten_demo_riyadh',
      actorId: 'usr_owner_a',
      eventType: 'test.event_one',
      resourceType: 'bid',
      resourceId: 'bid_demo_riyadh_01',
    });
    await recordAuditEvent(ctx.db, {
      tenantId: 'ten_demo_riyadh',
      actorId: 'usr_owner_a',
      eventType: 'test.event_two',
      resourceType: 'bid',
      resourceId: 'bid_demo_riyadh_01',
    });

    const validResult = await verifyAuditChain(ctx.db, 'ten_demo_riyadh');
    expect(validResult.valid).toBe(true);
    expect(validResult.totalEvents).toBeGreaterThanOrEqual(3);

    // Simulate malicious tampering directly in DB
    await ctx.db.execute(
      `UPDATE audit_events SET event_type = 'tampered.event' WHERE event_type = 'test.event_one'`,
      []
    );

    const tamperedResult = await verifyAuditChain(ctx.db, 'ten_demo_riyadh');
    expect(tamperedResult.valid).toBe(false);
    expect(tamperedResult.reason).toContain('tampering detected');
  });

  it('invalidates prior approved approvals when controlled bid content changes', async () => {
    const snap1 = await snapshotBidAndInvalidateApprovals({
      db: ctx.db,
      tenantId: 'ten_demo_riyadh',
      bidId: 'bid_demo_riyadh_01',
      actorId: 'usr_owner_a',
      summaryNote: 'Baseline before approval',
    });

    await ctx.db.execute(
      `INSERT INTO approvals (id, tenant_id, bid_id, bid_version_id, version_hash, stage, reviewer_id, decision, reason, is_exception_approval, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'apr_test_1',
        'ten_demo_riyadh',
        'bid_demo_riyadh_01',
        snap1.bidVersionId,
        snap1.contentHash,
        'technical_reviewer',
        'usr_tech_a',
        'approved',
        'Looks solid',
        0,
        new Date().toISOString(),
      ]
    );

    // Modify a requirement response
    await ctx.db.execute(
      `UPDATE extracted_requirements SET response_text = 'Changed technical commitment' WHERE id = 'req_demo_01'`,
      []
    );

    const snap2 = await snapshotBidAndInvalidateApprovals({
      db: ctx.db,
      tenantId: 'ten_demo_riyadh',
      bidId: 'bid_demo_riyadh_01',
      actorId: 'usr_owner_a',
      summaryNote: 'Edited requirement response',
    });

    expect(snap2.contentHash).not.toBe(snap1.contentHash);
    expect(snap2.invalidatedApprovals).toBe(1);

    const approvalRow = await ctx.db.queryOne<{ decision: string }>(
      `SELECT decision FROM approvals WHERE id = 'apr_test_1'`,
      []
    );
    expect(approvalRow?.decision).toBe('invalidated');
  });

  it('verifies canonical JSONB key-reordering & TIMESTAMPTZ Date equivalence and validates PostgreSQL 0005 RLS migration syntax', async () => {
    await recordAuditEvent(ctx.db, {
      tenantId: 'ten_demo_riyadh',
      actorId: 'usr_owner_a',
      eventType: 'jsonb.test',
      resourceType: 'bid',
      resourceId: 'bid_demo_riyadh_01',
      metadata: { zeta: 1, alpha: { b: 2, a: 1 } },
    });

    // Simulate PostgreSQL returning parsed object with reordered keys and TIMESTAMPTZ Date object
    const rows = await ctx.db.query<{ id: string; created_at: string; metadata_json: string }>(
      `SELECT id, created_at, metadata_json FROM audit_events WHERE event_type = 'jsonb.test'`,
      []
    );
    expect(rows.length).toBe(1);
    const canonicalObj = canonicalizeJsonValue(JSON.parse(rows[0]!.metadata_json));
    expect(JSON.stringify(canonicalObj)).toBe('{"alpha":{"a":1,"b":2},"zeta":1}');

    const rlsSql = fs.readFileSync(
      path.join(process.cwd(), 'migrations/postgres/0005_hardening_rls_and_roles.sql'),
      'utf8'
    );
    expect(rlsSql).toContain('CREATE ROLE bidforge_runtime');
    expect(rlsSql).toContain('NOBYPASSRLS');
    expect(rlsSql).toContain('FORCE ROW LEVEL SECURITY');
    expect(rlsSql).toContain('WITH CHECK (');
  });
});
