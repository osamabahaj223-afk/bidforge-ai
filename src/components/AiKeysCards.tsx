'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, CircleSlash, FileSearch, KeyRound, Pencil, PenLine, PlugZap, Plus, Save, ShieldCheck, Trash2, Users } from 'lucide-react';
import {
  AGENT_CHOICE_MAIN,
  AGENT_CHOICE_RULES,
  AI_AGENT_KEYS,
  AI_KEY_PROVIDERS,
  AI_PROVIDER_PRESETS,
  API_KEY_PATTERN,
  KEY_NAME_PATTERN,
  MAX_AI_KEYS,
  MODEL_NAME_PATTERN,
  maskedKey,
  type AgentModelInfo,
  type AiAgentKey,
  type AiGateStatus,
  type AiKeyAssignment,
  type AiKeyMode,
  type AiKeyProvider,
  type AiKeyView,
} from '@/lib/ai/providers';
import { PIPELINE_AGENTS } from '@/lib/bid-agent/pipeline';
import { useI18n } from '@/lib/i18n';
import type { TrFunction } from '@/lib/i18n/translate';
import { ArabicTitle } from './ui/ArabicTitle';
import { Alert } from './ui/Alert';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { CheckboxField, SelectField, TextField } from './ui/FormField';
import { cx, formatDateTime } from './ui/cx';
import { AgentModelLine, modelTextFromInfo } from './bid/AgentModelLine';

/** Everything the AI dashboard knows about keys (the API's answer, see ai-keys-state.ts). */
export interface AiKeysState {
  keys: AiKeyView[];
  assignment: AiKeyAssignment;
  gate: AiGateStatus;
  agents: AgentModelInfo[];
}

const AGENT_ICONS: Record<AiAgentKey, React.ReactNode> = {
  tender_analyst: <FileSearch className="w-4 h-4" aria-hidden="true" />,
  proposal_writer: <PenLine className="w-4 h-4" aria-hidden="true" />,
  compliance_reviewer: <ShieldCheck className="w-4 h-4" aria-hidden="true" />,
};

type Message = { tone: 'success' | 'danger' | 'info'; text: string } | null;

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; json: (AiKeysState & { error?: string; result?: { ok: boolean; note: string } }) | null }> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as (AiKeysState & { error?: string; result?: { ok: boolean; note: string } }) | null;
  return { ok: res.ok && Boolean(json?.keys), json };
}

// ---------------------------------------------------------------------------------------------
// The saved keys
// ---------------------------------------------------------------------------------------------

