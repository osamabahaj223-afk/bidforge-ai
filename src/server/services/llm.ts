import net from 'node:net';
import { getConfig } from '../config';
import { validateOutboundEndpoint } from '../security/ssrf';
import { classifyNetworkError, logNetworkFailure, networkFailureReason } from './ai-network';
import { AI_PROVIDER_PRESETS, type AiKeyProvider } from '@/lib/ai/providers';

/**
 * Bounded model access for the drafting stage.
 *
 * There is exactly one capability here: send one prompt, get one block of text back. The model
 * has no tools, cannot write to the database, cannot export and cannot reach the network; its
 * output is treated as untrusted text and validated by the caller before it is stored.
 *
 * Providers (all speak the OpenAI-compatible chat-completions wire format):
 *   demo_deterministic       no model call; drafts come from deterministic templates.
 *   local_openai_compatible  a model server the operator runs inside the deployment (for example
 *                            Ollama or vLLM). Tender content never leaves the machine/network.
 *   openai_compatible        an external HTTPS provider on the egress allowlist. Requires consent
 *                            at both levels: the deployment flag and the tenant setting.
 */
export type LlmProviderType = 'demo_deterministic' | 'local_openai_compatible' | 'openai_compatible';

/** A workspace's own provider key, decrypted on the server just before use (see ai-credentials.ts). */
export interface WorkspaceProviderKey {
  provider: AiKeyProvider;
  model: string;
  apiKey: string;
  /** The saved key's id and name on the AI dashboard, when it is one of the workspace's keys. */
  id?: string;
  name?: string;
}

export interface LlmTenantPolicy {
  providerType: string;
  modelName: string;
  endpointUrl: string | null;
  allowExternalInference: boolean;
  maxTokensPerRun: number;
  /** Set when an admin saved the workspace's own API key on the AI dashboard. */
  workspaceKey?: WorkspaceProviderKey | null;
  /** The workspace keeps its data in Saudi Arabia only (Administration, Data location). */
  dataLocationKsaOnly?: boolean;
  /** An admin confirmed the current notice about sending data outside Saudi Arabia. Treated as true when not given. */
  externalNoticeConfirmed?: boolean;
}

/** Reasons that a workspace's data-location settings stop text from going to an external provider. */
export const KSA_ONLY_REASON = 'This workspace keeps its data in Saudi Arabia only (Data location in Administration)';
export const NOTICE_NOT_CONFIRMED_REASON = 'An admin has not yet confirmed the notice about sending data outside Saudi Arabia';

function dataLocationBlock(policy: LlmTenantPolicy): string | null {
  if (policy.dataLocationKsaOnly) return KSA_ONLY_REASON;
  return null;
}

function noticeBlock(policy: LlmTenantPolicy): string | null {
  if (policy.externalNoticeConfirmed === false) return NOTICE_NOT_CONFIRMED_REASON;
  return null;
}

export type LlmTarget =
  | { kind: 'none'; reason: string }
  | {
      kind: 'local' | 'external';
      provider: LlmProviderType;
      url: URL;
      model: string;
      apiKey?: string;
      /** Which key is used: the workspace's own (AI dashboard) or the deployment's (AI_API_KEY). */
      keySource?: 'workspace' | 'deployment';
    };

export type LlmResult = { ok: true; text: string; model: string } | { ok: false; reason: string };

const MAX_RESPONSE_BYTES = 512 * 1024;

function isPrivateHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;
  // Single-label names are container/service names on a private network (e.g. "ollama").
  if (!h.includes('.') && !h.includes(':')) return true;
  if (net.isIPv4(h)) {
    const [a = 0, b = 0] = h.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (net.isIPv6(h)) return h === '::1' || h.startsWith('fc') || h.startsWith('fd');
  return false;
}

/**
 * A "local" endpoint must really be local: loopback, a private address or a service name on the
 * deployment's own network. This keeps the data-stays-here promise honest even if the variable
 * is set carelessly.
 */
export function validateLocalModelEndpoint(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only http(s) endpoints are permitted' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded URL credentials are not permitted' };
  }
  if (!isPrivateHost(parsed.hostname)) {
    return { ok: false, reason: `Host ${parsed.hostname} is not a local/private address` };
  }
  return { ok: true, url: parsed };
}

/** Maps the stored tenant setting onto a provider this deployment actually supports. */
export function normalizeProviderType(raw: string | null | undefined): LlmProviderType {
  if (raw === 'local_openai_compatible') return 'local_openai_compatible';
  // "gemini" was a legacy label for the same OpenAI-compatible request.
  if (raw === 'openai_compatible' || raw === 'gemini') return 'openai_compatible';
  return 'demo_deterministic';
}

/**
 * A workspace's own key goes only to its provider's fixed endpoint, and only with consent at both
 * levels: the server's AI_ALLOW_EXTERNAL_INFERENCE flag (on unless set to false) and the workspace admin's switch. It is
 * the admin's explicit choice, so it takes the place of the deployment's provider for this workspace.
 */
