import type { DatabaseAdapter } from '../db/adapter';
import { evaluateReadiness, type ReadinessFacts, type ReadinessReport } from '@/lib/readiness/indicators';
import { evaluateExportGate } from './exporter';
import { agentReviewState, openCriticalTopics } from './collaboration';
import { computeBidContentHash } from './versioning';
import { buildCommercialModelView } from './commercial-model';
import { loadBidFrameworks } from './regulatory-frameworks';
import { buildEnvelopes } from './gulf-envelopes';
import { inspectTechnicalPriceLeakage } from './leakage-guard';
import { documentLanguage } from './proposal-structure';
import { loadCurrentConfiguration } from './project-configuration';

const yes = (v: unknown) => v === true || v === 1 || v === '1' || v === 't' || v === 'true';

/**
 * Reads everything the readiness dashboard needs for one bid. Reads only; nothing is stored, so
 * opening the dashboard never changes approvals or findings. The caller has checked the bid belongs
 * to the tenant. No amount leaves this function: the facts are counts and statuses.
 */
export async function loadReadinessFacts(db: DatabaseAdapter, tenantId: string, bidId: string, now: Date = new Date()): Promise<ReadinessFacts> {
  const bid = await db.queryOne<{ id: string; deadline: string; created_at: string | null }>(
    `SELECT id, deadline, created_at FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  if (!bid) throw new Error('Bid not found');

  const reqRows = await db.query<{
    stable_code: string;
    trace_code: string | null;
    mandatory: unknown;
    review_status: string;
    response_text: string | null;
    evidence_text: string | null;
    stale: unknown;
  }>(
    `SELECT stable_code, trace_code, mandatory, review_status, response_text, evidence_text, stale
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ? ORDER BY COALESCE(trace_code, stable_code)`,
    [tenantId, bidId]
  );
  const live = reqRows.filter((r) => !yes(r.stale));

  const sectionRows = await db.query<{ document_type: 'technical' | 'commercial'; title: string; content: string | null }>(
    `SELECT ds.document_type, ds.title, dv.content FROM draft_sections ds
     LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id
     WHERE ds.tenant_id = ? AND ds.bid_id = ? ORDER BY ds.document_type, ds.sort_order`,
    [tenantId, bidId]
  );

  const revision = await db.queryOne<{ id: string }>(
    `SELECT id FROM boq_revisions WHERE tenant_id = ? AND bid_id = ? ORDER BY version_number DESC LIMIT 1`,
    [tenantId, bidId]
  );
  const boqItems = revision
    ? await db.query<{ item_number: string; description: string; revised_quantity: string; unit_rate: string; total_amount: string }>(
        `SELECT item_number, description, revised_quantity, unit_rate, total_amount FROM boq_items
         WHERE tenant_id = ? AND bid_id = ? AND revision_id = ? ORDER BY sort_order ASC`,
        [tenantId, bidId, revision.id]
      )
    : [];

  const estimate = await db.queryOne<{ requires_confirmation: unknown; below_floor: unknown }>(
    `SELECT requires_confirmation, below_floor FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
    [tenantId, bidId]
  );
  const techGate = await evaluateExportGate({ db, tenantId, bidId, documentType: 'technical' });
  const commGate = await evaluateExportGate({ db, tenantId, bidId, documentType: 'commercial' });
  const commercial = await buildCommercialModelView(db, tenantId, bidId);

  const reviewOf = async (doc: 'technical' | 'commercial') =>
    agentReviewState(db, tenantId, bidId, doc, await computeBidContentHash(db, tenantId, bidId, doc));

  const risks = await db.query<{ risk_level: string; review_status: string }>(
    `SELECT risk_level, review_status FROM contract_risk_findings WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const analysedEvent = await db.queryOne<{ id: string }>(
    `SELECT id FROM audit_events WHERE tenant_id = ? AND resource_id = ? AND event_type = 'bid.contract_risks_analyzed' LIMIT 1`,
    [tenantId, bidId]
  );
  const settled = new Set(['accepted', 'resolved', 'deviation_proposed']);
  const openRisks = risks.filter((r) => !settled.has(r.review_status));

  const frameworks = await loadBidFrameworks({ db, tenantId, bidId, now });
  const sourcesToConfirm = frameworks
    ? frameworks.frameworks.flatMap((fw) => frameworks.byFramework[fw]).filter((a) => a.source.verification === 'secondary_only' || a.source.verification === 'not_checked').length
    : 0;

  const techText = sectionRows.filter((s) => s.document_type === 'technical');
  const leak = inspectTechnicalPriceLeakage(techText.map((s) => `${s.title}\n${s.content ?? ''}`).join('\n'), { headers: techText.map((s) => s.title) });

  const { configuration } = await loadCurrentConfiguration(db, tenantId, bidId);
  const jurisdictions = configuration.jurisdictions.state === 'set' ? configuration.jurisdictions.values : [];
  const onlyInternational = jurisdictions.length > 0 && jurisdictions.every((j) => j === 'international');
  let submission: ReadinessFacts['submission'] = { checklist: 'none', mandatory: 0, readyMandatory: 0, blockers: 0 };
  if (!onlyInternational) {
    const env = await buildEnvelopes(db, tenantId, bid, { canSeePrices: false }, now);
    const views = [env.result.technical, env.result.commercial];
    submission = {
      checklist: 'gulf',
      mandatory: views.reduce((n, v) => n + v.counts.mandatory, 0),
      readyMandatory: views.reduce((n, v) => n + v.counts.readyMandatory, 0),
      blockers: views.reduce((n, v) => n + v.counts.blockers, 0) + env.result.issues.filter((i) => i.severity === 'blocker').length,
    };
  }

  const approvalOf = (gate: Awaited<ReturnType<typeof evaluateExportGate>>) => ({
    // With no saved version yet, every stage is still to come.
    missingStages: gate.currentBidVersionId ? gate.missingStages : ['bid_owner', 'technical_reviewer', 'commercial_reviewer', 'executive_approver'],
    contentChanged: gate.reasons.some((r) => r.includes('content changed after the last approved snapshot')),
  });

  return {
    requirements: live.map((r) => ({
      code: r.trace_code ?? r.stable_code,
      mandatory: yes(r.mandatory),
      status: r.review_status,
      hasResponse: Boolean(r.response_text && r.response_text.trim()),
      hasEvidence: Boolean(r.evidence_text && r.evidence_text.trim()),
    })),
    staleRequirements: reqRows.length - live.length,
    sections: sectionRows.map((s) => ({ documentType: s.document_type, title: s.title, content: s.content })),
    boq: revision
      ? { items: boqItems.map((i) => ({ ref: i.item_number || i.description.slice(0, 40), quantity: i.revised_quantity, rate: i.unit_rate, total: i.total_amount })) }
      : null,
    pricing: {
      hasEstimate: Boolean(estimate),
      estimateNeedsConfirmation: yes(estimate?.requires_confirmation),
      belowFloorWithoutException: commGate.belowFloor && !commGate.hasSignedMarginException,
      manpowerLines: commercial.manpower.lines.length,
      manpowerLinesOnDefaults: commercial.manpower.lines.filter((l) => l.defaultsUsed.length > 0).length,
      manpowerIssues: commercial.manpower.issues.length,
      scheduleIssues: commercial.schedule ? commercial.schedule.issues.filter((i) => i.code !== 'no_milestones').length : 0,
    },
    collaboration: {
      openCritical: (await openCriticalTopics(db, tenantId, bidId)).length,
      reviewed: { technical: await reviewOf('technical'), commercial: await reviewOf('commercial') },
    },
    legal: {
      analysed: Boolean(analysedEvent) || risks.length > 0,
      openHigh: openRisks.filter((r) => r.risk_level === 'high' || r.risk_level === 'critical').length,
      open: openRisks.length,
      sourcesToConfirm,
    },
    technicalPriceLeakage: leak.hasLeakage ? leak.findings.length : 0,
    languages: {
      technical: await documentLanguage(db, tenantId, bidId, 'technical'),
      commercial: await documentLanguage(db, tenantId, bidId, 'commercial'),
    },
    submission,
    approvals: { technical: approvalOf(techGate), commercial: approvalOf(commGate) },
  };
}

export async function buildReadinessReport(db: DatabaseAdapter, tenantId: string, bidId: string, now?: Date): Promise<ReadinessReport & { checkedAt: string }> {
  const facts = await loadReadinessFacts(db, tenantId, bidId, now);
  return { ...evaluateReadiness(facts), checkedAt: (now ?? new Date()).toISOString() };
}
