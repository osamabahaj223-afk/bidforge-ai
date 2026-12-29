import { effectiveSectionKeys } from './confirmation-details';
import { buyerFindings, loadBuyerRequirements } from './buyer-requirements';
import Decimal from 'decimal.js';
import { isManualReviewMarker } from './text-quality';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import {
  computeClarifications,
  computeEnvelope,
  computeRequirements,
  computeTenderFacts,
  type AgentBid,
  type AgentContext,
} from './bid-agent';
import { analyzeContractRisksFromPages } from './contract-risk';
import { buildEnvelopes, loadGulfSettings, saveGulfSettings } from './gulf-envelopes';
import { rankKnowledgeHybrid, type HybridAssetInput } from './hybrid-retrieval';
import { callChatCompletion, resolveLlmTarget, type LlmTarget } from './llm';
import { getTenantProviderPolicy } from './orchestrator';
import { loadAgentKeyChoices } from './ai-credentials';
import { AI_PROVIDER_PRESETS, type AgentModelInfo } from '@/lib/ai/providers';
import { riyadhDate } from './saudi-submission';
import { plural } from '@/lib/plural';
import { isCountryCode } from '@/lib/gulf-tender/countries';
import type { AgentFinding, PlanAction, ProposedFact } from '@/lib/bid-agent/steps';
import {
  ENVELOPE_FACT_KEYS,
  FACT_LABELS,
  ACTIVITY_KINDS,
  ACTIVITY_TEXT,
  fillActivityText,
  PIPELINE_AGENTS,
  PIPELINE_AGENT_KEYS,
  RULES_MODEL_ID,
  AI_KEYS_MODEL_ID,
  acceptModelSummary,
  buildComplianceMatrix,
  detectKeyTenderInfo,
  redactAmounts,
  type ActivityEvent,
  type ActivityKind,
  type ActivityTextKey,
  type DiscussionMessage,
  type KnowledgeMatch,
  type MissingItem,
  type ModelOption,
  type PipelineAgentKey,
  type PipelineAgentOutput,
  type PipelineAgentStatus,
  type PipelineAgentView,
  type PipelineFact,
  type PipelineFactKey,
  type PipelineRunView,
  type PricingSummary,
  type RiskItem,
  type SectionPlan,
  type SourceReference,
  type Speaker,
} from '@/lib/bid-agent/pipeline';

export interface PipelineBid extends AgentBid {
  customer_name: string;
  response_language: string;
  currency: string;
  tender_fee: string | null;
  contract_duration: string | null;
}