export function resolveWorkspaceKeyTarget(policy: LlmTenantPolicy): LlmTarget | null {
  const key = policy.workspaceKey;
  if (!key) return null;
  const cfg = getConfig();
  if (!cfg.aiAllowExternalInference) {
    return { kind: 'none', reason: 'External AI is switched off on this server (AI_ALLOW_EXTERNAL_INFERENCE=false)' };
  }
  const location = dataLocationBlock(policy);
  if (location) return { kind: 'none', reason: location };
  if (!policy.allowExternalInference) {
    return { kind: 'none', reason: 'External AI is not allowed for this workspace yet' };
  }
  const notice = noticeBlock(policy);
  if (notice) return { kind: 'none', reason: notice };
  const egress = validateOutboundEndpoint(AI_PROVIDER_PRESETS[key.provider].endpoint);
  if (!egress.ok) return { kind: 'none', reason: `Endpoint blocked by egress policy: ${egress.reason}` };
  return { kind: 'external', provider: 'openai_compatible', url: egress.url, model: key.model, apiKey: key.apiKey, keySource: 'workspace' };
}

export function resolveLlmTarget(policy: LlmTenantPolicy): LlmTarget {
  const cfg = getConfig();
  const own = resolveWorkspaceKeyTarget(policy);
  if (own) return own;
  const tenantProvider = normalizeProviderType(policy.providerType);

  if (tenantProvider === 'demo_deterministic') {
    return { kind: 'none', reason: 'Tenant provider is the deterministic template engine' };
  }
  // A tenant can only select a provider the operator has enabled for the whole deployment.
  if (cfg.aiProvider !== tenantProvider) {
    return { kind: 'none', reason: `Provider "${tenantProvider}" is not enabled for this deployment` };
  }

  if (tenantProvider === 'local_openai_compatible') {
    // The endpoint comes from server configuration only, never from tenant-editable data.
    if (!cfg.aiEndpointUrl) return { kind: 'none', reason: 'AI_ENDPOINT_URL is not configured' };
    const check = validateLocalModelEndpoint(cfg.aiEndpointUrl);
    if (!check.ok) return { kind: 'none', reason: `Local model endpoint rejected: ${check.reason}` };
    const model = cfg.aiModel;
    if (!model) return { kind: 'none', reason: 'AI_MODEL is not configured' };
    return { kind: 'local', provider: tenantProvider, url: check.url, model, apiKey: cfg.aiApiKey, keySource: 'deployment' };
  }

  if (!cfg.aiAllowExternalInference || !policy.allowExternalInference) {
    return { kind: 'none', reason: 'External inference is not permitted by deployment and tenant settings' };
  }
  const blocked = dataLocationBlock(policy) ?? noticeBlock(policy);
  if (blocked) return { kind: 'none', reason: blocked };
  const endpoint = policy.endpointUrl ?? cfg.aiEndpointUrl;
  if (!cfg.aiApiKey || !endpoint) {
    return { kind: 'none', reason: 'External provider endpoint or API key is not configured' };
  }
  const egress = validateOutboundEndpoint(endpoint);
  if (!egress.ok) return { kind: 'none', reason: `Endpoint blocked by egress policy: ${egress.reason}` };
  return {
    kind: 'external',
    provider: tenantProvider,
    url: egress.url,
    model: cfg.aiModel ?? policy.modelName,
    apiKey: cfg.aiApiKey,
    keySource: 'deployment',
  };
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
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * One chat-completion call with a hard timeout and bounded response size.
 * Never throws: any failure is returned as a reason so the caller can fall back cleanly.
 */
export async function callChatCompletion(params: {
  target: Extract<LlmTarget, { kind: 'local' | 'external' }>;
  system: string;
  user: string;
  maxTokens: number;
}): Promise<LlmResult> {
  const { target, system, user, maxTokens } = params;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), getConfig().aiTimeoutMs);
  try {
    const res = await fetch(target.url.toString(), {
      method: 'POST',
      // Never follow redirects: an allowlisted host must not be able to bounce the request elsewhere.
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(target.apiKey ? { Authorization: `Bearer ${target.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: target.model,
        max_tokens: maxTokens,
        temperature: 0.2,
        stream: false,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, reason: `Model endpoint returned HTTP ${res.status}` };
    const raw = await readBounded(res);
    if (raw === null) return { ok: false, reason: 'Model response exceeded the size limit' };
    let data: { choices?: Array<{ message?: { content?: unknown }; finish_reason?: string }> };
    try {
      data = JSON.parse(raw);
    } catch {
      return { ok: false, reason: 'Model endpoint returned invalid JSON' };
    }
    const choice = data.choices?.[0];
    const text = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
    if (!text) return { ok: false, reason: 'Model returned an empty response' };
    if (choice?.finish_reason === 'length') {
      return { ok: false, reason: 'Model output was cut off at the token limit' };
    }
    return { ok: true, text, model: target.model };
  } catch (err) {
    const failure = classifyNetworkError(err);
    if (failure.kind === 'timeout') return { ok: false, reason: 'Model request timed out' };
    logNetworkFailure('model call', String(target.provider), failure);
    // "(dns)", "(certificate)", "(refused)" or "(unknown)", so the admin is told what to check.
    return { ok: false, reason: `Model endpoint ${networkFailureReason(failure.kind)}` };
  } finally {
    clearTimeout(timer);
  }
}
