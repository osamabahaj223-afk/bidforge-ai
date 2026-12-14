const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'secret',
  'sessionsecret',
  'token',
  'apikey',
  'api_key',
  'authorization',
  'cookie',
  'rawdocument',
  'extractedpages',
]);

function redactValue(key: string, value: unknown): unknown {
  const normalizedKey = key.toLowerCase();
  if (SENSITIVE_KEYS.has(normalizedKey)) {
    return '[REDACTED]';
  }
  if (typeof value === 'string') {
    if (value.length > 500) {
      return `${value.slice(0, 120)}... [TRUNCATED ${value.length} chars]`;
    }
    if (/bearer\s+[a-z0-9._-]+/i.test(value)) {
      return '[REDACTED_BEARER_TOKEN]';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactValue(key, item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(k, v);
    }
    return out;
  }
  return value;
}

export function logEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(redactValue('meta', meta) as Record<string, unknown>),
  };
  const line = JSON.stringify(payload);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else if (process.env.NODE_ENV !== 'test') {
    console.info(line);
  }
}
