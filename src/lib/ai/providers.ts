/**
 * AI providers a workspace can connect with its own API key.
 *
 * Each one is reached through its OpenAI-compatible chat-completions endpoint, the only wire format
 * src/server/services/llm.ts speaks. The endpoint is fixed here and never comes from the browser,
 * so a saved key can only ever be sent to its own provider (every host is also on the egress
 * allowlist in src/server/security/ssrf.ts). The model name is the admin's choice; the default is
 * only a starting point and "Test connection" confirms it.
 *
 * Pure data and helpers: safe on the server and in the browser.
 */

export const AI_KEY_PROVIDERS = ['openai', 'anthropic', 'gemini'] as const;
export type AiKeyProvider = (typeof AI_KEY_PROVIDERS)[number];

export interface AiProviderPreset {
  id: AiKeyProvider;
  label: string;
  endpoint: string;
  defaultModel: string;
  /** Where the admin creates a key, shown as plain text (never fetched by the app). */
  keyPage: string;
  /**
   * The provider's own list of the models a key can use. Fixed here like the endpoint, so a key is
   * only ever sent to its own provider. Every host is on the egress allowlist.
   */
  modelsEndpoint: string;
}

export const AI_PROVIDER_PRESETS: Record<AiKeyProvider, AiProviderPreset> = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    // gpt-4.1-mini is marked deprecated on OpenAI's model page (read 28 Dec 2026); GPT-6.2 Sol is the
    // model OpenAI lists as balancing intelligence and cost, and it serves Chat Completions.
    defaultModel: 'gpt-6.2-sol',
    keyPage: 'platform.openai.com',
    modelsEndpoint: 'https://api.openai.com/v1/models',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    endpoint: 'https://api.anthropic.com/v1/chat/completions',
    defaultModel: 'claude-sonnet-5-5',
    keyPage: 'console.anthropic.com',
    modelsEndpoint: 'https://api.anthropic.com/v1/models?limit=1000',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    // Google serves the 2.5 models only to accounts that used them before (deprecations page, read
    // 27 Dec 2026) and recommends 3.8 Flash for new projects.
    defaultModel: 'gemini-3.8-flash',
    keyPage: 'aistudio.google.com',
    modelsEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
  },
};

export function isAiKeyProvider(v: unknown): v is AiKeyProvider {
  return typeof v === 'string' && (AI_KEY_PROVIDERS as readonly string[]).includes(v);
}

/**
 * Which provider a key belongs to, from the prefix each provider puts on its keys:
 * Anthropic "sk-ant-", OpenAI "sk-" (including "sk-proj-"), Google "AIza".
 * Null when the key has no known prefix: the admin then picks the provider. The key is never sent to
 * a provider just to find out, because that would hand it to a company it does not belong to.
 */
export function detectProviderFromKey(raw: string): AiKeyProvider | null {
  const k = raw.trim();
  if (/^sk-ant-[A-Za-z0-9_-]{8,}$/.test(k)) return 'anthropic';
  if (/^AIza[0-9A-Za-z_-]{30,}$/.test(k)) return 'gemini';
  if (/^sk-(?!ant-)[A-Za-z0-9_-]{8,}$/.test(k)) return 'openai';
  return null;
}

/** One model a key can use, as the provider's list names it. */
export interface AiModelOption {
  id: string;
  /** The provider's display name, cleaned; the id when it gives none. */
  label: string;
  /** True for a model the provider still lists but serves only to accounts that used it before. */
  olderAccountsOnly: boolean;
}

/**
 * Models a provider still lists but no longer serves to new keys (Google's deprecations page, read
 * 27 Dec 2026). They stay in the list for keys that can use them, marked, and are never suggested.
 */
export const OLDER_ACCOUNTS_ONLY_MODELS: Record<AiKeyProvider, readonly string[]> = {
  openai: [],
  anthropic: [],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
};

/**
 * Current chat models per provider, from each provider's own models page (read 28 Dec 2026). The
 * form offers these when the key's own list cannot be loaded, so an admin can always pick from a
 * dropdown. A key may not have every one of them: "Test connection" confirms the choice. Keep the
 * preset default first.
 */
