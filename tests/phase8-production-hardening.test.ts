import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspectRuntimeRole } from '@/server/db/role-guard';
import { ensureDbReady, getDb, setDbForTests } from '@/server/db';
import { PostgresAdapter } from '@/server/db/postgres';
import { setupIsolatedTestEnv } from './helpers/test-harness';
import { checkRateLimit } from '@/server/security/rate-limit';
import { vi } from 'vitest';
import { GET as getSystemHealth } from '@/app/api/admin/system-health/route';
import { onRequestError } from '@/instrumentation';
import { buildAuthedRequest } from './helpers/test-harness';

const onPostgres = Boolean(process.env.TEST_DATABASE_URL);

describe('Phase 8: database role guard', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  it.skipIf(onPostgres)('does nothing on SQLite', async () => {
    expect(await inspectRuntimeRole(ctx.db)).toBeNull();
  });

  it.runIf(onPostgres)('accepts the restricted runtime role, and every tenant table has Row-Level Security', async () => {
    await ensureDbReady();
    const report = await inspectRuntimeRole(getDb());
    expect(report).not.toBeNull();
    expect(report!.role).toBe('bidforge_app');
    expect(report!.problems).toEqual([]);
  });

  it.runIf(onPostgres)('flags a superuser or table owner connection', async () => {
    // The harness's owner connection is the superuser that ran the migrations.
    const report = await inspectRuntimeRole(ctx.db);
    expect(report!.problems.join(' ')).toMatch(/superuser|owns/);
  });

  it.runIf(onPostgres)('refuses to serve requests when the web process connects as the owner', async () => {
    const dbName = (await ctx.db.queryOne<{ name: string }>(`SELECT current_database() AS name`))!.name;
    const ownerUrl = new URL(process.env.TEST_DATABASE_URL!);
    ownerUrl.pathname = `/${dbName}`;
    await setDbForTests(new PostgresAdapter(ownerUrl.toString()));
    await expect(ensureDbReady()).rejects.toThrow(/Unsafe database role/);
  });
});

describe('Phase 8: shared rate limits', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  it('counts in the database, refuses past the limit and opens again in the next window', async () => {
    const now = 1_800_000_000_000;
    expect((await checkRateLimit('login:acct:someone@example.com', 2, 60_000, now)).allowed).toBe(true);
    expect((await checkRateLimit('login:acct:someone@example.com', 2, 60_000, now + 1000)).allowed).toBe(true);
    const third = await checkRateLimit('login:acct:someone@example.com', 2, 60_000, now + 2000);
    expect(third.allowed).toBe(false);
    expect(third.resetAfterMs).toBeGreaterThan(0);
    // Another bucket is counted on its own.
    expect((await checkRateLimit('login:acct:other@example.com', 2, 60_000, now)).allowed).toBe(true);
    // The next window starts again.
    expect((await checkRateLimit('login:acct:someone@example.com', 2, 60_000, now + 60_000)).allowed).toBe(true);
  });

  it('stores only a keyed hash of the bucket, never the email', async () => {
    await checkRateLimit('login:acct:private.person@example.com', 5, 60_000);
    const rows = await ctx.db.query<{ bucket_key: string }>(`SELECT bucket_key FROM rate_limit_hits`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.bucket_key).toMatch(/^[0-9a-f]{64}$/);
      expect(r.bucket_key).not.toContain('example.com');
    }
  });

  it('holds when many requests arrive at once', async () => {
    const now = 1_900_000_000_000;
    const results = await Promise.all(Array.from({ length: 12 }, () => checkRateLimit('mfa:addr:203.0.113.7', 5, 60_000, now)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });
});

describe('Phase 8: system health and error logging', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
    vi.restoreAllMocks();
  });
  const url = 'http://localhost:3000/api/admin/system-health';

  it('shows an administrator each check, says plainly that no antivirus engine runs, and reveals no secret', async () => {
    const res = await getSystemHealth(buildAuthedRequest({ url, method: 'GET', userId: 'usr_admin_a', tenantId: 'ten_demo_riyadh' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    const keys = body.checks.map((c: { key: string }) => c.key);
    expect(keys).toEqual(expect.arrayContaining(['database', 'migrations', 'database_role', 'storage', 'audit_chain', 'malware_scanning', 'ai_provider', 'demo_mode']));
    const by = (k: string) => body.checks.find((c: { key: string }) => c.key === k);
    expect(by('database').status).toBe('ok');
    expect(by('storage').status).toBe('ok');
    expect(by('audit_chain').status).toBe('ok');
    expect(by('malware_scanning')).toMatchObject({ status: 'warning' });
    if (process.env.TEST_DATABASE_URL) expect(by('database_role').status).toBe('ok');
    const text = JSON.stringify(body);
    expect(text).not.toContain(process.env.DATABASE_URL ?? '__none__');
    const { getConfig } = await import('@/server/config');
    expect(text).not.toContain(getConfig().sessionSecret);
    if (getConfig().demoUserPassword) expect(text).not.toContain(getConfig().demoUserPassword!);
  });

  it('is for administrators only', async () => {
    const res = await getSystemHealth(buildAuthedRequest({ url, method: 'GET', userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh' }));
    expect(res.status).toBe(403);
  });

  it('logs an unhandled request error as one JSON line without the query string or email addresses', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await onRequestError(
      Object.assign(new Error('duplicate key: Key (email)=(someone@example.com) already exists'), { digest: 'abc123' }),
      { path: '/api/bids/b1/exports?token=xyz', method: 'POST' },
      { routerKind: 'App Router', routePath: '/api/bids/[id]/exports', routeType: 'route' }
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(spy.mock.calls[0]![0]));
    expect(line).toMatchObject({ level: 'error', event: 'request.unhandled_error', path: '/api/bids/b1/exports', method: 'POST', digest: 'abc123' });
    expect(line.errorMessage).toContain('[EMAIL]');
    expect(JSON.stringify(line)).not.toContain('someone@example.com');
    expect(JSON.stringify(line)).not.toContain('token=xyz');
  });
});
