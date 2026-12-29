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
  BUILT_IN_MODELS,
  KEY_NAME_PATTERN,
  MAX_AI_KEYS,
  MODEL_NAME_PATTERN,
  detectProviderFromKey,
  maskedKey,
  type AgentModelInfo,
  type AiModelOption,
  type AiModelsAnswer,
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

type SendAnswer = AiKeysState & { id?: string; error?: string; result?: { ok: boolean; note: string } };

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; json: SendAnswer | null }> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as SendAnswer | null;
  return { ok: res.ok && Boolean(json?.keys), json };
}

// ---------------------------------------------------------------------------------------------
// The saved keys
// ---------------------------------------------------------------------------------------------

type ModelList =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; answer: AiModelsAnswer }
  | { status: 'failed'; answer: AiModelsAnswer | null };

/** The server gives up on a provider after 15 seconds; the page waits a little longer, never forever. */
const MODEL_LIST_WAIT_MS = 25_000;

/** The value of the "type another model" choice in the model dropdown. Not a valid model name. */
const TYPE_OWN_MODEL = '__type_own_model__';

/** Asks the server which provider a key is for and which models it can use. The key never comes back. */
async function loadModels(body: { apiKey: string; provider?: AiKeyProvider } | { keyId: string }, signal: AbortSignal): Promise<AiModelsAnswer | null> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort', stop);
  const timer = setTimeout(stop, MODEL_LIST_WAIT_MS);
  try {
    const res = await fetch('/api/ai/keys/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as AiModelsAnswer | null;
    return json && Array.isArray(json.models) ? json : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

function modelOptionText(m: AiModelOption, tr: TrFunction): string {
  const name = m.label && m.label !== m.id ? `${m.id} · ${m.label}` : m.id;
  return m.olderAccountsOnly ? tr('{0} (older accounts only)', name) : name;
}

function KeyForm({
  editing,
  onSaved,
  onCancel,
}: {
  editing: AiKeyView | null;
  onSaved: (state: AiKeysState, text: string, keyId: string) => void;
  onCancel: (() => void) | null;
}) {
  const { tr } = useI18n();
  const [name, setName] = useState(editing?.name ?? '');
  const [provider, setProvider] = useState<AiKeyProvider>(editing?.provider ?? 'openai');
  /** True once the admin picks the provider by hand; until then it follows the key. */
  const [providerPicked, setProviderPicked] = useState(false);
  const [model, setModel] = useState(editing?.model ?? AI_PROVIDER_PRESETS.openai.defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [typingModel, setTypingModel] = useState(false);
  const [list, setList] = useState<ModelList>({ status: 'idle' });
  /** Bumped by "Try again" to ask for the key's models once more. */
  const [listAttempt, setListAttempt] = useState(0);
  /** Set when the form picked a model for the admin because the one shown is not in the key's list. */
  const [autoPicked, setAutoPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedKey = apiKey.trim();
  const keyLooksValid = API_KEY_PATTERN.test(trimmedKey);
  const detected = keyLooksValid ? detectProviderFromKey(trimmedKey) : null;
  const providerChanged = editing !== null && provider !== editing.provider;
  const needsKey = editing === null || providerChanged || !editing.readable;
  const nameInvalid = name.length > 0 && !KEY_NAME_PATTERN.test(name.trim());
  const keyInvalid = apiKey.length > 0 && !keyLooksValid;
  const modelInvalid = !MODEL_NAME_PATTERN.test(model.trim());
  const blocked = !name.trim() || nameInvalid || keyInvalid || modelInvalid || (needsKey && !trimmedKey);

  // A pasted key picks its provider, unless the admin already chose one by hand.
  useEffect(() => {
    if (!detected || providerPicked || detected === provider) return;
    setProvider(detected);
    setModel(editing && detected === editing.provider ? editing.model : AI_PROVIDER_PRESETS[detected].defaultModel);
  }, [detected, providerPicked, provider, editing]);

  // The models list: for a typed key once it looks complete, otherwise for the saved key.
  const useSavedKey = !trimmedKey && editing !== null && editing.readable && !providerChanged;
  const sendProvider = providerPicked || detected !== null || editing !== null;
  useEffect(() => {
    if (!keyLooksValid && !useSavedKey) {
      setList({ status: 'idle' });
      return;
    }
    let cancelled = false;
    const aborter = new AbortController();
    setList({ status: 'loading' });
    const timer = setTimeout(
      () => {
        const body = useSavedKey && editing ? { keyId: editing.id } : { apiKey: trimmedKey, ...(sendProvider ? { provider } : {}) };
        void loadModels(body, aborter.signal).then((answer) => {
          if (cancelled) return;
          setList(answer?.ok ? { status: 'ready', answer } : { status: 'failed', answer });
        });
      },
      useSavedKey ? 0 : 600
    );
    return () => {
      cancelled = true;
      aborter.abort();
      clearTimeout(timer);
    };
  }, [keyLooksValid, useSavedKey, trimmedKey, provider, sendProvider, editing, listAttempt]);

  const models = list.status === 'ready' ? list.answer.models : [];
  const suggested = list.status === 'ready' ? list.answer.suggested : null;
  // Until the key's own list is in (or when it cannot be loaded), the dropdown offers the provider's
  // common models, so there is always something to pick.
  const usingBuiltIn = models.length === 0;
  const options: readonly AiModelOption[] = usingBuiltIn ? BUILT_IN_MODELS[provider] : models;
  const modelListed = options.some((m) => m.id === model.trim());
  // The saved key's own model is missing from its list: say so and offer the suggestion.
  const savedModelMissing = list.status === 'ready' && useSavedKey && list.answer.savedModelListed === false && model.trim() === editing?.model;

  // A new key gets a model it really has when the one shown is not in its list.
  useEffect(() => {
    if (list.status !== 'ready' || useSavedKey || typingModel) return;
    const listed = list.answer.models.some((m) => m.id === model.trim());
    if (!listed && list.answer.suggested) {
      setModel(list.answer.suggested);
      setAutoPicked(list.answer.suggested);
    }
  }, [list, useSavedKey, typingModel, model]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (blocked) return;
    setBusy(true);
    setError(null);
    try {
      const body = { name: name.trim(), provider, model: model.trim(), ...(trimmedKey ? { apiKey: trimmedKey } : {}) };
      const { ok, json } = editing ? await send(`/api/ai/keys/${encodeURIComponent(editing.id)}`, 'PUT', body) : await send('/api/ai/keys', 'POST', body);
      const savedId = editing?.id ?? json?.id;
      if (!ok || !json || !savedId) {
        setError(tr(json?.error ?? 'The key could not be saved. Try again.'));
        return;
      }
      // The key leaves the page as soon as the server has it.
      setApiKey('');
      if (!editing) {
        setName('');
        setProvider('openai');
        setProviderPicked(false);
        setModel(AI_PROVIDER_PRESETS.openai.defaultModel);
        setAutoPicked(null);
        setTypingModel(false);
      }
      onSaved(json, tr('Saved. The key is stored encrypted and is never shown again.'), savedId);
    } catch {
      setError(tr('The key could not be saved. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  const providerHint = detected
    ? detected === provider
      ? tr('Found from the key: {0}.', AI_PROVIDER_PRESETS[detected].label)
      : tr('The key looks like a {0} key.', AI_PROVIDER_PRESETS[detected].label)
    : needsKey
      ? tr('Found from the key when you paste it. You can also pick it.')
      : null;

  let modelHint: string;
  if (typingModel) modelHint = tr('Type the model name exactly as the provider writes it.');
  else if (list.status === 'loading') modelHint = tr('Checking which models this key can use. You can already pick a common model.');
  else if (!usingBuiltIn) modelHint = autoPicked && autoPicked === model ? tr('Picked {0}, a model this key can use. You can choose another.', autoPicked) : tr('The models this key can use, newest first.');
  else if (list.status === 'idle' && needsKey) modelHint = tr('Common {0} models. Paste the key to see the models it can use.', AI_PROVIDER_PRESETS[provider].label);
  else modelHint = tr('Common {0} models. After saving, Test connection checks that the key can use the one you pick.', AI_PROVIDER_PRESETS[provider].label);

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
        <TextField
          wrapperClassName="sm:col-span-2"
          label={tr('API key')}
          type="password"
          value={apiKey}
          dir="ltr"
          spellCheck={false}
          autoComplete="new-password"
          placeholder={editing && !providerChanged && editing.keyHint ? maskedKey(editing.keyHint) : ''}
          onChange={(e) => {
            setApiKey(e.target.value);
            setAutoPicked(null);
          }}
          error={keyInvalid ? tr('The key should be 16 to 400 characters with no spaces.') : null}
          hint={
            needsKey
              ? tr('Create a key on {0}, then paste it here.', AI_PROVIDER_PRESETS[provider].keyPage)
              : tr('Leave empty to keep the saved key and only change the name or model.')
          }
        />
        <SelectField
          label={tr('Provider')}
          value={provider}
          hint={providerHint}
          onChange={(e) => {
            const next = e.target.value as AiKeyProvider;
            setProviderPicked(true);
            setProvider(next);
            setAutoPicked(null);
            setModel(editing && next === editing.provider ? editing.model : AI_PROVIDER_PRESETS[next].defaultModel);
          }}
        >
          {AI_KEY_PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {AI_PROVIDER_PRESETS[p].label}
            </option>
          ))}
        </SelectField>
        <div className="space-y-1 sm:col-span-2">
          {!typingModel ? (
            <SelectField
              label={tr('Model')}
              value={model}
              dir="ltr"
              hint={modelHint}
              onChange={(e) => {
                if (e.target.value === TYPE_OWN_MODEL) {
                  setTypingModel(true);
                  return;
                }
                setModel(e.target.value);
                setAutoPicked(null);
              }}
            >
              {!modelListed && model.trim() && (
                <option value={model}>{usingBuiltIn ? tr('{0} (your choice)', model) : tr('{0} (not in this key’s list)', model)}</option>
              )}
              <optgroup label={usingBuiltIn ? tr('Common {0} models', AI_PROVIDER_PRESETS[provider].label) : tr('Models this key can use')}>
                {options.map((m) => (
                  <option key={m.id} value={m.id}>
                    {modelOptionText(m, tr)}
                  </option>
                ))}
              </optgroup>
              <option value={TYPE_OWN_MODEL}>{tr('Type another model name…')}</option>
            </SelectField>
          ) : (
            <TextField
              label={tr('Model')}
              value={model}
              dir="ltr"
              spellCheck={false}
              onChange={(e) => {
                setModel(e.target.value);
                setAutoPicked(null);
              }}
              error={modelInvalid ? tr('Use letters, digits and . _ - : / only.') : null}
              hint={modelHint}
            />
          )}
          <Button type="button" variant="link" size="sm" onClick={() => setTypingModel((t) => !t)}>
            {typingModel ? (usingBuiltIn ? tr('Pick from the list') : tr('Pick from the key’s list')) : tr('Type a model name instead')}
          </Button>
        </div>
      </div>
      {list.status === 'failed' && (
        <Alert tone={list.answer?.detectedProvider === null && list.answer?.provider === null ? 'info' : 'warning'}>
          <span className="block">{tr(list.answer?.note ?? 'The models could not be loaded. You can still type the model name.')}</span>
          <span className="mt-1 block">{tr('The dropdown shows common {0} models meanwhile.', AI_PROVIDER_PRESETS[provider].label)}</span>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => setListAttempt((n) => n + 1)}>
            {tr('Try again')}
          </Button>
        </Alert>
      )}
      {savedModelMissing && (
        <Alert tone="warning">
          <span className="block">
            {suggested
              ? tr('The saved model “{0}” is not in this key’s list of models, so calls with it will fail. Switch to {1}?', model, suggested)
              : tr('The saved model “{0}” is not in this key’s list of models, so calls with it will fail. Pick one from the list.', model)}
          </span>
          {suggested && (
            <Button type="button" size="sm" className="mt-2" onClick={() => setModel(suggested)}>
              {tr('Use {0}', suggested)}
            </Button>
          )}
        </Alert>
      )}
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

  /** Tries a key. After a save, savedText leads the message so both show. */
  async function test(k: AiKeyView, savedText?: string) {
    setBusy(`test:${k.id}`);
    if (!savedText) setMessage(null);
    try {
      const { ok, json } = await send(`/api/ai/keys/${encodeURIComponent(k.id)}/test`, 'POST');
      if (!ok || !json?.result) {
        setMessage({ tone: 'danger', text: tr(json?.error ?? 'The test could not run. Try again.') });
        return;
      }
      onChange(json);
      const lead = savedText ? `${savedText} ` : '';
      setMessage({ tone: json.result.ok ? 'success' : 'danger', text: `${lead}${k.name}: ${tr(json.result.note)}` });
    } catch {
      setMessage({ tone: 'danger', text: `${savedText ? `${savedText} ` : ''}${tr('The test could not run. Check your connection and try again.')}` });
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

  /** After a save, the key is tried at once so a wrong model shows straight away. */
  function afterSave(s: AiKeysState, text: string, id: string) {
    onChange(s);
    setEditingId(null);
    setAdding(false);
    setMessage({ tone: 'success', text });
    const saved = s.keys.find((k) => k.id === id);
    if (saved?.readable) void test(saved, text);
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
                    onSaved={(s, text, id) => afterSave(s, text, id)}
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
            onSaved={(s, text, id) => afterSave(s, text, id)}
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
  const { tr, lang } = useI18n();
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

          <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 space-y-1.5 text-[13px] text-slate-700">
            <p className="font-semibold text-slate-900">{tr('Before you allow this: data leaves Saudi Arabia')}</p>
            <p>
              {tr('These providers process requests outside Saudi Arabia. The agents send the tender text each step needs, which can include personal data such as names and CVs. Under the Saudi Personal Data Protection Law your company needs a lawful basis for this, such as standard contractual clauses with the provider. Keep government or confidential tenders in the Kingdom with Data location in Administration.')}
            </p>
            {state.gate.noticeConfirmed && state.gate.noticeConfirmedAt && (
              <p className="text-slate-600">{tr('An admin confirmed this notice on {0}.', formatDateTime(state.gate.noticeConfirmedAt, lang))}</p>
            )}
          </div>
          {state.gate.ksaOnly ? (
            <Alert tone="info">{tr('This workspace keeps its data in Saudi Arabia only, so external providers are not used. An admin can change Data location in Administration.')}</Alert>
          ) : (
            <CheckboxField
              label={tr('I have read the notice above. Allow the agents to send tender text to these providers')}
              hint={tr('Needed before any key is used. Prices and amounts are never sent; figures are always worked out on the server.')}
              checked={allowExternal}
              onChange={(e) => setAllowExternal(e.target.checked)}
            />
          )}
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
