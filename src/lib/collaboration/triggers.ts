/**
 * The Master Bid Controller's view of a bid: it finds the conditions that need the agents to talk
 * and writes each agent's part from the bid's own data. A topic opens only on something the server can
 * see; no condition, no message (instructions section 5, "do not create unnecessary agent discussions").
 *
 * Agent 1 Technical Bid Manager, Agent 2 Commercial Bid Manager, Agent 3 Legal, Compliance and Quality
 * Auditor. Agents only find, question and propose: they never change the bid, send or approve anything.
 * Pure functions, so the rules can be tested without a database.
 */
import { createHash } from 'node:crypto';
import { RELATED_PARTY_RELATIONSHIPS, labelOf, PARTY_ROLES, RELATIONSHIPS } from '@/lib/configuration/catalogue';
import { CLAUSE_IMPLICATION, CLAUSE_LABEL, COLLAB_TEXT, type CollabTextKey } from './messages';

export type AgentKey = 'technical' | 'commercial' | 'compliance';
export type Author = AgentKey | 'controller' | 'user';
export type TopicStatus =
  | 'reviewing'
  | 'discussion_required'
  | 'awaiting_agent'
  | 'user_input_required'
  | 'revision_required'
  | 'validating'
  | 'agreed'
  | 'blocked'
  | 'approved';
export type MessageKind =
  | 'finding'
  | 'question'
  | 'challenge'
  | 'answer'
  | 'proposal'
  | 'agreement'
  | 'disagreement'
  | 'escalation'
  | 'decision'
  | 'instruction';
export type TriggerCode =
  | 'resources_without_cost'
  | 'price_affecting_clause'
  | 'mandatory_unanswered'
  | 'party_implications'
  | 'bidder_unknown'
  | 'law_change'
  | 'price_in_technical';

/** Topics whose question only a person can answer: a recorded answer closes them on the next review. */
export const DECISION_TRIGGERS: ReadonlySet<TriggerCode> = new Set(['price_affecting_clause', 'party_implications', 'bidder_unknown', 'law_change']);
export const OPEN_STATUSES: ReadonlySet<TopicStatus> = new Set([
  'reviewing',
  'discussion_required',
  'awaiting_agent',
  'user_input_required',
  'revision_required',
  'validating',
  'blocked',
]);

export interface DraftMessage {
  author: Author;
  to: Author | null;
  kind: MessageKind;
  key: CollabTextKey;
  args: Array<string | number>;
}

export interface EvidenceItem {
  label: string;
  fileName?: string;
  page?: number;
  excerpt?: string;
}

export interface TopicDraft {
  fingerprint: string;
  trigger: TriggerCode;
  titleKey: CollabTextKey;
  titleArgs: Array<string | number>;
  severity: 'critical' | 'major' | 'minor';
  owner: AgentKey | 'controller';
  agents: AgentKey[];
  about: string[];
  evidence: EvidenceItem[];
  /** Hash of what the topic rests on; a change reopens or refreshes the discussion. */
  evidenceHash: string;
  messages: DraftMessage[];
  status: TopicStatus;
}

export interface SnapshotRequirement {
  code: string;
  type: 'technical' | 'commercial' | 'legal' | 'administrative' | null;
  agent: AgentKey | null;
  mandatory: boolean;
  text: string;
  response: string;
  /** The person's review status; compliant, exception (a declared deviation) and not applicable count as handled. */
  status?: string;
}
const HANDLED_STATUSES = new Set(['compliant', 'exception', 'not_applicable']);
export interface SnapshotParty {
  id: string;
  name: string;
  roles: string[];
  relationship: string | null;
  relationshipStatus: 'unconfirmed' | 'stated' | 'evidenced';
  companyProfileId: string | null;
  credentialBasis: string;
  responsibilities: string;
}
export interface CollaborationSnapshot {
  requirements: SnapshotRequirement[];
  technicalSections: Array<{ title: string; text: string }>;
  estimate: { lines: Array<{ name: string; ref: string }>; assumptions: string } | null;
  clauses: Array<{ category: string; clauseRef: string; excerpt: string; riskLevel: string; location: string }>;
  parties: SnapshotParty[];
  lawChange: { from: string; to: string } | null;
  priceLeakExcerpt: string | null;
  pages: Array<{ fileName: string; page: number; text: string }>;
}

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 24);
const list = (items: string[], max = 6) => (items.length > max ? `${items.slice(0, max).join(', ')} +${items.length - max}` : items.join(', '));

