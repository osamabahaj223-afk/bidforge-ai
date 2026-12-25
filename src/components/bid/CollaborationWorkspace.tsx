'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MessagesSquare, RefreshCw } from 'lucide-react';
import { COLLAB_TEXT, type CollabTextKey } from '@/lib/collaboration/messages';
import { makeTr } from '@/lib/i18n/translate';
import { useI18n, type TrFunction } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, TextAreaField } from '../ui/FormField';
import { apiErrorText, formatDateTime, readJson } from '../ui/cx';
import { useToast } from '../ui/Toast';

type AgentKey = 'technical' | 'commercial' | 'compliance';
type Status =
  | 'reviewing'
  | 'discussion_required'
  | 'awaiting_agent'
  | 'user_input_required'
  | 'revision_required'
  | 'validating'
  | 'agreed'
  | 'blocked'
  | 'approved';

interface MessageView {
  id: string;
  author: AgentKey | 'controller' | 'user';
  authorName: string | null;
  to: string | null;
  kind: string;
  key: CollabTextKey | null;
  args: Array<string | number>;
  text: string;
  createdAt: string;
}
interface TopicView {
  id: string;
  trigger: string;
  titleKey: CollabTextKey;
  titleArgs: Array<string | number>;
  severity: 'critical' | 'major' | 'minor';
  status: Status;
  owner: AgentKey | 'controller';
  agents: AgentKey[];
  about: string[];
  evidence: Array<{ label: string; fileName?: string; page?: number; excerpt?: string }>;
  exchanges: number;
  maxExchanges: number;
  resolution: string | null;
  resolutionNote: string;
  messages: MessageView[];
}
interface View {
  topics: TopicView[];
  agents: Record<AgentKey, { status: Status; open: number }>;
  openCritical: number;
  lastReviewAt: string | null;
  reviewCurrent: { technical: boolean; commercial: boolean };
}

const OPEN: ReadonlySet<Status> = new Set(['reviewing', 'discussion_required', 'awaiting_agent', 'user_input_required', 'revision_required', 'validating', 'blocked']);

const AGENT_LABEL: Record<AgentKey | 'controller' | 'user', string> = {
  technical: 'Technical Bid Manager',
  commercial: 'Commercial Bid Manager',
  compliance: 'Legal, Compliance and Quality Auditor',
  controller: 'Master Bid Controller',
  user: 'You',
};
const STATUS_LABEL: Record<Status, string> = {
  reviewing: 'Reviewing',
  discussion_required: 'Discussion required',
  awaiting_agent: 'Awaiting another agent',
  user_input_required: 'User input required',
  revision_required: 'Revision required',
  validating: 'Validating',
  agreed: 'Agreed',
  blocked: 'Blocked',
  approved: 'Approved',
};
const STATUS_TONE: Record<Status, 'neutral' | 'brand' | 'success' | 'warning' | 'danger'> = {
  reviewing: 'brand',
  discussion_required: 'warning',
  awaiting_agent: 'neutral',
  user_input_required: 'warning',
  revision_required: 'warning',
  validating: 'brand',
  agreed: 'success',
  blocked: 'danger',
  approved: 'success',
};
const KIND_LABEL: Record<string, string> = {
  finding: 'Finding',
  question: 'Question',
  challenge: 'Challenge',
  answer: 'Answer',
  proposal: 'Proposal',
  agreement: 'Agreement',
  disagreement: 'Disagreement',
  escalation: 'Escalation',
  decision: 'Decision',
  instruction: 'Instruction',
};
const RESOLUTION_LABEL: Record<string, string> = {
  cleared: 'Condition cleared',
  answered: 'Answered',
  position_accepted: 'Position accepted',
  overridden: 'Overridden',
  accepted_deviation: 'Accepted deviation',
};

function body(m: MessageView, dtr: TrFunction): string {
  if (m.key && COLLAB_TEXT[m.key]) return dtr(COLLAB_TEXT[m.key], ...m.args);
  return m.text;
}