export const BUILT_IN_MODELS: Record<AiKeyProvider, readonly AiModelOption[]> = {
  openai: [
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', olderAccountsOnly: false },
    { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', olderAccountsOnly: false },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', olderAccountsOnly: false },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', olderAccountsOnly: false },
    { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini', olderAccountsOnly: false },
  ],
  anthropic: [
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', olderAccountsOnly: false },
    { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', olderAccountsOnly: false },
    { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', olderAccountsOnly: false },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', olderAccountsOnly: false },
    { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', olderAccountsOnly: false },
  ],
  gemini: [
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', olderAccountsOnly: false },
    { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', olderAccountsOnly: false },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', olderAccountsOnly: false },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', olderAccountsOnly: false },
    { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (preview)', olderAccountsOnly: false },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', olderAccountsOnly: true },
  ],
};

/** Models tried first when suggesting one, best first. The preset default always comes first. */
const PREFERRED_MODELS: Record<AiKeyProvider, RegExp[]> = {
  openai: [/^gpt-[\d.]+-mini$/, /^gpt-[\d.]+$/, /^gpt-/],
  anthropic: [/sonnet/, /haiku/, /opus/],
  gemini: [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-flash-lite$/, /^gemini-[\d.]+-pro$/, /flash/],
};

/**
 * The model to pick for a key when its saved model is not in the key's list: the preset default when
 * the key has it, otherwise the first model matching the provider's preferred families (the list is
 * newest first). Never a model served only to older accounts. Null for an empty list.
 */
export function suggestModel(provider: AiKeyProvider, models: AiModelOption[]): string | null {
  const usable = models.filter((m) => !m.olderAccountsOnly);
  if (usable.length === 0) return null;
  const preset = AI_PROVIDER_PRESETS[provider].defaultModel;
  if (usable.some((m) => m.id === preset)) return preset;
  for (const re of PREFERRED_MODELS[provider]) {
    const hit = usable.find((m) => re.test(m.id) && !/preview|exp|latest/.test(m.id));
    if (hit) return hit.id;
  }
  return usable[0]?.id ?? null;
}

/** The answer of POST /api/ai/keys/models. */
export interface AiModelsAnswer {
  ok: boolean;
  /** The provider the list is for, or null when it could not be told. */
  provider: AiKeyProvider | null;
  /** What the key's prefix says, or null when it has no known prefix. */
  detectedProvider: AiKeyProvider | null;
  models: AiModelOption[];
  /** A model to pick when the current one is not in the list. */
  suggested: string | null;
  /** Why there is no list, as an English sentence the screens translate. */
  note: string | null;
  /** For a saved key: its model, and whether the key's list has it. */
  savedModel?: string;
  savedModelListed?: boolean;
}

/** A model name: letters, digits and . _ - : / only, so it cannot carry markup or a URL. */
export const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;

/** An API key: 16 to 400 visible ASCII characters with no spaces. */
export const API_KEY_PATTERN = /^[\x21-\x7E]{16,400}$/;

/** The last four characters of a key, the only part ever shown again. */
export function keyHint(apiKey: string): string {
  return apiKey.slice(-4);
}

/** "••••1234" for display. */
export function maskedKey(hint: string): string {
  return hint ? `••••${hint}` : '••••';
}

/** The most keys one workspace can save. */
export const MAX_AI_KEYS = 10;

/** A key's name: 1 to 60 characters, no angle brackets or control characters. */
export const KEY_NAME_PATTERN = /^[^<>\u0000-\u001f\u007f]{1,60}$/;

/** The three agents, as the key settings name them (same keys as PIPELINE_AGENT_KEYS). */
export const AI_AGENT_KEYS = ['tender_analyst', 'proposal_writer', 'compliance_reviewer'] as const;
export type AiAgentKey = (typeof AI_AGENT_KEYS)[number];

/** What a screen may know about one saved key. */
export interface AiKeyView {
  id: string;
  name: string;
  provider: AiKeyProvider;
  providerLabel: string;
  model: string;
  /** Last four characters. Admins only; null for everyone else. */
  keyHint: string | null;
  /** False when the stored value can no longer be decrypted (for example after a secret change). */
  readable: boolean;
  updatedAt: string;
  updatedBy: string | null;
  lastTest: { at: string; ok: boolean; note: string } | null;
  /** Where this key is used now: 'main' and/or the agents that use it. */
  usedBy: Array<'main' | AiAgentKey>;
}

/**
 * shared: all three agents use the main key.
 * per_agent: each agent has its own choice: 'main' (same as the main key), a key id, or 'rules'.
 */
export type AiKeyMode = 'shared' | 'per_agent';
export const AGENT_CHOICE_MAIN = 'main';
export const AGENT_CHOICE_RULES = 'rules';

export interface AiKeyAssignment {
  mode: AiKeyMode;
  /** Used by tender reading, drafting and the assistant, and by every agent in shared mode. */
  mainKeyId: string | null;
  /** Each agent's choice in per_agent mode: 'main', 'rules' or a key id. */
  agents: Record<AiAgentKey, string>;
}

/** Which provider and model an agent will use, worked out on the server from the settings and checks. */
export interface AgentModelInfo {
  agent: AiAgentKey;
  /** workspace: one of the workspace's keys; server: the model this deployment is set up with; rules: no model. */
  source: 'workspace' | 'server' | 'rules';
  /** "OpenAI", "Anthropic Claude", "Google Gemini", "Your server" or "This deployment's provider". */
  providerLabel: string | null;
  model: string | null;
  keyId: string | null;
  keyName: string | null;
  /** Why the agent uses the built-in rules, as an English sentence the screens translate. */
  reason: string | null;
}

/** Whether the saved key can actually be used now, and why not. */
export interface AiGateStatus {
  serverAllowsExternal: boolean;
  workspaceAllowsExternal: boolean;
  killSwitch: boolean;
  /** Data location is "Saudi Arabia only": external providers are never used. */
  ksaOnly?: boolean;
  /** An admin confirmed the current notice about sending data outside Saudi Arabia. */
  noticeConfirmed?: boolean;
  noticeConfirmedAt?: string | null;
}

