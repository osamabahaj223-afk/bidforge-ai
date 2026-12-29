import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as myDataGet, PATCH as myDataPatch, POST as myDataPost } from '@/app/api/account/my-data/route';
import { GET as dsrGet, PATCH as dsrPatch, POST as dsrPost } from '@/app/api/admin/dsr/route';
import { GET as privacyGet, PATCH as privacyPatch } from '@/app/api/admin/privacy/route';
import { GET as recordsGet } from '@/app/api/admin/privacy/records/route';
import { AR_CATALOGUE } from '@/lib/i18n/ar-catalogue';
import { breachNoticeDueAt, dsrDueAt, recordDeadline } from '@/lib/privacy/deadlines';
import { getAiGateStatus, saveAiKeyAssignment } from '@/server/services/ai-credentials';
import { EXTERNAL_AI_NOTICE_POINTS, getPrivacySettings } from '@/server/services/data-protection';
import { KSA_ONLY_REASON, NOTICE_NOT_CONFIRMED_REASON, resolveWorkspaceKeyTarget } from '@/server/services/llm';
import { getTenantProviderPolicy } from '@/server/services/orchestrator';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';
import type { DatabaseAdapter } from '@/server/db/adapter';

const TENANT = 'ten_demo_riyadh';
const ADMIN = 'usr_admin_a';
const OWNER = 'usr_owner_a';
const BASE = 'http://localhost:3000';

const req = (url: string, userId: string, method = 'GET', body?: unknown) =>
  buildAuthedRequest({ url: `${BASE}${url}`, method, userId, tenantId: TENANT, body });

// Built at run time so the secret scan never sees a key-shaped string in the source.
const workspaceKey = { provider: 'openai' as const, model: 'gpt-6.2-sol', apiKey: ['test', 'only', 'not', 'a', 'key'].join('-') };

describe('reply and notice dates', () => {
  it('counts 30 days for a request and 72 hours for a breach', () => {
    expect(dsrDueAt('2026-12-01T00:00:00.000Z')).toBe('2026-12-31T00:00:00.000Z');
    expect(breachNoticeDueAt('2026-12-01T10:00:00.000Z')).toBe('2026-12-04T10:00:00.000Z');
  });

  it('marks open records overdue and finished ones done, including older rows without a due date', () => {
    const now = new Date('2027-01-15T00:00:00Z');
    expect(recordDeadline({ record_type: 'dsr_export', status: 'open', created_at: '2026-12-01T00:00:00Z' }, now)).toMatchObject({
      kind: 'reply',
      overdue: true,
      done: false,
    });
    expect(recordDeadline({ record_type: 'dsr_delete', status: 'completed', created_at: '2026-12-01T00:00:00Z' }, now)).toMatchObject({
      done: true,
      overdue: false,
    });
    expect(
      recordDeadline(
        { record_type: 'incident', status: 'in_progress', created_at: '2027-01-14T00:00:00Z', authority_notified_at: '2027-01-14T05:00:00Z' },
        now
      )
    ).toMatchObject({ kind: 'authority_notice', done: true, overdue: false });
  });
});

describe('external AI and data location', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    await cleanup();
  });

  it('keeps external AI off for a workspace without settings, and until the notice is confirmed', async () => {
    await db.execute(`DELETE FROM provider_configs WHERE tenant_id = ?`, [TENANT]);
    expect((await getAiGateStatus(db.forTenant(TENANT), TENANT)).workspaceAllowsExternal).toBe(false);
    const policy = await getTenantProviderPolicy(db.forTenant(TENANT), TENANT);
    expect(policy.allowExternalInference).toBe(false);

    // A switch turned on before this notice existed is not enough on its own.
    const target = resolveWorkspaceKeyTarget({ ...policy, allowExternalInference: true, externalNoticeConfirmed: false, workspaceKey });
    expect(target).toMatchObject({ kind: 'none', reason: NOTICE_NOT_CONFIRMED_REASON });
  });

  it('records the notice when an admin saves the box ticked, and then allows the key', async () => {
    const t = db.forTenant(TENANT);
    const saved = await saveAiKeyAssignment(t, {
      tenantId: TENANT,
      userId: ADMIN,
      mode: 'shared',
      mainKeyId: null,
      agents: { tender_analyst: 'main', proposal_writer: 'main', compliance_reviewer: 'main' },
      allowExternal: true,
    });
    expect(saved.ok).toBe(true);
    const settings = await getPrivacySettings(t, TENANT);
    expect(settings.externalAi.current).toBe(true);
    expect(settings.externalAi.confirmedBy).toBe(ADMIN);
    const policy = await getTenantProviderPolicy(t, TENANT);
    expect(policy.externalNoticeConfirmed).toBe(true);
    expect(resolveWorkspaceKeyTarget({ ...policy, workspaceKey })).toMatchObject({ kind: 'external' });
    const audit = await t.query<{ event_type: string }>(`SELECT event_type FROM audit_events WHERE tenant_id = ? AND event_type = 'privacy.external_ai_notice_confirmed'`, [
      TENANT,
    ]);
    expect(audit.length).toBe(1);
  });

  it('Saudi Arabia only turns external AI off and refuses to turn it back on', async () => {
    const t = db.forTenant(TENANT);
    await saveAiKeyAssignment(t, {
      tenantId: TENANT,
      userId: ADMIN,
      mode: 'shared',
      mainKeyId: null,
      agents: { tender_analyst: 'main', proposal_writer: 'main', compliance_reviewer: 'main' },
      allowExternal: true,
    });
    const res = await privacyPatch(req('/api/admin/privacy', ADMIN, 'PATCH', { dataLocation: 'ksa_only' }));
    expect(res.status).toBe(200);
    expect((await res.json()).settings.dataLocation).toBe('ksa_only');

    const gate = await getAiGateStatus(t, TENANT);
    expect(gate.workspaceAllowsExternal).toBe(false);
    expect(gate.ksaOnly).toBe(true);

    const policy = await getTenantProviderPolicy(t, TENANT);
    expect(resolveWorkspaceKeyTarget({ ...policy, allowExternalInference: true, workspaceKey })).toMatchObject({ kind: 'none', reason: KSA_ONLY_REASON });

    const again = await saveAiKeyAssignment(t, {
      tenantId: TENANT,
      userId: ADMIN,
      mode: 'shared',
      mainKeyId: null,
      agents: { tender_analyst: 'main', proposal_writer: 'main', compliance_reviewer: 'main' },
      allowExternal: true,
    });
    expect(again).toMatchObject({ ok: false, status: 409 });
  });

  it('lets only admins read and change the privacy settings, and checks the emails', async () => {
    expect((await privacyGet(req('/api/admin/privacy', OWNER))).status).toBe(403);
    const bad = await privacyPatch(req('/api/admin/privacy', ADMIN, 'PATCH', { privacyContactEmail: 'not an email' }));
    expect(bad.status).toBe(400);
    const ok = await privacyPatch(
      req('/api/admin/privacy', ADMIN, 'PATCH', { controllerName: 'Najd Systems (demo)', privacyContactEmail: 'privacy@demo-najd.example' })
    );
    expect(ok.status).toBe(200);
    const body = await (await privacyGet(req('/api/admin/privacy', ADMIN))).json();
    expect(body.settings.privacyContactEmail).toBe('privacy@demo-najd.example');
    expect(body.notice.points.length).toBe(EXTERNAL_AI_NOTICE_POINTS.length);
  });

  it('builds a draft record of processing that says what it cannot know', async () => {
    expect((await recordsGet(req('/api/admin/privacy/records', OWNER))).status).toBe(403);
    const res = await recordsGet(req('/api/admin/privacy/records', ADMIN));
    expect(res.status).toBe(200);
    const record = await res.json();
    expect(record.status).toMatch(/Requires Authorized Review/);
    expect(JSON.stringify(record)).toContain('[OWNER TO PROVIDE: legal basis');
    expect(record.transfersOutsideKingdom).toBe('None at present');
  });
});

