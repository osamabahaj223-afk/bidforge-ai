'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bot, CheckCircle2, CircleSlash, FileSearch, KeyRound, PenLine, Play, PlugZap, ShieldCheck, Square, Trash2 } from 'lucide-react';
import {
  PIPELINE_AGENTS,
  PIPELINE_AGENT_KEYS,
  RULES_MODEL_ID,
  type ModelOption,
  type PipelineAgentKey,
  type PipelineAgentView,
  type PipelineRunView,
} from '@/lib/bid-agent/pipeline';
import {
  AI_KEY_PROVIDERS,
  AI_PROVIDER_PRESETS,
  API_KEY_PATTERN,
  MODEL_NAME_PATTERN,
  maskedKey,
  type AiGateStatus,
  type AiKeyProvider,
  type AiKeyStatus,
} from '@/lib/ai/providers';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from './ui/ArabicTitle';
import { Alert } from './ui/Alert';
import { Badge, type Tone } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { CheckboxField, SelectField, TextField } from './ui/FormField';
import { cx, formatDateTime } from './ui/cx';
import { AgentActivityBox } from './bid/AgentActivityBox';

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

function ProviderCard({
  isAdmin,
  keyStatus,
  gate,
  onChange,
}: {
  isAdmin: boolean;
  keyStatus: AiKeyStatus;
  gate: AiGateStatus;
  onChange: (key: AiKeyStatus, gate?: AiGateStatus) => void;
}) {
  const { tr, lang } = useI18n();
  const [provider, setProvider] = useState<AiKeyProvider>(keyStatus.provider ?? 'openai');
  const [model, setModel] = useState(keyStatus.model ?? AI_PROVIDER_PRESETS[keyStatus.provider ?? 'openai'].defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [allowExternal, setAllowExternal] = useState(gate.workspaceAllowsExternal);
  const [busy, setBusy] = useState<'save' | 'test' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);

  const providerChanged = keyStatus.saved && provider !== keyStatus.provider;
  const keyInvalid = apiKey.length > 0 && !API_KEY_PATTERN.test(apiKey.trim());
  const modelInvalid = !MODEL_NAME_PATTERN.test(model.trim());
  const needsKey = !keyStatus.saved || providerChanged || !keyStatus.readable;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (keyInvalid || modelInvalid || (needsKey && !apiKey.trim())) return;
    setBusy('save');
    setMessage(null);
    try {
      const res = await fetch('/api/ai/key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, model: model.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), allowExternal }),
      });
      const json = (await res.json().catch(() => null)) as { key?: AiKeyStatus; gate?: AiGateStatus; error?: string } | null;
      if (!res.ok || !json?.key) {
        setMessage({ tone: 'danger', text: tr(json?.error ?? 'The key could not be saved. Try again.') });
        return;
      }
      // The key leaves the page as soon as the server has it.
      setApiKey('');
      onChange(json.key, json.gate);
      setMessage({ tone: 'success', text: tr('Saved. The key is stored encrypted and is never shown again.') });
    } catch {
      setMessage({ tone: 'danger', text: tr('The key could not be saved. Check your connection and try again.') });
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy('test');
    setMessage(null);
    try {
      const res = await fetch('/api/ai/key/test', { method: 'POST' });
      const json = (await res.json().catch(() => null)) as { result?: { ok: boolean; note: string }; key?: AiKeyStatus; error?: string } | null;
      if (!res.ok || !json?.result || !json.key) {
        setMessage({ tone: 'danger', text: tr(json?.error ?? 'The test could not run. Try again.') });
        return;
      }
      onChange(json.key);
      setMessage({ tone: json.result.ok ? 'success' : 'danger', text: tr(json.result.note) });
    } catch {
      setMessage({ tone: 'danger', text: tr('The test could not run. Check your connection and try again.') });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy('delete');
    setMessage(null);
    try {
      const res = await fetch('/api/ai/key', { method: 'DELETE' });
      const json = (await res.json().catch(() => null)) as { key?: AiKeyStatus; gate?: AiGateStatus; error?: string } | null;
      if (!res.ok || !json?.key) {
        setMessage({ tone: 'danger', text: tr(json?.error ?? 'The key could not be removed. Try again.') });
        return;
      }
      onChange(json.key, json.gate);
      setConfirmDelete(false);
      setMessage({ tone: 'info', text: tr('The key was removed. The agents use the built-in rules until a new key is saved.') });
    } catch {
      setMessage({ tone: 'danger', text: tr('The key could not be removed. Check your connection and try again.') });
    } finally {
      setBusy(null);
    }
  }

  const saved = keyStatus.saved ? (
    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <Badge tone="success" dot>
        {tr('Key saved')}
      </Badge>
      <span className="font-medium text-slate-900">{keyStatus.providerLabel}</span>
      <span aria-hidden="true">·</span>
      <span dir="ltr" className="font-mono text-[13px]">
        {keyStatus.model}
      </span>
      {keyStatus.keyHint !== null && (
        <span dir="ltr" className="font-mono text-[13px] text-slate-500" aria-label={tr('Key ending in {0}', keyStatus.keyHint)}>
          {maskedKey(keyStatus.keyHint)}
        </span>
      )}
    </div>
  ) : (
    <p className="text-sm text-slate-600">{tr('No key saved yet. The agents use the built-in rules, which need no key.')}</p>
  );

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
        title={
          <>
            {tr('AI provider and API key')}
            <ArabicTitle>مزوّد الذكاء الاصطناعي ومفتاح الواجهة</ArabicTitle>
          </>
        }
        description={tr('Use your own OpenAI, Anthropic Claude or Google Gemini key for the agents. The key is stored encrypted on the server, only its last four characters are ever shown, and it is never sent to the browser.')}
      />
      {saved}
      {keyStatus.saved && !keyStatus.readable && (
        <Alert tone="warning">{tr('The saved key can no longer be read on this server, so it is not used. Enter the key again.')}</Alert>
      )}
      {keyStatus.lastTest && (
        <p className={cx('text-xs', keyStatus.lastTest.ok ? 'text-emerald-700' : 'text-red-700')}>
          {tr('Last test {0}: {1}', formatDateTime(keyStatus.lastTest.at, lang), tr(keyStatus.lastTest.note))}
        </p>
      )}
      {keyStatus.updatedAt && (
        <p className="text-xs text-slate-500">
          {keyStatus.updatedBy
            ? tr('Last changed {0} by {1}', formatDateTime(keyStatus.updatedAt, lang), keyStatus.updatedBy)
            : tr('Last changed {0}', formatDateTime(keyStatus.updatedAt, lang))}
        </p>
      )}

      {isAdmin ? (
        <form onSubmit={(e) => void save(e)} className="space-y-4" autoComplete="off" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label={tr('Provider')}
              value={provider}
              onChange={(e) => {
                const next = e.target.value as AiKeyProvider;
                setProvider(next);
                if (next !== keyStatus.provider) setModel(AI_PROVIDER_PRESETS[next].defaultModel);
                else setModel(keyStatus.model ?? AI_PROVIDER_PRESETS[next].defaultModel);
              }}
            >
              {AI_KEY_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {AI_PROVIDER_PRESETS[p].label}
                </option>
              ))}
            </SelectField>
            <TextField
              label={tr('Model')}
              value={model}
              dir="ltr"
              spellCheck={false}
              onChange={(e) => setModel(e.target.value)}
              error={modelInvalid ? tr('Use letters, digits and . _ - : / only.') : null}
              hint={tr('Starts with a common model. Change it to any model your key can use.')}
            />
          </div>
          <TextField
            label={tr('API key')}
            type="password"
            value={apiKey}
            dir="ltr"
            spellCheck={false}
            autoComplete="new-password"
            placeholder={keyStatus.saved && !providerChanged && keyStatus.keyHint ? maskedKey(keyStatus.keyHint) : ''}
            onChange={(e) => setApiKey(e.target.value)}
            error={keyInvalid ? tr('The key should be 16 to 400 characters with no spaces.') : null}
            hint={
              needsKey
                ? tr('Create a key on {0}, then paste it here.', AI_PROVIDER_PRESETS[provider].keyPage)
                : tr('Leave empty to keep the saved key and only change the model.')
            }
          />
          <CheckboxField
            label={tr('Allow the agents to send tender text to this provider')}
            hint={tr('Needed before the key is used. Prices and amounts are never sent; figures are always worked out on the server.')}
            checked={allowExternal}
            onChange={(e) => setAllowExternal(e.target.checked)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              loading={busy === 'save'}
              disabled={busy !== null || keyInvalid || modelInvalid || (needsKey && !apiKey.trim())}
              icon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
            >
              {keyStatus.saved ? tr('Save changes') : tr('Save key')}
            </Button>
            {keyStatus.saved && (
              <Button type="button" loading={busy === 'test'} disabled={busy !== null} onClick={() => void test()} icon={<PlugZap className="w-4 h-4" aria-hidden="true" />}>
                {tr('Test connection')}
              </Button>
            )}
            {keyStatus.saved && !confirmDelete && (
              <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => setConfirmDelete(true)} icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}>
                {tr('Remove key')}
              </Button>
            )}
          </div>
          {confirmDelete && (
            <div role="group" aria-label={tr('Remove key')} className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
              <p className="text-sm text-red-800">{tr('Remove the saved key? The agents go back to the built-in rules.')}</p>
              <Button type="button" variant="danger" size="sm" loading={busy === 'delete'} disabled={busy !== null} onClick={() => void remove()}>
                {tr('Remove')}
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => setConfirmDelete(false)}>
                {tr('Cancel')}
              </Button>
            </div>
          )}
        </form>
      ) : (
        <p className="text-sm text-slate-600">{tr('Only a workspace admin can add or change the key.')}</p>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </Card>
  );
}

