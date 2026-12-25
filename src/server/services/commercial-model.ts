import { z } from 'zod';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { snapshotBidAndInvalidateApprovals } from './versioning';
import { ManpowerRoleSchema, computeManpower, type ManpowerResult } from '@/lib/commercial/manpower';
import { PaymentTermsSchema, buildPaymentSchedule, detectPaymentTerms, type DetectedTerm, type PaymentScheduleResult } from '@/lib/commercial/payment-schedule';

const Amount = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/);

export const CommercialModelSchema = z.object({
  manpower: z.array(ManpowerRoleSchema).max(300).default([]),
  paymentTerms: PaymentTermsSchema.default({ milestones: [], advancePct: null, retentionPct: null, paymentDays: null }),
  /** What the payment schedule splits: the manpower total, the latest estimate total, or a value typed in. */
  contractValueSource: z.enum(['manpower', 'estimate', 'manual']).default('manpower'),
  manualContractValue: Amount.nullable().default(null),
});
export type CommercialModel = z.infer<typeof CommercialModelSchema>;

export interface CommercialModelView {
  version: number | null;
  model: CommercialModel;
  manpower: ManpowerResult;
  contractValue: string | null;
  schedule: PaymentScheduleResult | null;
  /** Payment terms read from the tender's payment clauses, for a person to confirm. */
  detected: Array<DetectedTerm & { clauseRef: string }>;
}

const emptyModel = (): CommercialModel => CommercialModelSchema.parse({});

export async function loadCommercialModel(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<{ version: number | null; model: CommercialModel }> {
  const row = await db.queryOne<{ version: number; model_json: string }>(
    `SELECT version, model_json FROM bid_commercial_models WHERE tenant_id = ? AND bid_id = ? ORDER BY version DESC LIMIT 1`,
    [tenantId, bidId]
  );
  if (!row) return { version: null, model: emptyModel() };
  let raw: unknown = {};
  try {
    raw = JSON.parse(row.model_json);
  } catch {
    raw = {};
  }
  const parsed = CommercialModelSchema.safeParse(raw);
  return { version: Number(row.version), model: parsed.success ? parsed.data : emptyModel() };
}

export async function buildCommercialModelView(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<CommercialModelView> {
  const { version, model } = await loadCommercialModel(db, tenantId, bidId);
  const manpower = computeManpower(model.manpower);
  let contractValue: string | null = null;
  if (model.contractValueSource === 'manpower') contractValue = model.manpower.length ? manpower.totalSell : null;
  else if (model.contractValueSource === 'manual') contractValue = model.manualContractValue;
  else {
    const est = await db.queryOne<{ total_price: string }>(
      `SELECT total_price FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [tenantId, bidId]
    );
    contractValue = est?.total_price ?? null;
  }
  const clauses = await db.query<{ clause_ref: string; evidence_excerpt: string }>(
    `SELECT clause_ref, evidence_excerpt FROM contract_risk_findings WHERE tenant_id = ? AND bid_id = ? AND category = 'payment_terms' ORDER BY clause_ref`,
    [tenantId, bidId]
  );
  return {
    version,
    model,
    manpower,
    contractValue,
    schedule: contractValue ? buildPaymentSchedule(contractValue, model.paymentTerms) : null,
    detected: clauses.flatMap((c) => detectPaymentTerms(c.evidence_excerpt).map((t) => ({ ...t, clauseRef: c.clause_ref }))),
  };
}

/** Saves a new version when something changed, audits it, and withdraws commercial approvals. */
export async function saveCommercialModel(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  model: CommercialModel;
  changeNote: string;
}): Promise<{ saved: boolean; version: number }> {
  const { db, tenantId, bidId, actorId, model } = params;
  const current = await loadCommercialModel(db, tenantId, bidId);
  if (current.version !== null && JSON.stringify(current.model) === JSON.stringify(model)) return { saved: false, version: current.version };
  const version = (current.version ?? 0) + 1;
  await db.execute(
    `INSERT INTO bid_commercial_models (id, tenant_id, bid_id, version, model_json, change_note, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('cmod'), tenantId, bidId, version, JSON.stringify(model), params.changeNote.slice(0, 500), actorId, new Date().toISOString()]
  );
  await recordAuditEvent(db, {
    tenantId,
    actorId,
    eventType: 'bid.commercial_model_saved',
    resourceType: 'bid',
    resourceId: bidId,
    // Figures stay out of the audit log (D-007): only counts.
    metadata: { version, roles: model.manpower.length, milestones: model.paymentTerms.milestones.length },
  });
  await snapshotBidAndInvalidateApprovals({ db, tenantId, bidId, documentType: 'commercial', actorId, summaryNote: `Commercial model version ${version}` });
  return { saved: true, version };
}

/** The same view without any cost, rate or margin, for roles that may not see prices. */
export function redactCommercialView(view: CommercialModelView): Omit<CommercialModelView, 'manpower' | 'schedule' | 'contractValue'> & {
  manpower: { lines: Array<{ id: string; title: string; headcount: number; months: string; sourceRef: string }> };
  schedule: { milestones: Array<{ id: string; label: string; pct: string; trigger: string }> } | null;
  contractValue: null;
} {
  return {
    version: view.version,
    model: {
      ...view.model,
      manpower: view.model.manpower.map((r) => ({ id: r.id, title: r.title, headcount: r.headcount, months: r.months, basicSalaryMonthly: '0', sourceRef: r.sourceRef })),
      manualContractValue: null,
    },
    manpower: { lines: view.manpower.lines.map((l) => ({ id: l.id, title: l.title, headcount: l.headcount, months: l.months, sourceRef: l.sourceRef })) },
    contractValue: null,
    schedule: view.schedule ? { milestones: view.schedule.milestones.map((m) => ({ id: m.id, label: m.label, pct: m.pct, trigger: m.trigger })) } : null,
    detected: view.detected,
  };
}