describe('privacy register dates', () => {
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    await cleanup();
  });

  it('gives a request a 30-day reply date and an incident a 72-hour notice time', async () => {
    const r1 = await dsrPost(req('/api/admin/dsr', ADMIN, 'POST', { recordType: 'dsr_export', subjectRef: 'owner@demo-najd.example' }));
    expect(r1.status).toBe(201);
    const created = await r1.json();
    const days = (new Date(created.dueAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);

    const r2 = await dsrPost(
      req('/api/admin/dsr', ADMIN, 'POST', { recordType: 'incident', subjectRef: 'INC-001', detectedAt: '2026-12-28T08:00:00.000Z' })
    );
    const incident = await r2.json();
    expect(incident.dueAt).toBe('2026-12-31T08:00:00.000Z');

    const upd = await dsrPatch(
      req('/api/admin/dsr', ADMIN, 'PATCH', { id: incident.id, action: 'in_progress', resolutionNote: 'Reported to SDAIA', authorityNotified: true })
    );
    expect(upd.status).toBe(200);

    const list = await (await dsrGet(req('/api/admin/dsr', ADMIN))).json();
    const row = list.records.find((r: { id: string }) => r.id === incident.id);
    expect(row.authority_notified_at).toBeTruthy();
    expect(row.deadline).toMatchObject({ kind: 'authority_notice', done: true });
    const req1 = list.records.find((r: { id: string }) => r.id === created.id);
    expect(req1.deadline).toMatchObject({ kind: 'reply', done: false });
  });
});

describe('My account: the person’s own data', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    await cleanup();
  });

  it('gives a copy of the account, corrects the name and logs one deletion request', async () => {
    const copy = await myDataGet(req('/api/account/my-data', OWNER));
    expect(copy.status).toBe(200);
    const data = await copy.json();
    expect(data.account.id).toBe(OWNER);
    expect(data.account.email).toBe('owner@demo-najd.example');

    const bad = await myDataPatch(req('/api/account/my-data', OWNER, 'PATCH', { name: 'x' }));
    expect(bad.status).toBe(400);
    const fixed = await myDataPatch(req('/api/account/my-data', OWNER, 'PATCH', { name: 'Tariq Al-Mansoor' }));
    expect(fixed.status).toBe(200);
    const user = await db.queryOne<{ name: string }>(`SELECT name FROM users WHERE id = ?`, [OWNER]);
    expect(user?.name).toBe('Tariq Al-Mansoor');

    const first = await myDataPost(req('/api/account/my-data', OWNER, 'POST', {}));
    expect(first.status).toBe(201);
    const logged = await first.json();
    expect(logged.status).toBe('open');
    const second = await myDataPost(req('/api/account/my-data', OWNER, 'POST', {}));
    expect((await second.json()).status).toBe('already_requested');

    const rows = await db.query<{ record_type: string; subject_ref: string; raised_by_subject: number | boolean }>(
      `SELECT record_type, subject_ref, raised_by_subject FROM incidents_dsr WHERE tenant_id = ? AND subject_ref = ?`,
      [TENANT, OWNER]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ record_type: 'dsr_delete' });
    expect(Boolean(rows[0]!.raised_by_subject)).toBe(true);
  });
});

describe('Arabic for the new privacy text', () => {
  it('has Arabic for the external AI notice', () => {
    for (const p of EXTERNAL_AI_NOTICE_POINTS) expect(AR_CATALOGUE[p], p).toBeTruthy();
  });
});
