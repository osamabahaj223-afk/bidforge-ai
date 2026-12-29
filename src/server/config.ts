import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPublishedSecret } from './security/published-secrets';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  appBaseUrl: string;
  dbDialect: 'sqlite' | 'postgres';
  databaseUrl: string;
  sessionSecret: string;
  fileTokenSecret: string;
  storageRoot: string;
  maxUploadBytes: number;
  maxPdfPages: number;
  maxArchiveUncompressedBytes: number;
  /** Most pages of one file read with OCR; later scanned pages are marked for manual review. */
  maxOcrPages: number;
  /** Largest uploaded image, in pixels (width x height), so one photo cannot exhaust memory. */
  maxImagePixels: number;
  enableDemoMode: boolean;
  /** Password for the synthetic demo accounts. Only used when demo mode is explicitly enabled. */
  demoUserPassword?: string;
  /** Run SQL migrations (and demo seeding) from the web process on first use. Off when a migrate job owns the schema. */
  dbAutoMigrate: boolean;
  /** Number of trusted reverse-proxy hops in front of the app (0 = ignore X-Forwarded-For entirely). */
  trustedProxyHops: number;
  aiProvider: 'demo_deterministic' | 'openai_compatible' | 'local_openai_compatible';
  aiAllowExternalInference: boolean;
  aiDataRegion: string;
  aiApiKey?: string;
  aiEndpointUrl?: string;
  aiModel?: string;
  aiTimeoutMs: number;
  /** Secret for encrypting workspace AI keys at rest. Falls back to a key derived from SESSION_SECRET. */
  aiKeyEncryptionSecret?: string;
  /**
   * builtin_heuristic: only the built-in file checks. clamd: the built-in checks and then ClamAV's clamd
   * daemon, over TCP or a Unix socket. The old value "clamav_icap" is read as clamd.
   */
  malwareScanner: 'builtin_heuristic' | 'clamd';
  clamdHost: string;
  clamdPort: number;
  /** Unix socket path; when set it is used instead of host and port. */
  clamdSocket?: string;
  clamdTimeoutMs: number;
  /**
   * Email addresses of the platform owner's admin accounts (comma-separated PLATFORM_OWNER_EMAILS).
   * Only these accounts see the platform view that manages every company's subscription. Empty by
   * default, so nobody has it until the owner names their own account.
   */
  platformOwnerEmails: string[];
  /** How subscription payments are collected. Only "manual" (invoices recorded by hand, test mode) exists today. */
  billingProvider: 'manual';
}

const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER_SECRET = /^(replace|changeme|change-me|example|your-)/i;

function requireStrongSecret(name: string, value: string): void {
  if (value.length < MIN_SECRET_LENGTH || PLACEHOLDER_SECRET.test(value)) {
    throw new Error(`${name} must be a random value of at least ${MIN_SECRET_LENGTH} characters (placeholders are rejected)`);
  }
  if (isPublishedSecret(value)) {
    throw new Error(
      `${name} is a value that was published in the BidForge repository, so anyone can know it. Set a new random value (windows/START-BIDFORGE.bat does this for you).`
    );
  }
}

/** Fixed secrets for the automated tests only, so a test can sign its own session tokens. */
const TEST_SESSION_SECRET = 'dev-only-session-secret-do-not-use-in-production-32bytes';
const TEST_FILE_TOKEN_SECRET = 'dev-only-file-token-secret-do-not-use-in-production-32b';

interface LocalSecrets {
  sessionSecret: string;
  fileTokenSecret: string;
}

let localSecretsCache: { file: string; secrets: LocalSecrets } | null = null;

/**
 * Secrets for `npm run dev` when SESSION_SECRET or FILE_TOKEN_SECRET is not set. Each install makes
 * its own random pair once and keeps it in data/.local-secrets.json (git-ignored, readable by this
 * user only), so sessions survive a restart but no two installs share a key. Earlier versions used a
 * fixed value printed in this file; anything sealed under it is sealed again on start (reseal.ts).
 */
