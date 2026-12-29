import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH as updateDsr, POST as createDsr } from '@/app/api/admin/dsr/route';
import { POST as changePassword } from '@/app/api/auth/change-password/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as mfaConfirm } from '@/app/api/auth/mfa/confirm/route';
import { POST as mfaEnroll } from '@/app/api/auth/mfa/enroll/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { POST as postApproval } from '@/app/api/bids/[id]/approvals/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { PATCH as updateRequirement } from '@/app/api/bids/[id]/requirements/[requirementId]/route';
import { PATCH as editSection } from '@/app/api/bids/[id]/sections/[sectionId]/route';
import { requirePageSession } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { hashPassword, signSessionToken } from '@/server/security/crypto';
import { generateTotpCode } from '@/server/security/totp';
import { generateBidExport } from '@/server/services/exporter';
import { buildAuthedRequest, confirmAllDraftMarkers, runAgentReview, setupIsolatedTestEnv } from '../helpers/test-harness';

const cookieJar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookieJar.token ? { value: cookieJar.token } : undefined) }),
}));

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const ORIGIN = 'http://localhost:3000';
const BASE = `${ORIGIN}/api/bids/${BID}`;
const PASSWORD = 'PilotAccountPassword!2026';
const ctxOf = { params: Promise.resolve({ id: BID }) };

