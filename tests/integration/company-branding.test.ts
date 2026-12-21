import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as listProfiles, POST as createProfile, PATCH as patchProfile } from '@/app/api/admin/company-profiles/route';
import { POST as uploadLogo, GET as fetchLogo } from '@/app/api/admin/company-profiles/[id]/logo/route';
import { GET as getBrandingPreview } from '@/app/api/bids/[id]/branding-preview/route';
import { PATCH as patchBidProfile, GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { PATCH as updateReq } from '@/app/api/bids/[id]/requirements/[requirementId]/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { POST as postApproval } from '@/app/api/bids/[id]/approvals/route';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { GET as downloadExport } from '@/app/api/bids/[id]/exports/[exportId]/download/route';
import { inspectAndSanitizeLogo } from '@/server/security/logo-guard';
import { buildAuthedRequest, confirmAllDraftMarkers, setupIsolatedTestEnv, runAgentReview } from '../helpers/test-harness';

describe('Company Profiles, Logo Security, Branding Preview & Snapshot Immutability', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('validates PNG/SVG logos and rejects executables, active SVGs, remote URLs, and oversized images', async () => {
    // 1. Valid 10x10 PNG
    const validPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADUlEQVR4nGNgGAWkAwABNgABVtF/yAAAAABJRU5ErkJggg==',
      'base64'
    );
    const pngRes = inspectAndSanitizeLogo('logo.png', validPng);
    expect(pngRes.ok).toBe(true);
    expect(pngRes.widthPx).toBe(10);

    // 2. Clean SVG
    const cleanSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>');
    const svgRes = inspectAndSanitizeLogo('brand.svg', cleanSvg);
    expect(svgRes.ok).toBe(true);

    // 3. Active SVG with <script> or onload or external URL -> quarantined
    const xssSvg = Buffer.from('<svg onload="alert(1)"><script>fetch("https://evil.test")</script></svg>');
    const xssRes = inspectAndSanitizeLogo('evil.svg', xssSvg);
    expect(xssRes.ok).toBe(false);
    expect(xssRes.scanStatus).toBe('quarantined');

    const remoteHrefSvg = Buffer.from('<svg><image href="https://evil.test/tracker.png"/></svg>');
    expect(inspectAndSanitizeLogo('remote.svg', remoteHrefSvg).ok).toBe(false);

    // 4. Executable disguised as .png
    const exePng = Buffer.from('MZ\x90\x00notapng');
    expect(inspectAndSanitizeLogo('bad.png', exePng).scanStatus).toBe('quarantined');

    // 5. Remote logo URL JSON rejected by endpoint
    const urlRes = await uploadLogo(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/company-profiles/cp_demo_najd/logo',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: { logoUrl: 'https://evil.example/logo.png' },
      }),
      { params: Promise.resolve({ id: 'cp_demo_najd' }) }
    );
    expect(urlRes.status).toBe(400);

    // 6. Multipart upload of valid SVG + private GET streaming
    const fd = new FormData();
    fd.append('logo', new File([cleanSvg], 'clean.svg', { type: 'image/svg+xml' }));
    const upRes = await uploadLogo(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/company-profiles/cp_demo_najd/logo',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        formData: fd,
      }),
      { params: Promise.resolve({ id: 'cp_demo_najd' }) }
    );
    expect(upRes.status).toBe(201);

    const getRes = await fetchLogo(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/company-profiles/cp_demo_najd/logo',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'cp_demo_najd' }) }
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('content-type')).toBe('image/svg+xml');
  });

  it('hides sensitive registration/tax identifiers by default and exposes them only when explicitly enabled', async () => {
    const createRes = await createProfile(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/company-profiles',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          profileName: 'Gulf Advisory Entity',
          legalName: 'Gulf Advisory Services LLC',
          displayName: 'Gulf Advisory',
          registrationId: 'CR-SECRET-778899',
          taxId: 'VAT-SECRET-3112233',
          status: 'enabled',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { profile } = await createRes.json();

    // Assign profile to demo bid
    const assignRes = await patchBidProfile(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01',
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { companyProfileId: profile.id },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(assignRes.status).toBe(200);

    // Preview must omit registrationId and taxId by default
    const prevHidden = await (
      await getBrandingPreview(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/branding-preview',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      )
    ).json();
    expect(prevHidden.branding.registrationId).toBeNull();
    expect(prevHidden.branding.taxId).toBeNull();
    expect(prevHidden.previewHtml).not.toContain('CR-SECRET-778899');
    expect(prevHidden.previewHtml).not.toContain('VAT-SECRET-3112233');

    // Admin explicitly enables showRegistrationId
    await patchProfile(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/company-profiles',
        method: 'PATCH',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: { id: profile.id, showRegistrationId: true },
      })
    );

    const prevShown = await (
      await getBrandingPreview(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/branding-preview',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      )
    ).json();
    expect(prevShown.branding.registrationId).toBe('CR-SECRET-778899');
    expect(prevShown.branding.taxId).toBeNull();
    expect(prevShown.previewHtml).toContain('CR-SECRET-778899');
    expect(prevShown.previewHtml).not.toContain('VAT-SECRET-3112233');
  });

  it('freezes branding snapshot on approval so subsequent profile edits do not alter approved exports', async () => {
    // Prepare bid_demo_riyadh_01 for final approval
    await updateReq(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/requirements/req_demo_03',
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { reviewStatus: 'compliant', responseText: '12-week delivery confirmed.' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', requirementId: 'req_demo_03' }) }
    );
    await runDrafts(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/draft-runs',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    await saveEstimate(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/estimates',
        userId: 'usr_comm_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          overallDiscountPct: '0',
          assumptions: 'Standard',
          exclusions: 'None',
          lineItems: [
            {
              id: 'l1',
              roleCode: 'SOL_ARCH',
              roleName: 'Principal Solution Architect',
              quantity: '10',
              unit: 'day',
              unitSellRate: '4800.00',
              unitCostRate: '2900.00',
              discountPct: '0',
              sourceRef: 'Phase 1',
            },
          ],
        },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );

    // Reviewer resolves outstanding [NEEDS CONFIRMATION] markers before sign-off.
    await confirmAllDraftMarkers(ctx.db, 'bid_demo_riyadh_01');

    const detail = await (
      await getBidDetail(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      )
    ).json();
    const ver = detail.versions.find(
      (v: { document_type?: string }) => (v.document_type ?? 'technical') === 'technical'
    );

    for (const s of [
      { stage: 'bid_owner', userId: 'usr_owner_a' },
      { stage: 'technical_reviewer', userId: 'usr_tech_a' },
      { stage: 'commercial_reviewer', userId: 'usr_comm_a' },
      { stage: 'executive_approver', userId: 'usr_exec_a' },
    ]) {
      const apr = await postApproval(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/approvals',
          userId: s.userId,
          tenantId: 'ten_demo_riyadh',
          body: {
            stage: s.stage,
            decision: 'approved',
            reason: 'Approved',
            isExceptionApproval: false,
            bidVersionId: ver.id,
            versionHash: ver.content_hash,
          },
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      );
      expect(apr.status).toBe(201);
    }

    // Admin now alters cp_demo_najd legal name and exposes CR ID
    const editProfRes = await patchProfile(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/company-profiles',
        method: 'PATCH',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          id: 'cp_demo_najd',
          legalName: 'MUTATED POST-APPROVAL LEGAL NAME LLC',
          showRegistrationId: true,
        },
      })
    );
    expect(editProfRes.status).toBe(200);

    // Final export needs the agents' review of the current content (owner's decision, 2026-12-21).
    expect(await runAgentReview(ctx.db, 'bid_demo_riyadh_01')).toEqual([]);
    // Export approved DOCX and verify it uses the FROZEN snapshot, NOT the post-approval profile mutation
    const expRes = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'docx', mode: 'final' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(expRes.status).toBe(201);
    const expData = await expRes.json();
    expect(expData.brandingSnapshotId).toBeTruthy();

    const snapRow = await ctx.db.queryOne<{ snapshot_json: string }>(
      `SELECT snapshot_json FROM bid_branding_snapshots WHERE id = ?`,
      [expData.brandingSnapshotId]
    );
    const frozen = JSON.parse(snapRow!.snapshot_json);
    expect(frozen.legalName).toBe('Najd Systems & Advisory LLC (Synthetic Demo)');
    expect(frozen.registrationId).toBeNull();

    // Verify downloadable DOCX buffer succeeds
    const urlObj = new URL(`http://localhost:3000${expData.downloadUrl}`);
    const dlRes = await downloadExport(
      buildAuthedRequest({
        url: urlObj.toString(),
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', exportId: expData.exportId }) }
    );
    expect(dlRes.status).toBe(200);
  });

  it('enforces cross-tenant isolation on company profiles and branding previews', async () => {
    const listA = await (
      await listProfiles(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/admin/company-profiles',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        })
      )
    ).json();
    expect(listA.profiles.some((p: { id: string }) => p.id === 'cp_tenant_b')).toBe(false);

    const badPatch = await patchProfile(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/company-profiles',
        method: 'PATCH',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: { id: 'cp_tenant_b', legalName: 'Hijacked' },
      })
    );
    expect(badPatch.status).toBe(404);

    const badPreview = await getBrandingPreview(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_tenant_b_01/branding-preview',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_tenant_b_01' }) }
    );
    expect(badPreview.status).toBe(404);
  });
});
