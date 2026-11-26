import crypto from 'node:crypto';
import { getConfig } from '../config';

export function randomId(prefix = ''): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export interface SignedSessionPayload {
  userId: string;
  tenantId: string;
  iat: number;
  exp: number;
  nonce: string;
}

export function signSessionToken(payload: Omit<SignedSessionPayload, 'iat' | 'exp' | 'nonce'>, ttlSeconds = 8 * 3600): string {
  const { sessionSecret } = getConfig();
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: SignedSessionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
    nonce: crypto.randomBytes(12).toString('hex'),
  };
  const body = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SignedSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const { sessionSecret } = getConfig();
  const expectedSig = crypto.createHmac('sha256', sessionSecret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedSessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed.userId || !parsed.tenantId || typeof parsed.exp !== 'number' || parsed.exp < now) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function canonicalizeJsonValue(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map(canonicalizeJsonValue);
  }
  if (val !== null && typeof val === 'object') {
    const record = val as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(record).sort()) {
      const v = record[k];
      if (v !== undefined) {
        sorted[k] = canonicalizeJsonValue(v);
      }
    }
    return sorted;
  }
  return val;
}

export function canonicalJsonStringify(val: unknown): string {
  return JSON.stringify(canonicalizeJsonValue(val));
}

export function computeAuditEventHash(params: {
  id: string;
  tenantId: string;
  actorId: string | null;
  eventType: string;
  resourceType: string;
  resourceId: string;
  metadataJson: string;
  prevHash: string;
  createdAt: string;
}): string {
  const canonical = [
    params.id,
    params.tenantId,
    params.actorId ?? 'system',
    params.eventType,
    params.resourceType,
    params.resourceId,
    params.metadataJson,
    params.prevHash,
    params.createdAt,
  ].join('|');
  return sha256Hex(canonical);
}

export function signShortLivedFileToken(params: {
  tenantId: string;
  resourceType: 'source' | 'export';
  resourceId: string;
  ttlSeconds?: number;
}): string {
  const { fileTokenSecret } = getConfig();
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 120);
  const payload = Buffer.from(
    JSON.stringify({
      tenantId: params.tenantId,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      exp,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', fileTokenSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyShortLivedFileToken(
  token: string,
  expectedTenantId: string,
  expectedResourceType: 'source' | 'export',
  expectedResourceId: string
): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const { fileTokenSecret } = getConfig();
  const expectedSig = crypto.createHmac('sha256', fileTokenSecret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      tenantId: string;
      resourceType: string;
      resourceId: string;
      exp: number;
    };
    const now = Math.floor(Date.now() / 1000);
    return (
      data.tenantId === expectedTenantId &&
      data.resourceType === expectedResourceType &&
      data.resourceId === expectedResourceId &&
      data.exp >= now
    );
  } catch {
    return false;
  }
}
