import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { getConfig } from '@/server/config';
import { verifyCsrfOrigin } from '@/server/security/csrf';

// The local Docker stack (compose.yaml), its optional network entrance and the Windows start files.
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
  SESSION_SECRET: 's'.repeat(40),
  FILE_TOKEN_SECRET: 'f'.repeat(40),
};

describe('local stack: demo mode switch', () => {
  const compose = read('compose.yaml');

  it('reads ENABLE_DEMO_MODE from .env for both the migration job and the app, off by default', () => {
    const matches = compose.match(/ENABLE_DEMO_MODE: \$\{ENABLE_DEMO_MODE:-false\}/g) ?? [];
    expect(matches).toHaveLength(2);
    expect(compose).not.toMatch(/ENABLE_DEMO_MODE: "true"/);
  });

  it('treats only the exact value "true" as on', () => {
    for (const value of ['false', 'FALSE', '0', '']) {
      expect(withEnv({ ENABLE_DEMO_MODE: value }, () => getConfig().enableDemoMode)).toBe(false);
    }
    expect(withEnv({ ENABLE_DEMO_MODE: 'true' }, () => getConfig().enableDemoMode)).toBe(true);
  });
});

describe('local stack: sharing on the local network', () => {
  const compose = read('compose.yaml');
  const caddy = read('deploy/lan-proxy/Caddyfile');

  it('keeps the plain-HTTP port on this PC only', () => {
    expect(compose).toMatch(/- "127\.0\.0\.1:3000:3000"/);
    expect(compose).not.toMatch(/- "3000:3000"/);
    expect(compose).not.toMatch(/0\.0\.0\.0:3000/);
  });

  it('offers the network entrance only behind the lan profile, over HTTPS', () => {
    const block = compose.slice(compose.indexOf('  lan-proxy:'), compose.indexOf('  # Throwaway PostgreSQL'));
    expect(block).toMatch(/profiles: \["lan"\]/);
    expect(block).toMatch(/- "8443:8443"/);
    expect(block).toMatch(/Caddyfile:\/etc\/caddy\/Caddyfile:ro/);
    expect(caddy).toMatch(/tls internal/);
    expect(caddy).toMatch(/reverse_proxy app:3000/);
    expect(caddy).toMatch(/default_sni \{\$BIDFORGE_LAN_IP\}/);
    expect(caddy).toMatch(/admin off/);
    expect(caddy).not.toMatch(/^\s*http:\/\//m);
  });

  it('takes the address and proxy trust from .env, defaulting to this PC only', () => {
    expect(compose).toMatch(/APP_BASE_URL: \$\{APP_BASE_URL:-http:\/\/localhost:3000\}/);
    expect(compose).toMatch(/TRUSTED_PROXY_HOPS: \$\{TRUSTED_PROXY_HOPS:-0\}/);
  });

  it('accepts an https address on the network in production and still refuses plain http there', () => {
    expect(withEnv({ ...production, APP_BASE_URL: 'https://192.168.1.20:8443' }, () => getConfig().appBaseUrl)).toBe(
      'https://192.168.1.20:8443'
    );
    expect(() => withEnv({ ...production, APP_BASE_URL: 'http://192.168.1.20:3000' }, () => getConfig())).toThrow(/https/);
  });

  it('accepts requests from the network address and from this PC, and refuses other sites', () => {
    const post = (origin: string, host: string) =>
      new NextRequest(`http://${host}/api/auth/login`, {
        method: 'POST',
        headers: { origin, host },
      });
    withEnv({ APP_BASE_URL: 'https://192.168.1.20:8443' }, () => {
      expect(verifyCsrfOrigin(post('https://192.168.1.20:8443', '192.168.1.20:8443')).ok).toBe(true);
      expect(verifyCsrfOrigin(post('http://localhost:3000', 'localhost:3000')).ok).toBe(true);
      expect(verifyCsrfOrigin(post('https://evil.example', '192.168.1.20:8443')).ok).toBe(false);
    });
  });
});

describe('Windows start files', () => {
  const script = read('windows/bidforge.ps1');
  const actions = (script.match(/ValidateSet\(([^)]*)\)/)?.[1] ?? '').match(/'([a-z-]+)'/g)?.map((s) => s.slice(1, -1)) ?? [];
  const bats = fs.readdirSync(path.join(root, 'windows')).filter((f) => f.endsWith('.bat'));

  it('has one .bat per action, each calling the script with a known action and Windows line endings', () => {
    expect(bats.sort()).toEqual(
      [
        'BACKUP-BIDFORGE.bat',
        'CHECK-STATUS.bat',
        'CREATE-WORKSPACE.bat',
        'DEMO-MODE-OFF.bat',
        'DEMO-MODE-ON.bat',
        'SHARE-ON-NETWORK-OFF.bat',
        'SHARE-ON-NETWORK-ON.bat',
        'START-BIDFORGE.bat',
        'STOP-BIDFORGE.bat',
      ].sort()
    );
    const used = new Set<string>();
    for (const bat of bats) {
      const text = read(`windows/${bat}`);
      expect(text.includes('\r\n')).toBe(true);
      expect(text.replace(/\r\n/g, '')).not.toMatch(/\n/);
      const action = text.match(/-Action ([a-z-]+)/)?.[1];
      expect(action && actions.includes(action)).toBe(true);
      used.add(action!);
    }
    expect([...used].sort()).toEqual([...actions].sort());
  });

  it('keeps the script plain ASCII so Windows PowerShell 5.1 reads it without a byte-order mark', () => {
    expect(/^[\x00-\x7F]*$/.test(script)).toBe(true);
  });

  it('writes .env without a byte-order mark and never turns demo mode off without a real workspace', () => {
    expect(script).toMatch(/UTF8Encoding \$false/);
    expect(script).toMatch(/tenants WHERE is_demo = false/);
    const demoOff = script.slice(script.indexOf('function Do-DemoOff'), script.indexOf('function Read-Required'));
    expect(demoOff.indexOf('Get-RealWorkspaceCount')).toBeLessThan(demoOff.indexOf("Set-EnvValue 'ENABLE_DEMO_MODE' 'false'"));
  });

  it('runs every docker call through Invoke-Native, so docker progress on stderr cannot stop the script', () => {
    // Windows PowerShell 5.1 with $ErrorActionPreference = 'Stop' aborts on the first stderr line of a
    // redirected native command (seen with "docker compose cp ... *> $null" printing "Copying ...").
    expect(script).toMatch(/\$ErrorActionPreference = 'Stop'/);
    const fn = script.slice(script.indexOf('function Invoke-Native'), script.indexOf('function Assert-Docker'));
    expect(fn).toMatch(/\$ErrorActionPreference = 'Continue'/);
    expect(fn).toMatch(/finally \{ \$ErrorActionPreference = \$saved \}/);
    const lines = script.replace(/\r\n/g, '\n').split('\n');
    lines.forEach((line, i) => {
      if (!/&\s*docker\b/.test(line) || line.trim().startsWith('#')) return;
      const context = [line, lines[i - 1] ?? ''].join('\n');
      expect(context, `line ${i + 1}: ${line.trim()}`).toMatch(/Invoke-Native \{/);
    });
  });

  it('never prints or stores a password itself', () => {
    expect(script).not.toMatch(/DemoBidForge/);
    expect(script).not.toMatch(/Set-EnvValue '[A-Z_]*PASSWORD/);
  });
});
