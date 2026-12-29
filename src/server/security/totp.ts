import crypto from 'node:crypto';
import { getConfig } from '../config';
import type { DatabaseAdapter } from '../db/adapter';
import { sha256Hex } from './crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(params: { secret: string; email: string; issuer?: string }): string {
  const issuer = params.issuer ?? 'BidForge AI';
  const label = encodeURIComponent(`${issuer}:${params.email}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(params.secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function generateTotpCode(secretBase32: string, stepOffset = 0, nowMs = Date.now()): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(nowMs / 1000 / 30) + stepOffset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const codeInt =
    (((hmac[offset]! & 0x7f) << 24) |
      ((hmac[offset + 1]! & 0xff) << 16) |
      ((hmac[offset + 2]! & 0xff) << 8) |
      (hmac[offset + 3]! & 0xff)) %
    1_000_000;
  return String(codeInt).padStart(6, '0');
}

/**
 * The time step (30-second counter since 1970) that the code belongs to, or null when it matches none
 * of the steps within `window` of now. Callers that sign someone in pass the step to claimTotpStep, so
 * the same code cannot be used twice.
 */
export function matchTotpStep(secretBase32: string, candidateCode: string, window = 1, nowMs = Date.now()): number | null {
  const normalized = candidateCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return null;
  const candBuf = Buffer.from(normalized, 'utf8');
  const current = Math.floor(nowMs / 1000 / 30);
  let matched: number | null = null;
  // Every step is compared, so the time taken does not depend on which one matched.
  for (let offset = -window; offset <= window; offset += 1) {
    const expected = generateTotpCode(secretBase32, offset, nowMs);
    const expBuf = Buffer.from(expected, 'utf8');
    if (candBuf.length === expBuf.length && crypto.timingSafeEqual(candBuf, expBuf) && matched === null) {
      matched = current + offset;
    }
  }
  return matched;
}

export function verifyTotpCode(secretBase32: string, candidateCode: string, window = 1): boolean {
  return matchTotpStep(secretBase32, candidateCode, window) !== null;
}

/**
 * Records `step` as this user's last accepted authenticator step, only if it is later than the last
 * one. Returns false when the code (or an older one) was already used: one atomic update, so two
 * requests with the same code cannot both pass.
 */
export async function claimTotpStep(db: DatabaseAdapter, userId: string, step: number): Promise<boolean> {
  const res = await db.execute(
    `UPDATE users SET mfa_last_totp_step = ? WHERE id = ? AND (mfa_last_totp_step IS NULL OR mfa_last_totp_step < ?)`,
    [step, userId, step]
  );
  return res.changes === 1;
}

function deriveMfaEncryptionKey(sessionSecret: string = getConfig().sessionSecret): Buffer {
  return crypto.createHash('sha256').update(`bidforge-mfa-key:${sessionSecret}`).digest();
}

/**
 * `sessionSecret` is for tests and for re-sealing seeds stored under an old secret (reseal.ts);
 * everything else uses the install's current SESSION_SECRET.
 */
export function encryptMfaSecret(secretBase32: string, sessionSecret?: string): string {
  const key = deriveMfaEncryptionKey(sessionSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptMfaSecret(stored: string, sessionSecret?: string): string | null {
  try {
    const [ivB64, tagB64, ctB64] = stored.split('.');
    if (!ivB64 || !tagB64 || !ctB64) return null;
    const key = deriveMfaEncryptionKey(sessionSecret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const plain = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64url')), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

export function generateRecoveryCodes(count = 8): { plainCodes: string[]; hashedCodes: string[] } {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = Array.from(crypto.randomBytes(10), (b) => alphabet[b % alphabet.length]).join('');
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5)}`;
    plainCodes.push(formatted);
    hashedCodes.push(sha256Hex(raw));
  }
  return { plainCodes, hashedCodes };
}

export function consumeRecoveryCode(
  hashedCodesJson: string | null | undefined,
  candidateCode: string
): { matched: boolean; remainingJson: string } {
  if (!hashedCodesJson) return { matched: false, remainingJson: '[]' };
  let hashes: string[] = [];
  try {
    hashes = JSON.parse(hashedCodesJson) as string[];
    if (!Array.isArray(hashes)) return { matched: false, remainingJson: '[]' };
  } catch {
    return { matched: false, remainingJson: '[]' };
  }
  const normalized = candidateCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 8) return { matched: false, remainingJson: JSON.stringify(hashes) };
  const candHash = sha256Hex(normalized);
  const candBuf = Buffer.from(candHash, 'utf8');

  let matchedIdx = -1;
  for (let i = 0; i < hashes.length; i += 1) {
    const hBuf = Buffer.from(String(hashes[i]), 'utf8');
    if (hBuf.length === candBuf.length && crypto.timingSafeEqual(hBuf, candBuf)) {
      matchedIdx = i;
    }
  }
  if (matchedIdx === -1) {
    return { matched: false, remainingJson: JSON.stringify(hashes) };
  }
  const remaining = hashes.filter((_, idx) => idx !== matchedIdx);
  return { matched: true, remainingJson: JSON.stringify(remaining) };
}

export interface MfaChallengePayload {
  purpose: 'mfa_challenge';
  userId: string;
  tenantId: string;
  sv: number;
  exp: number;
  nonce: string;
}

export function signMfaChallengeToken(params: {
  userId: string;
  tenantId: string;
  sv: number;
  ttlSeconds?: number;
}): string {
  const { sessionSecret } = getConfig();
  const now = Math.floor(Date.now() / 1000);
  const payload: MfaChallengePayload = {
    purpose: 'mfa_challenge',
    userId: params.userId,
    tenantId: params.tenantId,
    sv: params.sv,
    exp: now + (params.ttlSeconds ?? 300),
    nonce: crypto.randomBytes(12).toString('hex'),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret).update(`mfa:${body}`).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyMfaChallengeToken(token: string | undefined | null): MfaChallengePayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const { sessionSecret } = getConfig();
  const expectedSig = crypto.createHmac('sha256', sessionSecret).update(`mfa:${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as MfaChallengePayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.purpose !== 'mfa_challenge' ||
      !parsed.userId ||
      !parsed.tenantId ||
      typeof parsed.sv !== 'number' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < now
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
