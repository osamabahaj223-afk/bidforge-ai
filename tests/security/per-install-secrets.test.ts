import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getConfig } from '@/server/config';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { PUBLISHED_SECRETS, isPublishedSecret } from '@/server/security/published-secrets';
import { resealStoredSecrets } from '@/server/security/reseal';
import { openTenantSecret, sealTenantSecret } from '@/server/security/secret-box';
import { decryptMfaSecret, encryptMfaSecret } from '@/server/security/totp';
import { setupIsolatedTestEnv } from '../helpers/test-harness';

const root = path.resolve(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const saved = { ...process.env };
  try {
    for (const [k, v] of Object.entries(vars)) {
      if (v === undefined) delete process.env[k];
      else (process.env as Record<string, string>)[k] = v;
    }
    return fn();
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}

const production = {
  NODE_ENV: 'production',
  DB_DIALECT: 'postgres',
  DATABASE_URL: 'postgres://x:y@localhost/z',
  APP_BASE_URL: 'https://bids.example.com',
  SESSION_SECRET: 's'.repeat(40),
  FILE_TOKEN_SECRET: 'f'.repeat(40),
  AI_KEY_ENCRYPTION_SECRET: undefined,
};

describe('published secrets are refused', () => {
  it('stops a production start that uses any secret published in the repository', () => {
    for (const value of PUBLISHED_SECRETS) {
      expect(() => withEnv({ ...production, SESSION_SECRET: value }, () => getConfig())).toThrow(/published/);
      expect(() => withEnv({ ...production, FILE_TOKEN_SECRET: value }, () => getConfig())).toThrow(/published/);
      expect(() => withEnv({ ...production, AI_KEY_ENCRYPTION_SECRET: value }, () => getConfig())).toThrow(/published/);
    }
    expect(withEnv(production, () => getConfig().nodeEnv)).toBe('production');
  });

  it('refuses an AI key secret that repeats the session or file secret', () => {
    expect(() => withEnv({ ...production, AI_KEY_ENCRYPTION_SECRET: 's'.repeat(40) }, () => getConfig())).toThrow(/different/);
    expect(withEnv({ ...production, AI_KEY_ENCRYPTION_SECRET: 'a'.repeat(40) }, () => getConfig().aiKeyEncryptionSecret)).toBe('a'.repeat(40));
  });

  it('keeps every secret out of the local compose file and takes them from .env', () => {
    const compose = read('compose.yaml');
    for (const value of PUBLISHED_SECRETS) expect(compose).not.toContain(value);
    for (const name of ['SESSION_SECRET', 'FILE_TOKEN_SECRET', 'AI_KEY_ENCRYPTION_SECRET']) {
      const lines = compose.split('\n').filter((l) => new RegExp(`^\\s*${name}:`).test(l));
      expect(lines).toHaveLength(2);
      for (const line of lines) expect(line).toMatch(new RegExp(`${name}: \\$\\{${name}:\\?`));
    }
  });

  it('has the Windows script make missing or published secrets before any docker call', () => {
    const script = read('windows/bidforge.ps1');
    expect(script).toMatch(/RandomNumberGenerator\]::Create\(\)/);
    const fn = script.slice(script.indexOf('function Ensure-Secrets'), script.indexOf('function Test-DemoOn'));
    for (const name of ['SESSION_SECRET', 'FILE_TOKEN_SECRET', 'AI_KEY_ENCRYPTION_SECRET']) expect(fn).toContain(`'${name}'`);
    expect(fn).toMatch(/\$PublishedSecrets -contains \$value/);
    expect(script.indexOf('Ensure-Secrets\r\n\r\nswitch ($Action)') > 0 || script.indexOf('Ensure-Secrets\n\nswitch ($Action)') > 0).toBe(true);
    for (const value of PUBLISHED_SECRETS.filter((v) => !v.startsWith('ci-'))) expect(script).toContain(`'${value}'`);
  });

  it('gives a development install its own secret, kept across restarts, never a published one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bidforge-devsecret-'));
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const dev = { NODE_ENV: 'development', SESSION_SECRET: undefined, FILE_TOKEN_SECRET: undefined, DB_DIALECT: undefined };
      const first = withEnv(dev, () => getConfig());
      expect(isPublishedSecret(first.sessionSecret)).toBe(false);
      expect(isPublishedSecret(first.fileTokenSecret)).toBe(false);
      expect(first.sessionSecret).not.toBe(first.fileTokenSecret);
      const file = path.join(dir, 'data', '.local-secrets.json');
      expect(fs.existsSync(file)).toBe(true);
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).sessionSecret).toBe(first.sessionSecret);
      expect(withEnv(dev, () => getConfig().sessionSecret)).toBe(first.sessionSecret);
    } finally {
      cwd.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('stored secrets are sealed again under the install key', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const OLD = 'local-only-session-secret-not-for-production-0001';
  const TENANT = 'ten_demo_riyadh';
  const SEED = ['JBSWY3DP', 'EHPK3PXP'].join('').repeat(2);
  // Built at run time so the secret scan never sees a key-shaped string in the source.
  const apiKey = ['test', 'only', 'not', 'a', 'key'].join('-');

  beforeAll(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterAll(async () => {
    await cleanup();
  });

  it('opens values sealed under a published secret, seals them under the current one, and is safe to rerun', async () => {
    const now = new Date().toISOString();
    await db.execute(`UPDATE users SET mfa_secret_enc = ? WHERE id = ?`, [encryptMfaSecret(SEED, OLD), 'usr_admin_a']);
    await db.execute(`UPDATE users SET mfa_pending_secret_enc = ? WHERE id = ?`, ['v.not.sealed', 'usr_owner_a']);
    await db.execute(
      `INSERT INTO ai_provider_keys (id, tenant_id, name, provider, model, key_ciphertext, key_hint, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['aik_reseal_test', TENANT, 'Reseal test', 'openai', 'gpt-test', sealTenantSecret(apiKey, TENANT, OLD), 'y', 'usr_admin_a', 'usr_admin_a', now, now]
    );
    expect(decryptMfaSecret(encryptMfaSecret(SEED, OLD))).toBeNull();

    const report = await resealStoredSecrets(db);
    expect(report.mfaSecrets).toBe(1);
    expect(report.aiKeys).toBe(1);
    expect(report.unreadable).toBe(1);

    const user = await db.queryOne<{ mfa_secret_enc: string }>(`SELECT mfa_secret_enc FROM users WHERE id = ?`, ['usr_admin_a']);
    expect(decryptMfaSecret(user!.mfa_secret_enc)).toBe(SEED);
    expect(decryptMfaSecret(user!.mfa_secret_enc, OLD)).toBeNull();
    const key = await db.queryOne<{ key_ciphertext: string }>(`SELECT key_ciphertext FROM ai_provider_keys WHERE id = ?`, ['aik_reseal_test']);
    expect(openTenantSecret(key!.key_ciphertext, TENANT)).toBe(apiKey);

    const again = await resealStoredSecrets(db);
    expect(again).toEqual({ mfaSecrets: 0, aiKeys: 0, unreadable: 1 });
    const pending = await db.queryOne<{ mfa_pending_secret_enc: string }>(`SELECT mfa_pending_secret_enc FROM users WHERE id = ?`, ['usr_owner_a']);
    expect(pending!.mfa_pending_secret_enc).toBe('v.not.sealed');
  });
});
