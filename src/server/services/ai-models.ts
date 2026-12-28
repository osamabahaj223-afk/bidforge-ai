import { getConfig } from '../config';
import { validateOutboundEndpoint } from '../security/ssrf';
import { classifyNetworkError, friendlyNetworkNote, logNetworkFailure, networkFailureReason } from './ai-network';
import {
  AI_PROVIDER_PRESETS,
  MODEL_NAME_PATTERN,
  OLDER_ACCOUNTS_ONLY_MODELS,
  type AiKeyProvider,
  type AiModelOption,
} from '@/lib/ai/providers';

/**
 * Asks a provider which models one key can use, so an admin picks a model the key really has
 * instead of typing a name.
 *
 * Same safeguards as a model call (llm.ts): the address is fixed per provider in providers.ts and
 * must pass the egress allowlist, redirects are refused, the answer has a time and size limit, and
 * the key goes only in a request header (never in the address, a log or an audit event). Only model
 * ids and display names come back from here; provider error text is never passed on.
 */

const MAX_LIST_BYTES = 2 * 1024 * 1024;
/**
 * A list answers in a second or two. AI_TIMEOUT_MS (60 s by default) is sized for writing a whole
 * section, far too long to keep a form saying "Loading", so the list gives up sooner.
 */
export const MODEL_LIST_TIMEOUT_MS = 15_000;
/** More than any provider lists today; a longer answer is cut, not refused. */
export const MAX_MODELS = 200;

export type ModelListResult = { ok: true; models: AiModelOption[] } | { ok: false; note: string };

/** Models that cannot answer a chat request (pictures, speech, embeddings and the like). */
const NOT_CHAT: Record<AiKeyProvider, RegExp> = {
  openai: /embed|tts|transcribe|audio|realtime|image|search|moderation|whisper|dall-e|davinci|babbage|instruct|codex|deep-research|computer-use|-pro\b|sora/,
  anthropic: /^$/,
  gemini: /embed|aqa|imagen|veo|tts|image|audio|live|robotics|computer-use|learnlm|lyria/,
};

/** Which ids count as chat models at all, before NOT_CHAT removes the rest. */
const CHAT_FAMILY: Record<AiKeyProvider, RegExp> = {
  openai: /^(?:ft:)?(?:gpt-|o\d|chatgpt-)/,
  anthropic: /^claude-/,
  gemini: /^gem(?:ini|ma)-/,
};

function headersFor(provider: AiKeyProvider, apiKey: string): Record<string, string> {
  if (provider === 'anthropic') return { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  if (provider === 'gemini') return { 'x-goog-api-key': apiKey };
  return { Authorization: `Bearer ${apiKey}` };
}

/** A display name from the provider, made safe to show: no markup or control characters, short. */
function cleanLabel(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const text = raw.replace(/[<>\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  return text || fallback;
}

/** Pulls { id, label } pairs out of each provider's answer. Anything unexpected is skipped. */
export function parseModelList(provider: AiKeyProvider, data: unknown): AiModelOption[] {
  const raw: Array<{ id: string; label: unknown }> = [];
  const obj = (data ?? {}) as Record<string, unknown>;
  if (provider === 'gemini') {
    const list = Array.isArray(obj.models) ? obj.models : [];
    for (const m of list as Array<Record<string, unknown>>) {
      const methods = Array.isArray(m?.supportedGenerationMethods) ? (m.supportedGenerationMethods as unknown[]) : [];
      if (!methods.includes('generateContent')) continue;
      if (typeof m.name !== 'string') continue;
      raw.push({ id: m.name.replace(/^models\//, ''), label: m.displayName });
    }
  } else {
    const list = Array.isArray(obj.data) ? obj.data : [];
    for (const m of list as Array<Record<string, unknown>>) {
      if (typeof m?.id !== 'string') continue;
      raw.push({ id: m.id, label: provider === 'anthropic' ? m.display_name : undefined });
    }
  }
  const limited = new Set(OLDER_ACCOUNTS_ONLY_MODELS[provider]);
  const seen = new Set<string>();
  const out: AiModelOption[] = [];
  for (const { id, label } of raw) {
    if (!MODEL_NAME_PATTERN.test(id) || seen.has(id)) continue;
    if (!CHAT_FAMILY[provider].test(id) || NOT_CHAT[provider].test(id)) continue;
    seen.add(id);
    out.push({ id, label: cleanLabel(label, id), olderAccountsOnly: limited.has(id) });
  }
  // Newest first: higher version numbers sort ahead ("gemini-3.8-flash" before "gemini-2.5-flash").
  out.sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }));
  return out.slice(0, MAX_MODELS);
}

/** Turns a list failure into a sentence an admin can act on. Never echoes provider text. */
export function friendlyListFailure(provider: AiKeyProvider, reason: string): string {
  // Google answers HTTP 400 for a key it does not recognise.
  if (/HTTP 40[013]/.test(reason)) {
    return provider === 'gemini'
      ? 'Google did not accept this key. Check that it is a Gemini API key from aistudio.google.com and that it is active.'
      : 'The provider refused the key. Check that it is correct, active and for the provider chosen.';
  }
  if (/HTTP 429/.test(reason)) return 'The provider says the key is over its rate or spending limit.';
  if (/HTTP 5\d\d/.test(reason)) return 'The provider had a server error. Try again later.';
  return friendlyNetworkNote(reason) ?? 'The provider did not send a list of models. Pick one from the common models or type its name.';
}

/**
 * The models one key can use, newest first. Needs the server's AI_ALLOW_EXTERNAL_INFERENCE flag
 * (as Test connection does); the workspace switch is not needed because no workspace data is sent.
 */
export async function listModelsForKey(provider: AiKeyProvider, apiKey: string): Promise<ModelListResult> {
  if (!getConfig().aiAllowExternalInference) {
    return { ok: false, note: 'External AI is switched off on this server, so the models could not be listed. Remove AI_ALLOW_EXTERNAL_INFERENCE=false from the .env file and restart BidForge.' };
  }
  const egress = validateOutboundEndpoint(AI_PROVIDER_PRESETS[provider].modelsEndpoint);
  if (!egress.ok) return { ok: false, note: 'The provider could not be reached from this server.' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(getConfig().aiTimeoutMs, MODEL_LIST_TIMEOUT_MS));
  let reason: string;
  try {
    const res = await fetch(egress.url.toString(), {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'application/json', ...headersFor(provider, apiKey) },
      signal: controller.signal,
    });
    if (res.ok) {
      const raw = await readBounded(res);
      if (raw !== null) {
        let data: unknown = null;
        try {
          data = JSON.parse(raw);
        } catch {
          data = null;
        }
        if (data !== null) {
          const models = parseModelList(provider, data);
          if (models.length > 0) return { ok: true, models };
          return { ok: false, note: 'The provider lists no chat models for this key. Check the key’s project and billing on the provider’s site.' };
        }
      }
      reason = 'unexpected answer';
    } else {
      await res.body?.cancel().catch(() => undefined);
      reason = `HTTP ${res.status}`;
    }
  } catch (err) {
    const failure = classifyNetworkError(err);
    logNetworkFailure('model list', provider, failure);
    reason = networkFailureReason(failure.kind);
  } finally {
    clearTimeout(timer);
  }
  return { ok: false, note: friendlyListFailure(provider, reason) };
}

async function readBounded(res: Response): Promise<string | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_LIST_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
