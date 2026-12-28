import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { GET as getAudit } from '@/app/api/audit/route';
import { GET as getRateCards } from '@/app/api/admin/rate-cards/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { GET as getApprovals, POST as postApproval } from '@/app/api/bids/[id]/approvals/route';
import { GET as getBoq, PATCH as patchBoq } from '@/app/api/bids/[id]/boq/route';
import { GET as exportBoqXlsx } from '@/app/api/bids/[id]/boq/export-xlsx/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { GET as downloadExport } from '@/app/api/bids/[id]/exports/[exportId]/download/route';
import { GET as getPreview } from '@/app/api/bids/[id]/preview/route';
import { bidPricesForRole } from '@/server/auth/price-visibility';
import { getTenantDashboardKpis } from '@/server/services/dashboard-kpis';
import { evaluateExportGate } from '@/server/services/exporter';
import { inspectCommercialConfidentiality, inspectTechnicalPriceLeakage } from '@/server/services/leakage-guard';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const BASE = `http://localhost:3000/api/bids/${BID}`;
const ctxOf = { params: Promise.resolve({ id: BID }) };
const LEGACY_NOTE = 'Commercial estimate updated (Total SAR 987654.32, Margin 31.77%)';

const req = (userId: string, url: string, body?: unknown, method?: string) =>
  buildAuthedRequest({ url, userId, tenantId: TENANT, body, method: method ?? (body ? 'POST' : 'GET') });

/** 10 days at 4817.00 against the rate card's 2900.00 cost. */
const estimateBody = (unitSellRate = '4817.00') => ({
  overallDiscountPct: '0',
  assumptions: 'Working hours',
  exclusions: 'Hardware',
  lineItems: [
    { id: 'l1', roleCode: 'SOL_ARCH', roleName: 'Principal Solution Architect', quantity: '10', unit: 'day', unitSellRate, unitCostRate: '2900.00', discountPct: '0', sourceRef: 'Phase 1' },
  ],
});

