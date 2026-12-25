import { answersOnly } from '@/lib/bid-forms/forms';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { inspectTechnicalPriceLeakage } from './leakage-guard';
import { listParties } from './project-configuration';
import { loadBidFrameworks } from './regulatory-frameworks';
import { sourceById } from '@/lib/regulatory/registry';
import { computeBidContentHash } from './versioning';
import {
  DECISION_TRIGGERS,
  OPEN_STATUSES,
  detectTopics,
  type AgentKey,
  type Author,
  type CollaborationSnapshot,
  type DraftMessage,
  type MessageKind,
  type TopicDraft,
  type TopicStatus,
  type TriggerCode,
} from '@/lib/collaboration/triggers';
import type { CollabTextKey } from '@/lib/collaboration/messages';

/** Exchanges a topic may go through before it is handed to the person (instructions: bounded cycles). */
export const DEFAULT_MAX_EXCHANGES = 3;

interface TopicRow {
  id: string;
  fingerprint: string;
  trigger_code: TriggerCode;
  title_key: CollabTextKey;
  title_args_json: string;
  severity: 'critical' | 'major' | 'minor';
  status: TopicStatus;
  owner_agent: AgentKey | 'controller';
  agents_json: string;
  about_json: string;
  evidence_json: string;
  evidence_hash: string;
  exchanges: number;
  max_exchanges: number;
  resolution: string | null;
  resolution_note: string;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  topic_id: string;
  seq: number;
  author: Author;
  author_user_id: string | null;
  author_name: string | null;
  addressed_to: string | null;
  kind: MessageKind;
  body_key: CollabTextKey | null;
  body_args_json: string;
  body_text: string;
  created_at: string;
}

export interface CollabMessageView {
  id: string;
  seq: number;
  author: Author;
  authorName: string | null;
  to: string | null;
  kind: MessageKind;
  key: CollabTextKey | null;
  args: Array<string | number>;
  text: string;
  createdAt: string;
}

export interface CollabTopicView {
  id: string;
  trigger: TriggerCode;
  titleKey: CollabTextKey;
  titleArgs: Array<string | number>;
  severity: 'critical' | 'major' | 'minor';
  status: TopicStatus;
  owner: AgentKey | 'controller';
  agents: AgentKey[];
  about: string[];
  evidence: Array<{ label: string; fileName?: string; page?: number; excerpt?: string }>;
  exchanges: number;
  maxExchanges: number;
  resolution: string | null;
  resolutionNote: string;
  updatedAt: string;
  messages: CollabMessageView[];
}

export type AgentStatus = 'reviewing' | 'blocked' | 'user_input_required' | 'revision_required' | 'awaiting_agent' | 'discussion_required' | 'validating' | 'agreed';

export interface CollaborationView {
  topics: CollabTopicView[];
  agents: Record<AgentKey, { status: AgentStatus; open: number }>;
  openCritical: number;
  lastReviewAt: string | null;
  /** Whether the latest review saw each document as it is now. */
  reviewCurrent: { technical: boolean; commercial: boolean };
}

function parse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// ------------------------------------------------------------------ shared context

const isTrue = (v: unknown) => v === true || v === 1 || v === '1' || v === 't' || v === 'true';

function pagesOf(json: string | null): Array<{ page: number; text: string }> {
  const parsed = parse<Array<{ page: number; text: string }>>(json, []);
  return Array.isArray(parsed) ? parsed.filter((p) => typeof p?.text === 'string') : [];
}

