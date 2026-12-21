'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bot, FileSearch, MessagesSquare, PenLine, Play, ShieldCheck, Square } from 'lucide-react';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import {
  PIPELINE_AGENTS,
  PIPELINE_AGENT_KEYS,
  RULES_MODEL_ID,
  countTurns,
  riskQuestionNote,
  type DiscussionMessage,
  type PipelineAgentKey,
  type PipelineAgentView,
  type PipelineFactKey,
  type PipelineRunView,
  type Speaker,
} from '@/lib/bid-agent/pipeline';
import type { AgentFinding } from '@/lib/bid-agent/steps';
import { Alert } from '../ui/Alert';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { CheckboxField, SelectField, TextAreaField } from '../ui/FormField';
import { TabPanel, Tabs } from '../ui/Tabs';
import { cx } from '../ui/cx';
import { TenderAssistantPanel } from './TenderAssistantPanel';
import { AgentActivityBox } from './AgentActivityBox';
import { AgentModelLine, agentModelString, modelTextFromInfo, modelTextFromRun } from './AgentModelLine';
import type { AgentModelInfo } from '@/lib/ai/providers';
import type { PipelineState } from './usePipeline';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from '@/components/ui/ArabicTitle';

const AGENT_ICONS: Record<PipelineAgentKey, React.ReactNode> = {
  tender_analyst: <FileSearch className="w-4 h-4" aria-hidden="true" />,
  proposal_writer: <PenLine className="w-4 h-4" aria-hidden="true" />,
  compliance_reviewer: <ShieldCheck className="w-4 h-4" aria-hidden="true" />,
};

const STATUS_TEXT: Record<PipelineAgentView['status'], string> = {
  idle: 'Waiting',
  proposed: 'Ready for you',
  accepted: 'Accepted',
  skipped: 'Skipped',
  failed: 'Did not finish',
};
const STATUS_TONE: Record<PipelineAgentView['status'], Tone> = {
  idle: 'neutral',
  proposed: 'brand',
  accepted: 'success',
  skipped: 'neutral',
  failed: 'danger',
};
const FINDING_TONES: Record<AgentFinding['severity'], string> = {
  blocker: 'text-red-700',
  warning: 'text-amber-800',
  info: 'text-slate-700',
  ok: 'text-emerald-700',
};

export function speakerName(s: Speaker): string {
  if (s === 'user') return 'You';
  if (s === 'system') return 'BidForge';
  return PIPELINE_AGENTS[s].titleEn;
}


function Findings({ findings }: { findings: AgentFinding[] }) {
  const { tr } = useI18n();
  if (findings.length === 0) return null;
  return (
    <ul className="space-y-1 text-[13px]">
      {findings.slice(0, 8).map((f, idx) => (
        <li key={idx} className={FINDING_TONES[f.severity]}>
          {tr(f.text)}
        </li>
      ))}
    </ul>
  );
}

