'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  FileSearch,
  Flag,
  ListChecks,
  PenLine,
  Play,
  Send,
  ShieldCheck,
  UserRound,
  Wrench,
} from 'lucide-react';
import { PIPELINE_AGENTS, type ActivityEvent, type ActivityKind, type PipelineAgentKey, type Speaker } from '@/lib/bid-agent/pipeline';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from '@/components/ui/ArabicTitle';
import { AgentModelLine, type AgentModelText } from './AgentModelLine';
import { cx } from '../ui/cx';

type Filter = 'all' | 'decisions' | 'handoffs' | 'tools';

const FILTER_KINDS: Record<Filter, readonly ActivityKind[] | null> = {
  all: null,
  decisions: ['decision', 'review', 'run', 'error'],
  handoffs: ['handoff'],
  tools: ['start', 'tool', 'model'],
};

function kindLabel(kind: ActivityKind, tr: (k: string) => string): string {
  switch (kind) {
    case 'run':
      return tr('Run');
    case 'start':
      return tr('Started');
    case 'tool':
      return tr('Tool used');
    case 'model':
      return tr('Model call');
    case 'handoff':
      return tr('Message');
    case 'decision':
      return tr('Decision');
    case 'review':
      return tr('Review');
    default:
      return tr('Problem');
  }
}

const KIND_STYLE: Record<ActivityKind, string> = {
  run: 'bg-slate-100 text-slate-700 ring-slate-200',
  start: 'bg-slate-100 text-slate-700 ring-slate-200',
  tool: 'bg-slate-100 text-slate-700 ring-slate-200',
  model: 'bg-brand-50 text-brand-800 ring-brand-200',
  handoff: 'bg-brand-50 text-brand-800 ring-brand-200',
  decision: 'bg-amber-50 text-amber-900 ring-amber-200',
  review: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  error: 'bg-red-50 text-red-800 ring-red-200',
};

const KIND_ICON: Record<ActivityKind, React.ReactNode> = {
  run: <Play className="w-3 h-3" aria-hidden="true" />,
  start: <Play className="w-3 h-3" aria-hidden="true" />,
  tool: <Wrench className="w-3 h-3" aria-hidden="true" />,
  model: <Cpu className="w-3 h-3" aria-hidden="true" />,
  handoff: <Send className="w-3 h-3" aria-hidden="true" />,
  decision: <Flag className="w-3 h-3" aria-hidden="true" />,
  review: <CheckCircle2 className="w-3 h-3" aria-hidden="true" />,
  error: <AlertTriangle className="w-3 h-3" aria-hidden="true" />,
};

const AGENT_ICON: Record<PipelineAgentKey, React.ReactNode> = {
  tender_analyst: <FileSearch className="w-3.5 h-3.5" aria-hidden="true" />,
  proposal_writer: <PenLine className="w-3.5 h-3.5" aria-hidden="true" />,
  compliance_reviewer: <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />,
};

function isAgent(s: Speaker | null): s is PipelineAgentKey {
  return s === 'tender_analyst' || s === 'proposal_writer' || s === 'compliance_reviewer';
}

function timeOf(iso: string, lang: 'en' | 'ar'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-arab' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Riyadh',
  }).format(d);
}

/**
 * The agent activity log: every step of a three-agent run in order, with who did it and when.
 * Agents' tool use, model calls, hand-offs to each other and their proposals, and each person's
 * decision. Shown under the agents on the AI dashboard and in the bid's agent step.
 */