/** The one shared context every agent reads: requirements, drafts, estimate, clauses, parties and rules. */
export async function loadCollaborationSnapshot(db: DatabaseAdapter, tenantId: string, bidId: string, now?: Date): Promise<CollaborationSnapshot> {
  const reqs = await db.query<{
    stable_code: string;
    trace_code: string | null;
    requirement_type: SnapshotType;
    responsible_agent: AgentKey | null;
    mandatory: unknown;
    text: string;
    response_text: string | null;
    stale: unknown;
    review_status: string | null;
  }>(
    `SELECT stable_code, trace_code, requirement_type, responsible_agent, mandatory, text, response_text, stale, review_status
     FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ? ORDER BY stable_code`,
    [tenantId, bidId]
  );
  const sections = await db.query<{ section_key: string; title: string; content: string | null }>(
    `SELECT ds.section_key, ds.title, dv.content FROM draft_sections ds
     LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id
     WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.document_type = 'technical' ORDER BY ds.sort_order`,
    [tenantId, bidId]
  );
  const estimate = await db.queryOne<{ line_items_json: string; assumptions: string }>(
    `SELECT line_items_json, assumptions FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
    [tenantId, bidId]
  );
  const clauses = await db.query<{ category: string; clause_ref: string; evidence_excerpt: string; risk_level: string; source_location: string }>(
    `SELECT category, clause_ref, evidence_excerpt, risk_level, source_location FROM contract_risk_findings
     WHERE tenant_id = ? AND bid_id = ? AND review_status IN ('needs_review', 'clarification_requested') ORDER BY category, clause_ref`,
    [tenantId, bidId]
  );
  const files = await db.query<{ original_name: string; extracted_pages_json: string | null }>(
    `SELECT original_name, extracted_pages_json FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND duplicate_of IS NULL ORDER BY created_at ASC`,
    [tenantId, bidId]
  );
  const parties = await listParties(db, tenantId, bidId);
  const frameworks = await loadBidFrameworks({ db, tenantId, bidId, now });
  const cross = frameworks?.warnings.find((w) => w.code === 'crosses_law_change');

  const techText = sections.map((s) => `${s.title}\n${s.content ?? ''}`).join('\n');
  const leak = techText.trim() ? inspectTechnicalPriceLeakage(techText, { headers: sections.map((s) => s.title) }) : null;
  const lines = estimate ? parse<Array<{ roleName?: string; sourceRef?: string }>>(estimate.line_items_json, []) : [];

  return {
    requirements: reqs.filter((r) => !isTrue(r.stale)).map((r) => ({
      code: r.trace_code ?? r.stable_code,
      type: r.requirement_type ?? null,
      agent: r.responsible_agent ?? null,
      mandatory: isTrue(r.mandatory),
      text: r.text,
      response: r.response_text ?? '',
      status: r.review_status ?? undefined,
    })),
    technicalSections: sections.map((s) => ({ title: s.title, text: answersOnly(s.section_key, s.content ?? '') })),
    estimate: estimate
      ? { lines: (Array.isArray(lines) ? lines : []).map((l) => ({ name: l.roleName ?? '', ref: l.sourceRef ?? '' })), assumptions: estimate.assumptions ?? '' }
      : null,
    clauses: clauses.map((c) => ({ category: c.category, clauseRef: c.clause_ref, excerpt: c.evidence_excerpt, riskLevel: c.risk_level, location: c.source_location })),
    parties: parties.map((p) => ({
      id: p.id,
      name: p.name,
      roles: p.roles,
      relationship: p.relationship,
      relationshipStatus: p.relationshipStatus,
      companyProfileId: p.companyProfileId,
      credentialBasis: p.credentialBasis,
      responsibilities: p.responsibilities,
    })),
    lawChange: cross?.args?.length === 2 ? { from: sourceById(cross.args[0]!)?.titleEn ?? cross.args[0]!, to: sourceById(cross.args[1]!)?.titleEn ?? cross.args[1]! } : null,
    priceLeakExcerpt: leak?.hasLeakage ? (leak.findings[0]?.excerpt ?? 'price') : null,
    pages: files.flatMap((f) => pagesOf(f.extracted_pages_json).map((p) => ({ fileName: f.original_name, page: p.page, text: p.text }))),
  };
}
type SnapshotType = 'technical' | 'commercial' | 'legal' | 'administrative' | null;

// ------------------------------------------------------------------ persistence

async function nextSeq(db: DatabaseAdapter, tenantId: string, topicId: string): Promise<number> {
  const row = await db.queryOne<{ seq: number | null }>(`SELECT MAX(seq) AS seq FROM bid_collab_messages WHERE tenant_id = ? AND topic_id = ?`, [tenantId, topicId]);
  return Number(row?.seq ?? 0) + 1;
}

async function addMessages(
  db: DatabaseAdapter,
  ids: { tenantId: string; bidId: string; topicId: string },
  messages: Array<DraftMessage | { author: Author; to: Author | null; kind: MessageKind; key: null; args: []; text: string; userId: string }>,
  now: string
): Promise<void> {
  let seq = await nextSeq(db, ids.tenantId, ids.topicId);
  for (const m of messages) {
    const text = 'text' in m ? m.text : '';
    const userId = 'userId' in m ? m.userId : null;
    await db.execute(
      `INSERT INTO bid_collab_messages (id, tenant_id, bid_id, topic_id, seq, author, author_user_id, addressed_to, kind, body_key, body_args_json, body_text, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [randomId('cmsg'), ids.tenantId, ids.bidId, ids.topicId, seq, m.author, userId, m.to, m.kind, m.key, JSON.stringify(m.args), text.slice(0, 4000), now]
    );
    seq += 1;
  }
}

