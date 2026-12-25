import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { GET as me } from '@/app/api/auth/me/route';
import { GET as listUsers, POST as createUser, PATCH as updateUser } from '@/app/api/admin/users/route';
import { POST as createDsr, PATCH as updateDsr } from '@/app/api/admin/dsr/route';
import { PATCH as patchTemplate } from '@/app/api/admin/templates/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { GET as getApprovals, POST as postApproval } from '@/app/api/bids/[id]/approvals/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as remapRequirements } from '@/app/api/bids/[id]/requirements/map/route';
import { PATCH as editSection } from '@/app/api/bids/[id]/sections/[sectionId]/route';
import { PATCH as patchKnowledge } from '@/app/api/knowledge/[assetId]/route';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { SESSION_COOKIE_NAME } from '@/server/auth/session';
import { inspectAndSanitizeLogo } from '@/server/security/logo-guard';
import { canonicalJson, recordAuditEvent, verifyAuditChain } from '@/server/services/audit';
import { calculateEstimate } from '@/server/services/estimator';
import { evaluateExportGate } from '@/server/services/exporter';
import { enforceGrounding } from '@/server/services/grounding';
import { retrievePermittedKnowledge, runScopedDraftSectionStage } from '@/server/services/orchestrator';
import { purgeExpiredData } from '@/server/services/privacy';
import {
  buildAuthedRequest,
  confirmAllDraftMarkers,
  DEMO_PASSWORD,
  setupIsolatedTestEnv,
  runAgentReview,
} from '../helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const BASE = 'http://localhost:3000';
const onPostgres = Boolean(process.env.TEST_DATABASE_URL);

function loginRequest(email: string, password: string): NextRequest {
  return new NextRequest(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email, password }),
  });
}

function withCookie(url: string, cookie: string, method = 'GET'): NextRequest {
  return new NextRequest(url, { method, headers: { cookie, origin: BASE } });
}

async function currentVersion(documentType: 'technical' | 'commercial') {
  const detail = await (
    await getBidDetail(
      buildAuthedRequest({ url: `${BASE}/api/bids/${BID}`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }),
      { params: Promise.resolve({ id: BID }) }
    )
  ).json();
  return detail.versions.find((v: { document_type: string }) => v.document_type === documentType) as {
    id: string;
    content_hash: string;
  };
}

async function approve(
  userId: string,
  stage: string,
  documentType: 'technical' | 'commercial',
  ver: { id: string; content_hash: string },
  isExceptionApproval = false
) {
  return postApproval(
    buildAuthedRequest({
      url: `${BASE}/api/bids/${BID}/approvals`,
      userId,
      tenantId: TENANT,
      body: {
        documentType,
        stage,
        decision: 'approved',
        reason: 'Reviewed and approved',
        isExceptionApproval,
        bidVersionId: ver.id,
        versionHash: ver.content_hash,
      },
    }),
    { params: Promise.resolve({ id: BID }) }
  );
}

const STAGES = [
  { stage: 'bid_owner', userId: 'usr_owner_a' },
  { stage: 'technical_reviewer', userId: 'usr_tech_a' },
  { stage: 'commercial_reviewer', userId: 'usr_comm_a' },
  { stage: 'executive_approver', userId: 'usr_exec_a' },
];