function KeyForm({
  editing,
  onSaved,
  onCancel,
}: {
  editing: AiKeyView | null;
  onSaved: (state: AiKeysState, text: string) => void;
  onCancel: (() => void) | null;
}) {
  const { tr } = useI18n();
  const [name, setName] = useState(editing?.name ?? '');
  const [provider, setProvider] = useState<AiKeyProvider>(editing?.provider ?? 'openai');
  const [model, setModel] = useState(editing?.model ?? AI_PROVIDER_PRESETS.openai.defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const providerChanged = editing !== null && provider !== editing.provider;
  const needsKey = editing === null || providerChanged || !editing.readable;
  const nameInvalid = name.length > 0 && !KEY_NAME_PATTERN.test(name.trim());
  const keyInvalid = apiKey.length > 0 && !API_KEY_PATTERN.test(apiKey.trim());
  const modelInvalid = !MODEL_NAME_PATTERN.test(model.trim());
  const blocked = !name.trim() || nameInvalid || keyInvalid || modelInvalid || (needsKey && !apiKey.trim());

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (blocked) return;
    setBusy(true);
    setError(null);
    try {
      const body = { name: name.trim(), provider, model: model.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) };
      const { ok, json } = editing ? await send(`/api/ai/keys/${encodeURIComponent(editing.id)}`, 'PUT', body) : await send('/api/ai/keys', 'POST', body);
      if (!ok || !json) {
        setError(tr(json?.error ?? 'The key could not be saved. Try again.'));
        return;
      }
      // The key leaves the page as soon as the server has it.
      setApiKey('');
      if (!editing) {
        setName('');
        setProvider('openai');
        setModel(AI_PROVIDER_PRESETS.openai.defaultModel);
      }
      onSaved(json, tr('Saved. The key is stored encrypted and is never shown again.'));
    } catch {
      setError(tr('The key could not be saved. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-4 rounded-lg border border-line p-3 sm:p-4" autoComplete="off" noValidate>
      <p className="text-sm font-semibold text-slate-900">{editing ? tr('Change the key “{0}”', editing.name) : tr('Add a key')}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <TextField
          label={tr('Name')}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          error={nameInvalid ? tr('Use 1 to 60 characters, without < or >.') : null}
          hint={tr('A name you will recognise, for example “Writer key”.')}
        />
        <SelectField
          label={tr('Provider')}
          value={provider}
          onChange={(e) => {
            const next = e.target.value as AiKeyProvider;
            setProvider(next);
            setModel(editing && next === editing.provider ? editing.model : AI_PROVIDER_PRESETS[next].defaultModel);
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
        placeholder={editing && !providerChanged && editing.keyHint ? maskedKey(editing.keyHint) : ''}
        onChange={(e) => setApiKey(e.target.value)}
        error={keyInvalid ? tr('The key should be 16 to 400 characters with no spaces.') : null}
        hint={
          needsKey
            ? tr('Create a key on {0}, then paste it here.', AI_PROVIDER_PRESETS[provider].keyPage)
            : tr('Leave empty to keep the saved key and only change the name or model.')
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" loading={busy} disabled={busy || blocked} icon={<KeyRound className="w-4 h-4" aria-hidden="true" />}>
          {editing ? tr('Save changes') : tr('Save key')}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            {tr('Cancel')}
          </Button>
        )}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </form>
  );
}

function usedByText(k: AiKeyView, tr: TrFunction): string | null {
  const agents = k.usedBy.filter((u): u is AiAgentKey => u !== 'main').map((a) => tr(PIPELINE_AGENTS[a].titleEn));
  const parts: string[] = [];
  if (k.usedBy.includes('main')) parts.push(tr('Main key'));
  parts.push(...agents);
  return parts.length ? parts.join(tr(', ')) : null;
}

export function KeysCard({ isAdmin, state, onChange }: { isAdmin: boolean; state: AiKeysState; onChange: (s: AiKeysState) => void }) {
  const { tr, lang } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(state.keys.length === 0);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);

  async function test(k: AiKeyView) {
    setBusy(`test:${k.id}`);
    setMessage(null);
    try {
      const { ok, json } = await send(`/api/ai/keys/${encodeURIComponent(k.id)}/test`, 'POST');
      if (!ok || !json?.result) {
        setMessage({ tone: 'danger', text: tr(json?.error ?? 'The test could not run. Try again.') });
        return;
      }
      onChange(json);
      setMessage({ tone: json.result.ok ? 'success' : 'danger', text: `${k.name}: ${tr(json.result.note)}` });
    } catch {
      setMessage({ tone: 'danger', text: tr('The test could not run. Check your connection and try again.') });
    } finally {
      setBusy(null);
    }
  }

  async function remove(k: AiKeyView) {
    setBusy(`delete:${k.id}`);
    setMessage(null);
    try {
      const { ok, json } = await send(`/api/ai/keys/${encodeURIComponent(k.id)}`, 'DELETE');
      if (!ok || !json) {
        setMessage({ tone: 'danger', text: tr(json?.error ?? 'The key could not be removed. Try again.') });
        return;
      }
      onChange(json);
      setConfirmDelete(null);
      setMessage({
        tone: 'info',
        text: k.usedBy.includes('main')
          ? tr('The key was removed. It was the main key, so choose a new main key below.')
          : tr('The key was removed. Agents that used it now use the main key.'),
      });
    } catch {
      setMessage({ tone: 'danger', text: tr('The key could not be removed. Check your connection and try again.') });
    } finally {
      setBusy(null);
    }
  }

  const full = state.keys.length >= MAX_AI_KEYS;

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
        title={
          <>
            {tr('AI keys')}
            <ArabicTitle>مفاتيح الذكاء الاصطناعي</ArabicTitle>
          </>
        }
        description={tr('Save one or more OpenAI, Anthropic Claude or Google Gemini keys, then choose below which key each agent uses. Keys are stored encrypted on the server, only their last four characters are ever shown, and they are never sent to the browser.')}
      />

      {state.keys.length === 0 ? (
        <p className="text-sm text-slate-600">{tr('No key saved yet. The agents use the built-in rules, which need no key.')}</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line" aria-label={tr('Saved keys')}>
          {state.keys.map((k) => {
            const used = usedByText(k, tr);
            return (
              <li key={k.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="font-semibold text-slate-900" dir="auto">
                    {k.name}
                  </span>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="text-slate-700">{k.providerLabel}</span>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span dir="ltr" className="font-mono text-[13px] text-slate-900">
                    {k.model}
                  </span>
                  {k.keyHint !== null && (
                    <span dir="ltr" className="font-mono text-[13px] text-slate-500" aria-label={tr('Key ending in {0}', k.keyHint)}>
                      {maskedKey(k.keyHint)}
                    </span>
                  )}
                  {k.usedBy.includes('main') && (
                    <Badge tone="brand" dot>
                      {tr('Main key')}
                    </Badge>
                  )}
                  {!k.readable && <Badge tone="danger">{tr('Cannot be read')}</Badge>}
                </div>
                <p className="flex items-center gap-1.5 text-xs text-slate-600">
                  <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {used ? tr('Used by: {0}', used) : tr('Not used by any agent yet.')}
                </p>
                {!k.readable && <p className="text-xs text-red-700">{tr('The saved key can no longer be read on this server, so it is not used. Enter the key again.')}</p>}
                {k.lastTest && (
                  <p className={cx('text-xs', k.lastTest.ok ? 'text-emerald-700' : 'text-red-700')}>
                    {tr('Last test {0}: {1}', formatDateTime(k.lastTest.at, lang), tr(k.lastTest.note))}
                  </p>
                )}
                <p className="text-xs text-slate-500">
                  {k.updatedBy ? tr('Last changed {0} by {1}', formatDateTime(k.updatedAt, lang), k.updatedBy) : tr('Last changed {0}', formatDateTime(k.updatedAt, lang))}
                </p>
                {isAdmin && editingId !== k.id && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" loading={busy === `test:${k.id}`} disabled={busy !== null} onClick={() => void test(k)} icon={<PlugZap className="w-4 h-4" aria-hidden="true" />}>
                      {tr('Test connection')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => {
                        setEditingId(k.id);
                        setAdding(false);
                        setMessage(null);
                      }}
                      icon={<Pencil className="w-4 h-4" aria-hidden="true" />}
                    >
                      {tr('Change')}
                    </Button>
                    {confirmDelete !== k.id && (
                      <Button type="button" size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirmDelete(k.id)} icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}>
                        {tr('Remove key')}
                      </Button>
                    )}
                  </div>
                )}
                {confirmDelete === k.id && (
                  <div role="group" aria-label={tr('Remove key')} className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
                    <p className="text-sm text-red-800">
                      {k.usedBy.includes('main')
                        ? tr('Remove the key “{0}”? It is the main key, so the agents that use it go back to the built-in rules until you choose another.', k.name)
                        : tr('Remove the key “{0}”? Agents that use it switch to the main key.', k.name)}
                    </p>
                    <Button type="button" variant="danger" size="sm" loading={busy === `delete:${k.id}`} disabled={busy !== null} onClick={() => void remove(k)}>
                      {tr('Remove')}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => setConfirmDelete(null)}>
                      {tr('Cancel')}
                    </Button>
                  </div>
                )}
                {isAdmin && editingId === k.id && (
                  <KeyForm
                    key={k.id}
                    editing={k}
                    onCancel={() => setEditingId(null)}
                    onSaved={(s, text) => {
                      onChange(s);
                      setEditingId(null);
                      setMessage({ tone: 'success', text });
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {isAdmin ? (
        adding ? (
          <KeyForm
            editing={null}
            onCancel={state.keys.length > 0 ? () => setAdding(false) : null}
            onSaved={(s, text) => {
              onChange(s);
              setAdding(false);
              setMessage({ tone: 'success', text });
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={full || busy !== null}
              onClick={() => {
                setAdding(true);
                setEditingId(null);
                setMessage(null);
              }}
              icon={<Plus className="w-4 h-4" aria-hidden="true" />}
            >
              {tr('Add another key')}
            </Button>
            {full && <p className="text-xs text-slate-500">{tr('This workspace already has the most keys allowed ({0}). Remove one first.', MAX_AI_KEYS)}</p>}
          </div>
        )
      ) : (
        <p className="text-sm text-slate-600">{tr('Only a workspace admin can add or change keys.')}</p>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Which key each agent uses
// ---------------------------------------------------------------------------------------------

function keyOptionLabel(k: AiKeyView): string {
  return `${k.name} · ${k.providerLabel} · ${k.model}`;
}

export function AssignmentCard({ isAdmin, state, onChange }: { isAdmin: boolean; state: AiKeysState; onChange: (s: AiKeysState) => void }) {
  const { tr } = useI18n();
  const [mode, setMode] = useState<AiKeyMode>(state.assignment.mode);
  const [mainKeyId, setMainKeyId] = useState<string>(state.assignment.mainKeyId ?? '');
  const [agents, setAgents] = useState<Record<AiAgentKey, string>>(state.assignment.agents);
  const [allowExternal, setAllowExternal] = useState(state.gate.workspaceAllowsExternal);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  // When the keys change (added, removed), the form follows what the server now holds.
  useEffect(() => {
    setMode(state.assignment.mode);
    setMainKeyId(state.assignment.mainKeyId ?? '');
    setAgents(state.assignment.agents);
    setAllowExternal(state.gate.workspaceAllowsExternal);
  }, [state.assignment, state.gate.workspaceAllowsExternal]);

  const mainKey = state.keys.find((k) => k.id === mainKeyId) ?? null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const { ok, json } = await send('/api/ai/agent-keys', 'PUT', { mode, mainKeyId: mainKeyId || null, agents, allowExternal });
      if (!ok || !json) {
        setMessage({ tone: 'danger', text: tr(json?.error ?? 'The choices could not be saved. Try again.') });
        return;
      }
      onChange(json);
      setMessage({ tone: 'success', text: tr('Saved. The agents use these keys from their next run.') });
    } catch {
      setMessage({ tone: 'danger', text: tr('The choices could not be saved. Check your connection and try again.') });
    } finally {
      setBusy(false);
    }
  }

  const modes: Array<{ id: AiKeyMode; label: string; hint: string }> = [
    { id: 'shared', label: tr('One key for all three agents'), hint: tr('Every agent uses the main key.') },
    { id: 'per_agent', label: tr('A different key for each agent'), hint: tr('Pick a key for each agent, or the built-in rules.') },
  ];

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Users className="w-4 h-4" aria-hidden="true" />}
        title={
          <>
            {tr('Which key each agent uses')}
            <ArabicTitle>المفتاح الذي يستخدمه كل وكيل</ArabicTitle>
          </>
        }
        description={tr('Give all three agents one key, or give each agent its own key and model. The main key is also used to read tenders and draft sections.')}
      />
      {state.keys.length === 0 ? (
        <p className="text-sm text-slate-600">{tr('Add a key above first. Until then the agents use the built-in rules.')}</p>
      ) : isAdmin ? (
        <form onSubmit={(e) => void save(e)} className="space-y-4" noValidate>
          <div role="radiogroup" aria-label={tr('How the agents use keys')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode === m.id}
                onClick={() => setMode(m.id)}
                className={cx(
                  'rounded-lg border p-3 text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                  mode === m.id ? 'border-brand-400 bg-brand-50/60' : 'border-line hover:border-brand-300'
                )}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  {mode === m.id ? <CheckCircle2 className="w-4 h-4 text-brand-700" aria-hidden="true" /> : <CircleSlash className="w-4 h-4 text-slate-300" aria-hidden="true" />}
                  {m.label}
                </span>
                <span className="mt-1 block text-xs text-slate-600">{m.hint}</span>
              </button>
            ))}
          </div>

          <SelectField
            label={mode === 'shared' ? tr('Key for all three agents') : tr('Main key')}
            value={mainKeyId}
            onChange={(e) => setMainKeyId(e.target.value)}
            hint={tr('Also used to read tenders, draft sections and answer in the assistant.')}
          >
            <option value="">{tr('No main key (built-in rules)')}</option>
            {state.keys.map((k) => (
              <option key={k.id} value={k.id}>
                {keyOptionLabel(k)}
              </option>
            ))}
          </SelectField>

          {mode === 'per_agent' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {AI_AGENT_KEYS.map((a) => (
                <SelectField key={a} label={tr('Key for the {0}', tr(PIPELINE_AGENTS[a].titleEn))} value={agents[a]} onChange={(e) => setAgents((prev) => ({ ...prev, [a]: e.target.value }))}>
                  <option value={AGENT_CHOICE_MAIN}>{mainKey ? tr('Same as the main key ({0})', mainKey.name) : tr('Same as the main key')}</option>
                  {state.keys.map((k) => (
                    <option key={k.id} value={k.id}>
                      {keyOptionLabel(k)}
                    </option>
                  ))}
                  <option value={AGENT_CHOICE_RULES}>{tr('Built-in rules (no model)')}</option>
                </SelectField>
              ))}
            </div>
          )}

          <CheckboxField
            label={tr('Allow the agents to send tender text to these providers')}
            hint={tr('Needed before any key is used. Prices and amounts are never sent; figures are always worked out on the server.')}
            checked={allowExternal}
            onChange={(e) => setAllowExternal(e.target.checked)}
          />
          <Button type="submit" variant="primary" loading={busy} disabled={busy} icon={<Save className="w-4 h-4" aria-hidden="true" />}>
            {tr('Save choices')}
          </Button>
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
        </form>
      ) : (
        <p className="text-sm text-slate-600">{tr('Only a workspace admin can change which key each agent uses.')}</p>
      )}

      <AgentModelsList agents={state.agents} />
    </Card>
  );
}

/** What each agent uses right now, after the settings and the checks: shown to everyone. */
export function AgentModelsList({ agents }: { agents: AgentModelInfo[] }) {
  const { tr } = useI18n();
  return (
    <section aria-labelledby="agent-models-now" className="space-y-2">
      <h3 id="agent-models-now" className="text-sm font-semibold text-slate-900">
        {tr('Model each agent uses now')}
      </h3>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {AI_AGENT_KEYS.map((a) => {
          const info = agents.find((i) => i.agent === a);
          return (
            <li key={a} className={cx('rounded-lg border p-3 min-w-0', info && info.source !== 'rules' ? 'border-emerald-200 bg-emerald-50/40' : 'border-line')}>
              <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span className="shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-md bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200">{AGENT_ICONS[a]}</span>
                <span className="truncate">{tr(PIPELINE_AGENTS[a].titleEn)}</span>
              </p>
              <AgentModelLine m={modelTextFromInfo(info)} tr={tr} className="mt-2" />
              {info?.reason && <p className="mt-1 text-xs text-slate-500">{tr(info.reason)}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