export function AgentActivityBox({
  events,
  working = null,
  workingText = null,
  live = false,
  models,
  className,
}: {
  events: ActivityEvent[];
  /** The model each agent uses in this run, shown above the log. */
  models?: Array<{ agent: PipelineAgentKey; m: AgentModelText }>;
  /** The agent working right now, shown as a line at the end while it works. */
  working?: PipelineAgentKey | null;
  /** A line to show at the end while the agents work together. */
  workingText?: string | null;
  /** True while a run is going; shows the live marker. */
  live?: boolean;
  className?: string;
}) {
  const { tr, lang } = useI18n();
  const [filter, setFilter] = useState<Filter>('all');
  const listRef = useRef<HTMLOListElement>(null);
  const stickToEnd = useRef(true);

  const shown = useMemo(() => {
    const kinds = FILTER_KINDS[filter];
    return kinds ? events.filter((e) => kinds.includes(e.kind)) : events;
  }, [events, filter]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: events.length, decisions: 0, handoffs: 0, tools: 0 };
    for (const e of events) {
      for (const f of ['decisions', 'handoffs', 'tools'] as const) if (FILTER_KINDS[f]!.includes(e.kind)) c[f] += 1;
    }
    return c;
  }, [events]);

  // Follow new lines as they arrive, unless the reader has scrolled up to read older ones.
  useEffect(() => {
    const el = listRef.current;
    if (el && stickToEnd.current) el.scrollTop = el.scrollHeight;
  }, [shown.length, working, workingText]);

  function name(s: Speaker, actorName: string | null = null): string {
    if (s === 'user') return actorName ?? tr('You');
    if (s === 'system') return 'BidForge';
    return tr(PIPELINE_AGENTS[s].titleEn);
  }

  const filters: Array<{ key: Filter; label: string }> = [
    { key: 'all', label: tr('All') },
    { key: 'decisions', label: tr('Decisions') },
    { key: 'handoffs', label: tr('Discussion') },
    { key: 'tools', label: tr('Tools and models') },
  ];

  return (
    <section aria-labelledby="agent-activity-title" className={cx('rounded-lg border border-line bg-slate-50/60', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-2 min-w-0">
          <ListChecks className="w-4 h-4 shrink-0 text-brand-700" aria-hidden="true" />
          <h3 id="agent-activity-title" className="text-sm font-semibold text-slate-900">
            {tr('Agent activity')}
            <ArabicTitle>سجل نشاط الوكلاء</ArabicTitle>
          </h3>
          {live && (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">
              <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              {tr('Live')}
            </span>
          )}
        </div>
        <div role="group" aria-label={tr('Show')} className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cx(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                filter === f.key ? 'bg-brand-50 text-brand-800 ring-brand-300' : 'bg-surface text-slate-600 ring-line hover:text-slate-900'
              )}
            >
              {f.label}
              <span className="nums text-slate-500">{tr('{0}', counts[f.key])}</span>
            </button>
          ))}
        </div>
      </div>

      {models && models.length > 0 && (
        <div className="border-b border-line px-3 py-2 sm:px-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{tr('Models in this run')}</p>
          <ul className="mt-1 grid grid-cols-1 gap-1 md:grid-cols-3" aria-label={tr('Models in this run')}>
            {models.map(({ agent, m }) => (
              <li key={agent} className="min-w-0">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900">
                  {AGENT_ICON[agent]}
                  {tr(PIPELINE_AGENTS[agent].titleEn)}
                </span>
                <AgentModelLine m={m} tr={tr} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {shown.length === 0 && !working && !workingText ? (
        <p className="px-4 py-8 text-center text-sm text-slate-500">
          {events.length === 0
            ? tr('Nothing yet. Run the agents and each step they take shows here as it happens.')
            : tr('Nothing of this kind in this run.')}
        </p>
      ) : (
        <ol
          ref={listRef}
          role="log"
          aria-live="polite"
          aria-label={tr('Agent activity')}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickToEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
          className="max-h-[28rem] overflow-y-auto divide-y divide-line"
        >
          {shown.map((e) => (
            <li key={e.seq} className={cx('px-3 py-2.5 sm:px-4', e.kind === 'error' && 'bg-red-50/50')}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <time dateTime={e.createdAt} className="nums shrink-0 text-slate-500">
                  {timeOf(e.createdAt, lang)}
                </time>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                  {isAgent(e.actor) ? AGENT_ICON[e.actor] : e.actor === 'user' ? <UserRound className="w-3.5 h-3.5" aria-hidden="true" /> : <Bot className="w-3.5 h-3.5" aria-hidden="true" />}
                  {name(e.actor, e.actorName)}
                </span>
                {e.target && e.target !== e.actor && (
                  <span className="inline-flex items-center gap-1 text-slate-600">
                    <ArrowRight className="w-3 h-3 rtl:-scale-x-100" aria-label={tr('to')} />
                    {name(e.target)}
                  </span>
                )}
                <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', KIND_STYLE[e.kind])}>
                  {KIND_ICON[e.kind]}
                  {kindLabel(e.kind, tr)}
                </span>
              </div>
              <p dir="auto" className="mt-1 text-[13px] leading-relaxed text-slate-800 break-words">
                {tr(e.text, ...e.args)}
              </p>
            </li>
          ))}
          {(working || workingText) && (
            <li className="px-3 py-2.5 sm:px-4">
              <p className="flex items-center gap-2 text-[13px] text-slate-600">
                <span className="pulse-dot h-2 w-2 rounded-full bg-brand-500" aria-hidden="true" />
                {workingText ?? (working ? tr('{0} is working…', tr(PIPELINE_AGENTS[working].titleEn)) : null)}
              </p>
            </li>
          )}
        </ol>
      )}
    </section>
  );
}