describe('Security hardening: auth, approvals, pricing integrity, grounding, privacy', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await ctx.cleanup();
  });

  it('locks an account after repeated failures, keeps errors generic, and revokes sessions on logout', async () => {
    const email = 'owner@demo-najd.example';

    const unknown = await login(loginRequest('nobody@demo-najd.example', 'whatever-password'));
    const wrong = await login(loginRequest(email, 'wrong-password'));
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(await unknown.json()).toEqual(await wrong.json());

    for (let i = 0; i < 4; i++) {
      expect((await login(loginRequest(email, 'wrong-password'))).status).toBe(401);
    }
    // Fifth miss locked the account: even the correct password is now refused, with the same message.
    const lockedOut = await login(loginRequest(email, DEMO_PASSWORD));
    expect(lockedOut.status).toBe(401);
    const lockEvent = await ctx.db.queryOne(
      `SELECT id FROM audit_events WHERE tenant_id = ? AND event_type = 'auth.account_locked'`,
      [TENANT]
    );
    expect(lockEvent).not.toBeNull();

    // A different account logs in normally and gets a working session...
    const ok = await login(loginRequest('tech@demo-najd.example', DEMO_PASSWORD));
    expect(ok.status).toBe(200);
    const cookie = `${SESSION_COOKIE_NAME}=${ok.cookies.get(SESSION_COOKIE_NAME)?.value}`;
    expect((await me(withCookie(`${BASE}/api/auth/me`, cookie))).status).toBe(200);

    // ...and after logout the very same cookie is dead on the server, not just cleared in the browser.
    expect((await logout(withCookie(`${BASE}/api/auth/logout`, cookie, 'POST'))).status).toBe(200);
    expect((await me(withCookie(`${BASE}/api/auth/me`, cookie))).status).toBe(401);
  });

  it('refuses demo-tenant sessions when demo mode is off, and rejects weak production secrets', async () => {
    process.env.ENABLE_DEMO_MODE = 'false';
    expect((await login(loginRequest('owner@demo-najd.example', DEMO_PASSWORD))).status).toBe(401);
    const res = await getBidDetail(
      buildAuthedRequest({ url: `${BASE}/api/bids/${BID}`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(res.status).toBe(401);
    process.env.ENABLE_DEMO_MODE = 'true';

    // Demo mode is opt-in: an unset variable means off.
    const saved = { ...process.env };
    try {
      delete process.env.ENABLE_DEMO_MODE;
      expect(getConfig().enableDemoMode).toBe(false);

      (process.env as Record<string, string>).NODE_ENV = 'production';
      process.env.DB_DIALECT = 'postgres';
      process.env.DATABASE_URL = 'postgres://x:y@localhost/z';
      process.env.FILE_TOKEN_SECRET = 'f'.repeat(40);
      process.env.SESSION_SECRET = 'replace-with-32-byte-random-secret-from-secrets-manager';
      expect(() => getConfig()).toThrow(/SESSION_SECRET/);
      process.env.SESSION_SECRET = 's'.repeat(40);
      process.env.APP_BASE_URL = 'http://bids.example.com';
      expect(() => getConfig()).toThrow(/https/);
      process.env.APP_BASE_URL = 'https://bids.example.com';
      expect(getConfig().nodeEnv).toBe('production');
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
    }
  });

  it('enforces separation of duties: one person cannot sign two stages of the same version', async () => {
    const ver = await currentVersion('technical');
    // The admin role holds every approve:* permission, but still gets only one signature.
    expect((await approve('usr_admin_a', 'bid_owner', 'technical', ver)).status).toBe(201);
    const second = await approve('usr_admin_a', 'technical_reviewer', 'technical', ver);
    expect(second.status).toBe(409);
    expect((await second.json()).error).toMatch(/Separation of duties/);
    // The former out-of-office override is gone: sending it changes nothing.
    const override = await postApproval(
      buildAuthedRequest({
        url: `${BASE}/api/bids/${BID}/approvals`,
        userId: 'usr_admin_a',
        tenantId: TENANT,
        body: { documentType: 'technical', stage: 'executive_approver', decision: 'approved', reason: 'Out of office', delegateOverride: true, bidVersionId: ver.id, versionHash: ver.content_hash },
      }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(override.status).toBe(409);
    // Two requests at the same moment still leave the admin with one signature.
    const commercial = await currentVersion('commercial');
    const both = await Promise.all(['bid_owner', 'executive_approver'].map((s) => approve('usr_admin_a', s, 'commercial', commercial)));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    // A different person can sign that stage.
    expect((await approve('usr_tech_a', 'technical_reviewer', 'technical', ver)).status).toBe(201);
  });

  it('counts one signature per person at export, and lets a withdrawn one be given at another stage', async () => {
    const ver = await currentVersion('technical');
    const gate = () => evaluateExportGate({ db: ctx.db, tenantId: TENANT, bidId: BID, documentType: 'technical' });
    // Signatures recorded with the old override: one admin at all four stages.
    for (const [i, s] of STAGES.entries()) {
      await ctx.db.execute(
        `INSERT INTO approvals (id, tenant_id, bid_id, document_type, bid_version_id, version_hash, stage, reviewer_id, decision, reason, is_exception_approval, decided_at)
         VALUES (?, ?, ?, 'technical', ?, ?, ?, 'usr_admin_a', 'approved', 'Delegate', ?, ?)`,
        [`apr_old_${i}`, TENANT, BID, ver.id, ver.content_hash, s.stage, false, `2026-12-20T10:0${i}:00.000Z`]
      );
    }
    expect((await gate()).approvedStages).toEqual(['bid_owner']);
    // Three other people complete it.
    for (const s of STAGES.slice(1)) expect((await approve(s.userId, s.stage, 'technical', ver)).status).toBe(201);
    expect((await gate()).missingStages).toEqual([]);

    // Withdrawing a signature frees that person to sign a different stage.
    const commercial = await currentVersion('commercial');
    expect((await approve('usr_admin_a', 'bid_owner', 'commercial', commercial)).status).toBe(201);
    const withdraw = await postApproval(
      buildAuthedRequest({
        url: `${BASE}/api/bids/${BID}/approvals`,
        userId: 'usr_admin_a',
        tenantId: TENANT,
        body: { documentType: 'commercial', stage: 'bid_owner', decision: 'changes_requested', reason: 'Signed the wrong stage', bidVersionId: commercial.id, versionHash: commercial.content_hash },
      }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(withdraw.status).toBe(201);
    expect((await approve('usr_admin_a', 'executive_approver', 'commercial', commercial)).status).toBe(201);
  });

  it('invalidates approvals when exported content changes without an explicit edit (remap, template version)', async () => {
    await runDrafts(
      buildAuthedRequest({ url: `${BASE}/api/bids/${BID}/draft-runs`, userId: 'usr_owner_a', tenantId: TENANT, body: {} }),
      { params: Promise.resolve({ id: BID }) }
    );
    await ctx.db.execute(
      `UPDATE extracted_requirements SET review_status = 'compliant' WHERE tenant_id = ? AND bid_id = ?`,
      [TENANT, BID]
    );
    await confirmAllDraftMarkers(ctx.db, BID);

    let ver = await currentVersion('technical');
    for (const s of STAGES) expect((await approve(s.userId, s.stage, 'technical', ver)).status).toBe(201);
    const db = (await ensureDbReady()).forTenant(TENANT);
    // The agents flag the architect named in the draft with no estimate yet; the owner decides it.
    expect(await runAgentReview(ctx.db, BID, { overrideReason: 'Priced separately in the commercial envelope.' })).toEqual([]);
    expect((await evaluateExportGate({ db, tenantId: TENANT, bidId: BID, documentType: 'technical' })).canExportFinal).toBe(true);

    // 1. Content drifts with NO snapshot taken (simulates any path that forgets to snapshot):
    //    the gate recomputes the live hash and refuses the stale approvals.
    await ctx.db.execute(
      `UPDATE extracted_requirements SET response_text = 'Changed behind the approvers' WHERE tenant_id = ? AND bid_id = ? AND stable_code = 'REQ-001'`,
      [TENANT, BID]
    );
    const drifted = await evaluateExportGate({ db, tenantId: TENANT, bidId: BID, documentType: 'technical' });
    expect(drifted.canExportFinal).toBe(false);
    expect(drifted.reasons.join(' ')).toMatch(/changed after the last approved snapshot/);

    // Signing against the stale version is rejected and a fresh version is created.
    expect((await approve('usr_owner_a', 'bid_owner', 'technical', ver)).status).toBe(409);
    ver = await currentVersion('technical');
    for (const s of STAGES) expect((await approve(s.userId, s.stage, 'technical', ver)).status).toBe(201);
    await runAgentReview(ctx.db, BID);
    { const g = await evaluateExportGate({ db, tenantId: TENANT, bidId: BID, documentType: 'technical' }); expect(g.canExportFinal, g.reasons.join(' | ')).toBe(true); }

    // 2. Publishing a new version of the bid's template changes the exported layout.
    const tpl = await ctx.db.queryOne<{ layout_config_json: string }>(
      `SELECT tv.layout_config_json FROM document_templates dt JOIN template_versions tv ON tv.id = dt.current_version_id WHERE dt.id = 'tpl_demo_tech'`
    );
    const layout = JSON.parse(tpl!.layout_config_json);
    const tplRes = await patchTemplate(
      buildAuthedRequest({
        url: `${BASE}/api/admin/templates`,
        method: 'PATCH',
        userId: 'usr_admin_a',
        tenantId: TENANT,
        body: { id: 'tpl_demo_tech', layoutConfig: { ...layout, marginsMm: { top: 30, right: 30, bottom: 30, left: 30 } } },
      })
    );
    expect(tplRes.status).toBeLessThan(300);
    expect((await evaluateExportGate({ db, tenantId: TENANT, bidId: BID, documentType: 'technical' })).canExportFinal).toBe(false);

    // 3. Re-mapping requirements is audited and re-snapshots both documents.
    const remap = await remapRequirements(
      buildAuthedRequest({ url: `${BASE}/api/bids/${BID}/requirements/map`, userId: 'usr_owner_a', tenantId: TENANT, body: {} }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(remap.status).toBe(200);
    expect((await remap.json()).snapshots.technical.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('takes cost rates from the approved rate card and treats manual costs as a margin exception', async () => {
    const save = (lineItems: unknown[]) =>
      saveEstimate(
        buildAuthedRequest({
          url: `${BASE}/api/bids/${BID}/estimates`,
          userId: 'usr_comm_a',
          tenantId: TENANT,
          body: { overallDiscountPct: '0', assumptions: 'a', exclusions: 'e', lineItems },
        }),
        { params: Promise.resolve({ id: BID }) }
      );
    const line = (over: Record<string, string>) => ({
      id: 'l1',
      roleCode: 'SOL_ARCH',
      roleName: 'Principal Solution Architect',
      quantity: '10',
      unit: 'day',
      unitSellRate: '3000.00',
      unitCostRate: '0',
      discountPct: '0',
      sourceRef: 'Phase 1',
      ...over,
    });

    // Client claims zero cost for a rate-card role: the server uses the card's 2900.00 instead,
    // so the bid is correctly reported below the margin floor.
    const spoofed = await (await save([line({})])).json();
    expect(spoofed.computed.lineItems[0].unitCostRate).toBe('2900.00');
    expect(spoofed.computed.lineItems[0].costSource).toBe('rate_card');
    expect(spoofed.computed.belowFloor).toBe(true);

    // A role that is not on the rate card keeps its entered cost but is flagged, and blocks final export.
    const manual = await (await save([line({ roleCode: 'CUSTOM_X', roleName: 'Custom role', unitSellRate: '5000.00' })])).json();
    expect(manual.manualCostLineCount).toBe(1);
    expect(manual.computed.belowFloor).toBe(false);
    const db = (await ensureDbReady()).forTenant(TENANT);
    const gate = await evaluateExportGate({ db, tenantId: TENANT, bidId: BID, documentType: 'commercial' });
    expect(gate.reasons.join(' ')).toMatch(/manually entered cost rate/);

    // Unknown or unapproved rate card versions are refused.
    const bad = await saveEstimate(
      buildAuthedRequest({
        url: `${BASE}/api/bids/${BID}/estimates`,
        userId: 'usr_comm_a',
        tenantId: TENANT,
        body: { rateCardVersionId: 'rcv_does_not_exist', lineItems: [line({})] },
      }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(bad.status).toBe(400);
  });

  it('computes estimate edge cases deterministically', () => {
    const tax = { profileName: 't', vatEnabled: true, vatRatePct: '15', withholdingTaxPct: '5', requiresConfirmation: false };
    const item = { id: '1', roleCode: 'R', roleName: 'R', unit: 'day' as const, sourceRef: '', discountPct: '0' };

    // 100% discount with real delivery cost is a loss, never "0% margin, fine".
    const giveaway = calculateEstimate({
      lineItems: [{ ...item, quantity: '10', unitSellRate: '100', unitCostRate: '60' }],
      overallDiscountPct: '100',
      taxProfile: tax,
      marginFloorPct: '0',
    });
    expect(giveaway.taxableAmount).toBe('0.00');
    expect(giveaway.belowFloor).toBe(true);

    // Printed lines add up exactly to the printed subtotal.
    const fractional = calculateEstimate({
      lineItems: [
        { ...item, id: 'a', quantity: '0.333', unitSellRate: '100.005', unitCostRate: '50' },
        { ...item, id: 'b', quantity: '0.333', unitSellRate: '100.005', unitCostRate: '50' },
        { ...item, id: 'c', quantity: '0.333', unitSellRate: '100.005', unitCostRate: '50' },
      ],
      overallDiscountPct: '0',
      taxProfile: tax,
      marginFloorPct: '22',
    });
    const lineSum = fractional.lineItems.reduce((acc, l) => acc + Math.round(Number(l.grossSell) * 100), 0);
    expect((lineSum / 100).toFixed(2)).toBe(fractional.subtotal);
    expect(fractional.withholdingTaxAmount).toBe((Number(fractional.taxableAmount) * 0.05).toFixed(2));

    // A margin displayed as exactly the floor is not below the floor.
    const atFloor = calculateEstimate({
      lineItems: [{ ...item, quantity: '1', unitSellRate: '100', unitCostRate: '78.004' }],
      overallDiscountPct: '0',
      taxProfile: tax,
      marginFloorPct: '22',
    });
    expect(atFloor.grossMarginPct).toBe('22.00');
    expect(atFloor.belowFloor).toBe(false);

    expect(() =>
      calculateEstimate({
        lineItems: [{ ...item, quantity: '1', unitSellRate: '1', unitCostRate: '1' }],
        overallDiscountPct: '0',
        taxProfile: { ...tax, vatRatePct: '-5' },
        marginFloorPct: '22',
      })
    ).toThrow(/VAT rate/);
  });

  it('sends approved knowledge back to review when its content is edited', async () => {
    const edit = await patchKnowledge(
      buildAuthedRequest({
        url: `${BASE}/api/knowledge/ka_demo_arch`,
        method: 'PATCH',
        userId: 'usr_owner_a', // may write knowledge, may not approve it
        tenantId: TENANT,
        body: { content: 'Rewritten, unreviewed capability statement that nobody has approved yet.' },
      }),
      { params: Promise.resolve({ assetId: 'ka_demo_arch' }) }
    );
    expect(edit.status).toBe(200);
    expect((await edit.json()).asset.lifecycle_status).toBe('review');

    const db = (await ensureDbReady()).forTenant(TENANT);
    const retrieved = await retrievePermittedKnowledge({ db, tenantId: TENANT, bidId: BID, queryTerms: ['architecture'] });
    expect(retrieved.map((r) => r.assetId)).not.toContain('ka_demo_arch');

    // A reviewer approves the new version and it becomes usable evidence again.
    const approveRes = await patchKnowledge(
      buildAuthedRequest({
        url: `${BASE}/api/knowledge/ka_demo_arch`,
        method: 'PATCH',
        userId: 'usr_tech_a',
        tenantId: TENANT,
        body: { lifecycleStatus: 'approved' },
      }),
      { params: Promise.resolve({ assetId: 'ka_demo_arch' }) }
    );
    expect(approveRes.status).toBe(200);
    const again = await retrievePermittedKnowledge({ db, tenantId: TENANT, bidId: BID, queryTerms: ['architecture'] });
    expect(again.map((r) => r.assetId)).toContain('ka_demo_arch');
  });

  it('enforces grounding on draft text: unknown citations and pricing are rejected, unsupported lines are marked', () => {
    const ctxG = {
      accessibleAssetIds: new Set(['ka_demo_arch']),
      accessibleSourceFileIds: new Set(['sf_demo_01']),
      allowPricing: false,
    };

    const good = enforceGrounding(
      [
        '### Approach',
        'The platform uses a zero-trust reference architecture with OIDC single sign-on. [ka_demo_arch]',
        'REQ-001 is met through the bilingual portal described in the tender. [Source: sf_demo_01, p.1]',
        'Our delivery team has completed forty comparable programmes across the region in recent years.',
        '- Short bullet',
      ].join('\n'),
      ctxG
    );
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.addedMarkers).toBe(1);
      expect(good.content).toMatch(/forty comparable programmes.*\[NEEDS CONFIRMATION\]/);
      expect(good.citations.citedAssetIds).toEqual(['ka_demo_arch']);
      expect(good.citations.citedSourceFileIds).toEqual(['sf_demo_01']);
    }

    const invented = enforceGrounding('We hold every relevant accreditation and certificate available. [ka_made_up_asset]', ctxG);
    expect(invented).toMatchObject({ ok: false, reason: 'unknown_citation' });

    const priced = enforceGrounding('The total fee for this scope of work is SAR 1,250,000 payable on award. [ka_demo_arch]', ctxG);
    expect(priced).toMatchObject({ ok: false, reason: 'pricing_in_technical_document' });
  });

  it('uses a configured model only through the guardrail, and falls back cleanly when it fails', async () => {
    process.env.AI_PROVIDER = 'local_openai_compatible';
    process.env.AI_ENDPOINT_URL = 'http://model-server:11434/v1/chat/completions';
    process.env.AI_MODEL = 'local-test-model';
    await ctx.db.execute(`UPDATE provider_configs SET provider_type = 'local_openai_compatible' WHERE tenant_id = ?`, [TENANT]);
    const db = (await ensureDbReady()).forTenant(TENANT);
    const draft = () =>
      runScopedDraftSectionStage({
        db,
        tenantId: TENANT,
        bidId: BID,
        sectionKey: 'technical_architecture',
        documentType: 'technical',
        actorId: 'usr_owner_a',
      });
    const reply = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 });

    // 1. Well-formed, cited output is stored as a model draft; the uncited line gets marked.
    const fetchMock = vi.fn(async () =>
      reply(
        'The solution follows the approved reference architecture for citizen services. [ka_demo_arch]\n\nWe will also provide round-the-clock monitoring from a dedicated operations centre.'
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const accepted = await draft();
    expect(accepted.generator).toBe('model');
    expect(accepted.isDemoOutput).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://model-server:11434/v1/chat/completions');
    const sent = JSON.parse(String(init.body));
    // The tender-derived text reaches the model only inside data frames.
    expect(sent.messages[1].content).toContain('<<<UNTRUSTED_DOCUMENT_DATA');
    expect(sent.messages[1].content).toContain('ka_demo_arch');
    const stored = await ctx.db.queryOne<{ model_provider: string; citations_json: string; content: string }>(
      `SELECT model_provider, citations_json, content FROM draft_versions WHERE id = ?`,
      [accepted.draftVersionId]
    );
    expect(stored?.model_provider).toBe('local_openai_compatible');
    // Of the model's two lines only the uncited one is marked; the form's own blanks follow its text.
    const [cited, uncited] = stored!.content.split('\n').filter((l) => l.trim());
    expect(cited).not.toContain('[NEEDS CONFIRMATION]');
    expect(uncited).toContain('[NEEDS CONFIRMATION]');
    expect(stored!.content).toContain('### Technical data schedule');
    expect(String(stored?.citations_json)).toContain('ka_demo_arch');

    // 2. A fabricated citation is rejected: the deterministic template is used instead, and audited.
    vi.stubGlobal('fetch', vi.fn(async () => reply('We are certified against every applicable framework. [ka_invented_evidence]')));
    const rejected = await draft();
    expect(rejected.generator).toBe('template');
    expect(rejected.modelFallbackReason).toMatch(/unknown_citation/);

    // 3. Pricing in a technical section is rejected.
    vi.stubGlobal('fetch', vi.fn(async () => reply('The fixed price for the architecture work is SAR 900,000 in total. [ka_demo_arch]')));
    expect((await draft()).modelFallbackReason).toMatch(/pricing_in_technical_document/);

    // 4. An unreachable model does not fail the run or leave it "running".
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('connection refused'); }));
    const down = await draft();
    expect(down.generator).toBe('template');
    const run = await ctx.db.queryOne<{ status: string }>(`SELECT status FROM ai_runs WHERE id = ?`, [down.runId]);
    expect(run?.status).toBe('completed');
    const fallbackEvents = await ctx.db.query(
      `SELECT id FROM audit_events WHERE tenant_id = ? AND event_type = 'draft.model_fallback'`,
      [TENANT]
    );
    expect(fallbackEvents.length).toBe(3);

    // 5. Commercial sections never go to a model: money stays deterministic.
    const commercialFetch = vi.fn();
    vi.stubGlobal('fetch', commercialFetch);
    const commercial = await runScopedDraftSectionStage({
      db,
      tenantId: TENANT,
      bidId: BID,
      sectionKey: 'commercial_pricing_schedule',
      documentType: 'commercial',
      actorId: 'usr_owner_a',
    });
    expect(commercial.generator).toBe('template');
    expect(commercialFetch).not.toHaveBeenCalled();

    // 6. The tenant kill switch stops drafting outright.
    await ctx.db.execute(`UPDATE provider_configs SET kill_switch = TRUE WHERE tenant_id = ?`, [TENANT]);
    await expect(draft()).rejects.toThrow(/kill switch/);
  });

  it('keeps citations on human edits and refuses citations to evidence the bid cannot use', async () => {
    const section = await ctx.db.queryOne<{ id: string }>(
      `SELECT id FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND section_key = 'technical_architecture'`,
      [TENANT, BID]
    );
    const patch = (content: string) =>
      editSection(
        buildAuthedRequest({
          url: `${BASE}/api/bids/${BID}/sections/${section!.id}`,
          method: 'PATCH',
          userId: 'usr_owner_a',
          tenantId: TENANT,
          body: { content },
        }),
        { params: Promise.resolve({ id: BID, sectionId: section!.id }) }
      );

    expect((await patch('Reviewed statement backed by the approved architecture asset. [ka_demo_arch]')).status).toBe(200);
    const row = await ctx.db.queryOne<{ citations_json: string }>(
      `SELECT dv.citations_json FROM draft_sections ds JOIN draft_versions dv ON dv.id = ds.current_version_id WHERE ds.id = ?`,
      [section!.id]
    );
    expect(String(row?.citations_json)).toContain('ka_demo_arch');

    // Tenant B's asset exists, but not for this tenant.
    const foreign = await patch('Statement citing another workspace. [ka_tenant_b_secret]');
    expect(foreign.status).toBe(400);
  });

  it('caps upload size before buffering and rejects entity-encoded script URLs in SVG logos', async () => {
    const big = new FormData();
    big.append('file', new File([new Uint8Array(getConfig().maxUploadBytes + 200_000)], 'huge.txt', { type: 'text/plain' }));
    const res = await uploadFile(
      buildAuthedRequest({ url: `${BASE}/api/bids/${BID}/files`, userId: 'usr_owner_a', tenantId: TENANT, formData: big }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(res.status).toBe(413);

    const svg = (inner: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`);
    for (const payload of [
      '<a href="&#x6A;avascript:alert(1)"><rect width="10" height="10"/></a>',
      '<image href="java&#9;script:alert(1)"/>',
      '<set attributeName="href" to="javascript:alert(1)"/>',
      '<image href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="/>',
      '<style>@import url("//evil.example/x.css");</style>',
    ]) {
      expect(inspectAndSanitizeLogo('logo.svg', svg(payload)).ok).toBe(false);
    }
    expect(inspectAndSanitizeLogo('logo.svg', svg('<rect width="10" height="10" fill="#0f4c81"/>')).ok).toBe(true);
  });

  it('keeps the audit chain valid regardless of JSON key order and under concurrent writes', async () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } })).toBe('{"a":{"c":null,"d":[2,{"y":2,"z":1}]},"b":1}');

    const db = (await ensureDbReady()).forTenant(TENANT);
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        recordAuditEvent(db, {
          tenantId: TENANT,
          actorId: 'usr_owner_a',
          eventType: 'test.concurrent',
          resourceType: 'bid',
          resourceId: BID,
          metadata: { zeta: i, alpha: 'x', nested: { second: 2, first: 1 } },
        })
      )
    );
    const chain = await verifyAuditChain(ctx.db, TENANT);
    expect(chain.valid).toBe(true);

    // Tampering with stored metadata is still detected.
    await ctx.db.execute(
      `UPDATE audit_events SET metadata_json = ? WHERE tenant_id = ? AND event_type = 'test.concurrent' AND id = (SELECT MIN(id) FROM audit_events WHERE tenant_id = ? AND event_type = 'test.concurrent')`,
      [JSON.stringify({ zeta: 999, alpha: 'x', nested: { second: 2, first: 1 } }), TENANT, TENANT]
    );
    expect((await verifyAuditChain(ctx.db, TENANT)).valid).toBe(false);
  });

  it('manages users with guardrails, fulfils data-subject requests, and enforces retention', async () => {
    const admin = (method: string, url: string, body?: unknown) =>
      buildAuthedRequest({ url: `${BASE}${url}`, method, userId: 'usr_admin_a', tenantId: TENANT, body });

    // Non-admins cannot manage users.
    expect((await listUsers(buildAuthedRequest({ url: `${BASE}/api/admin/users`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }))).status).toBe(403);

    const created = await createUser(admin('POST', '/api/admin/users', { email: 'New.Person@demo-najd.example', name: 'New Person', role: 'contributor' }));
    expect(created.status).toBe(201);
    const { userId, temporaryPassword } = await created.json();
    expect(temporaryPassword).toHaveLength(20);
    expect((await login(loginRequest('new.person@demo-najd.example', temporaryPassword))).status).toBe(200);

    // Tenant B's user is invisible to tenant A's admin.
    expect((await updateUser(admin('PATCH', '/api/admin/users', { userId: 'usr_owner_b', isActive: false }))).status).toBe(404);
    // The last admin cannot be removed, and nobody removes their own admin access.
    expect((await updateUser(admin('PATCH', '/api/admin/users', { userId: 'usr_admin_a', role: 'auditor' }))).status).toBe(409);

    // Deactivation kills existing sessions immediately.
    const session = await login(loginRequest('new.person@demo-najd.example', temporaryPassword));
    const cookie = `${SESSION_COOKIE_NAME}=${session.cookies.get(SESSION_COOKIE_NAME)?.value}`;
    expect((await updateUser(admin('PATCH', '/api/admin/users', { userId, isActive: false }))).status).toBe(200);
    expect((await me(withCookie(`${BASE}/api/auth/me`, cookie))).status).toBe(401);

    // Data-subject export returns the account holder's data.
    const exportReq = await (await createDsr(admin('POST', '/api/admin/dsr', { recordType: 'dsr_export', subjectRef: 'tech@demo-najd.example' }))).json();
    const exported = await updateDsr(admin('PATCH', '/api/admin/dsr', { id: exportReq.id, action: 'fulfil', resolutionNote: 'Identity verified by phone' }));
    expect(exported.status).toBe(200);
    const exportBody = await exported.json();
    expect(exportBody.status).toBe('completed');
    expect(exportBody.export.account.email).toBe('tech@demo-najd.example');

    // Erasure pseudonymises the account and is blocked under legal hold.
    await ctx.db.execute(`UPDATE retention_policies SET legal_hold = TRUE WHERE tenant_id = ?`, [TENANT]);
    const held = await (await createDsr(admin('POST', '/api/admin/dsr', { recordType: 'dsr_delete', subjectRef: 'new.person@demo-najd.example' }))).json();
    expect(held.status).toBe('blocked_legal_hold');
    await ctx.db.execute(`UPDATE retention_policies SET legal_hold = FALSE WHERE tenant_id = ?`, [TENANT]);
    const erase = await (await createDsr(admin('POST', '/api/admin/dsr', { recordType: 'dsr_delete', subjectRef: 'new.person@demo-najd.example' }))).json();
    expect((await updateDsr(admin('PATCH', '/api/admin/dsr', { id: erase.id, action: 'fulfil', resolutionNote: 'Verified and approved by DPO' }))).status).toBe(200);
    const erased = await ctx.db.queryOne<{ email: string; name: string }>(`SELECT email, name FROM users WHERE id = ?`, [userId]);
    expect(erased?.email).toMatch(/@erased\.invalid$/);
    expect(erased?.name).toBe('Erased user');
    expect((await verifyAuditChain(ctx.db, TENANT)).valid).toBe(true);

    // Retention: an export older than the policy is purged, a recent one is kept, legal hold skips.
    const ver = await currentVersion('technical');
    const insertExport = (id: string, createdAt: string) =>
      ctx.db.execute(
        `INSERT INTO export_artifacts (id, tenant_id, bid_id, document_type, bid_version_id, format, is_draft_watermark, content_hash, storage_key, exported_by, created_at)
         VALUES (?, ?, ?, 'technical', ?, 'pdf', TRUE, ?, ?, 'usr_owner_a', ?)`,
        [id, TENANT, BID, ver.id, 'c'.repeat(64), `${TENANT}/exports/${id}.pdf`, createdAt]
      );
    await insertExport('exp_old', new Date(Date.now() - 800 * 86_400_000).toISOString());
    await insertExport('exp_new', new Date().toISOString());

    const dry = await purgeExpiredData(ctx.db, { dryRun: true });
    expect(dry.find((r) => r.tenantId === TENANT)?.exportsPurged).toBe(1);
    expect(await ctx.db.queryOne(`SELECT id FROM export_artifacts WHERE id = 'exp_old'`)).not.toBeNull();

    await purgeExpiredData(ctx.db, { dryRun: false });
    expect(await ctx.db.queryOne(`SELECT id FROM export_artifacts WHERE id = 'exp_old'`)).toBeNull();
    expect(await ctx.db.queryOne(`SELECT id FROM export_artifacts WHERE id = 'exp_new'`)).not.toBeNull();
  });

  it.runIf(onPostgres)('PostgreSQL row-level security isolates tenants even when a query forgets its tenant filter', async () => {
    const app = await ensureDbReady(); // restricted runtime role

    // No tenant context: tenant-owned tables return nothing at all.
    expect(await app.query(`SELECT id FROM bids`)).toHaveLength(0);
    expect(await app.query(`SELECT id FROM knowledge_assets`)).toHaveLength(0);
    expect(await app.query(`SELECT id FROM audit_events`)).toHaveLength(0);

    // Inside tenant B's context a query with NO tenant filter still sees only tenant B.
    const asB = app.forTenant('ten_demo_jeddah');
    const bidsSeenByB = await asB.query<{ tenant_id: string }>(`SELECT tenant_id FROM bids`);
    expect(bidsSeenByB.every((b) => b.tenant_id === 'ten_demo_jeddah')).toBe(true);
    expect(await asB.query(`SELECT id FROM bids WHERE id = ?`, [BID])).toHaveLength(0);
    expect(await asB.query(`SELECT id FROM draft_versions`)).toHaveLength(0);
    expect(await asB.query(`SELECT id FROM provider_configs WHERE tenant_id = ?`, [TENANT])).toHaveLength(0);

    // Writes into another tenant are rejected by the policy, not just filtered.
    await expect(
      asB.execute(`UPDATE bids SET title = 'hijacked' WHERE id = ?`, [BID]).then((r) => r.changes)
    ).resolves.toBe(0);
    await expect(
      asB.execute(
        `INSERT INTO findings (id, tenant_id, bid_id, document_type, severity, category, title, rationale, source_ref, status, created_at)
         VALUES ('fnd_x', ?, ?, 'technical', 'info', 'c', 't', 'r', 's', 'open', ?)`,
        [TENANT, BID, new Date().toISOString()]
      )
    ).rejects.toThrow(/row-level security/);

    // The audit log is append-only for the application role; DDL is not available to it.
    const asA = app.forTenant(TENANT);
    await expect(asA.execute(`UPDATE audit_events SET event_type = 'x' WHERE tenant_id = ?`, [TENANT])).rejects.toThrow(/permission denied/);
    await expect(asA.execute(`DELETE FROM audit_events WHERE tenant_id = ?`, [TENANT])).rejects.toThrow(/permission denied/);
    await expect(app.execute(`CREATE TABLE should_not_exist (id INT)`)).rejects.toThrow(/permission denied/);
  });

  it('exposes the approvals read endpoint without side effects', async () => {
    const before = await ctx.db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM findings WHERE tenant_id = ?`, [TENANT]);
    const res = await getApprovals(
      buildAuthedRequest({ url: `${BASE}/api/bids/${BID}/approvals`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(res.status).toBe(200);
    const after = await ctx.db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM findings WHERE tenant_id = ?`, [TENANT]);
    expect(Number(after?.count)).toBe(Number(before?.count));
  });
});
