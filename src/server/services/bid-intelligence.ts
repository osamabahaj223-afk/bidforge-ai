import Decimal from 'decimal.js';
import type { DatabaseAdapter } from '../db/adapter';
import { loadGulfSettings } from './gulf-envelopes';
import { loadCompanyDocuments, matchCompanyDocuments, vatRateOf } from './bid-pipeline';
import { riyadhDate } from './saudi-submission';
import {
  deadlineAlert,
  redactAmounts,
  type BidIntelligence,
  type IntelligenceAlert,
  type KeyInfoRow,
  type MissingItem,
  type PipelineAgentOutput,
  type SourceReference,
} from '@/lib/bid-agent/pipeline';

export interface IntelligenceBid {
  id: string;
  title: string;
  deadline: string;
  customer_name: string;
  opportunity_code: string;
  reference_number: string | null;
  client_department: string | null;
  tender_fee: string | null;
  contract_duration: string | null;
  currency: string;
  created_at?: string | null;
}

function parse(json: string | null): PipelineAgentOutput | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as PipelineAgentOutput;
  } catch {
    return null;
  }
}

/**
 * The bid intelligence side panel: key tender facts as saved on the bid, alerts, what the latest
 * compliance review found missing, matching company documents and where facts came from.
 * Amounts that only price roles may see are left out for everyone else.
 */
export async function buildBidIntelligence(
  db: DatabaseAdapter,
  tenantId: string,
  bid: IntelligenceBid,
  options: { canSeePrices: boolean; now?: Date }
): Promise<BidIntelligence> {
  const today = riyadhDate(options.now ?? new Date())!;
  const [gulf, saudi, keyDates, estimate, files, analystRow, reviewerRow, writerRow] = await Promise.all([
    loadGulfSettings(db, tenantId, bid),
    db.queryOne<{ initial_guarantee_pct: string }>(
      `SELECT initial_guarantee_pct FROM bid_submission_profiles WHERE tenant_id = ? AND bid_id = ?`,
      [tenantId, bid.id]
    ),
    db.query<{ kind: string; due_date: string }>(
      `SELECT kind, due_date FROM bid_key_dates WHERE tenant_id = ? AND bid_id = ? ORDER BY position, due_date`,
      [tenantId, bid.id]
    ),
    db.queryOne<{ taxable_amount: string; tax_amount: string; currency: string }>(
      `SELECT taxable_amount, tax_amount, currency FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [tenantId, bid.id]
    ),
    db.queryOne<{ n: number }>(
      `SELECT COUNT(*) AS n FROM source_files WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL`,
      [tenantId, bid.id]
    ),
    latestAgentOutput(db, tenantId, bid.id, 'tender_analyst'),
    latestAgentOutput(db, tenantId, bid.id, 'compliance_reviewer'),
    latestAgentOutput(db, tenantId, bid.id, 'proposal_writer'),
  ]);

  const dateOf = (kind: string) => keyDates.find((k) => k.kind === kind)?.due_date ?? null;
  const submission = dateOf('submission_deadline') ?? riyadhDate(bid.deadline);
  const clarification = dateOf('enquiry_deadline');
  const opening = dateOf('envelope_opening') ?? gulf.settings.openingDate;

  const guaranteePct = gulf.settings.bidBondPct ?? (gulf.country === 'SA' && saudi ? saudi.initial_guarantee_pct : null);
  let guarantee: string | null = null;
  if (guaranteePct) {
    guarantee = `${guaranteePct}% of the offer value`;
    if (options.canSeePrices && gulf.settings.bidBondAmount) guarantee = `${gulf.settings.bidBondAmount} ${bid.currency} (${guaranteePct}%)`;
  }

  const vatRate = estimate ? vatRateOf(estimate.taxable_amount, estimate.tax_amount) : null;
  const vat = vatRate !== null ? `${new Decimal(vatRate).toString()}%` : gulf.country === 'SA' && bid.currency === 'SAR' ? '15%' : null;

  const keyInfo: KeyInfoRow[] = [
    { key: 'agency', label: 'Government agency', value: bid.customer_name || null },
    { key: 'department', label: 'Client or department', value: bid.client_department || null },
    { key: 'tenderNumber', label: 'Tender number', value: bid.opportunity_code || null },
    { key: 'referenceNumber', label: 'Reference number', value: bid.reference_number || null },
    { key: 'submissionDeadline', label: 'Submission deadline', value: submission },
    { key: 'clarificationDeadline', label: 'Clarification deadline', value: clarification },
    { key: 'openingDate', label: 'Bid opening date', value: opening },
    { key: 'tenderFee', label: 'Tender fee', value: bid.tender_fee ? `${bid.tender_fee} ${bid.currency}` : null },
    { key: 'initialGuarantee', label: 'Initial guarantee', value: guarantee },
    { key: 'contractDuration', label: 'Contract duration', value: bid.contract_duration || null },
    { key: 'currencyVat', label: 'Currency · VAT', value: `${bid.currency} · ${vat ?? 'not set'}` },
  ];

  const alerts: IntelligenceAlert[] = [];
  if (Number(files?.n ?? 0) === 0) alerts.push({ tone: 'warning', text: 'No tender documents uploaded yet.' });
  for (const a of [
    deadlineAlert('The clarification deadline', today, clarification),
    deadlineAlert('The submission deadline', today, submission),
  ]) {
    if (a) alerts.push(a);
  }
  if (!guaranteePct) alerts.push({ tone: 'warning', text: 'Initial guarantee not yet recorded.' });
  else if (gulf.settings.bidBondPct && !gulf.settings.bidBondAmount) {
    alerts.push({ tone: 'info', text: 'The guarantee amount is not recorded yet.' });
  }
  if (!clarification) alerts.push({ tone: 'info', text: 'Clarification deadline not recorded.' });

  let missing: MissingItem[] | null = null;
  if (reviewerRow) {
    missing = (reviewerRow.missing ?? []).map((m) => ({
      ...m,
      text: options.canSeePrices ? m.text : redactAmounts(m.text),
    }));
  }

  // Company documents: the writer's matches if it has run, otherwise a quick match on the bid's own words.
  let knowledge = writerRow?.sections?.flatMap((s) => s.matches) ?? [];
  if (knowledge.length === 0) {
    const assets = await loadCompanyDocuments(db, tenantId, bid.id);
    knowledge = matchCompanyDocuments(`${bid.title} ${bid.customer_name} ${bid.client_department ?? ''}`, assets, 5);
  }
  const seen = new Set<string>();
  knowledge = knowledge.filter((k) => (seen.has(k.assetId) ? false : (seen.add(k.assetId), true))).slice(0, 6);

  const references: SourceReference[] = (analystRow?.references ?? []).slice(0, 8);

  return { keyInfo, alerts, missing, knowledge, references, matchCount: knowledge.length };
}

async function latestAgentOutput(db: DatabaseAdapter, tenantId: string, bidId: string, agent: string): Promise<PipelineAgentOutput | null> {
  const row = await db.queryOne<{ output_json: string | null }>(
    `SELECT a.output_json FROM bid_pipeline_agents a
     JOIN bid_pipeline_runs r ON r.id = a.run_id AND r.tenant_id = a.tenant_id
     WHERE a.tenant_id = ? AND a.bid_id = ? AND a.agent_key = ? AND a.status IN ('proposed', 'accepted') AND a.output_json IS NOT NULL
     ORDER BY a.ran_at DESC, r.created_at DESC LIMIT 1`,
    [tenantId, bidId, agent]
  );
  return parse(row?.output_json ?? null);
}
