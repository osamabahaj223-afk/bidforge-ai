'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bot, CheckCircle2, CircleSlash, FileSearch, PenLine, Play, ShieldCheck, Square } from 'lucide-react';
import {
  PIPELINE_AGENTS,
  PIPELINE_AGENT_KEYS,
  RULES_MODEL_ID,
  type ModelOption,
  type PipelineAgentKey,
  type PipelineAgentView,
  type PipelineRunView,
} from '@/lib/bid-agent/pipeline';
import type { AgentModelInfo } from '@/lib/ai/providers';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from './ui/ArabicTitle';
import { Alert } from './ui/Alert';
import { Badge, type Tone } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { SelectField } from './ui/FormField';
import { cx } from './ui/cx';
import { AgentActivityBox } from './bid/AgentActivityBox';
import { AgentModelLine, modelTextFromInfo, modelTextFromRun } from './bid/AgentModelLine';
import { AssignmentCard, KeysCard, type AiKeysState } from './AiKeysCards';
import { PageHeader } from './ui/PageHeader';

export interface AiDashboardBid {
  id: string;
  title: string;
  customer_name: string;
}

const AGENT_ICONS: Record<PipelineAgentKey, React.ReactNode> = {
  tender_analyst: <FileSearch className="w-4 h-4" aria-hidden="true" />,
  proposal_writer: <PenLine className="w-4 h-4" aria-hidden="true" />,
  compliance_reviewer: <ShieldCheck className="w-4 h-4" aria-hidden="true" />,
};

const STATUS_TONE: Record<PipelineAgentView['status'], Tone> = {
  idle: 'neutral',
  proposed: 'brand',
  accepted: 'success',
  skipped: 'neutral',
  failed: 'danger',
};

function statusText(status: PipelineAgentView['status'], tr: (k: string) => string): string {
  switch (status) {
    case 'proposed':
      return tr('Ready for you');
    case 'accepted':
      return tr('Accepted');
    case 'skipped':
      return tr('Skipped');
    case 'failed':
      return tr('Did not finish');
    default:
      return tr('Waiting');
  }
}

/** One line of the "what the agents can use" list. */
function GateRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex items-start gap-2.5 py-2">
      {ok ? (
        <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
      ) : (
        <CircleSlash className="mt-0.5 w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
      )}
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">{label}</p>
        <p className="text-xs text-slate-600">{detail}</p>
      </div>
    </li>
  );
}

function GateCard({ state, models }: { state: AiKeysState; models: ModelOption[] }) {
  const { tr } = useI18n();
  const { gate, keys } = state;
  const readable = keys.filter((k) => k.readable);
  const connected = models.find((m) => m.id !== RULES_MODEL_ID);
  return (
    <Card className="space-y-3">
      <CardHeader
        icon={<Bot className="w-4 h-4" aria-hidden="true" />}
        title={
          <>
            {tr('What the agents can use')}
            <ArabicTitle>ما يستطيع الوكلاء استخدامه</ArabicTitle>
          </>
        }
        description={tr('A model is used only when every check below is green. Otherwise the agents work with the built-in rules.')}
      />
      <ul className="divide-y divide-line">
        <GateRow
          ok={readable.length > 0}
          label={tr('Provider keys')}
          detail={keys.length > 0 ? tr('{0, plural, one {# key saved.} other {# keys saved.}}', keys.length) : tr('No key saved.')}
        />
        <GateRow
          ok={gate.serverAllowsExternal}
          label={tr('Server allows external AI')}
          detail={gate.serverAllowsExternal ? tr('On by default on this server.') : tr('Switched off by AI_ALLOW_EXTERNAL_INFERENCE=false. Remove that line from the .env file and restart BidForge.')}
        />
        <GateRow
          ok={gate.workspaceAllowsExternal}
          label={tr('Workspace allows external AI')}
          detail={gate.workspaceAllowsExternal ? tr('An admin allowed it.') : tr('An admin ticks the box under “Which key each agent uses”.')}
        />
        <GateRow
          ok={!gate.ksaOnly && gate.noticeConfirmed !== false}
          label={tr('Data may leave Saudi Arabia')}
          detail={
            gate.ksaOnly
              ? tr('Data location is set to Saudi Arabia only in Administration.')
              : gate.noticeConfirmed === false
                ? tr('An admin confirms the notice about sending data outside Saudi Arabia by saving the box ticked.')
                : tr('An admin confirmed the notice about sending data outside Saudi Arabia.')
          }
        />
        <GateRow ok={!gate.killSwitch} label={tr('AI switched on')} detail={gate.killSwitch ? tr('The AI kill switch is on in Settings.') : tr('The kill switch is off.')} />
      </ul>
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">
        {connected ? (
          <>
            {tr('Agents can use:')}{' '}
            <span dir="ltr" className="font-mono text-[13px] font-medium">
              {tr(connected.label)}
            </span>
          </>
        ) : (
          tr('Agents use the built-in rules for now.')
        )}
      </p>
    </Card>
  );
}