// ------------------------------------------------------------------ resources named in technical text

/** Heads of resource phrases: staff roles and the things a solution needs bought or run. */
const RESOURCE_HEADS = [
  'project manager',
  'engineer',
  'developer',
  'architect',
  'consultant',
  'analyst',
  'administrator',
  'technician',
  'specialist',
  'supervisor',
  'coordinator',
  'operator',
  'licence',
  'license',
  'server',
  'firewall',
  'subscription',
  'workstation',
];
// Words such as "storage" or "switch" are left out: proposals use them in ordinary sentences
// ("data storage", "switch over"), so they raised topics with nothing to price.
const AR_RESOURCE_HEADS = ['مدير مشروع', 'مهندس', 'مطور', 'معماري', 'استشاري', 'محلل', 'مسؤول نظام', 'فني', 'أخصائي', 'مشرف', 'منسق', 'مشغل', 'ترخيص', 'رخصة', 'خادم', 'جدار حماية', 'اشتراك'];
const QUALIFIER = '(?:senior|junior|lead|principal|chief|site|network|security|cloud|database|software|qa|test|devops|data|systems?|solution|field|support|hse|safety|civil|electrical|mechanical|planning|cost|quality)';
const EN_RESOURCE_RE = new RegExp(`\\b((?:${QUALIFIER}\\s+){0,2}(?:${RESOURCE_HEADS.join('|')}))(?:e?s)?\\b`, 'gi');

function singular(head: string): string {
  return head.toLowerCase().replace(/licen[cs]e/, 'licence').trim();
}

/** Resources named in a text, as lower-case phrases ("senior network engineer", "firewall"). */
export function resourcesIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(EN_RESOURCE_RE)) out.add(singular(m[1]!.replace(/\s+/g, ' ')));
  for (const ar of AR_RESOURCE_HEADS) if (text.includes(ar)) out.add(ar);
  return [...out];
}

function headOf(phrase: string): string {
  const all = [...RESOURCE_HEADS.map(singular), ...AR_RESOURCE_HEADS];
  return all.find((h) => phrase.endsWith(h)) ?? phrase;
}

/** A resource is priced when an estimate line names its head word (and its qualifier, if it has one). */
function isPriced(phrase: string, lines: Array<{ name: string; ref: string }>): boolean {
  const head = headOf(phrase);
  const words = phrase.split(' ').filter((w) => w !== head && !head.includes(w));
  return lines.some((l) => {
    const name = `${l.name} ${l.ref}`.toLowerCase().replace(/licen[cs]e/g, 'licence');
    if (!name.includes(head)) return false;
    return words.every((w) => name.includes(w)) || words.length === 0;
  });
}

function resourcesTopic(s: CollaborationSnapshot): TopicDraft | null {
  const found = new Map<string, Set<string>>();
  for (const sec of s.technicalSections) {
    for (const r of resourcesIn(sec.text)) found.set(r, (found.get(r) ?? new Set()).add(sec.title));
  }
  for (const req of s.requirements) {
    if (req.type !== 'technical' || !req.response.trim()) continue;
    for (const r of resourcesIn(req.response)) found.set(r, (found.get(r) ?? new Set()).add(req.code));
  }
  const lines = s.estimate?.lines ?? [];
  const unpriced = [...found.keys()].filter((r) => !isPriced(r, lines)).sort();
  if (unpriced.length === 0) return null;

  const where = [...new Set(unpriced.flatMap((r) => [...found.get(r)!]))].sort();
  const requiredBy = s.requirements
    .filter((r) => r.mandatory && r.type === 'technical' && unpriced.some((u) => resourcesIn(`${r.text} ${r.response}`).includes(u)))
    .map((r) => r.code)
    .sort();

  const messages: DraftMessage[] = [
    {
      author: 'commercial',
      to: 'technical',
      kind: s.estimate ? 'challenge' : 'finding',
      key: s.estimate ? 'resourcesUnpriced' : 'resourcesNoEstimate',
      args: [list(unpriced), list(where, 4)],
    },
  ];
  let status: TopicStatus;
  if (requiredBy.length > 0) {
    messages.push({ author: 'technical', to: 'commercial', kind: 'answer', key: 'resourcesRequired', args: [list(requiredBy)] });
    if (s.estimate) {
      messages.push({ author: 'commercial', to: 'technical', kind: 'agreement', key: 'resourcesAddLines', args: [list(unpriced)] });
      status = 'revision_required';
    } else {
      messages.push({ author: 'commercial', to: 'technical', kind: 'answer', key: 'resourcesAwaitEstimate', args: [] });
      status = 'awaiting_agent';
    }
  } else {
    messages.push({ author: 'technical', to: 'user', kind: 'question', key: 'resourcesNotRequired', args: [list(unpriced)] });
    status = 'user_input_required';
  }
  return {
    fingerprint: 'resources_without_cost',
    trigger: 'resources_without_cost',
    titleKey: 'titleResources',
    titleArgs: [],
    severity: 'critical',
    owner: requiredBy.length > 0 ? 'commercial' : 'technical',
    agents: ['technical', 'commercial'],
    about: [...requiredBy, ...where.filter((w) => !requiredBy.includes(w))],
    evidence: unpriced.map((r) => ({ label: r, excerpt: list([...found.get(r)!], 4) })),
    evidenceHash: hash({ unpriced, requiredBy, hasEstimate: Boolean(s.estimate) }),
    messages,
    status,
  };
}