const controller = (key: CollabTextKey, args: Array<string | number> = [], kind: MessageKind = 'decision'): DraftMessage => ({
  author: 'controller',
  to: null,
  kind,
  key,
  args,
});

export interface ReviewSummary {
  opened: number;
  updated: number;
  closed: number;
  escalated: number;
  unchanged: number;
}

/**
 * One review by the Master Bid Controller. It reads the shared context, opens a topic for each new
 * condition with the agents' exchange, refreshes topics whose evidence changed, closes topics whose
 * condition is gone, and counts one exchange on a topic that is still open with the same evidence. A
 * topic that reaches its limit goes to the person (blocked when critical). Nothing else changes.
 */
export async function runCollaborationReview(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  now?: Date;
}): Promise<ReviewSummary | null> {
  const { db, tenantId, bidId, actorId } = params;
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, tenantId]);
  if (!bid) return null;
  const snapshot = await loadCollaborationSnapshot(db, tenantId, bidId, params.now);
  const drafts = detectTopics(snapshot);
  const now = (params.now ?? new Date()).toISOString();
  const summary: ReviewSummary = { opened: 0, updated: 0, closed: 0, escalated: 0, unchanged: 0 };

  await db.transaction(async (tx) => {
    const existing = await tx.query<TopicRow>(`SELECT * FROM bid_collab_topics WHERE tenant_id = ? AND bid_id = ?`, [tenantId, bidId]);
    const byFingerprint = new Map(existing.map((t) => [t.fingerprint, t]));
    const seen = new Set<string>();

    for (const d of drafts) {
      seen.add(d.fingerprint);
      const row = byFingerprint.get(d.fingerprint);
      if (!row) {
        const id = randomId('ctop');
        await tx.execute(
          `INSERT INTO bid_collab_topics (id, tenant_id, bid_id, fingerprint, trigger_code, title_key, title_args_json, severity, status, owner_agent,
             agents_json, about_json, evidence_json, evidence_hash, exchanges, max_exchanges, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          [id, tenantId, bidId, d.fingerprint, d.trigger, d.titleKey, JSON.stringify(d.titleArgs), d.severity, d.status, d.owner,
            JSON.stringify(d.agents), JSON.stringify(d.about), JSON.stringify(d.evidence), d.evidenceHash, DEFAULT_MAX_EXCHANGES, now, now]
        );
        await addMessages(tx, { tenantId, bidId, topicId: id }, d.messages, now);
        summary.opened += 1;
        continue;
      }
      await applyDraft(tx, { tenantId, bidId }, row, d, now, summary);
    }

    // A condition that is gone closes its topic; the controller says so once.
    for (const row of existing) {
      if (seen.has(row.fingerprint) || !OPEN_STATUSES.has(row.status)) continue;
      await tx.execute(
        `UPDATE bid_collab_topics SET status = 'agreed', resolution = 'cleared', resolved_by = NULL, resolved_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
        [now, now, row.id, tenantId]
      );
      await addMessages(tx, { tenantId, bidId, topicId: row.id }, [controller('cleared')], now);
      summary.closed += 1;
    }
  }, tenantId);

  // The export gate needs a review of the content as it is now (owner's decision, 2026-12-21).
  const [technicalHash, commercialHash] = await Promise.all([
    computeBidContentHash(db, tenantId, bidId, 'technical'),
    computeBidContentHash(db, tenantId, bidId, 'commercial'),
  ]);
  await db.execute(
    `INSERT INTO bid_collab_reviews (id, tenant_id, bid_id, technical_hash, commercial_hash, summary_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('crev'), tenantId, bidId, technicalHash, commercialHash, JSON.stringify(summary), actorId, now]
  );

  await recordAuditEvent(db, {
    tenantId,
    actorId,
    eventType: 'bid.collaboration_reviewed',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { ...summary },
  });
  return summary;
}

async function applyDraft(
  db: DatabaseAdapter,
  ids: { tenantId: string; bidId: string },
  row: TopicRow,
  d: TopicDraft,
  now: string,
  summary: ReviewSummary
): Promise<void> {
  const topicIds = { ...ids, topicId: row.id };
  const changed = row.evidence_hash !== d.evidenceHash;
  const decided = row.status === 'approved' || (row.status === 'agreed' && row.resolution !== 'cleared');

  const update = async (status: TopicStatus, exchanges: number, extra: { reopen?: boolean } = {}) => {
    await db.execute(
      `UPDATE bid_collab_topics SET status = ?, exchanges = ?, severity = ?, owner_agent = ?, title_args_json = ?, agents_json = ?, about_json = ?,
         evidence_json = ?, evidence_hash = ?, updated_at = ?${extra.reopen ? `, resolution = NULL, resolution_note = '', resolved_by = NULL, resolved_at = NULL` : ''}
       WHERE id = ? AND tenant_id = ?`,
      [status, exchanges, d.severity, d.owner, JSON.stringify(d.titleArgs), JSON.stringify(d.agents), JSON.stringify(d.about),
        JSON.stringify(d.evidence), d.evidenceHash, now, row.id, ids.tenantId]
    );
  };

  if (!changed) {
    if (decided) {
      summary.unchanged += 1;
      return;
    }
    if (row.status === 'agreed' && row.resolution === 'cleared') {
      // The same condition came back: start again.
      await update(d.status, 1, { reopen: true });
      await addMessages(db, topicIds, d.messages, now);
      summary.opened += 1;
      return;
    }
    if (row.status === 'validating') {
      if (DECISION_TRIGGERS.has(row.trigger_code)) {
        await db.execute(
          `UPDATE bid_collab_topics SET status = 'agreed', resolution = 'answered', updated_at = ? WHERE id = ? AND tenant_id = ?`,
          [now, row.id, ids.tenantId]
        );
        await addMessages(db, topicIds, [controller('validated')], now);
      } else {
        await update(d.status, row.exchanges);
        await addMessages(db, topicIds, [controller('validatedStillOpen')], now);
      }
      summary.updated += 1;
      return;
    }
    if (row.status === 'user_input_required' || row.status === 'blocked' || d.status === 'agreed') {
      if (d.status === 'agreed' && row.status !== 'agreed') {
        await update('agreed', row.exchanges);
        summary.updated += 1;
      } else summary.unchanged += 1;
      return;
    }
    // Still open with nothing new: one more exchange, up to the limit, then the person decides.
    const exchanges = row.exchanges + 1;
    if (exchanges >= row.max_exchanges) {
      const status: TopicStatus = row.severity === 'critical' ? 'blocked' : 'user_input_required';
      await update(status, exchanges);
      await addMessages(db, topicIds, [controller('escalated', [exchanges], 'escalation')], now);
      summary.escalated += 1;
    } else {
      await db.execute(`UPDATE bid_collab_topics SET exchanges = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [exchanges, now, row.id, ids.tenantId]);
      await addMessages(db, topicIds, [controller('stillOpen', [exchanges, row.max_exchanges], 'finding')], now);
      summary.updated += 1;
    }
    return;
  }

  // The evidence changed: the agents look again. A decision taken on the old evidence is reopened.
  const exchanges = decided || row.resolution === 'cleared' ? 1 : row.exchanges + 1;
  const prefix = decided ? [controller('evidenceChanged', [], 'finding')] : [];
  if (!decided && exchanges >= row.max_exchanges && d.status !== 'agreed') {
    const status: TopicStatus = d.severity === 'critical' ? 'blocked' : 'user_input_required';
    await update(status, exchanges, { reopen: true });
    await addMessages(db, topicIds, [...d.messages, controller('escalated', [exchanges], 'escalation')], now);
    summary.escalated += 1;
    return;
  }
  await update(d.status, exchanges, { reopen: true });
  await addMessages(db, topicIds, [...prefix, ...d.messages], now);
  summary.updated += 1;
}

