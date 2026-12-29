import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as createUser } from '@/app/api/admin/users/route';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { claimTotpStep, generateTotpCode, generateTotpSecret, matchTotpStep } from '@/server/security/totp';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

let db: DatabaseAdapter;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  ({ db, cleanup } = await setupIsolatedTestEnv());
});
afterAll(async () => {
  delete process.env.PLATFORM_OWNER_EMAILS;
  await cleanup();
});

describe('authenticator codes are accepted once', () => {
  it('names the time step a code belongs to, and none for a wrong code', () => {
    const secret = generateTotpSecret();
    const now = Date.UTC(2026, 11, 29, 12, 0, 15);
    const step = Math.floor(now / 30_000);
    expect(matchTotpStep(secret, generateTotpCode(secret, 0, now), 1, now)).toBe(step);
    expect(matchTotpStep(secret, generateTotpCode(secret, -1, now), 1, now)).toBe(step - 1);
    expect(matchTotpStep(secret, generateTotpCode(secret, 3, now), 1, now)).toBeNull();
    expect(matchTotpStep(secret, 'abcdef', 1, now)).toBeNull();
  });

  it('refuses the same step, or an earlier one, after it was used', async () => {
    const step = 59_000_000;
    expect(await claimTotpStep(db, 'usr_admin_a', step)).toBe(true);
    expect(await claimTotpStep(db, 'usr_admin_a', step)).toBe(false);
    expect(await claimTotpStep(db, 'usr_admin_a', step - 1)).toBe(false);
    expect(await claimTotpStep(db, 'usr_admin_a', step + 1)).toBe(true);
    // Another person's steps are their own.
    expect(await claimTotpStep(db, 'usr_owner_a', step)).toBe(true);
    // Two requests with the same code at once: only one passes.
    const both = await Promise.all([claimTotpStep(db, 'usr_owner_a', step + 5), claimTotpStep(db, 'usr_owner_a', step + 5)]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });
});

describe('platform owner address', () => {
  const add = (email: string) =>
    createUser(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/users',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: { email, name: 'Someone Else', role: 'admin' },
      })
    );

  it('cannot be given to a new account by a workspace admin', async () => {
    process.env.PLATFORM_OWNER_EMAILS = 'Owner@BidForge.example, other@bidforge.example';
    const res = await add('owner@bidforge.example');
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('This email address cannot be added');
    expect(await db.queryOne(`SELECT id FROM users WHERE email = ?`, ['owner@bidforge.example'])).toBeNull();
    // Any other address still works.
    expect((await add('new.admin@demo-najd.example')).status).toBe(201);
  });
});