// ------------------------------------------------------------------ contract clauses and price

function clauseTopics(s: CollaborationSnapshot): TopicDraft[] {
  const byCategory = new Map<string, CollaborationSnapshot['clauses']>();
  for (const c of s.clauses) {
    if (!CLAUSE_IMPLICATION[c.category]) continue;
    byCategory.set(c.category, [...(byCategory.get(c.category) ?? []), c]);
  }
  const out: TopicDraft[] = [];
  for (const [category, clauses] of [...byCategory.entries()].sort()) {
    const first = clauses[0]!;
    const label = CLAUSE_LABEL[category]!;
    const assumptions = (s.estimate?.assumptions ?? '').toLowerCase();
    const mentioned = assumptions.length > 0 && label.split(' ').some((w) => w.length > 4 && assumptions.includes(w));
    const messages: DraftMessage[] = [
      { author: 'commercial', to: 'compliance', kind: 'finding', key: 'clauseFound', args: [label, first.clauseRef || first.location, first.excerpt.slice(0, 220)] },
      { author: 'compliance', to: 'commercial', kind: 'answer', key: 'clauseImplication', args: [CLAUSE_IMPLICATION[category]!] },
    ];
    let status: TopicStatus;
    if (!s.estimate) {
      messages.push({ author: 'commercial', to: 'compliance', kind: 'answer', key: 'clauseNoEstimate', args: [] });
      status = 'awaiting_agent';
    } else {
      if (!mentioned) messages.push({ author: 'commercial', to: 'compliance', kind: 'answer', key: 'clauseNotPriced', args: [] });
      messages.push({ author: 'compliance', to: 'user', kind: 'escalation', key: 'clauseDecision', args: [] });
      status = 'user_input_required';
    }
    const severe = clauses.some((c) => c.riskLevel === 'high' || c.riskLevel === 'critical');
    out.push({
      fingerprint: `price_affecting_clause:${category}`,
      trigger: 'price_affecting_clause',
      titleKey: 'titleClause',
      titleArgs: [label],
      severity: severe ? 'critical' : 'major',
      owner: 'commercial',
      agents: ['commercial', 'compliance'],
      about: clauses.map((c) => c.clauseRef).filter(Boolean),
      evidence: clauses.map((c) => ({ label: c.clauseRef || label, excerpt: c.excerpt.slice(0, 300), fileName: c.location || undefined })),
      evidenceHash: hash({ clauses: clauses.map((c) => [c.clauseRef, c.excerpt, c.riskLevel]), hasEstimate: Boolean(s.estimate), mentioned }),
      messages,
      status,
    });
  }
  return out;
}

// ------------------------------------------------------------------ compliance gaps