function GateCard({ keyStatus, gate, models }: { keyStatus: AiKeyStatus; gate: AiGateStatus; models: ModelOption[] }) {
  const { tr } = useI18n();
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
          ok={keyStatus.saved && keyStatus.readable}
          label={tr('Provider key')}
          detail={keyStatus.saved ? tr('{0} key saved.', keyStatus.providerLabel ?? '') : tr('No key saved.')}
        />
        <GateRow
          ok={gate.serverAllowsExternal}
          label={tr('Server allows external AI')}
          detail={gate.serverAllowsExternal ? tr('Switched on by the operator.') : tr('The operator sets AI_ALLOW_EXTERNAL_INFERENCE=true on the server.')}
        />
        <GateRow
          ok={gate.workspaceAllowsExternal}
          label={tr('Workspace allows external AI')}
          detail={gate.workspaceAllowsExternal ? tr('An admin allowed it.') : tr('An admin ticks the box in the key form.')}
        />
        <GateRow ok={!gate.killSwitch} label={tr('AI switched on')} detail={gate.killSwitch ? tr('The AI kill switch is on in Settings.') : tr('The kill switch is off.')} />
      </ul>
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">
        {connected ? (
          <>
            {tr('Agents can use:')}{' '}
            <span dir="ltr" className="font-mono text-[13px] font-medium">
              {connected.label}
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
  initialKey,
  initialGate,
}: {
  bids: AiDashboardBid[];
  isAdmin: boolean;
  canRun: boolean;
  initialKey: AiKeyStatus;
  initialGate: AiGateStatus;
}) {
  const { tr } = useI18n();
  const [keyStatus, setKeyStatus] = useState(initialKey);
  const [gate, setGate] = useState(initialGate);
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
        const json = (await res.json()) as { run: PipelineRunView | null; models: ModelOption[]; modelNote: string | null };
        if (quiet) {
          // A poll answer only replaces what is on screen when it is the same run and holds more
          // steps, so a late answer can never undo an agent's finished result.
          setRun((now) => (json.run && now && json.run.id === now.id && json.run.activity.length > now.activity.length ? json.run : now));
          return;
        }
        setRun(json.run);
        setModels(json.models?.length ? json.models : [{ id: RULES_MODEL_ID, label: 'Built-in rules (no model)' }]);
        setModelNote(json.modelNote ?? null);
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

  async function refreshModels(nextKey: AiKeyStatus, nextGate?: AiGateStatus) {
    setKeyStatus(nextKey);
    if (nextGate) setGate(nextGate);
    if (bidId) await load(bidId, false);
  }

  const agentOf = (k: PipelineAgentKey) => run?.agents.find((a) => a.key === k);
  const proposed = run?.agents.filter((a) => a.status === 'proposed').length ?? 0;

  return (
    <div className="max-w-[90rem] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <header className="space-y-1">
        <p className="eyebrow">{tr('AI agents')}</p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {tr('AI dashboard')}
          <ArabicTitle>لوحة الذكاء الاصطناعي</ArabicTitle>
        </h1>
        <p className="text-sm text-slate-600 max-w-[75ch]">
          {tr('Connect your AI provider, run the three agents together on a bid, and follow every step they take in the activity box below.')}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ProviderCard isAdmin={isAdmin} keyStatus={keyStatus} gate={gate} onChange={(k, g) => void refreshModels(k, g)} />
        <GateCard keyStatus={keyStatus} gate={gate} models={models} />
      </div>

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
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] lg:items-end">
              <SelectField label={tr('Bid')} value={bidId} onChange={(e) => setBidId(e.target.value)} disabled={busy}>
                {bids.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.customer_name ? `${b.title} · ${b.customer_name}` : b.title}
                  </option>
                ))}
              </SelectField>
              <SelectField label={tr('Model for all three agents')} value={model} onChange={(e) => setModel(e.target.value)} disabled={busy || !canRun}>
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

            <ol className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] md:items-stretch" aria-label={tr('The three agents')}>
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
                      {a && a.status !== 'idle' && (
                        <p className="mt-2 text-xs text-slate-500">
                          {tr('Wording by: {0}', tr(a.modelLabel))}
                        </p>
                      )}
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
