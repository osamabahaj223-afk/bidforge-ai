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
}

export const AI_PROVIDER_PRESETS: Record<AiKeyProvider, AiProviderPreset> = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4.1-mini',
    keyPage: 'platform.openai.com',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    endpoint: 'https://api.anthropic.com/v1/chat/completions',
    defaultModel: 'claude-sonnet-5-5',
    keyPage: 'console.anthropic.com',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    defaultModel: 'gemini-2.5-flash',
    keyPage: 'aistudio.google.com',
  },
};

export function isAiKeyProvider(v: unknown): v is AiKeyProvider {
  return typeof v === 'string' && (AI_KEY_PROVIDERS as readonly string[]).includes(v);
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
}