function unansweredTopics(s: CollaborationSnapshot): TopicDraft[] {
  const groups = new Map<AgentKey, SnapshotRequirement[]>();
  for (const r of s.requirements) {
    if (!r.mandatory || r.response.trim() || HANDLED_STATUSES.has(r.status ?? '')) continue;
    const agent = r.agent ?? 'technical';
    groups.set(agent, [...(groups.get(agent) ?? []), r]);
  }
  const reply: Record<AgentKey, CollabTextKey> = {
    technical: 'unansweredTechnical',
    commercial: 'unansweredCommercial',
    compliance: 'unansweredCompliance',
  };
  const label: Record<AgentKey, string> = { technical: 'technical', commercial: 'commercial', compliance: 'legal and administrative' };
  const out: TopicDraft[] = [];
  for (const agent of ['technical', 'commercial', 'compliance'] as const) {
    const reqs = groups.get(agent);
    if (!reqs?.length) continue;
    const codes = reqs.map((r) => r.code).sort();
    const messages: DraftMessage[] = [
      { author: 'compliance', to: agent === 'compliance' ? null : agent, kind: 'challenge', key: 'unansweredChallenge', args: [codes.length, list(codes)] },
      { author: agent, to: 'compliance', kind: 'proposal', key: reply[agent], args: [] },
    ];
    out.push({
      fingerprint: `mandatory_unanswered:${agent}`,
      trigger: 'mandatory_unanswered',
      titleKey: 'titleUnanswered',
      titleArgs: [label[agent]],
      severity: 'critical',
      owner: agent,
      agents: [...new Set<AgentKey>(['compliance', agent])],
      about: codes,
      evidence: reqs.slice(0, 20).map((r) => ({ label: r.code, excerpt: r.text.slice(0, 200) })),
      evidenceHash: hash(codes),
      messages,
      status: 'revision_required',
    });
  }
  return out;
}

function priceLeakTopic(s: CollaborationSnapshot): TopicDraft | null {
  if (!s.priceLeakExcerpt) return null;
  return {
    fingerprint: 'price_in_technical',
    trigger: 'price_in_technical',
    titleKey: 'titlePriceLeak',
    titleArgs: [],
    severity: 'critical',
    owner: 'technical',
    agents: ['technical', 'compliance'],
    about: [],
    evidence: [{ label: 'excerpt', excerpt: s.priceLeakExcerpt }],
    evidenceHash: hash(s.priceLeakExcerpt),
    messages: [
      { author: 'compliance', to: 'technical', kind: 'challenge', key: 'priceLeakChallenge', args: [s.priceLeakExcerpt.slice(0, 120)] },
      { author: 'technical', to: 'compliance', kind: 'proposal', key: 'priceLeakReply', args: [] },
    ],
    status: 'revision_required',
  };
}

// ------------------------------------------------------------------ parties and eligibility

const ROLES_THAT_NEED_TALK = new Set([
  'main_contractor',
  'subcontractor',
  'jv_member',
  'consortium_member',
  'technology_partner',
  'delivery_partner',
  'supplier',
  'related_company',
]);
const SUBCONTRACT_RE = /subcontract\w*|sub-contract\w*|من الباطن/i;
const PRICING_WORDS = /invoic|pric|cost|bill|فوتر|فاتور|تسعير|تكلف/i;

function subcontractClause(pages: CollaborationSnapshot['pages']): { excerpt: string; page: number; fileName: string } | null {
  for (const p of pages) {
    const m = SUBCONTRACT_RE.exec(p.text);
    if (!m) continue;
    const start = Math.max(0, p.text.lastIndexOf('.', m.index) + 1);
    const end = p.text.indexOf('.', m.index + m[0].length);
    return { excerpt: p.text.slice(start, end === -1 ? start + 240 : end + 1).replace(/\s+/g, ' ').trim().slice(0, 240), page: p.page, fileName: p.fileName };
  }
  return null;
}