// ------------------------------------------------------------------ reading

const AGENT_PRIORITY: AgentStatus[] = ['blocked', 'user_input_required', 'revision_required', 'awaiting_agent', 'discussion_required', 'validating'];

export async function loadCollaborationView(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<CollaborationView> {
  const topics = await db.query<TopicRow>(
    `SELECT * FROM bid_collab_topics WHERE tenant_id = ? AND bid_id = ? ORDER BY created_at ASC, id ASC`,
    [tenantId, bidId]
  );
  const messages = await db.query<MessageRow>(
    `SELECT m.*, u.name AS author_name FROM bid_collab_messages m
     LEFT JOIN users u ON u.id = m.author_user_id
     WHERE m.tenant_id = ? AND m.bid_id = ? ORDER BY m.topic_id, m.seq`,
    [tenantId, bidId]
  );
  const byTopic = new Map<string, CollabMessageView[]>();
  for (const m of messages) {
    const list = byTopic.get(m.topic_id) ?? [];
    list.push({
      id: m.id,
      seq: Number(m.seq),
      author: m.author,
      authorName: m.author_name,
      to: m.addressed_to,
      kind: m.kind,
      key: m.body_key,
      args: parse(m.body_args_json, []),
      text: m.body_text,
      createdAt: String(m.created_at),
    });
    byTopic.set(m.topic_id, list);
  }
  const severityRank = { critical: 0, major: 1, minor: 2 } as const;
  const views: CollabTopicView[] = topics
    .map((t) => ({
      id: t.id,
      trigger: t.trigger_code,
      titleKey: t.title_key,
      titleArgs: parse(t.title_args_json, []),
      severity: t.severity,
      status: t.status,
      owner: t.owner_agent,
      agents: parse<AgentKey[]>(t.agents_json, []),
      about: parse<string[]>(t.about_json, []),
      evidence: parse(t.evidence_json, []),
      exchanges: Number(t.exchanges),
      maxExchanges: Number(t.max_exchanges),
      resolution: t.resolution,
      resolutionNote: t.resolution_note,
      updatedAt: String(t.updated_at),
      messages: byTopic.get(t.id) ?? [],
    }))
    .sort((a, b) => Number(!OPEN_STATUSES.has(a.status)) - Number(!OPEN_STATUSES.has(b.status)) || severityRank[a.severity] - severityRank[b.severity]);

  const agents = {} as CollaborationView['agents'];
  for (const k of ['technical', 'commercial', 'compliance'] as const) {
    const mine = views.filter((v) => v.agents.includes(k) && OPEN_STATUSES.has(v.status));
    const owned = mine.filter((v) => v.owner === k || v.owner === 'controller');
    const status = AGENT_PRIORITY.find((s) => owned.some((v) => v.status === s)) ?? (mine.length > 0 ? 'awaiting_agent' : 'agreed');
    agents[k] = { status: status as AgentStatus, open: mine.length };
  }
  const last = await latestReview(db, tenantId, bidId);
  const reviewCurrent = last
    ? {
        technical: last.technical_hash === (await computeBidContentHash(db, tenantId, bidId, 'technical')),
        commercial: last.commercial_hash === (await computeBidContentHash(db, tenantId, bidId, 'commercial')),
      }
    : { technical: false, commercial: false };
  return {
    topics: views,
    agents,
    openCritical: views.filter((v) => v.severity === 'critical' && OPEN_STATUSES.has(v.status)).length,
    lastReviewAt: last ? String(last.created_at) : null,
    reviewCurrent,
  };
}

async function latestReview(db: DatabaseAdapter, tenantId: string, bidId: string) {
  return db.queryOne<{ technical_hash: string; commercial_hash: string; created_at: string }>(
    `SELECT technical_hash, commercial_hash, created_at FROM bid_collab_reviews WHERE tenant_id = ? AND bid_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [tenantId, bidId]
  );
}

/**
 * Whether the agents reviewed this document's live content. The caller passes the live hash it already
 * computed, so the gate and the review compare the same thing.
 */
export async function agentReviewState(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  documentType: 'technical' | 'commercial',
  liveHash: string
): Promise<'never' | 'outdated' | 'current'> {
  const last = await latestReview(db, tenantId, bidId);
  if (!last) return 'never';
  return (documentType === 'commercial' ? last.commercial_hash : last.technical_hash) === liveHash ? 'current' : 'outdated';
}

/** Open critical topics, for the export and approval gate. */
export async function openCriticalTopics(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<Array<{ titleKey: CollabTextKey; titleArgs: Array<string | number> }>> {
  const rows = await db.query<{ title_key: CollabTextKey; title_args_json: string; status: TopicStatus }>(
    `SELECT title_key, title_args_json, status FROM bid_collab_topics WHERE tenant_id = ? AND bid_id = ? AND severity = 'critical' ORDER BY created_at`,
    [tenantId, bidId]
  );
  return rows.filter((r) => OPEN_STATUSES.has(r.status)).map((r) => ({ titleKey: r.title_key, titleArgs: parse(r.title_args_json, []) }));
}

// ------------------------------------------------------------------ the person in the discussion

export type UserAction =
  | { action: 'answer'; text: string }
  | { action: 'instruct'; text: string }
  | { action: 'accept_position'; agent: AgentKey; reason?: string }
  | { action: 'override'; reason: string }
  | { action: 'accept_deviation'; reason: string }
  | { action: 'reopen' };

export type UserActionResult = { ok: true } | { ok: false; status: number; error: string; code?: string };

/**
 * A person answers, instructs, accepts one agent's position, overrides, accepts a deviation, or
 * reopens. Every action is a message in the topic and an audit event. Answers wait for the next review
 * to be validated; decisions close the topic at once.
 */
export async function recordUserAction(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  topicId: string;
  userId: string;
  input: UserAction;
  now?: Date;
}): Promise<UserActionResult> {
  const { db, tenantId, bidId, topicId, userId, input } = params;
  const row = await db.queryOne<TopicRow>(`SELECT * FROM bid_collab_topics WHERE id = ? AND tenant_id = ? AND bid_id = ?`, [topicId, tenantId, bidId]);
  if (!row) return { ok: false, status: 404, error: 'Topic not found' };
  const now = (params.now ?? new Date()).toISOString();
  const open = OPEN_STATUSES.has(row.status);
  if (input.action !== 'reopen' && !open) return { ok: false, status: 409, error: 'This topic is closed. Reopen it first.', code: 'topic_closed' };
  if (input.action === 'reopen' && open) return { ok: false, status: 409, error: 'This topic is already open.', code: 'topic_open' };
  if (input.action === 'accept_position' && !parse<AgentKey[]>(row.agents_json, []).includes(input.agent)) {
    return { ok: false, status: 400, error: 'That agent is not part of this topic.', code: 'agent_not_in_topic' };
  }

  const ids = { tenantId, bidId, topicId };
  const say = (kind: MessageKind, text: string) => addMessages(db, ids, [{ author: 'user', to: null, kind, key: null, args: [], text, userId }], now);
  const close = async (resolution: 'position_accepted' | 'overridden' | 'accepted_deviation', note: string) => {
    await db.execute(
      `UPDATE bid_collab_topics SET status = 'approved', resolution = ?, resolution_note = ?, resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [resolution, note.slice(0, 1000), userId, now, now, topicId, tenantId]
    );
  };

  switch (input.action) {
    case 'answer':
      await say('answer', input.text);
      await db.execute(`UPDATE bid_collab_topics SET status = 'validating', updated_at = ? WHERE id = ? AND tenant_id = ?`, [now, topicId, tenantId]);
      break;
    case 'instruct':
      await say('instruction', input.text);
      await db.execute(`UPDATE bid_collab_topics SET status = 'revision_required', updated_at = ? WHERE id = ? AND tenant_id = ?`, [now, topicId, tenantId]);
      break;
    case 'accept_position': {
      const note = `${input.agent}${input.reason ? `: ${input.reason}` : ''}`;
      await say('decision', note);
      await close('position_accepted', note);
      break;
    }
    case 'override':
      await say('decision', input.reason);
      await close('overridden', input.reason);
      break;
    case 'accept_deviation':
      await say('decision', input.reason);
      await close('accepted_deviation', input.reason);
      break;
    case 'reopen':
      await db.execute(
        `UPDATE bid_collab_topics SET status = 'discussion_required', exchanges = 0, resolution = NULL, resolution_note = '', resolved_by = NULL, resolved_at = NULL, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [now, topicId, tenantId]
      );
      await say('decision', 'Reopened');
      break;
  }
  await recordAuditEvent(db, {
    tenantId,
    actorId: userId,
    eventType: 'bid.collaboration_decision',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { topicId, trigger: row.trigger_code, action: input.action, ...(input.action === 'accept_position' ? { agent: input.agent } : {}) },
  });
  return { ok: true };
}