/**
 * The AI dashboard: the workspace's own AI provider key, the three agents running together on a
 * bid (multi-agent mode) and, below them, the activity log of everything they do.
 */
export function AiDashboardClient({
  bids,
  isAdmin,
  canRun,
  initialKeys,
}: {
  bids: AiDashboardBid[];
  isAdmin: boolean;
  canRun: boolean;
  initialKeys: AiKeysState;
}) {
  const { tr } = useI18n();
  const [keysState, setKeysState] = useState(initialKeys);
  const [bidId, setBidId] = useState(bids[0]?.id ?? '');
  const [run, setRun] = useState<PipelineRunView | null>(null);
  const [models, setModels] = useState<ModelOption[]>([{ id: RULES_MODEL_ID, label: 'Built-in rules (no model)' }]);
  const [modelNote, setModelNote] = useState<string | null>(null);
  const [model, setModel] = useState(RULES_MODEL_ID);
  const [working, setWorking] = useState<PipelineAgentKey | null>(null);
  const [together, setTogether] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const runIdRef = useRef<string | null>(null);

  const load = useCallback(
    async (id: string, quiet = false) => {
      if (!id) return;
      if (!quiet) setLoading(true);
      try {
        const res = await fetch(`/api/bids/${id}/pipeline`);
        if (!res.ok) {
          if (!quiet) setError(tr('The agent pipeline could not be loaded.'));
          return;
        }
        const json = (await res.json()) as { run: PipelineRunView | null; models: ModelOption[]; modelNote: string | null; agentModels?: AgentModelInfo[] };
        if (quiet) {
          // A poll answer only replaces what is on screen when it is the same run and holds more
          // steps, so a late answer can never undo an agent's finished result.
          setRun((now) => (json.run && now && json.run.id === now.id && json.run.activity.length > now.activity.length ? json.run : now));
          return;
        }
        setRun(json.run);
        setModels(json.models?.length ? json.models : [{ id: RULES_MODEL_ID, label: 'Built-in rules (no model)' }]);
        setModelNote(json.modelNote ?? null);
        if (json.agentModels) setKeysState((prev) => ({ ...prev, agents: json.agentModels! }));
        if (!quiet) setError(null);
      } catch {
        if (!quiet) setError(tr('The agent pipeline could not be loaded. Check your connection and try again.'));
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [tr]
  );

  useEffect(() => {
    runIdRef.current = null;
    setRun(null);
    void load(bidId);
  }, [bidId, load]);

  // The connected model is the natural default once it exists; built-in rules otherwise.
  useEffect(() => {
    setModel((current) => (models.some((m) => m.id === current) && current !== RULES_MODEL_ID ? current : (models.find((m) => m.id !== RULES_MODEL_ID)?.id ?? RULES_MODEL_ID)));
  }, [models]);

  // While the agents work, read the run again every 1.5 seconds so their steps appear as they happen.
  useEffect(() => {
    if ((!working && !together) || !bidId) return;
    const timer = setInterval(() => void load(bidId, true), 1500);
    return () => clearInterval(timer);
  }, [working, together, bidId, load]);

  async function post(url: string, body: unknown): Promise<PipelineRunView | null> {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as { run?: PipelineRunView; error?: string } | null;
    if (!res.ok || !json?.run) {
      setError(tr(json?.error ?? 'The agent could not continue. Try again.'));
      if (res.status === 409) void load(bidId);
      return null;
    }
    runIdRef.current = json.run.id;
    setRun(json.run);
    return json.run;
  }

  // A run nobody has worked on yet can be used as it is; otherwise the agents get a fresh run.
  const fresh = run?.status === 'in_progress' && run.agents.every((a) => a.status === 'idle' || a.status === 'failed');

  async function runTogether() {
    if (!bidId) return;
    setBusy(true);
    setError(null);
    try {
      const r: PipelineRunView | null = fresh ? run : await post(`/api/bids/${bidId}/pipeline`, {});
      if (!r) return;
      runIdRef.current = r.id;
      setTogether(true);
      await post(`/api/bids/${bidId}/pipeline/${r.id}/discuss`, { model });
    } catch {
      setError(tr('The agents could not continue. Check your connection and try again.'));
    } finally {
      setTogether(false);
      setWorking(null);
      setBusy(false);
    }
  }

  async function stop() {
    if (!run) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/pipeline/${run.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => null)) as { run?: PipelineRunView; error?: string } | null;
      if (!res.ok || !json?.run) setError(tr(json?.error ?? 'The pipeline could not be stopped.'));
      else setRun(json.run);
    } finally {
      setBusy(false);
    }
  }

  async function refreshModels(next: AiKeysState) {
    setKeysState(next);
    if (bidId) await load(bidId, false);
  }

  const agentOf = (k: PipelineAgentKey) => run?.agents.find((a) => a.key === k);
  const proposed = run?.agents.filter((a) => a.status === 'proposed').length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Bot className="w-6 h-6" aria-hidden="true" />}
        eyebrow={tr('AI agents')}
        title={
          <>
            {tr('AI dashboard')}
            <ArabicTitle>لوحة الذكاء الاصطناعي</ArabicTitle>
          </>
        }
        description={tr('Save your AI keys, choose which key and model each agent uses, run the three agents together on a bid, and follow every step they take in the activity box below.')}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <KeysCard isAdmin={isAdmin} state={keysState} onChange={(s) => void refreshModels(s)} />
        <GateCard state={keysState} models={models} />
      </div>
      <AssignmentCard isAdmin={isAdmin} state={keysState} onChange={(s) => void refreshModels(s)} />

      <Card className="space-y-5">
        <CardHeader
          icon={<Bot className="w-4 h-4" aria-hidden="true" />}
          title={
            <>
              {tr('Multi-agent mode')}
              <ArabicTitle>وضع الوكلاء المتعددين</ArabicTitle>
            </>
          }
          description={tr('The Tender Analyst, the Proposal Writer and the Compliance Reviewer work on the task at the same time, then discuss: each says what it found, answers the others’ points, and they agree the next steps. Each one only proposes: nothing is saved until a person accepts it, and they never submit, send or change prices.')}
        />

        {bids.length === 0 ? (
          <p className="text-sm text-slate-600">{tr('There are no bids yet. Create one on the dashboard, then come back to run the agents.')}</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] lg:items-end">
              <SelectField label={tr('Bid')} value={bidId} onChange={(e) => setBidId(e.target.value)} disabled={busy}>
                {bids.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.customer_name ? `${b.title} · ${b.customer_name}` : b.title}
                  </option>
                ))}
              </SelectField>
              <SelectField label={tr('How the agents work')} value={model} onChange={(e) => setModel(e.target.value)} disabled={busy || !canRun}>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {tr(m.label)}
                  </option>
                ))}
              </SelectField>
              <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-1">
                {canRun && (
                  <Button variant="primary" loading={together} disabled={busy || loading || !bidId} onClick={() => void runTogether()} icon={<Play className="w-4 h-4" aria-hidden="true" />}>
                    {tr('Run the three agents together')}
                  </Button>
                )}
                {canRun && run?.status === 'in_progress' && (
                  <Button variant="ghost" disabled={busy} onClick={() => void stop()} icon={<Square className="w-4 h-4" aria-hidden="true" />}>
                    {tr('Stop')}
                  </Button>
                )}
              </div>
            </div>
            {modelNote && <p className="text-xs text-slate-500">{tr(modelNote)}</p>}
            {!canRun && <p className="text-sm text-slate-600">{tr('Your role can follow the agents but cannot start them.')}</p>}
            {error && <Alert tone="danger">{error}</Alert>}

            <ol className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] md:items-stretch" aria-label={tr('The three agents')}>
              {PIPELINE_AGENT_KEYS.map((k, idx) => {
                const a = agentOf(k);
                const status = a?.status ?? 'idle';
                const isWorking = working === k || (together && (!a || a.status === 'idle'));
                return (
                  <React.Fragment key={k}>
                    <li
                      className={cx(
                        'rounded-lg border p-3 min-w-0 transition-colors',
                        isWorking ? 'border-brand-400 bg-brand-50/50' : status === 'failed' ? 'border-red-200' : 'border-line'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 min-w-0 text-sm font-semibold text-slate-900">
                          <span className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-md bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200">
                            {AGENT_ICONS[k]}
                          </span>
                          <span className="truncate">{tr(PIPELINE_AGENTS[k].titleEn)}</span>
                        </span>
                        <Badge tone={isWorking ? 'brand' : STATUS_TONE[status]} dot>
                          {isWorking ? tr('Working…') : statusText(status, tr)}
                        </Badge>
                      </div>
                      <p dir="auto" className="mt-2 text-[13px] text-slate-700 line-clamp-4">
                        {a?.output ? tr(a.output.summary) : isWorking ? tr('Reading and checking…') : tr('Not run yet in this run.')}
                      </p>
                      <AgentModelLine
                        m={modelTextFromRun(a) ?? (model === RULES_MODEL_ID ? modelTextFromInfo(null) : modelTextFromInfo(keysState.agents.find((i) => i.agent === k)))}
                        tr={tr}
                        className="mt-2"
                      />
                    </li>
                    {idx < PIPELINE_AGENT_KEYS.length - 1 && (
                      <li aria-hidden="true" className="hidden md:flex items-center justify-center text-slate-400">
                        <ArrowRight className="w-4 h-4 rtl:-scale-x-100" />
                      </li>
                    )}
                  </React.Fragment>
                );
              })}
            </ol>

            {run && proposed > 0 && (
              <Alert tone="info">
                {tr('{0, plural, one {# agent has} other {# agents have}} proposed work that waits for a person.', proposed)}{' '}
                <Link href={`/bids/${bidId}#agents`} className="font-medium underline underline-offset-2">
                  {tr('Open the bid to accept or skip it')}
                </Link>
              </Alert>
            )}
            {run?.status === 'completed' && <p className="text-sm text-emerald-700">{tr('All three agents are done for this run.')}</p>}
            {run?.status === 'cancelled' && <p className="text-sm text-slate-600">{tr('This run was stopped. Start a new run to go again.')}</p>}

            <AgentActivityBox
              models={PIPELINE_AGENT_KEYS.map((k) => ({
                agent: k,
                m: modelTextFromRun(agentOf(k)) ?? (model === RULES_MODEL_ID ? modelTextFromInfo(null) : modelTextFromInfo(keysState.agents.find((i) => i.agent === k))),
              }))}
              events={run?.activity ?? []}
              working={working}
              workingText={together ? tr('The three agents are working and discussing…') : null}
              live={busy}
            />
          </>
        )}
      </Card>
    </div>
  );
}