function partyTopics(s: CollaborationSnapshot): TopicDraft[] {
  const out: TopicDraft[] = [];
  const bidderKnown = s.parties.some((p) => p.roles.includes('bidding_company') || p.relationship === 'self');
  if (s.parties.length > 0 && !bidderKnown) {
    out.push({
      fingerprint: 'bidder_unknown',
      trigger: 'bidder_unknown',
      titleKey: 'titleBidder',
      titleArgs: [],
      severity: 'critical',
      owner: 'controller',
      agents: ['technical', 'commercial', 'compliance'],
      about: [],
      evidence: s.parties.map((p) => ({ label: p.name })),
      evidenceHash: hash(s.parties.map((p) => [p.id, p.roles, p.relationship])),
      messages: [{ author: 'controller', to: 'user', kind: 'question', key: 'bidderAsk', args: [] }],
      status: 'user_input_required',
    });
  }
  const clause = subcontractClause(s.pages);
  for (const p of s.parties) {
    const related = p.relationship !== null && RELATED_PARTY_RELATIONSHIPS.has(p.relationship);
    if (!related && !p.roles.some((r) => ROLES_THAT_NEED_TALK.has(r))) continue;
    const messages: DraftMessage[] = [];
    let asks = 0;
    if (p.responsibilities.trim()) {
      messages.push({ author: 'technical', to: null, kind: 'finding', key: 'partyTechDelivers', args: [p.name, p.responsibilities.trim().slice(0, 240)] });
    } else {
      messages.push({ author: 'technical', to: 'user', kind: 'question', key: 'partyTechAsk', args: [p.name] });
      asks += 1;
    }
    if (PRICING_WORDS.test(p.responsibilities)) {
      messages.push({ author: 'commercial', to: null, kind: 'finding', key: 'partyCommKnown', args: [p.name] });
    } else {
      messages.push({ author: 'commercial', to: 'user', kind: 'question', key: 'partyCommAsk', args: [p.name] });
      asks += 1;
    }
    const relLabel = p.relationship ? labelOf(RELATIONSHIPS, p.relationship, 'en') : '';
    if (related && p.relationshipStatus === 'unconfirmed') {
      messages.push({ author: 'compliance', to: 'user', kind: 'question', key: 'partyRelatedUnconfirmed', args: [p.name, relLabel] });
      asks += 1;
    } else if (related) {
      messages.push({ author: 'compliance', to: null, kind: 'finding', key: 'partyRelatedDisclose', args: [p.name, relLabel] });
    }
    if (p.roles.includes('subcontractor') && clause) {
      messages.push({ author: 'compliance', to: null, kind: 'finding', key: 'partySubcontractClause', args: [clause.excerpt, clause.page, clause.fileName] });
    }
    messages.push(
      p.credentialBasis.trim()
        ? { author: 'compliance', to: null, kind: 'finding', key: 'partyCredentialsBasis', args: [p.name, p.credentialBasis.trim().slice(0, 200)] }
        : { author: 'compliance', to: null, kind: 'finding', key: 'partyCredentialsOwn', args: [p.name] }
    );
    const roleLabels = p.roles.map((r) => labelOf(PARTY_ROLES, r, 'en'));
    const critical = (related && p.relationshipStatus === 'unconfirmed') || (!p.responsibilities.trim() && p.roles.some((r) => ['subcontractor', 'jv_member', 'consortium_member'].includes(r)));
    out.push({
      fingerprint: `party_implications:${p.id}`,
      trigger: 'party_implications',
      titleKey: 'titleParty',
      titleArgs: [p.name],
      severity: critical ? 'critical' : 'major',
      owner: 'controller',
      agents: ['technical', 'commercial', 'compliance'],
      about: roleLabels,
      evidence: [
        { label: p.name, excerpt: [roleLabels.join(', '), relLabel].filter(Boolean).join(' · ') },
        ...(clause && p.roles.includes('subcontractor') ? [{ label: 'subcontracting', fileName: clause.fileName, page: clause.page, excerpt: clause.excerpt }] : []),
      ],
      evidenceHash: hash({ p, clause: clause?.excerpt ?? null }),
      messages,
      status: asks > 0 ? 'user_input_required' : 'agreed',
    });
  }
  return out;
}

function lawChangeTopic(s: CollaborationSnapshot): TopicDraft | null {
  if (!s.lawChange) return null;
  return {
    fingerprint: 'law_change',
    trigger: 'law_change',
    titleKey: 'titleLawChange',
    titleArgs: [],
    severity: 'critical',
    owner: 'compliance',
    agents: ['compliance', 'commercial'],
    about: [s.lawChange.from, s.lawChange.to],
    evidence: [],
    evidenceHash: hash(s.lawChange),
    messages: [
      { author: 'compliance', to: 'commercial', kind: 'finding', key: 'lawChangeFound', args: [s.lawChange.from, s.lawChange.to] },
      { author: 'compliance', to: 'user', kind: 'question', key: 'lawChangeAsk', args: [] },
    ],
    status: 'user_input_required',
  };
}

/** Every topic the bid needs right now, in a fixed order. */
export function detectTopics(s: CollaborationSnapshot): TopicDraft[] {
  return [
    ...partyTopics(s),
    resourcesTopic(s),
    ...clauseTopics(s),
    ...unansweredTopics(s),
    priceLeakTopic(s),
    lawChangeTopic(s),
  ].filter((t): t is TopicDraft => t !== null);
}

export function fillCollabText(key: CollabTextKey, args: Array<string | number>): string {
  return COLLAB_TEXT[key].replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? ''));
}