function localDevSecrets(): LocalSecrets {
  const file = path.resolve(process.cwd(), 'data', '.local-secrets.json');
  if (localSecretsCache?.file === file) return localSecretsCache.secrets;
  let secrets: LocalSecrets | null = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LocalSecrets>;
    if (
      typeof parsed.sessionSecret === 'string' &&
      typeof parsed.fileTokenSecret === 'string' &&
      parsed.sessionSecret.length >= MIN_SECRET_LENGTH &&
      parsed.fileTokenSecret.length >= MIN_SECRET_LENGTH
    ) {
      secrets = { sessionSecret: parsed.sessionSecret, fileTokenSecret: parsed.fileTokenSecret };
    }
  } catch {
    // Not there yet, or unreadable: make a new pair below.
  }
  if (!secrets) {
    secrets = {
      sessionSecret: crypto.randomBytes(48).toString('base64url'),
      fileTokenSecret: crypto.randomBytes(48).toString('base64url'),
    };
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      // 'wx' creates the file only if it is not there, so two dev workers starting together agree.
      fs.writeFileSync(file, JSON.stringify(secrets), { mode: 0o600, flag: 'wx' });
    } catch {
      try {
        const winner = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LocalSecrets>;
        if (
          typeof winner.sessionSecret === 'string' &&
          typeof winner.fileTokenSecret === 'string' &&
          winner.sessionSecret.length >= MIN_SECRET_LENGTH &&
          winner.fileTokenSecret.length >= MIN_SECRET_LENGTH
        ) {
          secrets = { sessionSecret: winner.sessionSecret, fileTokenSecret: winner.fileTokenSecret };
        }
      } catch {
        // Read-only folder: the pair lives for this process only, so sessions end on restart.
      }
    }
  }
  localSecretsCache = { file, secrets };
  return secrets;
}

function isLoopbackUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * External AI is allowed by default. Only an explicit "false" (or "0", "no", "off") switches it off,
 * so a fresh or existing local install works with a saved key and no .env edit.
 */
export function externalInferenceAllowed(raw: string | undefined): boolean {
  const value = raw?.trim().toLowerCase();
  return !(value === 'false' || value === '0' || value === 'no' || value === 'off');
}

