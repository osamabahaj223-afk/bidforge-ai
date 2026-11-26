import path from 'node:path';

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
  enableDemoMode: boolean;
  aiProvider: 'demo_deterministic' | 'openai_compatible' | 'gemini';
  aiAllowExternalInference: boolean;
  aiDataRegion: string;
  aiApiKey?: string;
  aiEndpointUrl?: string;
  malwareScanner: 'builtin_heuristic' | 'clamav_icap';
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
      : 'dev-only-session-secret-do-not-use-in-production-32bytes');

  const fileTokenSecret =
    process.env.FILE_TOKEN_SECRET ||
    (nodeEnv === 'production'
      ? (() => {
          throw new Error('FILE_TOKEN_SECRET must be set in production');
        })()
      : 'dev-only-file-token-secret-do-not-use-in-production-32b');

  if (nodeEnv === 'production' && dbDialect !== 'postgres') {
    throw new Error('Production deployment requires DB_DIALECT=postgres (SQLite is allowed only for local demo/test).');
  }

  if (nodeEnv === 'production' && process.env.ENABLE_DEMO_MODE === 'true') {
    throw new Error('ENABLE_DEMO_MODE cannot be enabled in production.');
  }

  return {
    nodeEnv,
    appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:3000',
    dbDialect,
    databaseUrl,
    sessionSecret,
    fileTokenSecret,
    storageRoot: path.resolve(process.cwd(), process.env.STORAGE_ROOT || 'storage'),
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024),
    maxPdfPages: Number(process.env.MAX_PDF_PAGES || 150),
    maxArchiveUncompressedBytes: Number(process.env.MAX_ARCHIVE_UNCOMPRESSED_BYTES || 25 * 1024 * 1024),
    enableDemoMode: nodeEnv !== 'production' && process.env.ENABLE_DEMO_MODE === 'true',
    aiProvider:
      process.env.AI_PROVIDER === 'openai_compatible' || process.env.AI_PROVIDER === 'gemini'
        ? process.env.AI_PROVIDER
        : 'demo_deterministic',
    aiAllowExternalInference: process.env.AI_ALLOW_EXTERNAL_INFERENCE === 'true',
    aiDataRegion: process.env.AI_DATA_REGION || 'configurable-pending-review',
    aiApiKey: process.env.AI_API_KEY,
    aiEndpointUrl: process.env.AI_ENDPOINT_URL,
    malwareScanner: process.env.MALWARE_SCANNER === 'clamav_icap' ? 'clamav_icap' : 'builtin_heuristic',
  };
}