describe('Export re-check, page guards, authenticator replacement and erasure', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
    cookieJar.token = undefined;
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const req = (userId: string, url: string, body?: unknown, method?: string, tenantId = TENANT) =>
    buildAuthedRequest({ url, userId, tenantId, body, method: method ?? (body ? 'POST' : 'GET') });

  /** A real (non-demo) workspace with one account, so the MFA rule for approver roles applies. */
  async function pilotAccount(role = 'admin', mustChangePassword = false) {
    const now = new Date().toISOString();
    await ctx.db.execute(
      `INSERT INTO tenants (id, name, slug, jurisdiction, default_currency, is_demo, created_at) VALUES ('ten_pilot', 'Pilot', 'pilot', 'KSA', 'SAR', ?, ?)`,
      [false, now]
    );
    await ctx.db.execute(
      `INSERT INTO users (id, email, name, password_hash, mfa_enabled, must_change_password, is_active, created_at)
       VALUES ('usr_pilot', 'pilot@company.example', 'Pilot', ?, ?, ?, ?, ?)`,
      [hashPassword(PASSWORD), false, mustChangePassword, true, now]
    );
    await ctx.db.execute(
      `INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES ('mem_pilot', 'ten_pilot', 'usr_pilot', ?, ?)`,
      [role, now]
    );
  }

  describe('final export', () => {
    async function approveTechnical() {
      const detail = await (await getBidDetail(req('usr_owner_a', BASE), ctxOf)).json();
      for (const r of detail.requirements) {
        const res = await updateRequirement(
          req('usr_owner_a', `${BASE}/requirements/${r.id}`, { reviewStatus: 'compliant', responseText: `Addressed (${r.stable_code}).` }, 'PATCH'),
          { params: Promise.resolve({ id: BID, requirementId: r.id }) }
        );
        expect(res.status).toBe(200);
      }
      expect((await runDrafts(req('usr_owner_a', `${BASE}/draft-runs`, {}), ctxOf)).status).toBe(201);
      const estimate = {
        overallDiscountPct: '0', assumptions: 'Working hours', exclusions: 'Hardware',
        lineItems: [{ id: 'l1', roleCode: 'SOL_ARCH', roleName: 'Architect', quantity: '20', unit: 'day', unitSellRate: '4800.00', unitCostRate: '2900.00', discountPct: '0', sourceRef: 'Phase 1' }],
      };
      expect((await saveEstimate(req('usr_comm_a', `${BASE}/estimates`, estimate), ctxOf)).status).toBe(201);
      await confirmAllDraftMarkers(ctx.db, BID);
      for (const [stage, userId] of [['bid_owner', 'usr_owner_a'], ['technical_reviewer', 'usr_tech_a'], ['commercial_reviewer', 'usr_comm_a'], ['executive_approver', 'usr_exec_a']] as const) {
        await decide(stage, userId, 'approved');
      }
      await runAgentReview(ctx.db, BID, { overrideReason: 'Accepted for this test by the bid owner' });
    }

    async function decide(stage: string, userId: string, decision: string) {
      const { versions } = await (await getBidDetail(req('usr_owner_a', BASE), ctxOf)).json();
      const ver = versions.find((v: { document_type: string }) => v.document_type === 'technical');
      const res = await postApproval(
        req(userId, `${BASE}/approvals`, { documentType: 'technical', stage, decision, reason: 'Decision for the test', isExceptionApproval: false, bidVersionId: ver.id, versionHash: ver.content_hash }),
        ctxOf
      );
      expect(res.status).toBe(201);
    }

    /** Runs `during` once, after the export has read the content it renders and before the file is released. */
    async function exportWhile(during: () => Promise<void>) {
      const real = await tenantDb(TENANT);
      let fired = false;
      const db = new Proxy(real, {
        get(target, prop) {
          if (prop === 'query') {
            return async (sql: string, params?: unknown[]) => {
              const rows = await target.query(sql, params);
              if (!fired && sql.includes('summary_note') && sql.includes('LIMIT 20')) {
                fired = true;
                await during();
              }
              return rows;
            };
          }
          const value = Reflect.get(target, prop, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      }) as DatabaseAdapter;
      const result = await generateBidExport({ db, tenantId: TENANT, bidId: BID, documentType: 'technical', actorId: 'usr_owner_a', format: 'docx', mode: 'final', includePrices: true });
      expect(fired).toBe(true);
      return result;
    }

    const finalExports = async () =>
      (await ctx.db.query(`SELECT id FROM export_artifacts WHERE bid_id = ? AND is_draft_watermark = FALSE`, [BID])).length;
    const storedFiles = () => {
      const dir = path.join(process.env.STORAGE_ROOT!, TENANT, 'exports');
      return fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
    };

    it('releases no file when the text is edited or an approval withdrawn while it is prepared', async () => {
      await approveTechnical();

      // A rejection that lands during rendering.
      const rejected = await exportWhile(() => decide('technical_reviewer', 'usr_tech_a', 'rejected'));
      expect(rejected).toMatchObject({ ok: false, status: 409 });
      expect(JSON.stringify(rejected)).toContain('technical_reviewer');
      expect(await finalExports()).toBe(0);
      expect(storedFiles()).toBe(0);
      expect(await ctx.db.queryOne(`SELECT technical_status FROM bids WHERE id = ?`, [BID])).toMatchObject({ technical_status: 'in_review' });

      // Approved again with nothing changing: the export goes through.
      await decide('technical_reviewer', 'usr_tech_a', 'approved');
      const good = await exportWhile(async () => undefined);
      expect(good, JSON.stringify(good)).toMatchObject({ ok: true, isDraftWatermark: false });
      expect(await finalExports()).toBe(1);
      expect(storedFiles()).toBe(1);
      expect(await ctx.db.queryOne(`SELECT technical_status FROM bids WHERE id = ?`, [BID])).toMatchObject({ technical_status: 'exported' });

      // A text edit that lands during rendering.
      const section = await ctx.db.queryOne<{ id: string }>(`SELECT id FROM draft_sections WHERE bid_id = ? AND document_type = 'technical' ORDER BY sort_order LIMIT 1`, [BID]);
      const edited = await exportWhile(async () => {
        const res = await editSection(req('usr_owner_a', `${BASE}/sections/${section!.id}`, { content: 'Changed while the file was being prepared.' }, 'PATCH'), {
          params: Promise.resolve({ id: BID, sectionId: section!.id }),
        });
        expect(res.status).toBe(200);
      });
      expect(edited).toMatchObject({ ok: false, status: 409 });
      expect(await finalExports()).toBe(1);
      expect(storedFiles()).toBe(1);
      const denied = await ctx.db.query(`SELECT id FROM audit_events WHERE event_type = 'export.denied' AND resource_id = ?`, [BID]);
      expect(denied.length).toBe(2);
    });
  });

  describe('workspace pages', () => {
    const visit = async (userId?: string, tenantId = 'ten_pilot') => {
      cookieJar.token = userId ? signSessionToken({ userId, tenantId, sv: 1 }) : undefined;
      try {
        return (await requirePageSession()).userId;
      } catch (err) {
        return String((err as { digest?: string }).digest).split(';')[2];
      }
    };

    it('sends an account with unfinished setup to the account page', async () => {
      expect(await visit()).toBe('/login');
      expect(await visit('usr_owner_a', TENANT)).toBe('usr_owner_a');

      await pilotAccount('admin', true);
      expect(await visit('usr_pilot')).toBe('/account');
      await ctx.db.execute(`UPDATE users SET must_change_password = FALSE WHERE id = 'usr_pilot'`);
      expect(await visit('usr_pilot')).toBe('/account');
      await ctx.db.execute(`UPDATE users SET mfa_enabled = TRUE WHERE id = 'usr_pilot'`);
      expect(await visit('usr_pilot')).toBe('usr_pilot');
    });

    it('every page that is not sign-in, home, account or the public privacy notice uses that guard', () => {
      const root = path.resolve(__dirname, '../../src/app');
      const pages = (fs.readdirSync(root, { recursive: true }) as string[]).map((p) => p.replaceAll('\\', '/')).filter((p) => /(^|\/)page\.tsx$/.test(p));
      const unguarded = pages.filter((p) => !fs.readFileSync(path.join(root, p), 'utf8').includes('await requirePageSession()'));
      // privacy/page.tsx is the PDPL notice, readable before sign-in; it shows no workspace data.
      expect(unguarded.sort()).toEqual(['account/page.tsx', 'login/page.tsx', 'page.tsx', 'privacy/page.tsx']);
    });
  });

  describe('authenticator', () => {
    const enroll = (body?: unknown) => mfaEnroll(req('usr_pilot', `${ORIGIN}/api/auth/mfa/enroll`, body, 'POST', 'ten_pilot'));
    const confirm = (code: string) => mfaConfirm(req('usr_pilot', `${ORIGIN}/api/auth/mfa/confirm`, { code }, 'POST', 'ten_pilot'));
    const asksForCode = async () => {
      const res = await login(new NextRequest(`${ORIGIN}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email: 'pilot@company.example', password: PASSWORD }) }));
      return Boolean((await res.json()).mfaRequired);
    };
    const enrolled = async () => {
      const { secret } = await (await enroll({ currentPassword: PASSWORD })).json();
      const { recoveryCodes } = await (await confirm(generateTotpCode(secret))).json();
      return { secret: secret as string, recoveryCodes: recoveryCodes as string[] };
    };

    it('needs the password to set one up', async () => {
      await pilotAccount();
      expect((await enroll()).status).toBe(400);
      expect((await enroll({ currentPassword: 'not-the-password' })).status).toBe(401);
      expect(await ctx.db.queryOne(`SELECT mfa_pending_secret_enc FROM users WHERE id = 'usr_pilot'`)).toMatchObject({ mfa_pending_secret_enc: null });
      await enrolled();
      expect(await asksForCode()).toBe(true);
    });

    it('needs the current one to replace it, and keeps it active until the new one is confirmed', async () => {
      await pilotAccount();
      const first = await enrolled();
      expect((await enroll({ currentPassword: PASSWORD })).status).toBe(401);
      expect((await enroll({ currentPassword: PASSWORD, code: 'AAAAA-AAAAA' })).status).toBe(401);
      expect(await asksForCode()).toBe(true);

      const started = await enroll({ currentPassword: PASSWORD, code: generateTotpCode(first.secret) });
      expect(started.status).toBe(200);
      const { secret } = await started.json();
      // Started but not confirmed: sign-in still asks for a code, and the old app cannot confirm the new one.
      expect(await asksForCode()).toBe(true);
      expect((await confirm(generateTotpCode(first.secret))).status).toBe(401);
      expect((await confirm(generateTotpCode(secret))).status).toBe(200);
      expect((await confirm(generateTotpCode(secret))).status).toBe(400);
    });

    it('accepts a recovery code once, limits guessing, and a password change drops a pending one', async () => {
      await pilotAccount();
      const { recoveryCodes } = await enrolled();
      await ctx.db.execute(`DELETE FROM rate_limit_hits`);
      expect((await enroll({ currentPassword: PASSWORD, code: recoveryCodes[0] })).status).toBe(200);
      expect((await enroll({ currentPassword: PASSWORD, code: recoveryCodes[0] })).status).toBe(401);
      for (let i = 0; i < 3; i++) expect((await enroll({ currentPassword: 'guess' })).status).toBe(401);
      expect((await enroll({ currentPassword: PASSWORD, code: recoveryCodes[1] })).status).toBe(429);

      const changed = await changePassword(req('usr_pilot', `${ORIGIN}/api/auth/change-password`, { currentPassword: PASSWORD, newPassword: 'AnotherStrongPassword!2026' }, 'POST', 'ten_pilot'));
      expect(changed.status).toBe(200);
      expect(await ctx.db.queryOne(`SELECT mfa_pending_secret_enc FROM users WHERE id = 'usr_pilot'`)).toMatchObject({ mfa_pending_secret_enc: null });
    });
  });

  it('does not erase an account that another workspace also uses', async () => {
    const dsr = (body: unknown, method: string) => req('usr_admin_a', `${ORIGIN}/api/admin/dsr`, body, method);
    await ctx.db.execute(`INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES ('mem_shared', 'ten_demo_jeddah', 'usr_tech_a', 'contributor', ?)`, [new Date().toISOString()]);
    await ctx.db.execute(`UPDATE users SET mfa_secret_enc = 'x', mfa_recovery_hashes_json = '["y"]' WHERE id = 'usr_tech_a'`);
    const { id } = await (await createDsr(dsr({ recordType: 'dsr_delete', subjectRef: 'tech@demo-najd.example' }, 'POST'))).json();
    const fulfil = () => updateDsr(dsr({ id, action: 'fulfil', resolutionNote: 'Identity verified' }, 'PATCH'));
    const user = () => ctx.db.queryOne<{ email: string; mfa_secret_enc: string | null; mfa_recovery_hashes_json: string | null }>(`SELECT email, mfa_secret_enc, mfa_recovery_hashes_json FROM users WHERE id = 'usr_tech_a'`);

    const refused = await fulfil();
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toContain('another workspace');
    expect((await user())?.email).toBe('tech@demo-najd.example');
    expect(await ctx.db.queryOne(`SELECT status FROM incidents_dsr WHERE id = ?`, [id])).toMatchObject({ status: 'open' });

    // Once it belongs to this workspace alone, the same request goes through and leaves no secrets.
    await ctx.db.execute(`DELETE FROM memberships WHERE id = 'mem_shared'`);
    expect((await fulfil()).status).toBe(200);
    const erased = await user();
    expect(erased?.email).toMatch(/@erased\.invalid$/);
    expect(erased?.mfa_secret_enc).toBeNull();
    expect(erased?.mfa_recovery_hashes_json).toBeNull();
  });
});