/** Loads a bid for the pipeline. Returns null when it is not this tenant's. */
export async function findPipelineBid(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<PipelineBid | null> {
  return db.queryOne<PipelineBid>(
    `SELECT id, title, deadline, created_at, customer_name, response_language, currency, tender_fee, contract_duration
     FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
}

export type PipelineResult = { ok: true; run: PipelineRunView } | { ok: false; status: number; error: string };

const RISK_ORDER = { critical: 0, high: 1, medium: 2, low: 3 } as const;

function isTrue(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 't';
}

// ---------------------------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------------------------

type ModelTarget = Extract<LlmTarget, { kind: 'local' | 'external' }>;

export interface ModelChoices {
  options: ModelOption[];
  note: string | null;
  /** Which provider and model each agent uses when the run uses the AI keys. */
  agents: AgentModelInfo[];
}

/** One agent's model for a run: the target to call (null for the built-in rules) and what to show. */
interface AgentModel {
  target: ModelTarget | null;
  info: AgentModelInfo;
}

/** Turns a resolver's technical reason into a sentence for the screen (translated there). */
function friendlyModelReason(reason: string, hadKey: boolean): string {
  if (/AI_ALLOW_EXTERNAL_INFERENCE/.test(reason)) return 'External AI is switched off on this server. Remove AI_ALLOW_EXTERNAL_INFERENCE=false from the .env file and restart BidForge.';
  if (/Saudi Arabia only/.test(reason)) return 'This workspace keeps its data in Saudi Arabia only, so external AI is not used. An admin can change Data location in Administration.';
  if (/notice about sending data outside Saudi Arabia/.test(reason)) return 'External AI waits for an admin to confirm the notice about sending data outside Saudi Arabia. An admin reads the notice beside the box on the AI dashboard and presses Save choices.';
  if (/not allowed for this workspace/.test(reason)) return 'External AI is not allowed for this workspace yet. An admin ticks the box on the AI dashboard.';
  if (/egress/.test(reason)) return 'The provider is blocked by this server’s network rules.';
  return hadKey ? 'The key cannot be used with the current settings.' : 'No AI key is set for this agent.';
}

function rulesInfo(agent: PipelineAgentKey, reason: string | null): AgentModelInfo {
  return { agent, source: 'rules', providerLabel: null, model: null, keyId: null, keyName: null, reason };
}

/**
 * Works out the model each agent uses from the AI dashboard settings: one main key for all three,
 * or a key per agent. A key is used only when the server flag and the workspace switch both allow
 * it (resolveLlmTarget); otherwise that agent uses the built-in rules, with the reason.
 */
export async function resolveAgentModels(
  db: DatabaseAdapter,
  tenantId: string
): Promise<{ agents: Record<PipelineAgentKey, AgentModel>; maxTokens: number; killSwitch: boolean; anyKey: boolean }> {
  const policy = await getTenantProviderPolicy(db, tenantId);
  const keyCount = await db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM ai_provider_keys WHERE tenant_id = ?`, [tenantId]);
  const anyKey = Number(keyCount?.count ?? 0) > 0;
  const agents = {} as Record<PipelineAgentKey, AgentModel>;
  if (policy.killSwitch) {
    for (const k of PIPELINE_AGENT_KEYS) agents[k] = { target: null, info: rulesInfo(k, 'AI is switched off for this workspace (kill switch).') };
    return { agents, maxTokens: policy.maxTokensPerRun, killSwitch: true, anyKey };
  }
  const choices = await loadAgentKeyChoices(db, tenantId);
  for (const k of PIPELINE_AGENT_KEYS) {
    const choice = choices[k];
    if (choice.kind === 'rules') {
      agents[k] = { target: null, info: rulesInfo(k, 'Set to the built-in rules on the AI dashboard.') };
      continue;
    }
    if (choice.kind === 'key' && !choice.key) {
      agents[k] = { target: null, info: rulesInfo(k, 'Its key can no longer be read on this server. An admin enters the key again.') };
      continue;
    }
    const key = choice.kind === 'key' ? choice.key : policy.workspaceKey;
    const target = resolveLlmTarget({ ...policy, workspaceKey: key });
    if (target.kind === 'none') {
      agents[k] = { target: null, info: rulesInfo(k, friendlyModelReason(target.reason, Boolean(key))) };
      continue;
    }
    if (target.keySource === 'workspace' && key) {
      agents[k] = {
        target,
        info: {
          agent: k,
          source: 'workspace',
          providerLabel: AI_PROVIDER_PRESETS[key.provider].label,
          model: target.model,
          keyId: key.id ?? null,
          keyName: key.name ?? null,
          reason: null,
        },
      };
    } else {
      agents[k] = {
        target,
        info: {
          agent: k,
          source: 'server',
          providerLabel: target.kind === 'local' ? 'Your server' : 'This deployment’s provider',
          model: target.model,
          keyId: null,
          keyName: null,
          reason: null,
        },
      };
    }
  }
  return { agents, maxTokens: policy.maxTokensPerRun, killSwitch: false, anyKey };
}

/** "gpt-4.1-mini (OpenAI)" */
function modelLabelOf(info: AgentModelInfo): string {
  return info.model ? `${info.model} (${info.providerLabel ?? ''})` : 'Built-in rules (no model)';
}

/**
 * How a run can work: always the built-in rules, plus the AI keys set on the AI dashboard when at
 * least one agent can use a model. No model names are hard-coded.
 */
export async function listModelOptions(db: DatabaseAdapter, tenantId: string): Promise<ModelChoices> {
  const options: ModelOption[] = [{ id: RULES_MODEL_ID, label: 'Built-in rules (no model)' }];
  const resolved = await resolveAgentModels(db, tenantId);
  const infos = PIPELINE_AGENT_KEYS.map((k) => resolved.agents[k].info);
  if (resolved.killSwitch) return { options, note: 'AI is switched off for this workspace, so agents use the built-in rules.', agents: infos };
  const withModel = infos.filter((i) => i.source !== 'rules');
  if (withModel.length === 0) {
    return {
      options,
      note: resolved.anyKey
        ? 'An API key is saved, but the agents cannot use it yet, so they use the built-in rules. See the checks on the AI dashboard.'
        : 'No model is connected yet, so agents use the built-in rules. An admin can add an API key on the AI dashboard.',
      agents: infos,
    };
  }
  const labels = new Set(infos.map(modelLabelOf));
  options.push({ id: AI_KEYS_MODEL_ID, label: labels.size === 1 ? modelLabelOf(infos[0]!) : 'Each agent’s own key and model' });
  return {
    options,
    note: withModel.length < infos.length ? 'Some agents use the built-in rules. The AI dashboard shows why.' : null,
    agents: infos,
  };
}

/**
 * The models for one run. RULES_MODEL_ID runs every agent on the built-in rules; AI_KEYS_MODEL_ID
 * (or an older "model:..." id) gives each agent the model the AI dashboard assigns it.
 */
async function resolveModel(
  db: DatabaseAdapter,
  tenantId: string,
  modelId: string
): Promise<{ ok: true; agents: Record<PipelineAgentKey, AgentModel>; maxTokens: number; usesModel: boolean } | { ok: false }> {
  if (modelId === RULES_MODEL_ID) {
    const agents = Object.fromEntries(PIPELINE_AGENT_KEYS.map((k) => [k, { target: null, info: rulesInfo(k, null) }])) as Record<PipelineAgentKey, AgentModel>;
    return { ok: true, agents, maxTokens: 0, usesModel: false };
  }
  if (modelId !== AI_KEYS_MODEL_ID && !modelId.startsWith('model:')) return { ok: false };
  const resolved = await resolveAgentModels(db, tenantId);
  if (!PIPELINE_AGENT_KEYS.some((k) => resolved.agents[k].target)) return { ok: false };
  return { ok: true, agents: resolved.agents, maxTokens: resolved.maxTokens, usesModel: true };
}

/** The first activity line of an agent: which model, provider and key it starts with. */
function startLine(agent: PipelineAgentKey, model: AgentModel): ActivityInput {
  const i = model.info;
  if (!model.target || !i.model) return { actor: agent, kind: 'start', key: 'agentStarted', args: ['Built-in rules (no model)'] };
  if (i.keyName) return { actor: agent, kind: 'start', key: 'agentStartedKey', args: [i.model, i.providerLabel ?? '', i.keyName] };
  return { actor: agent, kind: 'start', key: 'agentStartedModel', args: [i.model, i.providerLabel ?? ''] };
}

/** What bid_pipeline_agents keeps about the model an agent used. */
function storedModel(model: AgentModel): [string, string | null, string | null] {
  if (!model.target) return [RULES_MODEL_ID, null, null];
  return [`model:${model.target.model}`, model.info.providerLabel, model.info.keyName];
}

// ---------------------------------------------------------------------------------------------
// Reading helpers
// ---------------------------------------------------------------------------------------------

interface PageWithFile {
  fileId: string;
  fileName: string;
  page: number;
  text: string;
}

async function loadPagesWithFiles(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  unreadable: PageWithFile[] = []
): Promise<PageWithFile[]> {
  const files = await db.query<{ id: string; original_name: string; extracted_pages_json: string | null }>(
    `SELECT id, original_name, extracted_pages_json FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND parse_status != 'failed'
     ORDER BY created_at`,
    [tenantId, bidId]
  );
  const pages: PageWithFile[] = [];
  for (const f of files) {
    if (!f.extracted_pages_json) continue;
    try {
      const parsed = JSON.parse(f.extracted_pages_json) as unknown;
      if (!Array.isArray(parsed)) continue;
      for (const p of parsed as Array<{ page?: unknown; text?: unknown }>) {
        if (typeof p?.text !== 'string') continue;
        const page = { fileId: f.id, fileName: f.original_name, page: Number(p.page) || 1, text: p.text };
        // A scanned page OCR could not read holds only a manual-review marker: reported, never read as tender text.
        if (isManualReviewMarker(p.text)) unreadable.push(page);
        else pages.push(page);
      }
    } catch {
      // A file whose text cannot be read is reported at intake.
    }
  }
  return pages;
}

interface RequirementRow {
  stable_code: string;
  text: string;
  category: string;
  location_section: string | null;
  citation_quote: string | null;
  mandatory: unknown;
  review_status: string;
  response_text: string | null;
  mapped_section_key: string | null;
  mapped_document_type: string | null;
}

async function loadRequirements(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<RequirementRow[]> {
  return db.query<RequirementRow>(
    `SELECT stable_code, text, category, location_section, citation_quote, mandatory, review_status, response_text, mapped_section_key, mapped_document_type
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ? ORDER BY stable_code`,
    [tenantId, bidId]
  );
}

interface SectionRow {
  section_key: string;
  title: string;
  document_type: 'technical' | 'commercial';
  is_optional: unknown;
  content: string | null;
}

async function loadSections(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<SectionRow[]> {
  return db.query<SectionRow>(
    `SELECT s.section_key, s.title, s.document_type, s.is_optional, v.content
     FROM draft_sections s
     LEFT JOIN draft_versions v ON v.id = s.current_version_id AND v.tenant_id = s.tenant_id
     WHERE s.tenant_id = ? AND s.bid_id = ?
     ORDER BY s.document_type, s.sort_order`,
    [tenantId, bidId]
  );
}

const EMPTY_TEXT = /^\s*(?:<p>\s*<\/p>|\[?\s*(?:tbd|to be drafted|placeholder)\s*\]?)?\s*$/i;
function isEmptyContent(content: string | null): boolean {
  return EMPTY_TEXT.test(content ?? '');
}

/** Approved, unexpired company documents this bid may use (same rule as drafting). */
export async function loadCompanyDocuments(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<HybridAssetInput[]> {
  const today = riyadhDate(new Date())!;
  const rows = await db.query<{
    id: string;
    title: string;
    category: string;
    tags_json: string;
    current_version_id: string;
    content: string;
    source_provenance: string;
  }>(
    `SELECT ka.id, ka.title, ka.category, ka.tags_json, ka.current_version_id, av.content, av.source_provenance
     FROM knowledge_assets ka
     JOIN asset_versions av ON av.id = ka.current_version_id AND av.tenant_id = ka.tenant_id
     LEFT JOIN bid_disabled_assets bda ON bda.bid_id = ? AND bda.asset_id = ka.id AND bda.tenant_id = ka.tenant_id
     WHERE ka.tenant_id = ?
       AND ka.lifecycle_status = 'approved'
       AND (ka.expiry_date IS NULL OR ka.expiry_date >= ?)
       AND bda.asset_id IS NULL`,
    [bidId, tenantId, today]
  );
  return rows.map((r) => ({
    id: r.id,
    versionId: r.current_version_id,
    title: r.title,
    category: r.category,
    tags: r.tags_json ?? '[]',
    content: r.content ?? '',
    sourceProvenance: r.source_provenance ?? '',
  }));
}

/** Company documents that share at least two meaningful words with the query, best first. */
export function matchCompanyDocuments(query: string, assets: HybridAssetInput[], limit = 3): KnowledgeMatch[] {
  if (assets.length === 0 || !query.trim()) return [];
  return rankKnowledgeHybrid(query, assets)
    .filter((a) => a.matchedTokens.length >= 2)
    .slice(0, limit)
    .map((a) => ({ assetId: a.id, versionId: a.versionId, title: a.title, category: a.category, matchedTerms: a.matchedTokens.slice(0, 5) }));
}

async function loadLatestEstimate(db: DatabaseAdapter, tenantId: string, bidId: string) {
  return db.queryOne<{
    currency: string;
    line_items_json: string;
    subtotal: string;
    taxable_amount: string;
    tax_amount: string;
    total_price: string;
  }>(
    `SELECT currency, line_items_json, subtotal, taxable_amount, tax_amount, total_price
     FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
    [tenantId, bidId]
  );
}

/** VAT rate of a saved estimate, worked out with decimal.js from the stored server figures. */
export function vatRateOf(taxable: string | null | undefined, tax: string | null | undefined): string | null {
  try {
    if (!taxable || !tax) return null;
    const base = new Decimal(taxable);
    if (base.lte(0)) return null;
    return new Decimal(tax).div(base).mul(100).toDecimalPlaces(2).toString();
  } catch {
    return null;
  }
}

async function upsertKeyDate(
  db: DatabaseAdapter,
  params: { tenantId: string; bidId: string; userId: string; kind: string; date: string; label: string }
): Promise<void> {
  const now = new Date().toISOString();
  await db.execute(`DELETE FROM bid_key_dates WHERE tenant_id = ? AND bid_id = ? AND kind = ?`, [params.tenantId, params.bidId, params.kind]);
  await db.execute(
    `INSERT INTO bid_key_dates (id, tenant_id, bid_id, kind, due_date, label, done, position, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [randomId('kdt'), params.tenantId, params.bidId, params.kind, params.date, params.label, false, params.userId, now, now]
  );
}

async function keyDate(db: DatabaseAdapter, tenantId: string, bidId: string, kind: string): Promise<string | null> {
  const row = await db.queryOne<{ due_date: string }>(
    `SELECT due_date FROM bid_key_dates WHERE tenant_id = ? AND bid_id = ? AND kind = ? ORDER BY position LIMIT 1`,
    [tenantId, bidId, kind]
  );
  return row?.due_date ?? null;
}

// ---------------------------------------------------------------------------------------------
// The three agents
// ---------------------------------------------------------------------------------------------

interface AgentWork {
  output: PipelineAgentOutput;
  messages: Array<{ from: Speaker; to: Speaker; text: string }>;
  /** The tools the agent used, in order, for the activity log. */
  tools: Array<{ key: ActivityTextKey; args: Array<string | number> }>;
  /** Set when the agent asked a model to word part of its answer. */
  modelAsked?: { subject: string; used: boolean };
}

function referencesFromFacts(facts: PipelineFact[]): SourceReference[] {
  return facts.map((f) => ({ fileName: f.evidence.fileName, page: f.evidence.page, field: f.label, confidence: f.confidence }));
}

async function runTenderAnalyst(ctx: AgentContext, bid: PipelineBid, target: ModelTarget | null): Promise<AgentWork> {
  const useModel = target !== null;
  const unreadable: PageWithFile[] = [];
  const pages = await loadPagesWithFiles(ctx.db, ctx.tenantId, bid.id, unreadable);
  if (pages.length === 0) {
    return {
      output: {
        summary: 'No readable tender files yet. Upload the tender pack in Documents, then run the analysis again.',
        findings: [{ severity: 'warning', text: 'No tender text to read.' }],
        facts: [],
        references: [],
        wording: 'deterministic',
      },
      messages: [{ from: 'tender_analyst', to: 'user', text: 'I have no tender documents to read yet. Please upload the tender pack first.' }],
      tools: [{ key: 'noTender', args: [] }],
    };
  }

  const envelopeFacts = await computeTenderFacts(ctx, bid);
  const facts: PipelineFact[] = (envelopeFacts.facts ?? []).map((f: ProposedFact) => ({
    key: f.key,
    label: FACT_LABELS[f.key],
    value: f.value,
    display: f.display,
    evidence: f.evidence,
    confidence: 'high',
    current: f.current,
  }));

  const info = detectKeyTenderInfo(pages);
  const [submissionNow, clarificationNow, openingNow] = await Promise.all([
    keyDate(ctx.db, ctx.tenantId, bid.id, 'submission_deadline'),
    keyDate(ctx.db, ctx.tenantId, bid.id, 'enquiry_deadline'),
    keyDate(ctx.db, ctx.tenantId, bid.id, 'envelope_opening'),
  ]);
  const current: Record<'submissionDeadline' | 'clarificationDeadline' | 'openingDate' | 'tenderFee' | 'contractDuration', string | null> = {
    submissionDeadline: submissionNow ?? riyadhDate(bid.deadline),
    clarificationDeadline: clarificationNow,
    openingDate: openingNow,
    tenderFee: bid.tender_fee ? `${bid.tender_fee} ${bid.currency}` : null,
    contractDuration: bid.contract_duration || null,
  };
  for (const key of ['submissionDeadline', 'clarificationDeadline', 'openingDate', 'tenderFee', 'contractDuration'] as const) {
    const hit = info[key];
    if (!hit) continue;
    facts.push({
      key,
      label: FACT_LABELS[key],
      value: hit.value,
      display: key === 'tenderFee' ? `${hit.display} ${bid.currency}` : hit.display,
      evidence: hit.evidence,
      confidence: hit.confidence,
      current: current[key],
    });
  }

  const requirements = await computeRequirements(ctx, bid);
  const byFile = new Map<string, PageWithFile[]>();
  for (const p of pages) byFile.set(p.fileId, [...(byFile.get(p.fileId) ?? []), p]);
  const risks: RiskItem[] = [];
  for (const [fileId, filePages] of byFile) {
    const name = filePages[0]!.fileName;
    for (const r of analyzeContractRisksFromPages(fileId, filePages)) {
      risks.push({
        level: r.riskLevel,
        category: r.category.replace(/_/g, ' '),
        clauseRef: r.clauseRef,
        mitigation: r.recommendedMitigation,
        evidence: { fileName: name, page: Number(r.sourceLocation.replace(/\D/g, '')) || 1, excerpt: r.evidenceExcerpt.slice(0, 240) },
      });
    }
  }
  risks.sort((a, b) => RISK_ORDER[a.level] - RISK_ORDER[b.level]);
  const topRisks = risks.slice(0, 12);

  const clar = await computeClarifications(ctx, bid, { useModel, target });
  const questions = clar.output.questions ?? [];

  const found = new Set(facts.map((f) => f.key));
  const notFound = (['submissionDeadline', 'clarificationDeadline', 'openingDate', 'tenderFee', 'contractDuration', 'bidBondPct'] as PipelineFactKey[])
    .filter((k) => !found.has(k))
    .map((k) => FACT_LABELS[k].toLowerCase());
  const files = byFile.size;
  const findings: AgentFinding[] = [
    { severity: 'info', text: `Read ${plural(pages.length, 'page', 'pages')} in ${plural(files, 'file', 'files')}.` },
    ...requirements.findings,
  ];
  if (unreadable.length > 0) {
    const where = unreadable
      .slice(0, 8)
      .map((p) => `${p.fileName} page ${p.page}`)
      .join(', ');
    findings.push({
      severity: 'warning',
      text: `${plural(unreadable.length, 'page', 'pages')} could not be read, so I left ${unreadable.length === 1 ? 'it' : 'them'} out: ${where}${unreadable.length > 8 ? ' and more' : ''}. Check ${unreadable.length === 1 ? 'it' : 'them'} against the original.`,
    });
  }
  if (notFound.length > 0) {
    findings.push({ severity: 'warning', text: `Not found in the tender text: ${notFound.join(', ')}. Check the instructions to bidders and fill these in under Tender analysis.` });
  }
  const high = topRisks.filter((r) => r.level === 'high' || r.level === 'critical').length;
  if (topRisks.length > 0) {
    findings.push({ severity: high > 0 ? 'warning' : 'info', text: `${plural(risks.length, 'contract clause', 'contract clauses')} worth a look, ${high} of them high risk. See the risk register.` });
  }

  const reqRows = await loadRequirements(ctx.db, ctx.tenantId, bid.id);
  const total = reqRows.length;
  const openMandatory = reqRows.filter((r) => isTrue(r.mandatory) && !(r.response_text ?? '').trim()).length;
  const dateBits = (['submissionDeadline', 'clarificationDeadline', 'openingDate'] as const)
    .map((k) => facts.find((f) => f.key === k))
    .filter((f): f is PipelineFact => Boolean(f))
    .map((f) => `${f.label.toLowerCase()} ${f.display}`);

  const messages: AgentWork['messages'] = [
    {
      from: 'tender_analyst',
      to: 'proposal_writer',
      text:
        `I read ${plural(pages.length, 'page', 'pages')} in ${plural(files, 'file', 'files')}. ` +
        `There are ${plural(total, 'requirement', 'requirements')}, and ${plural(openMandatory, 'mandatory one has', 'mandatory ones have')} no answer yet. ` +
        (dateBits.length > 0 ? `Key dates: ${dateBits.join('; ')}. ` : 'I could not find the key dates in the text. ') +
        (openMandatory > 0 ? 'Please start with the sections those open requirements map to.' : 'Please check the drafted sections against the requirements.'),
    },
  ];
  if (questions.length > 0 || high > 0) {
    messages.push({
      from: 'tender_analyst',
      to: 'compliance_reviewer',
      text:
        `${questions.length > 0 ? `I drafted ${plural(questions.length, 'clarification question', 'clarification questions')} for the buyer. ` : ''}` +
        `${high > 0 ? `${plural(high, 'contract clause is', 'contract clauses are')} high risk; please check our answers do not accept them silently.` : ''}`.trim(),
    });
  }

  return {
    output: {
      summary:
        facts.length > 0
          ? `I read the tender pack and found ${plural(facts.length, 'fact', 'facts')} with ${facts.length === 1 ? 'its page' : 'their pages'}, ${plural(topRisks.length, 'risk', 'risks')} for the register and ${plural(questions.length, 'clarification question', 'clarification questions')}. Tick the facts to save, then accept.`
          : `I read the tender pack but found none of the key facts. ${plural(topRisks.length, 'risk', 'risks')} and ${plural(questions.length, 'question', 'questions')} are ready for you.`,
      findings,
      facts,
      questions,
      risks: topRisks,
      references: referencesFromFacts(facts),
      wording: clar.output.wording,
    },
    messages,
    tools: [
      { key: 'readTender', args: [pages.length, files] },
      { key: 'foundFacts', args: [facts.length] },
      { key: 'listedRequirements', args: [total, openMandatory] },
      { key: 'checkedClauses', args: [risks.length, high] },
      { key: 'draftedQuestions', args: [questions.length] },
    ],
    ...(useModel ? { modelAsked: { subject: 'clarification questions', used: clar.output.wording === 'model' } } : {}),
  };
}

async function runProposalWriter(ctx: AgentContext, bid: PipelineBid, analyst: PipelineAgentOutput | null): Promise<AgentWork> {
  const [sections, reqs, assets, estimate] = await Promise.all([
    loadSections(ctx.db, ctx.tenantId, bid.id),
    loadRequirements(ctx.db, ctx.tenantId, bid.id),
    loadCompanyDocuments(ctx.db, ctx.tenantId, bid.id),
    loadLatestEstimate(ctx.db, ctx.tenantId, bid.id),
  ]);
  const openBySection = new Map<string, string[]>();
  const textBySection = new Map<string, string[]>();
  // A requirement whose section was replaced still counts for the section that fits it now, read from the
  // tender's own wording. Nothing is saved here: the agents only propose.
  const sectionOf = effectiveSectionKeys(reqs, sections);
  for (const r of reqs) {
    const key = sectionOf.get(r.stable_code);
    if (!key) continue;
    textBySection.set(key, [...(textBySection.get(key) ?? []), r.text]);
    if (isTrue(r.mandatory) && !(r.response_text ?? '').trim()) {
      openBySection.set(key, [...(openBySection.get(key) ?? []), r.stable_code]);
    }
  }

  const plans: SectionPlan[] = sections.map((s) => {
    const query = [s.title, ...(textBySection.get(s.section_key) ?? []).slice(0, 6)].join(' ');
    return {
      sectionKey: s.section_key,
      title: s.title,
      documentType: s.document_type,
      empty: isEmptyContent(s.content),
      openRequirements: (openBySection.get(s.section_key) ?? []).slice(0, 8),
      // Prices come from the estimate, never from documents, so commercial sections get no document matches.
      matches: s.document_type === 'technical' ? matchCompanyDocuments(query, assets) : [],
    };
  });

  let pricing: PricingSummary | null = null;
  if (estimate) {
    let lines: Array<{ unitSellRate?: string; quantity?: string }> = [];
    try {
      const parsed = JSON.parse(estimate.line_items_json) as unknown;
      if (Array.isArray(parsed)) lines = parsed as typeof lines;
    } catch {
      lines = [];
    }
    const unpriced = lines.filter((l) => {
      try {
        return new Decimal(l.unitSellRate ?? '0').lte(0) || new Decimal(l.quantity ?? '0').lte(0);
      } catch {
        return true;
      }
    }).length;
    pricing = {
      hidden: false,
      currency: estimate.currency,
      lineCount: lines.length,
      unpricedLines: unpriced,
      subtotal: estimate.subtotal,
      taxableAmount: estimate.taxable_amount,
      vatAmount: estimate.tax_amount,
      vatRatePct: vatRateOf(estimate.taxable_amount, estimate.tax_amount),
      total: estimate.total_price,
    };
  }

  const language = (['en', 'ar', 'bilingual'].includes(bid.response_language) ? bid.response_language : 'en') as 'en' | 'ar' | 'bilingual';
  const empty = plans.filter((p) => p.empty);
  const withMatches = plans.filter((p) => p.matches.length > 0);
  const findings: AgentFinding[] = [];
  if (sections.length === 0) findings.push({ severity: 'warning', text: 'This bid has no proposal sections yet. Pick the templates in Bid details.' });
  else findings.push({ severity: empty.length > 0 ? 'warning' : 'ok', text: `${plural(empty.length, 'section is', 'sections are')} still empty out of ${sections.length}.` });
  if (assets.length === 0) {
    findings.push({ severity: 'warning', text: 'Your Company Documents library has no approved documents, so I cannot cite any. Add ISO certificates, past projects and CVs under Knowledge.' });
  } else {
    findings.push({ severity: 'info', text: `${plural(withMatches.length, 'technical section has', 'technical sections have')} matching company documents I can cite.` });
  }
  if (!pricing) findings.push({ severity: 'warning', text: 'There is no saved estimate yet, so the financial proposal has no BOQ prices. Build it under BOQ and pricing.' });
  else {
    if (pricing.unpricedLines > 0) findings.push({ severity: 'warning', text: `${plural(pricing.unpricedLines, 'BOQ line has', 'BOQ lines have')} no price or quantity.` });
    if (pricing.vatRatePct && bid.currency === 'SAR' && !new Decimal(pricing.vatRatePct).eq(15)) {
      findings.push({ severity: 'warning', text: `The saved estimate applies VAT at ${pricing.vatRatePct}%, not the Saudi standard 15%. Check the tax profile.` });
    }
  }
  if (language !== 'en') findings.push({ severity: 'info', text: 'Arabic text needs a check by a native speaker before submission.' });
  if (!analyst) findings.push({ severity: 'info', text: 'The Tender Analyst has not run in this pipeline, so I worked from the saved requirements.' });

  const cited = new Set(withMatches.flatMap((p) => p.matches.map((m) => m.assetId)));
  const messages: AgentWork['messages'] = [];
  if (!analyst) {
    messages.push({ from: 'proposal_writer', to: 'tender_analyst', text: 'I have no analysis from you in this run, so I am planning from the saved requirements.' });
  }
  messages.push({
    from: 'proposal_writer',
    to: 'compliance_reviewer',
    text:
      `I planned ${plural(sections.length, 'section', 'sections')}: ${plural(empty.length, 'is', 'are')} still empty. ` +
      `${plural(cited.size, 'company document matches', 'company documents match')} the technical sections. ` +
      (pricing ? `The BOQ has ${plural(pricing.lineCount, 'priced line', 'lines')} with VAT from the saved estimate.` : 'There is no saved estimate yet.') +
      ' Please check what I cover against every requirement.',
  });

  return {
    output: {
      summary:
        empty.length > 0
          ? `I planned the proposal. ${plural(empty.length, 'section needs', 'sections need')} drafting; tick the ones to draft and accept. Drafts stay drafts until you approve them.`
          : 'Every section has content. I matched company documents you can cite; accept to keep this plan.',
      findings,
      sections: plans,
      pricing,
      language,
      references: [],
      wording: 'deterministic',
    },
    messages,
    tools: [
      { key: 'readSections', args: [sections.length, empty.length] },
      { key: 'searchedDocuments', args: [assets.length, withMatches.length] },
      pricing ? { key: 'readEstimate', args: [pricing.lineCount, pricing.unpricedLines] } : { key: 'noEstimate', args: [] },
    ],
  };
}

async function runComplianceReviewer(
  ctx: AgentContext,
  bid: PipelineBid,
  target: ModelTarget | null,
  maxTokens: number
): Promise<AgentWork> {
  const [sections, reqs, envelopes] = await Promise.all([
    loadSections(ctx.db, ctx.tenantId, bid.id),
    loadRequirements(ctx.db, ctx.tenantId, bid.id),
    buildEnvelopes(ctx.db, ctx.tenantId, bid, { canSeePrices: ctx.canSeePrices }, ctx.now),
  ]);
  const drafted = new Set(sections.filter((s) => !isEmptyContent(s.content)).map((s) => s.section_key));
  const matrix = buildComplianceMatrix(
    reqs.map((r) => ({
      code: r.stable_code,
      mandatory: isTrue(r.mandatory),
      reviewStatus: r.review_status,
      responseText: r.response_text ?? '',
      mappedDocumentType: r.mapped_document_type,
      sectionDrafted: r.mapped_section_key ? drafted.has(r.mapped_section_key) : false,
    }))
  );

  const [tech, comm, buyer] = await Promise.all([
    computeEnvelope(ctx, bid, 'technical', { includeBuyerChecks: false }),
    computeEnvelope(ctx, bid, 'commercial'),
    loadBuyerRequirements(ctx.db, ctx.tenantId, bid.id),
  ]);
  const r = envelopes.result;
  const missing: MissingItem[] = [];
  for (const env of ['technical', 'commercial'] as const) {
    for (const issue of r[env].issues) {
      if (issue.severity === 'blocker' || issue.severity === 'warning') missing.push({ envelope: env, severity: issue.severity, text: issue.message });
    }
  }
  for (const issue of r.issues) {
    if (issue.severity === 'blocker' || issue.severity === 'warning') missing.push({ envelope: 'both', severity: issue.severity, text: issue.message });
  }
  missing.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));

  const opening = envelopes.saudiProfile?.openingDate ?? envelopes.settings.openingDate;
  const fixes: PlanAction[] = [];
  for (const m of missing.filter((x) => x.severity === 'blocker').slice(0, 10)) fixes.push({ envelope: m.envelope, text: m.text, due: opening });
  const mandatoryGaps = matrix.gaps.filter((g) => g.mandatory);
  if (mandatoryGaps.length > 0) {
    fixes.push({
      envelope: 'both',
      text: `Answer and mark the status of mandatory requirements ${mandatoryGaps.slice(0, 8).map((g) => g.code).join(', ')}${mandatoryGaps.length > 8 ? '…' : ''}.`,
      due: opening,
    });
  }
  if (r.separateEnvelopes) {
    fixes.push({ envelope: 'both', text: 'Upload the technical and financial offers as separate files, with no prices in the technical one.', due: opening });
  }

  const blockers = missing.filter((m) => m.severity === 'blocker').length;
  const warnings = missing.length - blockers;
  const findings: AgentFinding[] = [
    {
      severity: matrix.missing > 0 ? 'warning' : matrix.total === 0 ? 'warning' : 'ok',
      text:
        matrix.total === 0
          ? 'There are no requirements to check yet.'
          : `${matrix.addressed} of ${matrix.total} requirements are addressed, ${matrix.partial} partly and ${matrix.missing} not yet.`,
    },
    ...tech.findings.slice(0, 6),
    ...comm.findings.slice(0, 6),
    // Private and oil and gas buyers: what that type of buyer asks for, the tender's mentions first.
    ...buyerFindings(buyer).sort((a, b) => Number(b.severity === 'warning') - Number(a.severity === 'warning')).slice(0, 4),
  ];
  let summary =
    blockers > 0
      ? `${plural(blockers, 'thing blocks', 'things block')} the submission and ${plural(warnings, 'needs', 'need')} a check. ${matrix.missing} of ${matrix.total} requirements ${matrix.missing === 1 ? 'has' : 'have'} no answer yet.`
      : `Nothing blocks the submission in the checks I can run. ${matrix.missing} of ${matrix.total} requirements still ${matrix.missing === 1 ? 'has' : 'have'} no answer; a person must still approve the bid.`;
  let wording: PipelineAgentOutput['wording'] = 'deterministic';
  if (target) {
    // The model sees only the counts and check sentences the server wrote, never tender text or prices.
    const res = await callChatCompletion({
      target,
      maxTokens: Math.min(400, maxTokens),
      system:
        'You summarise a bid compliance review for the bid manager in two or three plain sentences. You have no tools. Use only the facts given. Do not add amounts, links or new claims, and never say the bid is compliant or approved.',
      user: [
        `Requirements: ${matrix.total}; addressed ${matrix.addressed}; partly ${matrix.partial}; not yet ${matrix.missing}.`,
        `Blocking problems: ${blockers}; warnings: ${warnings}.`,
        'Blocking problems:',
        ...missing.filter((m) => m.severity === 'blocker').slice(0, 8).map((m) => `- ${redactAmounts(m.text)}`),
      ].join('\n'),
    });
    if (res.ok) {
      const accepted = acceptModelSummary(res.text);
      if (accepted) {
        summary = accepted;
        wording = 'model';
      }
    }
  }

  const messages: AgentWork['messages'] = [];
  if (mandatoryGaps.length > 0) {
    messages.push({
      from: 'compliance_reviewer',
      to: 'proposal_writer',
      text: `${plural(mandatoryGaps.length, 'mandatory requirement is', 'mandatory requirements are')} not covered yet: ${mandatoryGaps.slice(0, 6).map((g) => g.code).join(', ')}${mandatoryGaps.length > 6 ? '…' : ''}. Please draft answers for them.`,
    });
  }
  const docGaps = missing.filter((m) => m.severity === 'blocker' && m.envelope !== 'both').length;
  if (docGaps > 0) {
    messages.push({
      from: 'compliance_reviewer',
      to: 'tender_analyst',
      text: `${plural(docGaps, 'envelope item blocks', 'envelope items block')} submission. Can you confirm from the tender which documents the buyer requires?`,
    });
  }
  messages.push({
    from: 'compliance_reviewer',
    to: 'user',
    text: `Review done: ${plural(blockers, 'blocking problem', 'blocking problems')}, ${plural(warnings, 'warning', 'warnings')}, ${matrix.missing} unanswered requirements. The fixes are listed in order.`,
  });

  return {
    output: {
      summary,
      findings,
      matrix,
      missing: missing.slice(0, 20),
      fixes: fixes.slice(0, 15),
      references: [],
      wording,
    },
    messages,
    tools: [
      { key: 'builtMatrix', args: [matrix.addressed, matrix.total, matrix.partial, matrix.missing] },
      { key: 'checkedEnvelopes', args: [blockers, warnings] },
    ],
    ...(target ? { modelAsked: { subject: 'review summary', used: wording === 'model' } } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------------------------

function parseOutput(json: string | null): PipelineAgentOutput | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as PipelineAgentOutput;
    if (v && typeof v.summary === 'string' && Array.isArray(v.findings)) return { ...v, references: v.references ?? [] };
  } catch {
    // fall through
  }
  return null;
}

/** Hides prices from roles that may not see them. Outputs are stored once and read by every role. */
function redactForRole(output: PipelineAgentOutput, canSeePrices: boolean): PipelineAgentOutput {
  if (canSeePrices) return output;
  return {
    ...output,
    findings: output.findings.map((f) => ({ ...f, text: redactAmounts(f.text) })),
    missing: output.missing?.map((m) => ({ ...m, text: redactAmounts(m.text) })),
    fixes: output.fixes?.map((f) => ({ ...f, text: redactAmounts(f.text) })),
    pricing: output.pricing
      ? { ...output.pricing, hidden: true, subtotal: null, taxableAmount: null, vatAmount: null, total: null }
      : output.pricing,
  };
}

type RunRow = { id: string; status: string; created_at: string };

async function loadRunView(db: DatabaseAdapter, tenantId: string, run: RunRow, canSeePrices: boolean): Promise<PipelineRunView> {
  const [agentRows, messageRows, activityRows] = await Promise.all([
    db.query<{
      agent_key: string;
      status: string;
      model: string;
      model_provider: string | null;
      model_key_name: string | null;
      output_json: string | null;
      note: string;
      ran_at: string | null;
      decided_at: string | null;
    }>(
      `SELECT agent_key, status, model, model_provider, model_key_name, output_json, note, ran_at, decided_at FROM bid_pipeline_agents
       WHERE tenant_id = ? AND run_id = ? ORDER BY position`,
      [tenantId, run.id]
    ),
    db.query<{ seq: number; from_speaker: string; to_speaker: string; body: string; created_at: string }>(
      `SELECT seq, from_speaker, to_speaker, body, created_at FROM bid_pipeline_messages
       WHERE tenant_id = ? AND run_id = ? ORDER BY seq`,
      [tenantId, run.id]
    ),
    db.query<{
      seq: number;
      actor: string;
      actor_name: string | null;
      target: string | null;
      kind: string;
      text_key: string;
      args_json: string;
      created_at: string;
    }>(
      `SELECT a.seq, a.actor, u.name AS actor_name, a.target, a.kind, a.text_key, a.args_json, a.created_at
       FROM bid_pipeline_activity a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.tenant_id = ? AND a.run_id = ? ORDER BY a.seq`,
      [tenantId, run.id]
    ),
  ]);
  const agents: PipelineAgentView[] = agentRows
    .filter((a) => (PIPELINE_AGENT_KEYS as readonly string[]).includes(a.agent_key))
    .map((a) => {
      const key = a.agent_key as PipelineAgentKey;
      const output = parseOutput(a.output_json);
      return {
        key,
        titleEn: PIPELINE_AGENTS[key].titleEn,
        titleAr: PIPELINE_AGENTS[key].titleAr,
        status: a.status as PipelineAgentStatus,
        model: a.model,
        modelLabel: a.model === RULES_MODEL_ID ? 'Built-in rules' : a.model.replace(/^model:/, ''),
        providerLabel: a.model === RULES_MODEL_ID ? null : (a.model_provider ?? null),
        keyName: a.model === RULES_MODEL_ID ? null : (a.model_key_name ?? null),
        output: output ? redactForRole(output, canSeePrices) : null,
        note: a.note ?? '',
        ranAt: a.ran_at ? String(a.ran_at) : null,
        decidedAt: a.decided_at ? String(a.decided_at) : null,
      };
    });
  const messages: DiscussionMessage[] = messageRows.map((m) => ({
    seq: Number(m.seq),
    from: m.from_speaker as Speaker,
    to: m.to_speaker as Speaker,
    text: canSeePrices ? m.body : redactAmounts(m.body),
    createdAt: String(m.created_at),
  }));
  const activity: ActivityEvent[] = [];
  for (const a of activityRows) {
    if (!(a.text_key in ACTIVITY_TEXT) || !(ACTIVITY_KINDS as readonly string[]).includes(a.kind)) continue;
    let args: Array<string | number> = [];
    try {
      const parsed = JSON.parse(a.args_json) as unknown;
      if (Array.isArray(parsed)) args = parsed.filter((x): x is string | number => typeof x === 'string' || typeof x === 'number');
    } catch {
      args = [];
    }
    activity.push({
      seq: Number(a.seq),
      actor: a.actor as Speaker,
      actorName: a.actor === 'user' ? a.actor_name : null,
      target: (a.target as Speaker | null) ?? null,
      kind: a.kind as ActivityKind,
      text: ACTIVITY_TEXT[a.text_key as ActivityTextKey],
      args: canSeePrices ? args : args.map((x) => (typeof x === 'string' ? redactAmounts(x) : x)),
      createdAt: String(a.created_at),
    });
  }
  return { id: run.id, status: run.status as PipelineRunView['status'], createdAt: String(run.created_at), agents, messages, activity };
}

export interface ActivityInput {
  actor: Speaker;
  target?: Speaker | null;
  kind: ActivityKind;
  key: ActivityTextKey;
  args?: Array<string | number>;
}

/** Adds lines to a run's activity log. Text values are cut to a safe length; nothing else is stored. */
export async function appendActivity(
  db: DatabaseAdapter,
  ids: { tenantId: string; bidId: string; runId: string; userId: string | null },
  events: ActivityInput[]
): Promise<void> {
  if (events.length === 0) return;
  const last = await db.queryOne<{ seq: number | null }>(
    `SELECT MAX(seq) AS seq FROM bid_pipeline_activity WHERE tenant_id = ? AND run_id = ?`,
    [ids.tenantId, ids.runId]
  );
  let seq = Number(last?.seq ?? 0);
  const now = new Date().toISOString();
  for (const e of events) {
    seq += 1;
    const args = (e.args ?? []).map((x) => (typeof x === 'string' ? x.slice(0, 1200) : x));
    await db.execute(
      `INSERT INTO bid_pipeline_activity (id, tenant_id, bid_id, run_id, seq, actor, user_id, target, kind, text_key, args_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        randomId('bpx'),
        ids.tenantId,
        ids.bidId,
        ids.runId,
        seq,
        e.actor,
        e.actor === 'user' ? ids.userId : null,
        e.target ?? null,
        e.kind,
        e.key,
        JSON.stringify(args),
        now,
      ]
    );
  }
}

export async function loadLatestPipeline(db: DatabaseAdapter, tenantId: string, bidId: string, options: { canSeePrices: boolean }): Promise<PipelineRunView | null> {
  const run = await db.queryOne<RunRow>(
    `SELECT id, status, created_at FROM bid_pipeline_runs WHERE tenant_id = ? AND bid_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [tenantId, bidId]
  );
  if (!run) return null;
  return loadRunView(db, tenantId, run, options.canSeePrices);
}

async function appendMessages(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  runId: string,
  messages: Array<{ from: Speaker; to: Speaker; text: string }>
): Promise<void> {
  if (messages.length === 0) return;
  const last = await db.queryOne<{ seq: number | null }>(
    `SELECT MAX(seq) AS seq FROM bid_pipeline_messages WHERE tenant_id = ? AND run_id = ?`,
    [tenantId, runId]
  );
  let seq = Number(last?.seq ?? 0);
  const now = new Date().toISOString();
  for (const m of messages) {
    seq += 1;
    await db.execute(
      `INSERT INTO bid_pipeline_messages (id, tenant_id, bid_id, run_id, seq, from_speaker, to_speaker, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [randomId('bpm'), tenantId, bidId, runId, seq, m.from, m.to, m.text.slice(0, 2000), now]
    );
  }
}

/** Starts a new pipeline run with the three agents waiting. A run still in progress is cancelled. */
export async function startPipeline(ctx: AgentContext, bid: PipelineBid): Promise<PipelineRunView> {
  const now = new Date().toISOString();
  await ctx.db.execute(
    `UPDATE bid_pipeline_runs SET status = 'cancelled', updated_at = ? WHERE tenant_id = ? AND bid_id = ? AND status = 'in_progress'`,
    [now, ctx.tenantId, bid.id]
  );
  const runId = randomId('bpr');
  await ctx.db.execute(
    `INSERT INTO bid_pipeline_runs (id, tenant_id, bid_id, status, started_by, created_at, updated_at)
     VALUES (?, ?, ?, 'in_progress', ?, ?, ?)`,
    [runId, ctx.tenantId, bid.id, ctx.userId, now, now]
  );
  let position = 0;
  for (const key of PIPELINE_AGENT_KEYS) {
    await ctx.db.execute(
      `INSERT INTO bid_pipeline_agents (id, tenant_id, bid_id, run_id, agent_key, position, status, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'idle', ?, ?)`,
      [randomId('bpa'), ctx.tenantId, bid.id, runId, key, position, RULES_MODEL_ID, now]
    );
    position += 1;
  }
  await recordAuditEvent(ctx.db, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    eventType: 'ai.pipeline_started',
    resourceType: 'bid',
    resourceId: bid.id,
    metadata: { runId },
  });
  await appendActivity(ctx.db, { tenantId: ctx.tenantId, bidId: bid.id, runId, userId: ctx.userId }, [{ actor: 'user', kind: 'run', key: 'runStarted' }]);
  return loadRunView(ctx.db, ctx.tenantId, { id: runId, status: 'in_progress', created_at: now }, ctx.canSeePrices);
}

async function findRun(ctx: AgentContext, bidId: string, runId: string) {
  return ctx.db.queryOne<RunRow>(`SELECT id, status, created_at FROM bid_pipeline_runs WHERE id = ? AND tenant_id = ? AND bid_id = ?`, [
    runId,
    ctx.tenantId,
    bidId,
  ]);
}

async function agentRow(ctx: AgentContext, runId: string, key: PipelineAgentKey) {
  return ctx.db.queryOne<{ id: string; status: string; output_json: string | null }>(
    `SELECT id, status, output_json FROM bid_pipeline_agents WHERE tenant_id = ? AND run_id = ? AND agent_key = ?`,
    [ctx.tenantId, runId, key]
  );
}

/**
 * Runs one agent. It reads what the agents before it proposed in the same run, stores its own
 * proposal and its notes to the other agents, and changes nothing else.
 */
export async function runPipelineAgent(
  ctx: AgentContext,
  bid: PipelineBid,
  runId: string,
  agent: PipelineAgentKey,
  modelId: string
): Promise<PipelineResult> {
  const run = await findRun(ctx, bid.id, runId);
  if (!run) return { ok: false, status: 404, error: 'Pipeline run not found' };
  if (run.status !== 'in_progress') return { ok: false, status: 409, error: 'This pipeline run has ended. Start a new one.' };
  const row = await agentRow(ctx, runId, agent);
  if (!row) return { ok: false, status: 404, error: 'Agent not found in this run' };
  if (row.status === 'accepted' || row.status === 'skipped') {
    return { ok: false, status: 409, error: 'You already decided on this agent’s work. Start a new pipeline run to run it again.' };
  }
  const models = await resolveModel(ctx.db, ctx.tenantId, modelId);
  if (!models.ok) return { ok: false, status: 400, error: 'That model is not available for this workspace.' };
  const model = models.agents[agent];
  const [storedId, storedProvider, storedKeyName] = storedModel(model);

  const ids = { tenantId: ctx.tenantId, bidId: bid.id, runId, userId: ctx.userId };
  await appendActivity(ctx.db, ids, [startLine(agent, model)]);
  let work: AgentWork;
  try {
    if (agent === 'tender_analyst') {
      work = await runTenderAnalyst(ctx, bid, model.target);
    } else if (agent === 'proposal_writer') {
      const analystRow = await agentRow(ctx, runId, 'tender_analyst');
      const analyst = analystRow && analystRow.status !== 'idle' && analystRow.status !== 'skipped' ? parseOutput(analystRow.output_json) : null;
      work = await runProposalWriter(ctx, bid, analyst);
    } else {
      work = await runComplianceReviewer(ctx, bid, model.target, models.maxTokens);
    }
  } catch {
    await ctx.db.execute(
      `UPDATE bid_pipeline_agents SET status = 'failed', model = ?, model_provider = ?, model_key_name = ?, ran_by = ?, ran_at = ? WHERE id = ? AND tenant_id = ?`,
      [storedId, storedProvider, storedKeyName, ctx.userId, new Date().toISOString(), row.id, ctx.tenantId]
    );
    await appendMessages(ctx.db, ctx.tenantId, bid.id, runId, [
      { from: 'system', to: 'user', text: `${PIPELINE_AGENTS[agent].titleEn} could not finish. Nothing was changed. Try again.` },
    ]);
    await appendActivity(ctx.db, ids, [{ actor: agent, target: 'user', kind: 'error', key: 'failed' }]);
    return { ok: true, run: await loadRunView(ctx.db, ctx.tenantId, run, ctx.canSeePrices) };
  }

  const now = new Date().toISOString();
  await ctx.db.execute(
    `UPDATE bid_pipeline_agents SET status = 'proposed', model = ?, model_provider = ?, model_key_name = ?, output_json = ?, ran_by = ?, ran_at = ?, decided_by = NULL, decided_at = NULL
     WHERE id = ? AND tenant_id = ?`,
    [storedId, storedProvider, storedKeyName, JSON.stringify(work.output), ctx.userId, now, row.id, ctx.tenantId]
  );
  await appendMessages(ctx.db, ctx.tenantId, bid.id, runId, work.messages);
  await appendActivity(ctx.db, ids, [
    ...work.tools.map((t): ActivityInput => ({ actor: agent, kind: 'tool', key: t.key, args: t.args })),
    ...(work.modelAsked && model.target
      ? [{ actor: agent, kind: 'model', key: work.modelAsked.used ? 'modelUsed' : 'modelNotUsed', args: [model.target.model, work.modelAsked.subject] } satisfies ActivityInput]
      : []),
    ...work.messages.map((m): ActivityInput => ({ actor: m.from, target: m.to, kind: 'handoff', key: 'handoff', args: [m.text] })),
    { actor: agent, target: 'user', kind: 'decision', key: 'proposed', args: [work.output.summary] },
  ]);
  await recordAuditEvent(ctx.db, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    eventType: 'ai.pipeline_agent_ran',
    resourceType: 'bid',
    resourceId: bid.id,
    metadata: { runId, agent, model: model.target ? 'model' : 'rules', provider: storedProvider, wording: work.output.wording },
  });
  return { ok: true, run: await loadRunView(ctx.db, ctx.tenantId, run, ctx.canSeePrices) };
}

// ---------------------------------------------------------------------------------------------
// Working together: all three agents at once, then a discussion
// ---------------------------------------------------------------------------------------------

interface Reply {
  from: PipelineAgentKey;
  to: Speaker;
  key: ActivityTextKey;
  args: Array<string | number>;
}

const REQ_CODE = /\b[A-Z]{2,6}-\d{1,5}\b/g;

/**
 * Lets a model word one discussion reply. The model sees only the reply the server wrote and the
 * message it answers, never prices. Its wording is kept only if it passes the same checks as other
 * model text and names no requirement the server's reply did not name.
 */
async function wordReply(target: ModelTarget, maxTokens: number, reply: Reply, inbound: string | null, draft: string): Promise<string | null> {
  const res = await callChatCompletion({
    target,
    maxTokens: Math.min(300, maxTokens),
    system:
      `You are the ${PIPELINE_AGENTS[reply.from].titleEn} in a team of three bid agents talking to each other. ` +
      'Reword the reply you are given in one to three plain sentences, as a colleague answering a colleague. You have no tools. ' +
      'Keep every requirement code and number it contains, add no new facts, amounts, links or promises, and never say the bid is compliant or approved.',
    user: [inbound ? `Message you are answering: ${redactAmounts(inbound)}` : '', `Reply to reword: ${draft}`].filter(Boolean).join('\n'),
  });
  if (!res.ok) return null;
  const text = acceptModelSummary(res.text);
  if (!text) return null;
  const allowed = new Set(draft.match(REQ_CODE) ?? []);
  for (const code of text.match(REQ_CODE) ?? []) if (!allowed.has(code)) return null;
  return text;
}

/**
 * Runs the three agents at the same time on one run and lets them discuss: each first posts what
 * it found and what it needs from the others, then answers the points addressed to it, and they
 * end with the next steps they agree on. Each agent then proposes its part for a person to accept
 * or skip, exactly as when it runs alone. Nothing is saved to the bid.
 */
export async function discussPipeline(ctx: AgentContext, bid: PipelineBid, runId: string, modelId: string): Promise<PipelineResult> {
  const run = await findRun(ctx, bid.id, runId);
  if (!run) return { ok: false, status: 404, error: 'Pipeline run not found' };
  if (run.status !== 'in_progress') return { ok: false, status: 409, error: 'This pipeline run has ended. Start a new one.' };
  const rows = await Promise.all(PIPELINE_AGENT_KEYS.map((k) => agentRow(ctx, runId, k)));
  if (rows.some((r) => !r)) return { ok: false, status: 404, error: 'Agent not found in this run' };
  if (rows.some((r) => r!.status === 'proposed' || r!.status === 'accepted' || r!.status === 'skipped')) {
    return { ok: false, status: 409, error: 'The agents already worked in this run. Start a new run for a new discussion.' };
  }
  const models = await resolveModel(ctx.db, ctx.tenantId, modelId);
  if (!models.ok) return { ok: false, status: 400, error: 'That model is not available for this workspace.' };
  const targetOf = (k: PipelineAgentKey) => models.agents[k].target;

  const ids = { tenantId: ctx.tenantId, bidId: bid.id, runId, userId: ctx.userId };
  // Lines are written one at a time, in order, even though the agents work at the same time.
  let queue: Promise<void> = Promise.resolve();
  const log = (events: ActivityInput[]) => {
    queue = queue.then(() => appendActivity(ctx.db, ids, events));
    return queue;
  };
  const say = (messages: Array<{ from: Speaker; to: Speaker; text: string }>) => {
    queue = queue.then(() => appendMessages(ctx.db, ctx.tenantId, bid.id, runId, messages));
    return queue;
  };

  await log([
    { actor: 'system', kind: 'run', key: 'discussionStarted' },
    ...PIPELINE_AGENT_KEYS.map((k): ActivityInput => startLine(k, models.agents[k])),
  ]);

  const toolLines = (agent: PipelineAgentKey, work: AgentWork): ActivityInput[] => [
    ...work.tools.map((t): ActivityInput => ({ actor: agent, kind: 'tool', key: t.key, args: t.args })),
    ...(work.modelAsked && targetOf(agent)
      ? [{ actor: agent, kind: 'model', key: work.modelAsked.used ? 'modelUsed' : 'modelNotUsed', args: [targetOf(agent)!.model, work.modelAsked.subject] } satisfies ActivityInput]
      : []),
  ];
  const settle = async (agent: PipelineAgentKey, job: Promise<AgentWork>): Promise<AgentWork | null> => {
    try {
      const work = await job;
      await log(toolLines(agent, work));
      return work;
    } catch {
      await log([{ actor: agent, target: 'user', kind: 'error', key: 'failed' }]);
      return null;
    }
  };

  // All three start at once. The writer also gets the analyst's findings as soon as they exist.
  const analystJob = runTenderAnalyst(ctx, bid, targetOf('tender_analyst'));
  const [analyst, writer, reviewer] = await Promise.all([
    settle('tender_analyst', analystJob),
    settle(
      'proposal_writer',
      analystJob.then(
        (a) => runProposalWriter(ctx, bid, a.output),
        () => runProposalWriter(ctx, bid, null)
      )
    ),
    settle('compliance_reviewer', runComplianceReviewer(ctx, bid, targetOf('compliance_reviewer'), models.maxTokens)),
  ]);
  const work: Record<PipelineAgentKey, AgentWork | null> = { tender_analyst: analyst, proposal_writer: writer, compliance_reviewer: reviewer };

  // Round 1: what each found and what it needs from the others.
  const openings = PIPELINE_AGENT_KEYS.flatMap((k) => work[k]?.messages ?? []);
  await say(openings);
  await log(openings.map((m): ActivityInput => ({ actor: m.from, target: m.to, kind: 'handoff', key: 'handoff', args: [m.text] })));

  // Round 2: each agent answers the points addressed to it.
  const replies: Array<Reply & { inbound: string | null }> = [];
  const inboundFrom = (from: Speaker, to: Speaker) => openings.find((m) => m.from === from && m.to === to)?.text ?? null;
  const reqs = await loadRequirements(ctx.db, ctx.tenantId, bid.id);
  const openMandatory = reqs.filter((r) => isTrue(r.mandatory) && !(r.response_text ?? '').trim()).map((r) => r.stable_code);
  const plans = writer?.output.sections ?? [];
  const titlesFor = (codes: string[]) => [...new Set(plans.filter((p) => p.openRequirements.some((c) => codes.includes(c))).map((p) => p.title))];

  if (analyst && writer && inboundFrom('tender_analyst', 'proposal_writer') && openMandatory.length > 0) {
    const titles = titlesFor(openMandatory);
    replies.push(
      plans.length === 0
        ? { from: 'proposal_writer', to: 'tender_analyst', key: 'writerNoSections', args: [], inbound: inboundFrom('tender_analyst', 'proposal_writer') }
        : titles.length > 0
          ? { from: 'proposal_writer', to: 'tender_analyst', key: 'writerTakesOrder', args: [titles.slice(0, 4).join(', ')], inbound: inboundFrom('tender_analyst', 'proposal_writer') }
          : { from: 'proposal_writer', to: 'tender_analyst', key: 'writerGapsUnmapped', args: [openMandatory.slice(0, 6).join(', ')], inbound: inboundFrom('tender_analyst', 'proposal_writer') }
    );
  }
  const highRisks = (analyst?.output.risks ?? []).filter((r) => r.level === 'high' || r.level === 'critical');
  if (reviewer && highRisks.length > 0) {
    const kinds = [...new Set(highRisks.map((r) => r.category))].slice(0, 4).join(', ');
    replies.push({ from: 'compliance_reviewer', to: 'tender_analyst', key: 'reviewerRisks', args: [kinds], inbound: inboundFrom('tender_analyst', 'compliance_reviewer') });
  }
  const gaps = (reviewer?.output.matrix?.gaps ?? []).filter((g) => g.mandatory).map((g) => g.code);
  if (writer && gaps.length > 0) {
    const titles = titlesFor(gaps);
    replies.push(
      titles.length > 0
        ? { from: 'proposal_writer', to: 'compliance_reviewer', key: 'writerTakesGaps', args: [gaps.slice(0, 6).join(', '), titles.slice(0, 3).join(', ')], inbound: inboundFrom('compliance_reviewer', 'proposal_writer') }
        : { from: 'proposal_writer', to: 'compliance_reviewer', key: 'writerGapsUnmapped', args: [gaps.slice(0, 6).join(', ')], inbound: inboundFrom('compliance_reviewer', 'proposal_writer') }
    );
  }
  if (analyst && inboundFrom('compliance_reviewer', 'tender_analyst')) {
    const envelopeFacts = (analyst.output.facts ?? []).filter((f) => (ENVELOPE_FACT_KEYS as readonly string[]).includes(f.key));
    replies.push(
      envelopeFacts.length > 0
        ? {
            from: 'tender_analyst',
            to: 'compliance_reviewer',
            key: 'analystEnvelope',
            args: [envelopeFacts.map((f) => `${f.label.toLowerCase()}: ${f.display}`).join('; ')],
            inbound: inboundFrom('compliance_reviewer', 'tender_analyst'),
          }
        : { from: 'tender_analyst', to: 'compliance_reviewer', key: 'analystEnvelopeNone', args: [], inbound: inboundFrom('compliance_reviewer', 'tender_analyst') }
    );
  }

  for (const reply of replies) {
    const draft = fillActivityText(ACTIVITY_TEXT[reply.key], reply.args);
    // Each agent words its own replies with its own model.
    const replyTarget = targetOf(reply.from);
    const worded = replyTarget ? await wordReply(replyTarget, models.maxTokens, reply, reply.inbound, draft) : null;
    await say([{ from: reply.from, to: reply.to, text: worded ?? draft }]);
    await log([
      ...(replyTarget
        ? [{ actor: reply.from, kind: 'model', key: worded ? 'modelUsed' : 'modelNotUsed', args: [replyTarget.model, 'discussion reply'] } satisfies ActivityInput]
        : []),
      worded
        ? { actor: reply.from, target: reply.to, kind: 'handoff', key: 'handoff', args: [worded] }
        : { actor: reply.from, target: reply.to, kind: 'handoff', key: reply.key, args: reply.args },
    ]);
  }

  // Round 3: the next steps they agree on, then each proposes its part.
  const blockers = (reviewer?.output.missing ?? []).filter((m) => m.severity === 'blocker').length;
  const emptySections = plans.filter((p) => p.empty).length;
  const agreed: Reply = {
    from: 'compliance_reviewer',
    to: 'user',
    key: 'agreed',
    args: [analyst?.output.facts?.length ?? 0, emptySections, blockers, openMandatory.length],
  };
  await say([{ from: agreed.from, to: agreed.to, text: fillActivityText(ACTIVITY_TEXT.agreed, agreed.args) }]);
  await log([{ actor: agreed.from, target: 'user', kind: 'decision', key: 'agreed', args: agreed.args }]);

  const now = new Date().toISOString();
  for (const [idx, key] of PIPELINE_AGENT_KEYS.entries()) {
    const w = work[key];
    const row = rows[idx]!;
    const [storedId, storedProvider, storedKeyName] = storedModel(models.agents[key]);
    if (!w) {
      await ctx.db.execute(
        `UPDATE bid_pipeline_agents SET status = 'failed', model = ?, model_provider = ?, model_key_name = ?, ran_by = ?, ran_at = ? WHERE id = ? AND tenant_id = ?`,
        [storedId, storedProvider, storedKeyName, ctx.userId, now, row.id, ctx.tenantId]
      );
      continue;
    }
    await ctx.db.execute(
      `UPDATE bid_pipeline_agents SET status = 'proposed', model = ?, model_provider = ?, model_key_name = ?, output_json = ?, ran_by = ?, ran_at = ?, decided_by = NULL, decided_at = NULL
       WHERE id = ? AND tenant_id = ?`,
      [storedId, storedProvider, storedKeyName, JSON.stringify(w.output), ctx.userId, now, row.id, ctx.tenantId]
    );
    await log([{ actor: key, target: 'user', kind: 'decision', key: 'proposed', args: [w.output.summary] }]);
  }
  await queue;
  await recordAuditEvent(ctx.db, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    eventType: 'ai.pipeline_discussed',
    resourceType: 'bid',
    resourceId: bid.id,
    metadata: { runId, model: models.usesModel ? 'model' : 'rules', replies: replies.length },
  });
  return { ok: true, run: await loadRunView(ctx.db, ctx.tenantId, run, ctx.canSeePrices) };
}

export interface AgentDecision {
  action: 'accept' | 'skip';
  note: string;
  applyFacts: PipelineFactKey[];
  draftSections: string[];
}

/**
 * Records the person's decision on one agent's proposal. Only the Tender Analyst's ticked facts are
 * saved here. The Proposal Writer's ticked sections are drafted by the normal drafting step, which
 * keeps them as drafts that still need approval.
 */
export async function decidePipelineAgent(
  ctx: AgentContext,
  bid: PipelineBid,
  runId: string,
  agent: PipelineAgentKey,
  decision: AgentDecision
): Promise<PipelineResult> {
  const run = await findRun(ctx, bid.id, runId);
  if (!run) return { ok: false, status: 404, error: 'Pipeline run not found' };
  if (run.status !== 'in_progress') return { ok: false, status: 409, error: 'This pipeline run has ended. Start a new one.' };
  const row = await agentRow(ctx, runId, agent);
  if (!row) return { ok: false, status: 404, error: 'Agent not found in this run' };
  if (row.status !== 'proposed') {
    return { ok: false, status: 409, error: row.status === 'idle' ? 'Run this agent before deciding on its work.' : 'You already decided on this agent’s work.' };
  }
  const now = new Date().toISOString();
  const claimed = await ctx.db.execute(
    `UPDATE bid_pipeline_agents SET status = ?, note = ?, decided_by = ?, decided_at = ? WHERE id = ? AND tenant_id = ? AND status = 'proposed'`,
    [decision.action === 'accept' ? 'accepted' : 'skipped', decision.note, ctx.userId, now, row.id, ctx.tenantId]
  );
  if (claimed.changes === 0) return { ok: false, status: 409, error: 'You already decided on this agent’s work.' };

  const output = parseOutput(row.output_json);
  const applied: string[] = [];
  if (decision.action === 'accept' && agent === 'tender_analyst' && output?.facts && decision.applyFacts.length > 0) {
    // Only facts the agent proposed can be saved, with the value it proposed.
    const proposed = new Map(output.facts.map((f) => [f.key, f]));
    const gulf = await loadGulfSettings(ctx.db, ctx.tenantId, bid);
    let country = gulf.country;
    const settings = { ...gulf.settings };
    let gulfChanged = false;
    const bidUpdates: Array<[string, string]> = [];
    for (const key of decision.applyFacts) {
      const fact = proposed.get(key);
      if (!fact) continue;
      const v = fact.value;
      if (key === 'country' && typeof v === 'string' && isCountryCode(v)) {
        country = v;
        gulfChanged = true;
      } else if (key === 'bidBondPct' && typeof v === 'string') {
        settings.bidBondPct = v;
        gulfChanged = true;
      } else if (key === 'offerValidityDays' && typeof v === 'number') {
        settings.offerValidityDays = v;
        gulfChanged = true;
      } else if (key === 'twoEnvelopes' && typeof v === 'boolean') {
        settings.tenderRequiresTwoEnvelopes = v;
        gulfChanged = true;
      } else if (key === 'openingDate' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        settings.openingDate = v;
        gulfChanged = true;
        await upsertKeyDate(ctx.db, { tenantId: ctx.tenantId, bidId: bid.id, userId: ctx.userId, kind: 'envelope_opening', date: v, label: 'From the tender' });
      } else if (key === 'clarificationDeadline' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        await upsertKeyDate(ctx.db, { tenantId: ctx.tenantId, bidId: bid.id, userId: ctx.userId, kind: 'enquiry_deadline', date: v, label: 'From the tender' });
      } else if (key === 'submissionDeadline' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        await upsertKeyDate(ctx.db, { tenantId: ctx.tenantId, bidId: bid.id, userId: ctx.userId, kind: 'submission_deadline', date: v, label: 'From the tender' });
        bidUpdates.push(['deadline', `${v}T14:00:00+03:00`]);
      } else if (key === 'tenderFee' && typeof v === 'string' && /^\d+(?:\.\d{1,2})?$/.test(v)) {
        bidUpdates.push(['tender_fee', v]);
      } else if (key === 'contractDuration' && typeof v === 'string') {
        bidUpdates.push(['contract_duration', v.slice(0, 80)]);
      } else {
        continue;
      }
      applied.push(key);
    }
    if (gulfChanged) await saveGulfSettings(ctx.db, { tenantId: ctx.tenantId, bidId: bid.id, userId: ctx.userId, country, settings });
    for (const [col, value] of bidUpdates) {
      // Column names come from the fixed list above, never from the request.
      await ctx.db.execute(`UPDATE bids SET ${col} = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [value, now, bid.id, ctx.tenantId]);
    }
  }

  const sectionKeys =
    decision.action === 'accept' && agent === 'proposal_writer' && output?.sections
      ? decision.draftSections.filter((k) => output.sections!.some((s) => s.sectionKey === k))
      : [];

  const info = PIPELINE_AGENTS[agent];
  const userText =
    decision.action === 'skip'
      ? `Skipped ${info.titleEn}'s work.${decision.note ? ` Note: ${decision.note}` : ''}`
      : agent === 'tender_analyst'
        ? `Accepted. ${applied.length > 0 ? `Saved ${applied.map((k) => FACT_LABELS[k as PipelineFactKey].toLowerCase()).join(', ')}.` : 'No facts saved.'}`
        : agent === 'proposal_writer'
          ? `Accepted. ${sectionKeys.length > 0 ? `Draft ${plural(sectionKeys.length, 'section', 'sections')} for my review.` : 'No sections to draft now.'}`
          : 'Accepted the review.';
  await appendMessages(ctx.db, ctx.tenantId, bid.id, runId, [{ from: 'user', to: agent, text: userText.slice(0, 600) }]);
  const ids = { tenantId: ctx.tenantId, bidId: bid.id, runId, userId: ctx.userId };
  const review: ActivityInput =
    decision.action === 'skip'
      ? { actor: 'user', target: agent, kind: 'review', key: 'skipped', args: [info.titleEn] }
      : applied.length > 0
        ? { actor: 'user', target: agent, kind: 'review', key: 'acceptedFacts', args: [info.titleEn, applied.map((k) => FACT_LABELS[k as PipelineFactKey].toLowerCase()).join(', ')] }
        : sectionKeys.length > 0
          ? { actor: 'user', target: agent, kind: 'review', key: 'acceptedSections', args: [info.titleEn, sectionKeys.length] }
          : { actor: 'user', target: agent, kind: 'review', key: 'accepted', args: [info.titleEn] };
  await appendActivity(ctx.db, ids, [review]);

  await recordAuditEvent(ctx.db, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    eventType: decision.action === 'accept' ? 'ai.pipeline_agent_accepted' : 'ai.pipeline_agent_skipped',
    resourceType: 'bid',
    resourceId: bid.id,
    metadata: { runId, agent, appliedFacts: applied, draftSections: sectionKeys, hasNote: decision.note.length > 0 },
  });

  const open = await ctx.db.queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM bid_pipeline_agents WHERE tenant_id = ? AND run_id = ? AND status NOT IN ('accepted', 'skipped')`,
    [ctx.tenantId, runId]
  );
  let status = run.status;
  if (Number(open?.n ?? 0) === 0) {
    status = 'completed';
    await ctx.db.execute(`UPDATE bid_pipeline_runs SET status = 'completed', updated_at = ? WHERE id = ? AND tenant_id = ?`, [now, runId, ctx.tenantId]);
    await recordAuditEvent(ctx.db, {
      tenantId: ctx.tenantId,
      actorId: ctx.userId,
      eventType: 'ai.pipeline_completed',
      resourceType: 'bid',
      resourceId: bid.id,
      metadata: { runId },
    });
    await appendActivity(ctx.db, ids, [{ actor: 'system', kind: 'run', key: 'runCompleted' }]);
  }
  return { ok: true, run: await loadRunView(ctx.db, ctx.tenantId, { ...run, status }, ctx.canSeePrices) };
}

export async function cancelPipeline(ctx: AgentContext, bidId: string, runId: string): Promise<PipelineResult> {
  const run = await findRun(ctx, bidId, runId);
  if (!run) return { ok: false, status: 404, error: 'Pipeline run not found' };
  if (run.status !== 'in_progress') return { ok: false, status: 409, error: 'This pipeline run has already ended.' };
  await ctx.db.execute(`UPDATE bid_pipeline_runs SET status = 'cancelled', updated_at = ? WHERE id = ? AND tenant_id = ?`, [
    new Date().toISOString(),
    runId,
    ctx.tenantId,
  ]);
  await recordAuditEvent(ctx.db, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    eventType: 'ai.pipeline_cancelled',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { runId },
  });
  await appendActivity(ctx.db, { tenantId: ctx.tenantId, bidId, runId, userId: ctx.userId }, [{ actor: 'user', kind: 'run', key: 'runStopped' }]);
  return { ok: true, run: await loadRunView(ctx.db, ctx.tenantId, { ...run, status: 'cancelled' }, ctx.canSeePrices) };
}

export { ENVELOPE_FACT_KEYS };
