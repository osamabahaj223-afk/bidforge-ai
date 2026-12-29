import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// scripts/backup-crypto.mjs encrypts the Windows backup (windows/BACKUP-BIDFORGE.bat).
const script = path.resolve(__dirname, '..', '..', 'scripts', 'backup-crypto.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bidforge-backup-'));
const file = (name: string) => path.join(dir, name);
const PASSWORD = ['a', 'long', 'test', 'phrase'].join(' ');

function run(args: string[], password = PASSWORD): { ok: boolean; out: string } {
  try {
    const out = execFileSync(process.execPath, [script, ...args], {
      env: { ...process.env, BACKUP_PASSWORD: password },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, out };
  } catch (err) {
    const e = err as { stderr?: string };
    return { ok: false, out: String(e.stderr ?? '') };
  }
}

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('encrypted backups', () => {
  const original = crypto.randomBytes(2 * 1024 * 1024 + 123);

  it('round-trips an archive and checks it without writing anything', () => {
    fs.writeFileSync(file('bundle.zip'), original);
    expect(run(['encrypt', file('bundle.zip'), file('b.bfbak')]).ok).toBe(true);
    const sealed = fs.readFileSync(file('b.bfbak'));
    expect(sealed.subarray(0, 7).toString('utf8')).toBe('BFBAK1\n');
    expect(sealed.includes(original.subarray(0, 64))).toBe(false);
    expect(run(['verify', file('b.bfbak')]).ok).toBe(true);
    expect(run(['decrypt', file('b.bfbak'), file('back.zip')]).ok).toBe(true);
    expect(fs.readFileSync(file('back.zip')).equals(original)).toBe(true);
  });

  it('refuses a wrong password or a changed file and leaves no partial output', () => {
    const wrong = run(['decrypt', file('b.bfbak'), file('wrong.zip')], ['another', 'long', 'phrase'].join(' '));
    expect(wrong.ok).toBe(false);
    expect(wrong.out).toMatch(/password is wrong/);
    expect(fs.existsSync(file('wrong.zip'))).toBe(false);

    const changed = Buffer.from(fs.readFileSync(file('b.bfbak')));
    changed[5000] = changed[5000]! ^ 1;
    fs.writeFileSync(file('changed.bfbak'), changed);
    expect(run(['verify', file('changed.bfbak')]).ok).toBe(false);
  });

  it('needs a password of at least 12 characters', () => {
    const res = run(['encrypt', file('bundle.zip'), file('short.bfbak')], 'short');
    expect(res.ok).toBe(false);
    expect(res.out).toMatch(/12 characters/);
  });
});

describe('Windows backup action', () => {
  const ps = fs.readFileSync(path.resolve(__dirname, '..', '..', 'windows', 'bidforge.ps1'), 'utf8');
  const fn = ps.slice(ps.indexOf('function Do-Backup'), ps.indexOf('Ensure-Secrets\r\n\r\nswitch'));

  it('encrypts, checks the result, and removes only its own unencrypted work folder', () => {
    expect(fn).toMatch(/backup-crypto\.mjs encrypt/);
    expect(fn).toMatch(/backup-crypto\.mjs verify/);
    expect(fn.indexOf('backup-crypto.mjs verify')).toBeLessThan(fn.indexOf('Move-Item'));
    expect(fn).toMatch(/-like '\.bidforge-backup-work-\*'/);
    expect(fn).toMatch(/Remove-Item Env:\\BACKUP_PASSWORD/);
    // The password goes to the container through the environment, never on a command line.
    expect(fn).not.toMatch(/BACKUP_PASSWORD=\$/);
    expect(ps).toMatch(/-AsSecureString/);
  });
});