function ProgressBar({ agent, running }: { agent: PipelineAgentView | undefined; running: boolean }) {
  const { tr } = useI18n();
  const status = agent?.status ?? 'idle';
  const pct = running ? 60 : status === 'idle' ? 0 : 100;
  const color =
    status === 'accepted'
      ? 'bg-emerald-500'
      : status === 'failed'
        ? 'bg-red-500'
        : status === 'skipped'
          ? 'bg-slate-400'
          : 'bg-linear-to-r from-accent to-accent-2';
  const label = agent ? PIPELINE_AGENTS[agent.key].titleEn : '';
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
        <span className="truncate">{label}</span>
        <span className="nums shrink-0 whitespace-nowrap">{running ? tr('Working…') : tr(STATUS_TEXT[status])}</span>
      </div>
      <div
        className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"
        role="progressbar"
        aria-label={tr('{0} progress', label)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className={cx('h-full rounded-full transition-all duration-500', color, running && 'animate-pulse')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

interface CardProps {
  agentKey: PipelineAgentKey;
  agent: PipelineAgentView | undefined;
  run: PipelineRunView | null;
  models: PipelineState['models'];
  /** The key and model this agent uses when the run uses the AI keys. */
  agentModel: AgentModelInfo | undefined;
  model: string;
  onModel: (m: string) => void;
  running: boolean;
  busy: boolean;
  canRun: boolean;
  onRun: () => void;
  onDecide: (action: 'accept' | 'skip', body: { note: string; applyFacts: PipelineFactKey[]; draftSections: string[] }) => void;
}

function AgentCard({ agentKey, agent, run, models, agentModel, model, onModel, running, busy, canRun, onRun, onDecide }: CardProps) {
  const { tr, bi, lang } = useI18n();
  const info = PIPELINE_AGENTS[agentKey];
  const output = agent?.output ?? null;
  const facts = output?.facts ?? [];
  const sections = output?.sections ?? [];
  const [selectedFacts, setSelectedFacts] = useState<Set<PipelineFactKey>>(new Set());
  const [selectedSections, setSelectedSections] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');

  // New proposal: tick facts that differ from what is saved, and empty sections.
  const ranAt = agent?.ranAt ?? null;
  useEffect(() => {
    setSelectedFacts(new Set(facts.filter((f) => f.current !== f.display).map((f) => f.key)));
    setSelectedSections(new Set(sections.filter((s) => s.empty).slice(0, 25).map((s) => s.sectionKey)));
    setNote('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ranAt]);

  const proposed = agent?.status === 'proposed';
  const decided = agent?.status === 'accepted' || agent?.status === 'skipped';
  const runOpen = run?.status === 'in_progress';
  const selectId = `pipeline-model-${agentKey}`;

  return (
    <article
      aria-labelledby={`pipeline-${agentKey}-title`}
      className={cx(
        'flex flex-col rounded-card border bg-surface p-4 shadow-card',
        running ? 'border-brand-300 ring-2 ring-brand-200' : proposed ? 'border-brand-200' : 'border-line'
      )}
    >
      {/* Wraps instead of overlapping: in a narrow column the status badge moves under the name. */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-[9rem] flex-1">
          <span className="mt-0.5 shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200">
            {AGENT_ICONS[agentKey]}
          </span>
          <h3 id={`pipeline-${agentKey}-title`} className="text-sm font-semibold text-slate-900">
            {bi(info.titleEn, info.titleAr)}
            <ArabicTitle>{info.titleAr}</ArabicTitle>
          </h3>
        </div>
        {running ? (
          <Badge tone="success" dot>
            {tr('LIVE')}
          </Badge>
        ) : (
          <Badge tone={STATUS_TONE[agent?.status ?? 'idle']} dot>
            {tr(STATUS_TEXT[agent?.status ?? 'idle'])}
          </Badge>
        )}
      </div>

      <p className="mt-2 text-[13px] text-slate-700">{info.purpose}</p>
      <ul className="mt-2 space-y-1 text-xs text-slate-600 list-disc ps-4">
        {info.does.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="min-w-[10rem] flex-1">
          <SelectField
            id={selectId}
            label={tr('Model')}
            value={model}
            disabled={!canRun || busy || decided}
            onChange={(e) => onModel(e.target.value)}
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === RULES_MODEL_ID ? tr(m.label) : agentModelString(modelTextFromInfo(agentModel), tr)}
              </option>
            ))}
          </SelectField>
        </div>
        {canRun && (
          <Button
            size="sm"
            variant={agent?.status === 'idle' || !agent ? 'primary' : 'secondary'}
            loading={running}
            disabled={busy || decided}
            onClick={onRun}
            icon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {agent && agent.status !== 'idle' && !decided ? tr('Run again') : info.runLabel}
          </Button>
        )}
      </div>

      {output && (
        <div className="mt-4 space-y-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {modelTextFromRun(agent) && <AgentModelLine m={modelTextFromRun(agent)!} tr={tr} />}
            {output.wording === 'model' && <Badge tone="brand">{tr('Worded by the AI model')}</Badge>}
          </div>
          <p className="text-[13px] text-slate-800">{tr(output.summary)}</p>
          <Findings findings={output.findings} />

          {agentKey === 'tender_analyst' && facts.length > 0 && (
            <fieldset className="space-y-2" disabled={!proposed || !canRun}>
              <legend className="text-[13px] font-medium text-slate-800">{tr('Facts found, with their page')}</legend>
              {facts.map((f) => {
                const dated = /^\d{4}-\d{2}-\d{2}$/.test(String(f.value)) ? formatDualDate(String(f.value), lang) : null;
                return (
                  <CheckboxField
                    key={f.key}
                    label={`${tr(f.label)}: ${dated ?? f.display}${f.current && f.current !== f.display ? tr(' (saved: {0})', f.current) : ''}`}
                    hint={tr('{0}, page {1} · {2} confidence', f.evidence.fileName, f.evidence.page, f.confidence)}
                    checked={selectedFacts.has(f.key)}
                    onChange={(e) => {
                      const next = new Set(selectedFacts);
                      if (e.target.checked) next.add(f.key);
                      else next.delete(f.key);
                      setSelectedFacts(next);
                    }}
                  />
                );
              })}
            </fieldset>
          )}

          {agentKey === 'tender_analyst' && (output.risks?.length ?? 0) + (output.questions?.length ?? 0) > 0 && (
            <p className="text-xs text-slate-600">
              {riskQuestionNote(output.risks?.length ?? 0, output.questions?.length ?? 0)}
            </p>
          )}

          {agentKey === 'proposal_writer' && (
            <>
              {output.pricing && (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-2.5 text-xs">
                  <dt className="text-slate-500">{tr('BOQ lines')}</dt>
                  <dd className="nums text-slate-800">{output.pricing.lineCount}</dd>
                  <dt className="text-slate-500">{tr('VAT')}</dt>
                  <dd className="nums text-slate-800">{output.pricing.vatRatePct ? `${output.pricing.vatRatePct}%` : tr('Not set')}</dd>
                  <dt className="text-slate-500">{tr('Total with VAT')}</dt>
                  <dd className="nums text-slate-800">
                    {output.pricing.hidden ? tr('Hidden for your role') : `${output.pricing.total} ${output.pricing.currency}`}
                  </dd>
                </dl>
              )}
              {sections.length > 0 && (
                <fieldset className="space-y-2" disabled={!proposed || !canRun}>
                  <legend className="text-[13px] font-medium text-slate-800">{tr('Sections to draft')}</legend>
                  {sections.map((s) => (
                    <CheckboxField
                      key={s.sectionKey}
                      label={`${s.title}${s.empty ? '' : tr(' (has text)')}`}
                      hint={
                        [
                          s.documentType === 'technical' ? 'Technical' : 'Financial',
                          s.openRequirements.length > 0 ? `${s.openRequirements.length} open requirements` : null,
                          s.matches.length > 0 ? `Sources: ${s.matches.map((m) => m.title).join(', ')}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      }
                      checked={selectedSections.has(s.sectionKey)}
                      onChange={(e) => {
                        const next = new Set(selectedSections);
                        if (e.target.checked) next.add(s.sectionKey);
                        else next.delete(s.sectionKey);
                        setSelectedSections(next);
                      }}
                    />
                  ))}
                </fieldset>
              )}
            </>
          )}

          {agentKey === 'compliance_reviewer' && (
            <>
              {output.matrix && (
                <dl className="grid grid-cols-3 gap-2 text-center">
                  {(
                    [
                      ['Addressed', output.matrix.addressed, 'text-emerald-700'],
                      ['Partly', output.matrix.partial, 'text-amber-800'],
                      ['Missing', output.matrix.missing, 'text-red-700'],
                    ] as const
                  ).map(([label, n, tone]) => (
                    <div key={label} className="rounded-lg bg-slate-50 p-2">
                      <dt className="text-xs text-slate-500">{label}</dt>
                      <dd className={cx('text-lg font-semibold nums', tone)}>{n}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {output.fixes && output.fixes.length > 0 && (
                <div>
                  <p className="text-[13px] font-medium text-slate-800">{tr('Suggested fixes')}</p>
                  <ol className="mt-1 space-y-1 list-decimal ps-5 text-[13px] text-slate-700">
                    {output.fixes.slice(0, 6).map((f, i) => (
                      <li key={i}>{tr(f.text)}</li>
                    ))}
                  </ol>
                </div>
              )}
            </>
          )}

          {agent?.note && <p className="text-xs text-slate-500">{tr('Your note:')} {agent.note}</p>}

          {proposed && canRun && runOpen && (
            <div className="space-y-2">
              <TextAreaField label={tr('Note (optional)')} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDecide('skip', { note, applyFacts: [], draftSections: [] })}>
                  {tr('Skip')}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  onClick={() => onDecide('accept', { note, applyFacts: [...selectedFacts], draftSections: [...selectedSections] })}
                >
                  {agentKey === 'tender_analyst' && selectedFacts.size > 0
                    ? tr('Save {0} and accept', selectedFacts.size)
                    : agentKey === 'proposal_writer' && selectedSections.size > 0
                      ? tr('Draft {0} and accept', selectedSections.size)
                      : tr('Accept')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function DiscussionTrace({ messages }: { messages: DiscussionMessage[] }) {
  const { tr } = useI18n();
  if (messages.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-slate-500">
        {tr('No inter-agent messages yet. Run an agent or ask a question to start the trace.')}
      </p>
    );
  }
  return (
    <ol className="space-y-2.5" aria-label={tr('Messages between the agents')}>
      {messages.map((m) => (
        <li key={m.seq} className={cx('rounded-lg border p-3', m.from === 'user' ? 'border-brand-200 bg-brand-50/60' : 'border-line')}>
          <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-600">
            <span className="text-slate-900">{speakerName(m.from)}</span>
            <ArrowRight className="w-3 h-3 rtl:-scale-x-100" aria-label={tr('to')} />
            <span>{speakerName(m.to)}</span>
          </p>
          <p dir="auto" className="mt-1 text-[13px] text-slate-800">
            {tr(m.text)}
          </p>
        </li>
      ))}
    </ol>
  );
}

/**
 * The three-agent pipeline: Tender Analyst, Proposal Writer and Compliance Reviewer. Each agent
 * proposes and explains its work to the next one; nothing is saved until a person accepts it.
 * The agents never send, submit, export or change prices.
 */
export function PipelinePanel({
  bidId,
  pipeline,
  canRun,
  canDraft,
  onDrafted,
}: {
  bidId: string;
  pipeline: PipelineState;
  canRun: boolean;
  canDraft: boolean;
  onDrafted: () => Promise<unknown>;
}) {
  const { tr } = useI18n();
  const { run, models, modelNote, agentModels, loaded, error, setRun, setError, reload } = pipeline;
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState<PipelineAgentKey | null>(null);
  const [together, setTogether] = useState(false);
  const [tab, setTab] = useState<'discussion' | 'chat'>('discussion');
  const [modelFor, setModelFor] = useState<Record<PipelineAgentKey, string>>({
    tender_analyst: RULES_MODEL_ID,
    proposal_writer: RULES_MODEL_ID,
    compliance_reviewer: RULES_MODEL_ID,
  });

  // The AI keys are the natural default once an agent can use them; built-in rules otherwise. After a
  // run, each agent's selector shows what it last ran with.
  const aiOption = models.find((m) => m.id !== RULES_MODEL_ID)?.id ?? null;
  useEffect(() => {
    setModelFor((prev) => {
      const next = { ...prev };
      for (const k of PIPELINE_AGENT_KEYS) {
        const a = run?.agents.find((x) => x.key === k);
        if (a && a.status !== 'idle') next[k] = a.model !== RULES_MODEL_ID && aiOption ? aiOption : RULES_MODEL_ID;
        else if (!models.some((m) => m.id === next[k]) || (next[k] === RULES_MODEL_ID && aiOption)) next[k] = aiOption ?? RULES_MODEL_ID;
      }
      return next;
    });
  }, [run, models, aiOption]);

  // While an agent works, read the run again so its steps show in the activity box as they happen.
  // A poll answer only replaces what is on screen when it is the same run and holds more steps,
  // so a late answer can never undo the agent's finished result.
  const latestRun = useRef(run);
  latestRun.current = run;
  useEffect(() => {
    if (!working && !together) return;
    const timer = setInterval(() => {
      void fetch(`/api/bids/${bidId}/pipeline`)
        .then((res) => (res.ok ? (res.json() as Promise<{ run: PipelineRunView | null }>) : null))
        .then((json) => {
          const now = latestRun.current;
          if (json?.run && now && json.run.id === now.id && json.run.activity.length > now.activity.length) setRun(json.run);
        })
        .catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [working, together, bidId, setRun]);

  const agentOf = (key: PipelineAgentKey) => run?.agents.find((a) => a.key === key);
  const turns = useMemo(() => countTurns(run?.messages ?? []), [run]);

  async function post(url: string, body: unknown): Promise<PipelineRunView | null> {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as { run?: PipelineRunView; error?: string } | null;
    if (!res.ok || !json?.run) {
      setError(json?.error ?? tr('The agent could not continue. Try again.'));
      if (res.status === 409) void reload();
      return null;
    }
    setRun(json.run);
    return json.run;
  }

  async function ensureRun(): Promise<PipelineRunView | null> {
    if (run && run.status === 'in_progress') return run;
    return post(`/api/bids/${bidId}/pipeline`, {});
  }

  async function runAgent(key: PipelineAgentKey, current?: PipelineRunView | null): Promise<PipelineRunView | null> {
    const r = current ?? (await ensureRun());
    if (!r) return null;
    setWorking(key);
    try {
      return await post(`/api/bids/${bidId}/pipeline/${r.id}/agents/${key}`, { action: 'run', model: modelFor[key] });
    } finally {
      setWorking(null);
    }
  }

  async function guarded(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError(tr('The agent could not continue. Check your connection and try again.'));
    } finally {
      setBusy(false);
      setWorking(null);
    }
  }

  const runAll = () =>
    guarded(async () => {
      let r = await ensureRun();
      if (!r) return;
      // A run nobody has worked on yet: the three agents work together and discuss.
      if (r.agents.every((a) => a.status === 'idle' || a.status === 'failed')) {
        setTogether(true);
        try {
          await post(`/api/bids/${bidId}/pipeline/${r.id}/discuss`, { model: modelFor.tender_analyst });
        } finally {
          setTogether(false);
        }
        setTab('discussion');
        return;
      }
      // A run already under way: the agents still waiting do their part.
      for (const key of PIPELINE_AGENT_KEYS) {
        if (!r) return;
        const a = r.agents.find((x) => x.key === key);
        if (a && (a.status === 'accepted' || a.status === 'skipped' || a.status === 'proposed')) continue;
        r = await runAgent(key, r);
      }
      setTab('discussion');
    });

  const decide = (key: PipelineAgentKey, action: 'accept' | 'skip', body: { note: string; applyFacts: PipelineFactKey[]; draftSections: string[] }) =>
    guarded(async () => {
      if (!run) return;
      const next = await post(`/api/bids/${bidId}/pipeline/${run.id}/agents/${key}`, {
        action,
        note: body.note,
        applyFacts: key === 'tender_analyst' ? body.applyFacts : [],
        draftSections: key === 'proposal_writer' ? body.draftSections : [],
      });
      if (!next) return;
      if (action === 'accept' && key === 'proposal_writer' && body.draftSections.length > 0 && canDraft) {
        const plans = run.agents.find((a) => a.key === 'proposal_writer')?.output?.sections ?? [];
        for (const docType of ['technical', 'commercial'] as const) {
          const keys = plans.filter((s) => s.documentType === docType && body.draftSections.includes(s.sectionKey)).map((s) => s.sectionKey);
          for (let i = 0; i < keys.length; i += 25) {
            const res = await fetch(`/api/bids/${bidId}/draft-runs`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ documentType: docType, sectionKeys: keys.slice(i, i + 25) }),
            });
            if (!res.ok) {
              setError(tr('The plan was accepted, but some sections could not be drafted. Draft them from the proposal page.'));
              break;
            }
          }
        }
        await onDrafted();
      } else if (action === 'accept' && key === 'tender_analyst' && body.applyFacts.length > 0) {
        await onDrafted();
      }
    });

  const stop = () =>
    guarded(async () => {
      if (!run) return;
      const res = await fetch(`/api/bids/${bidId}/pipeline/${run.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => null)) as { run?: PipelineRunView; error?: string } | null;
      if (!res.ok || !json?.run) setError(json?.error ?? tr('The pipeline could not be stopped.'));
      else setRun(json.run);
    });

  const inProgress = run?.status === 'in_progress';

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200">
            <Bot className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 tracking-tight">
              {tr('AI agent pipeline')}
              <ArabicTitle>مسار الوكلاء الذكيين</ArabicTitle>
            </h2>
            <p className="mt-1 text-sm text-slate-600 max-w-[70ch]">
              {tr('The three agents work at the same time and discuss each other’s points before each one proposes. Nothing is saved until you accept it. They never submit, send or change prices.')}
            </p>
          </div>
        </div>
      </div>

      <section aria-label={tr('Auto-run pipeline')} className="@container rounded-lg border border-line bg-slate-50/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] font-medium text-slate-800">
            {tr('Auto-run pipeline')} <span className="text-slate-500">{tr('· 3 agents together')}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {inProgress && canRun && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void stop()} icon={<Square className="w-3.5 h-3.5" aria-hidden="true" />}>
                {tr('Stop')}
              </Button>
            )}
            {canRun && (
              <Button size="sm" variant="primary" loading={busy && working !== null} disabled={busy} onClick={() => void runAll()} icon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}>
                {inProgress ? tr('Run pipeline') : run ? tr('Start a new run') : tr('Run pipeline')}
              </Button>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-col @2xl:flex-row gap-3">
          {PIPELINE_AGENT_KEYS.map((k) => (
            <ProgressBar
              key={k}
              agent={agentOf(k) ?? ({ key: k, status: 'idle' } as PipelineAgentView)}
              running={working === k || (together && (agentOf(k)?.status ?? 'idle') === 'idle')}
            />
          ))}
        </div>
      </section>

      {error && <Alert tone="danger">{error}</Alert>}
      {modelNote && <p className="text-xs text-slate-500">{tr(modelNote)}</p>}
      {!loaded && <p className="text-sm text-slate-500">{tr('Loading…')}</p>}
      {loaded && !canRun && !run && <p className="text-sm text-slate-600">{tr('No pipeline run yet. A bid owner can start one.')}</p>}
      {run?.status === 'cancelled' && <p className="text-sm text-slate-600">{tr('This run was stopped. Start a new run to go again.')}</p>}
      {run?.status === 'completed' && <p className="text-sm text-emerald-700">{tr('All three agents are done for this run.')}</p>}

      {/* Sized by the panel's own width, not the screen's: on wide screens the panel sits between the
          sidebar and Bid intelligence, so three cards side by side only fit when the panel itself is wide. */}
      <div className="@container">
        <div className="grid gap-4 @3xl:grid-cols-3">
          {PIPELINE_AGENT_KEYS.map((k) => (
            <AgentCard
              key={`${run?.id ?? 'none'}-${k}`}
              agentKey={k}
              agent={agentOf(k)}
              run={run}
              models={models.length > 0 ? models : [{ id: RULES_MODEL_ID, label: tr('Built-in rules (no model)') }]}
              agentModel={agentModels.find((i) => i.agent === k)}
              model={modelFor[k]}
              onModel={(m) => setModelFor((prev) => ({ ...prev, [k]: m }))}
              running={working === k}
              busy={busy}
              canRun={canRun}
              onRun={() => void guarded(async () => void (await runAgent(k)))}
              onDecide={(action, body) => void decide(k, action, body)}
            />
          ))}
        </div>
      </div>

      <div>
        <Tabs
          idBase="pipeline-trace"
          label={tr('Agent conversation')}
          value={tab}
          onChange={setTab}
          items={[
            {
              key: 'discussion',
              label: tr('Agent discussion'),
              icon: <MessagesSquare className="w-4 h-4" aria-hidden="true" />,
              badge: <Badge tone="neutral">{tr('{0, plural, one {# TURN} other {# TURNS}}', turns)}</Badge>,
            },
            { key: 'chat', label: tr('User chat') },
          ]}
        />
        <TabPanel idBase="pipeline-trace" tabKey="discussion" active={tab === 'discussion'} className="pt-4">
          <DiscussionTrace messages={run?.messages ?? []} />
        </TabPanel>
        <TabPanel idBase="pipeline-trace" tabKey="chat" active={tab === 'chat'} className="pt-4">
          {canDraft ? (
            <TenderAssistantPanel bidId={bidId} />
          ) : (
            <p className="text-sm text-slate-600">{tr('Your role can read the trace but cannot ask the assistant.')}</p>
          )}
        </TabPanel>
      </div>

      <AgentActivityBox
        models={PIPELINE_AGENT_KEYS.map((k) => ({
          agent: k,
          m: modelTextFromRun(agentOf(k)) ?? (modelFor[k] === RULES_MODEL_ID ? modelTextFromInfo(null) : modelTextFromInfo(agentModels.find((i) => i.agent === k))),
        }))}
        events={run?.activity ?? []}
        working={working}
        workingText={together ? tr('The three agents are working and discussing…') : null}
        live={busy && (working !== null || together)}
      />
    </Card>
  );
}