describe('Prices and margins stay with the roles that may see them, and never reach the client', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const save = async (sell?: string) => {
    const res = await saveEstimate(req('usr_owner_a', `${BASE}/estimates`, estimateBody(sell)), ctxOf);
    expect(res.status).toBe(201);
    return res.json();
  };
  const addLegacyNote = () =>
    ctx.db.execute(
      `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['bv_legacy', TENANT, BID, 'commercial', 0, 'c'.repeat(64), LEGACY_NOTE, 'usr_owner_a', '2026-12-01T00:00:00.000Z']
    );

  it('keeps the margin out of the commercial Word file, for new notes and for ones saved earlier', async () => {
    const { computed } = await save();
    await addLegacyNote();
    const note = await ctx.db.queryOne<{ summary_note: string }>(
      `SELECT summary_note FROM bid_versions WHERE bid_id = ? AND document_type = 'commercial' ORDER BY version_number DESC LIMIT 1`,
      [BID]
    );
    expect(note?.summary_note).toBe('Commercial estimate updated');

    const res = await postExport(req('usr_owner_a', `${BASE}/exports`, { documentType: 'commercial', format: 'docx', mode: 'draft_preview' }), ctxOf);
    expect(res.status).toBe(201);
    const { downloadUrl, exportId } = await res.json();
    const file = await downloadExport(req('usr_owner_a', `http://localhost:3000${downloadUrl}`), { params: Promise.resolve({ id: BID, exportId }) });
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const text = (await zip.file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, ' ');
    expect(text).toContain('Commercial estimate updated');
    expect(text).not.toContain('31.77');
    expect(text).not.toContain('987654.32');
    expect(text).not.toContain(`${computed.grossMarginPct}%`);
    expect(text).not.toMatch(/margin\s+\d/i);
  });

  it('the last check before a final commercial export catches a bare margin figure', () => {
    expect(inspectCommercialConfidentiality(LEGACY_NOTE).hasLeakage).toBe(true);
    expect(inspectCommercialConfidentiality('A safety margin 20% is included in the design.').hasLeakage).toBe(false);
    expect(inspectTechnicalPriceLeakage('Cooling is sized with margin 20%.').hasLeakage).toBe(false);
  });

  it.each(['usr_tech_a', 'usr_audit_a', 'usr_contrib_a'])('hides every figure from %s', async (userId) => {
    if (userId === 'usr_contrib_a') {
      const now = new Date().toISOString();
      await ctx.db.execute(
        `INSERT INTO users (id, email, name, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, 'contrib@demo-najd.example', 'Contributor', 'x', true, now]
      );
      await ctx.db.execute(`INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`, ['mem_contrib', TENANT, userId, 'contributor', now]);
    }
    // Below the floor, so the margin finding and the gate reason are present too.
    const { computed } = await save('3011.00');
    expect(computed.belowFloor).toBe(true);
    await addLegacyNote();
    await patchBoq(req('usr_owner_a', `${BASE}/boq`, { action: 'add_item', description: 'Firewall', revisedQuantity: '2', unitRate: '45123' }, 'PATCH'), ctxOf);

    const detail = await (await getBidDetail(req(userId, BASE), ctxOf)).json();
    // Timestamps are masked first: a time like 05:12:43.690Z contains "3.69", a margin figure, and made
    // this check fail whenever the clock hit those milliseconds. No price is ever written as a time.
    const body = JSON.stringify({ ...detail, sections: [] }).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, '<time>');
    for (const figure of [computed.totalPrice, computed.grossMarginPct, '3011.00', '2900.00', '987654.32', '31.77']) {
      expect(body, figure).not.toContain(figure);
    }
    expect(detail.pricesRedacted).toBe(true);
    // It still says that an estimate exists and fails the margin rule.
    expect(Boolean(detail.estimate.below_floor)).toBe(true);
    expect(detail.commercialExportGate.reasons.join(' ')).toMatch(/margin/i);

    const boq = JSON.stringify(await (await getBoq(req(userId, `${BASE}/boq`), ctxOf)).json());
    expect(boq).not.toContain('45123');
    expect(boq).not.toContain('90246');

    expect((await getRateCards(req(userId, 'http://localhost:3000/api/admin/rate-cards'))).status).toBe(403);
    expect((await getPreview(req(userId, `${BASE}/preview?documentType=commercial`), ctxOf)).status).toBe(403);
    expect((await exportBoqXlsx(req(userId, `${BASE}/boq/export-xlsx`), ctxOf)).status).toBe(403);
    expect((await postExport(req(userId, `${BASE}/exports`, { documentType: 'commercial', format: 'docx', mode: 'draft_preview' }), ctxOf)).status).toBe(403);
    expect((await getPreview(req(userId, `${BASE}/preview?documentType=technical`), ctxOf)).status).toBe(200);
  });

  it('shows the figures to a commercial reviewer, and fails closed on the dashboard', async () => {
    const { computed } = await save();
    const detail = await (await getBidDetail(req('usr_comm_a', BASE), ctxOf)).json();
    expect(detail.estimate.total_price).toBe(computed.totalPrice);
    expect(detail.rateVersions.length).toBeGreaterThan(0);
    expect((await getRateCards(req('usr_comm_a', 'http://localhost:3000/api/admin/rate-cards'))).status).toBe(200);
    expect((await getPreview(req('usr_comm_a', `${BASE}/preview?documentType=commercial`), ctxOf)).status).toBe(200);

    const now = new Date();
    expect((await getTenantDashboardKpis(ctx.db, TENANT)).estimatedTotalValue).toBeNull();
    const kpis = await getTenantDashboardKpis(ctx.db, TENANT, now, { canSeePrices: true });
    expect(Number(kpis.estimatedTotalValue)).toBeGreaterThan(0);
  });

  it('a column added to estimates later stays hidden by default', () => {
    const out = bidPricesForRole('auditor', {
      versions: [], approvals: [], findings: [], rateVersions: [{ roles_json: '[]' }], derivedBoqItems: [{ unitCostRate: '1' }],
      estimate: { id: 'e', below_floor: 0, future_profit: '777' },
    });
    expect(JSON.stringify(out)).not.toContain('777');
    expect(out.rateVersions).toEqual([]);
    expect(out.derivedBoqItems).toEqual([]);
  });

  it('writes no price to the audit log and hides figures logged earlier from the auditor', async () => {
    const { computed } = await save();
    const row = await ctx.db.queryOne<{ metadata_json: unknown }>(`SELECT metadata_json FROM audit_events WHERE event_type = 'estimate.saved' ORDER BY created_at DESC LIMIT 1`);
    expect(JSON.stringify(row)).not.toContain(computed.totalPrice);
    expect(JSON.stringify(row)).not.toContain(computed.grossMarginPct);

    const { recordAuditEvent } = await import('@/server/services/audit');
    await recordAuditEvent(ctx.db, {
      tenantId: TENANT, actorId: 'usr_owner_a', eventType: 'estimate.saved', resourceType: 'estimate', resourceId: 'old',
      metadata: { totalPrice: '987654.32', grossMarginPct: '31.77', summaryNote: LEGACY_NOTE, belowFloor: false },
    });
    const url = 'http://localhost:3000/api/audit?eventType=estimate.saved';
    const seen = await (await getAudit(req('usr_audit_a', url))).json();
    expect(JSON.stringify(seen)).not.toMatch(/987654\.32|31\.77/);
    expect(JSON.stringify(seen)).toContain('belowFloor');
    expect(seen.integrity.valid ?? seen.integrity.ok).toBe(true);
    expect(JSON.stringify(await (await getAudit(req('usr_exec_a', url))).json())).toContain('987654.32');
  });

  describe('a later rejection withdraws the approval', () => {
    const decide = async (userId: string, stage: string, decision: string, isExceptionApproval = false) => {
      const { versions } = await (await getBidDetail(req('usr_owner_a', BASE), ctxOf)).json();
      const ver = versions.find((v: { document_type: string }) => v.document_type === 'commercial');
      const res = await postApproval(
        req(userId, `${BASE}/approvals`, { documentType: 'commercial', stage, decision, reason: 'Decision for the test', isExceptionApproval, bidVersionId: ver.id, versionHash: ver.content_hash }),
        ctxOf
      );
      expect(res.status).toBe(201);
      return (await res.json()).exportGate as { approvedStages: string[]; missingStages: string[]; hasSignedMarginException: boolean };
    };

    it.each(['rejected', 'changes_requested'])('%s after approved, then approved again', async (negative) => {
      await save();
      expect((await decide('usr_comm_a', 'commercial_reviewer', 'approved')).approvedStages).toContain('commercial_reviewer');
      await ctx.db.execute(`UPDATE bids SET commercial_status = 'approved', status = 'approved' WHERE id = ?`, [BID]);

      const gate = await decide('usr_comm_a', 'commercial_reviewer', negative);
      expect(gate.approvedStages).not.toContain('commercial_reviewer');
      expect(gate.missingStages).toContain('commercial_reviewer');
      expect(await ctx.db.queryOne(`SELECT status, commercial_status FROM bids WHERE id = ?`, [BID])).toMatchObject({ status: 'in_review', commercial_status: 'in_review' });
      expect((await getApprovals(req('usr_owner_a', `${BASE}/approvals`), ctxOf)).status).toBe(200);
      const refused = await postExport(req('usr_owner_a', `${BASE}/exports`, { documentType: 'commercial', format: 'docx', mode: 'final' }), ctxOf);
      expect(refused.status).toBe(403);
      expect(JSON.stringify(await refused.json())).toContain('commercial_reviewer');

      expect((await decide('usr_comm_a', 'commercial_reviewer', 'approved')).approvedStages).toContain('commercial_reviewer');
    });

    it('also withdraws a signed margin exception, and leaves other stages alone', async () => {
      await save('3011.00');
      await decide('usr_comm_a', 'commercial_reviewer', 'approved');
      expect((await decide('usr_exec_a', 'executive_approver', 'approved', true)).hasSignedMarginException).toBe(true);
      const gate = await decide('usr_exec_a', 'executive_approver', 'rejected');
      expect(gate.hasSignedMarginException).toBe(false);
      expect(gate.approvedStages).toEqual(['commercial_reviewer']);
    });

    it('when both carry the same time, the rejection wins', async () => {
      await save();
      await decide('usr_comm_a', 'commercial_reviewer', 'approved');
      await decide('usr_comm_a', 'commercial_reviewer', 'rejected');
      await ctx.db.execute(`UPDATE approvals SET decided_at = ? WHERE bid_id = ?`, ['2026-12-24T10:00:00.000Z', BID]);
      const gate = await evaluateExportGate({ db: ctx.db, tenantId: TENANT, bidId: BID, documentType: 'commercial' });
      expect(gate.approvedStages).not.toContain('commercial_reviewer');
    });
  });
});
