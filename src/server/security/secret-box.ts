import crypto from 'node:crypto';
import { getConfig } from '../config';

/**
 * Encryption at rest for secrets a workspace gives the app (today: its AI provider API key).
 *
 * AES-256-GCM with a random 96-bit IV per value. The key is derived with HKDF-SHA256 from
 * AI_KEY_ENCRYPTION_SECRET, or from SESSION_SECRET when that is not set, with its own label so it is
 * never the same key as the session or MFA keys. The workspace id is bound in as associated data:
 * a ciphertext copied into another workspace's row does not decrypt.
 *
 * Stored form: "v1.<iv>.<tag>.<ciphertext>" (base64url parts). Never logged, never sent to a browser.
 */

const VERSION = 'v1';

/** The secret the key is derived from: AI_KEY_ENCRYPTION_SECRET, else SESSION_SECRET. */
export function currentSecretBoxMaterial(): string {
  const cfg = getConfig();
  return cfg.aiKeyEncryptionSecret ?? cfg.sessionSecret;
}

function deriveKey(material: string = currentSecretBoxMaterial()): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', material, 'bidforge-secret-box', 'bidforge-ai-provider-key-v1', 32));
}

function aad(tenantId: string): Buffer {
  return Buffer.from(`tenant:${tenantId}`, 'utf8');
}

/** `material` is for tests and for re-sealing values stored under an old secret (reseal.ts). */
export function sealTenantSecret(plain: string, tenantId: string, material?: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(material), iv);
  cipher.setAAD(aad(tenantId));
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.');
}

/** Returns null when the value was not sealed for this workspace or with this server's key. */
export function openTenantSecret(stored: string, tenantId: string, material?: string): string | null {
  try {
    const [version, ivB64, tagB64, ctB64] = stored.split('.');
    if (version !== VERSION || !ivB64 || !tagB64 || !ctB64) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(material), Buffer.from(ivB64, 'base64url'));
    decipher.setAAD(aad(tenantId));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