function TopicCard({
  topic,
  dtr,
  canTalk,
  canDecide,
  onAction,
}: {
  topic: TopicView;
  dtr: TrFunction;
  canTalk: boolean;
  canDecide: boolean;
  onAction: (topicId: string, payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const { tr, lang } = useI18n();
  const [text, setText] = useState('');
  const [agent, setAgent] = useState<AgentKey>(topic.agents[0] ?? 'technical');
  const [busy, setBusy] = useState(false);
  const open = OPEN.has(topic.status);
  const act = async (payload: Record<string, unknown>) => {
    setBusy(true);
    const ok = await onAction(topic.id, payload);
    setBusy(false);
    if (ok) setText('');
  };

  return (
    <details className="rounded-lg border border-line p-3" open={open && (topic.status === 'user_input_required' || topic.status === 'blocked')}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium text-slate-900">{dtr(COLLAB_TEXT[topic.titleKey], ...topic.titleArgs)}</span>
        <Badge tone={STATUS_TONE[topic.status]}>{tr(STATUS_LABEL[topic.status])}</Badge>
        {topic.severity === 'critical' && <Badge tone="danger">{tr('Critical')}</Badge>}
        {topic.resolution && <Badge tone="neutral">{tr(RESOLUTION_LABEL[topic.resolution] ?? topic.resolution)}</Badge>}
        <span className="text-xs text-slate-500 nums">{tr('Review {0} of {1}', topic.exchanges, topic.maxExchanges)}</span>
      </summary>

      <div className="mt-3 space-y-3">
        {topic.about.length > 0 && (
          <p className="text-xs text-slate-600">
            {tr('About')}: <span dir="auto">{topic.about.join(', ')}</span>
          </p>
        )}
        {topic.evidence.length > 0 && (
          <ul className="space-y-1 text-xs text-slate-600">
            {topic.evidence.slice(0, 6).map((e, i) => (
              <li key={i}>
                <span className="font-medium">{e.label}</span>
                {e.fileName ? ` · ${e.fileName}${e.page ? `, ${tr('page {0}', e.page)}` : ''}` : ''}
                {e.excerpt ? <span dir="auto">{`: “${e.excerpt}”`}</span> : null}
              </li>
            ))}
          </ul>
        )}

        <ol className="space-y-2">
          {topic.messages.map((m) => (
            <li key={m.id} className={m.author === 'user' ? 'rounded-md bg-brand-50 px-3 py-2' : 'rounded-md bg-slate-50 px-3 py-2'}>
              <p className="text-[11px] font-medium text-slate-600">
                {m.author === 'user' && m.authorName ? m.authorName : tr(AGENT_LABEL[m.author])}
                {m.to && m.to !== m.author ? ` → ${tr(AGENT_LABEL[m.to as AgentKey] ?? m.to)}` : ''} · {tr(KIND_LABEL[m.kind] ?? m.kind)} · {formatDateTime(m.createdAt, lang)}
              </p>
              <p className="text-[13px] text-slate-900" dir="auto">
                {body(m, dtr)}
              </p>
            </li>
          ))}
        </ol>

        {canTalk && open && (
          <div className="space-y-2">
            <TextAreaField
              label={tr('Your answer, instruction or reason')}
              rows={2}
              value={text}
              maxLength={2000}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex flex-wrap items-end gap-2">
              <Button size="sm" variant="primary" disabled={!text.trim()} loading={busy} onClick={() => act({ action: 'answer', text })}>
                {tr('Answer')}
              </Button>
              <Button size="sm" disabled={!text.trim()} loading={busy} onClick={() => act({ action: 'instruct', text })}>
                {tr('Give an instruction')}
              </Button>
              {canDecide && (
                <>
                  <Button size="sm" disabled={text.trim().length < 3} loading={busy} onClick={() => act({ action: 'override', reason: text })}>
                    {tr('Override with this reason')}
                  </Button>
                  <Button size="sm" disabled={text.trim().length < 3} loading={busy} onClick={() => act({ action: 'accept_deviation', reason: text })}>
                    {tr('Accept as a deviation')}
                  </Button>
                  {topic.agents.length > 1 && (
                    <>
                      <SelectField label={tr('Agent')} value={agent} onChange={(e) => setAgent(e.target.value as AgentKey)}>
                        {topic.agents.map((a) => (
                          <option key={a} value={a}>
                            {tr(AGENT_LABEL[a])}
                          </option>
                        ))}
                      </SelectField>
                      <Button size="sm" loading={busy} onClick={() => act({ action: 'accept_position', agent, reason: text.trim() || undefined })}>
                        {tr('Accept this agent’s position')}
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        {canDecide && !open && (
          <Button size="sm" variant="ghost" loading={busy} onClick={() => act({ action: 'reopen' })}>
            {tr('Reopen')}
          </Button>
        )}
      </div>
    </details>
  );
}

/**
 * The AI Agent Collaboration Workspace: what the agents found, asked and answered, by topic, with
 * real statuses from the server. Messages show in the agent discussion language from the project
 * setup; the rest of the screen follows the interface language.
 */
export function CollaborationWorkspace({ bidId, canRun, canTalk }: { bidId: string; canRun: boolean; canTalk: boolean }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [view, setView] = useState<View | null>(null);
  const [discussionLang, setDiscussionLang] = useState<'en' | 'ar' | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [agentFilter, setAgentFilter] = useState<'all' | AgentKey>('all');
  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | Status>('open');

  const load = useCallback(async () => {
    const [res, cfg] = await Promise.all([fetch(`/api/bids/${bidId}/collaboration`), fetch(`/api/bids/${bidId}/configuration`)]);
    const out = await readJson(res);
    if (res.ok) setView(out as unknown as View);
    if (cfg.ok) {
      const c = (await readJson(cfg)) as { configuration?: { languages?: { agentDiscussion?: { value?: string | null } } } };
      const v = c.configuration?.languages?.agentDiscussion?.value;
      setDiscussionLang(v === 'ar' ? 'ar' : v === 'en' ? 'en' : null);
    }
  }, [bidId]);

  useEffect(() => {
    void load();
  }, [load]);

  const dtr = useMemo<TrFunction>(() => (discussionLang ? makeTr(discussionLang) : tr), [discussionLang, tr]);

  const review = async () => {
    setReviewing(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/collaboration`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('The review could not run.')));
        return;
      }
      setView(out as unknown as View);
    } finally {
      setReviewing(false);
    }
  };

  const onAction = async (topicId: string, payload: Record<string, unknown>) => {
    const res = await fetch(`/api/bids/${bidId}/collaboration/topics/${topicId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const out = await readJson(res);
    if (!res.ok) {
      toast.error(apiErrorText(out, tr('That action could not be saved.')));
      return false;
    }
    setView(out as unknown as View);
    return true;
  };

  const topics = (view?.topics ?? []).filter(
    (t) =>
      (agentFilter === 'all' || t.agents.includes(agentFilter)) &&
      (statusFilter === 'all' || (statusFilter === 'open' ? OPEN.has(t.status) : t.status === statusFilter))
  );

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<MessagesSquare className="w-4 h-4" aria-hidden="true" />}
        title={tr('Agent collaboration workspace')}
        description={tr('The agents discuss only what affects each other’s work, from the bid’s own data. Critical topics must be settled before final export.')}
        actions={
          canRun ? (
            <Button size="sm" onClick={review} loading={reviewing} icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}>
              {tr('Run the review')}
            </Button>
          ) : undefined
        }
      />

      {view && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(['technical', 'commercial', 'compliance'] as const).map((a) => (
            <div key={a} className="rounded-lg border border-line px-3 py-2">
              <p className="text-xs font-medium text-slate-700">{tr(AGENT_LABEL[a])}</p>
              <div className="mt-1 flex items-center gap-2">
                <Badge tone={STATUS_TONE[reviewing ? 'reviewing' : view.agents[a].status]}>{tr(STATUS_LABEL[reviewing ? 'reviewing' : view.agents[a].status])}</Badge>
                <span className="text-xs text-slate-500 nums">{tr('{0} open', view.agents[a].open)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {view && (
        <p
          className={
            view.reviewCurrent.technical && view.reviewCurrent.commercial
              ? 'rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-950'
              : 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950'
          }
        >
          {!view.lastReviewAt
            ? tr('Final export needs the agents’ review. Run it once the proposal content is ready.')
            : view.reviewCurrent.technical && view.reviewCurrent.commercial
              ? tr('The agents reviewed both proposals as they are now.')
              : !view.reviewCurrent.technical && !view.reviewCurrent.commercial
                ? tr('Both proposals changed after the last review. Run it again before final export.')
                : !view.reviewCurrent.technical
                  ? tr('The technical proposal changed after the last review. Run it again before final export.')
                  : tr('The commercial proposal changed after the last review. Run it again before final export.')}
        </p>
      )}

      {view && view.lastReviewAt && (
        <p className="text-xs text-slate-500">
          {tr('Last review {0}', formatDateTime(view.lastReviewAt, lang))}
          {view.openCritical > 0 ? ` · ${tr('{0} critical topics hold the final export', view.openCritical)}` : ''}
        </p>
      )}

      {view && view.topics.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <SelectField label={tr('Agent')} value={agentFilter} onChange={(e) => setAgentFilter(e.target.value as 'all' | AgentKey)}>
            <option value="all">{tr('All agents')}</option>
            {(['technical', 'commercial', 'compliance'] as const).map((a) => (
              <option key={a} value={a}>
                {tr(AGENT_LABEL[a])}
              </option>
            ))}
          </SelectField>
          <SelectField label={tr('Status')} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'open' | 'all' | Status)}>
            <option value="open">{tr('Open')}</option>
            <option value="all">{tr('All')}</option>
            {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
              <option key={s} value={s}>
                {tr(STATUS_LABEL[s])}
              </option>
            ))}
          </SelectField>
        </div>
      )}

      {view && view.topics.length === 0 ? (
        <EmptyState
          compact
          icon={<MessagesSquare className="w-5 h-5" aria-hidden="true" />}
          title={view.lastReviewAt ? tr('Nothing for the agents to discuss') : tr('No review yet')}
          description={view.lastReviewAt ? tr('No condition needs the agents to talk right now.') : tr('Run the review once the tender files, requirements and parties are in.')}
        />
      ) : (
        <div className="space-y-2">
          {topics.map((t) => (
            <TopicCard key={t.id} topic={t} dtr={dtr} canTalk={canTalk} canDecide={canRun} onAction={onAction} />
          ))}
        </div>
      )}
    </Card>
  );
}