export function getConfig(): AppConfig {
  const nodeEnv =
    process.env.NODE_ENV === 'production'
      ? 'production'
      : process.env.NODE_ENV === 'test'
        ? 'test'
        : 'development';

  const dbDialect = process.env.DB_DIALECT === 'postgres' ? 'postgres' : 'sqlite';
  const databaseUrl =
    process.env.DATABASE_URL ||
    (dbDialect === 'sqlite'
      ? path.resolve(process.cwd(), 'data', nodeEnv === 'test' ? 'bidforge-test.sqlite' : 'bidforge-demo.sqlite')
      : '');

  const sessionSecret =
    process.env.SESSION_SECRET ||
    (nodeEnv === 'production'
      ? (() => {
          throw new Error('SESSION_SECRET must be set in production');
        })()
      : nodeEnv === 'test'
        ? TEST_SESSION_SECRET
        : localDevSecrets().sessionSecret);

  const fileTokenSecret =
    process.env.FILE_TOKEN_SECRET ||
    (nodeEnv === 'production'
      ? (() => {
          throw new Error('FILE_TOKEN_SECRET must be set in production');
        })()
      : nodeEnv === 'test'
        ? TEST_FILE_TOKEN_SECRET
        : localDevSecrets().fileTokenSecret);

  if (nodeEnv === 'production' && dbDialect !== 'postgres') {
    throw new Error('Production deployment requires DB_DIALECT=postgres (SQLite is allowed only for local demo/test).');
  }

  const appBaseUrl = process.env.APP_BASE_URL || 'http://localhost:3000';
  if (nodeEnv === 'production') {
    requireStrongSecret('SESSION_SECRET', sessionSecret);
    requireStrongSecret('FILE_TOKEN_SECRET', fileTokenSecret);
    if (sessionSecret === fileTokenSecret) {
      throw new Error('SESSION_SECRET and FILE_TOKEN_SECRET must be different values');
    }
    if (process.env.AI_KEY_ENCRYPTION_SECRET) {
      requireStrongSecret('AI_KEY_ENCRYPTION_SECRET', process.env.AI_KEY_ENCRYPTION_SECRET);
      if (process.env.AI_KEY_ENCRYPTION_SECRET === sessionSecret || process.env.AI_KEY_ENCRYPTION_SECRET === fileTokenSecret) {
        throw new Error('AI_KEY_ENCRYPTION_SECRET must be different from SESSION_SECRET and FILE_TOKEN_SECRET');
      }
    }
    // Session cookies are only marked Secure over HTTPS; plain HTTP is tolerated for loopback only.
    if (!appBaseUrl.startsWith('https://') && !isLoopbackUrl(appBaseUrl)) {
      throw new Error('APP_BASE_URL must be an https:// URL in production (http is allowed only for localhost)');
    }
  }

  const rawProvider = process.env.AI_PROVIDER;
  const aiProvider: AppConfig['aiProvider'] =
    rawProvider === 'openai_compatible' || rawProvider === 'local_openai_compatible'
      ? rawProvider
      : 'demo_deterministic';

  return {
    nodeEnv,
    appBaseUrl,
    dbDialect,
    databaseUrl,
    sessionSecret,
    fileTokenSecret,
    storageRoot: path.resolve(process.cwd(), process.env.STORAGE_ROOT || 'storage'),
    maxUploadBytes: positiveInt(process.env.MAX_UPLOAD_BYTES, 10 * 1024 * 1024),
    maxPdfPages: positiveInt(process.env.MAX_PDF_PAGES, 150),
    maxArchiveUncompressedBytes: positiveInt(process.env.MAX_ARCHIVE_UNCOMPRESSED_BYTES, 25 * 1024 * 1024),
    maxOcrPages: positiveInt(process.env.MAX_OCR_PAGES, 50),
    maxImagePixels: positiveInt(process.env.MAX_IMAGE_PIXELS, 40_000_000),
    // Demo mode seeds synthetic tenants with a published password, so it is strictly opt-in.
    enableDemoMode: process.env.ENABLE_DEMO_MODE === 'true',
    demoUserPassword: process.env.DEMO_USER_PASSWORD || undefined,
    dbAutoMigrate: process.env.DB_AUTO_MIGRATE !== 'false',
    trustedProxyHops: Math.max(0, Math.floor(Number(process.env.TRUSTED_PROXY_HOPS || 0)) || 0),
    aiProvider,
    // On unless the operator writes AI_ALLOW_EXTERNAL_INFERENCE=false. A workspace still needs its
    // admin's own switch (provider_configs.allow_external_inference) before tender text leaves.
    aiAllowExternalInference: externalInferenceAllowed(process.env.AI_ALLOW_EXTERNAL_INFERENCE),
    aiDataRegion: process.env.AI_DATA_REGION || 'configurable-pending-review',
    aiApiKey: process.env.AI_API_KEY || undefined,
    aiEndpointUrl: process.env.AI_ENDPOINT_URL || undefined,
    aiModel: process.env.AI_MODEL || undefined,
    aiTimeoutMs: positiveInt(process.env.AI_TIMEOUT_MS, 60_000),
    aiKeyEncryptionSecret: process.env.AI_KEY_ENCRYPTION_SECRET || undefined,
    malwareScanner: process.env.MALWARE_SCANNER === 'clamd' || process.env.MALWARE_SCANNER === 'clamav_icap' ? 'clamd' : 'builtin_heuristic',
    clamdHost: process.env.CLAMD_HOST || 'clamav',
    clamdPort: positiveInt(process.env.CLAMD_PORT, 3310),
    clamdSocket: process.env.CLAMD_SOCKET || undefined,
    clamdTimeoutMs: positiveInt(process.env.CLAMD_TIMEOUT_MS, 60_000),
    platformOwnerEmails: (process.env.PLATFORM_OWNER_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)),
    // A real payment provider plugs in behind src/server/services/billing/provider.ts; see docs/billing.md.
    billingProvider: 'manual',
  };
}
