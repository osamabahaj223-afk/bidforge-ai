import { getConfig } from '../config';
import type { DatabaseAdapter } from '../db/adapter';
import { PUBLISHED_SECRETS } from './published-secrets';
import { currentSecretBoxMaterial, openTenantSecret, sealTenantSecret } from './secret-box';
import { decryptMfaSecret, encryptMfaSecret } from './totp';

/**
 * Seals stored secrets again under this install's own keys.
 *
 * Authenticator seeds (users.mfa_secret_enc, users.mfa_pending_secret_enc) are sealed with a key
 * derived from SESSION_SECRET, and workspace AI keys (ai_provider_keys.key_ciphertext) with a key
 * derived from AI_KEY_ENCRYPTION_SECRET, or SESSION_SECRET when that is not set. When an install
 * moves from a published secret (published-secrets.ts), or an operator rotates a secret and lists
 * the old one in PREVIOUS_SECRETS (comma-separated), this opens each value with the old secret and
 * seals it with the current one. Values that already open with the current key are left alone, so
 * running it again changes nothing.
 *
 * It runs from the migration job (schema owner, so Row-Level Security does not hide other
 * workspaces' AI keys) and from the web process when that applies migrations itself (SQLite).
 * A value that opens with no known secret is left as it is: that user re-enrols MFA, or the admin
 * saves the AI key again.
 */
export interface ResealReport {
  mfaSecrets: number;
  aiKeys: number;
  unreadable: number;
}

function previousSecrets(): string[] {
  return (process.env.PREVIOUS_SECRETS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function uniqueExcept(values: string[], current: string): string[] {
  return [...new Set(values)].filter((v) => v !== current);
}

export async function resealStoredSecrets(db: DatabaseAdapter): Promise<ResealReport> {
  const cfg = getConfig();
  const report: ResealReport = { mfaSecrets: 0, aiKeys: 0, unreadable: 0 };

  const mfaCandidates = uniqueExcept([...previousSecrets(), ...PUBLISHED_SECRETS], cfg.sessionSecret);
  const users = await db.query<{ id: string; mfa_secret_enc: string | null; mfa_pending_secret_enc: string | null }>(
    `SELECT id, mfa_secret_enc, mfa_pending_secret_enc FROM users
     WHERE mfa_secret_enc IS NOT NULL OR mfa_pending_secret_enc IS NOT NULL`
  );
  for (const user of users) {
    for (const column of ['mfa_secret_enc', 'mfa_pending_secret_enc'] as const) {
      const stored = user[column];
      if (!stored || decryptMfaSecret(stored) !== null) continue;
      let plain: string | null = null;
      for (const candidate of mfaCandidates) {
        plain = decryptMfaSecret(stored, candidate);
        if (plain !== null) break;
      }
      if (plain === null) {
        report.unreadable += 1;
        continue;
      }
      // Only replaces the value that was read, so a change made meanwhile is never overwritten.
      const res = await db.execute(`UPDATE users SET ${column} = ? WHERE id = ? AND ${column} = ?`, [
        encryptMfaSecret(plain),
        user.id,
        stored,
      ]);
      report.mfaSecrets += res.changes;
    }
  }

  const material = currentSecretBoxMaterial();
  const keyCandidates = uniqueExcept([...previousSecrets(), cfg.sessionSecret, ...PUBLISHED_SECRETS], material);
  const keys = await db.query<{ id: string; tenant_id: string; key_ciphertext: string }>(
    `SELECT id, tenant_id, key_ciphertext FROM ai_provider_keys`
  );
  for (const key of keys) {
    if (openTenantSecret(key.key_ciphertext, key.tenant_id) !== null) continue;
    let plain: string | null = null;
    for (const candidate of keyCandidates) {
      plain = openTenantSecret(key.key_ciphertext, key.tenant_id, candidate);
      if (plain !== null) break;
    }
    if (plain === null) {
      report.unreadable += 1;
      continue;
    }
    const res = await db.execute(
      `UPDATE ai_provider_keys SET key_ciphertext = ? WHERE id = ? AND tenant_id = ? AND key_ciphertext = ?`,
      [sealTenantSecret(plain, key.tenant_id), key.id, key.tenant_id, key.key_ciphertext]
    );
    report.aiKeys += res.changes;
  }

  return report;
}
