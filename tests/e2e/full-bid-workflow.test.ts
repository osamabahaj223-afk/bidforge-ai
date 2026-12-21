import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as createBid } from '@/app/api/bids/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as processFile } from '@/app/api/bids/[id]/files/[fileId]/process/route';
import { PATCH as updateRequirement } from '@/app/api/bids/[id]/requirements/[requirementId]/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { POST as postApproval } from '@/app/api/bids/[id]/approvals/route';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { GET as downloadExport } from '@/app/api/bids/[id]/exports/[exportId]/download/route';
import { verifyAuditChain } from '@/server/services/audit';
import { buildAuthedRequest, confirmAllDraftMarkers, runAgentReview, setupIsolatedTestEnv } from '../helpers/test-harness';

describe('E2E Proposal Lifecycle: Intake -> Extraction -> Grounded Draft -> Estimate -> Approvals -> Gated PDF/DOCX Export', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('completes the full governed bid workflow and enforces margin-floor and approval gates', async () => {
    // 1. Create Bid
    const createRes = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          title: 'E2E Integration Portal Tender',
          customerName: 'Fictional KSA Agency',
          opportunityCode: 'OPP-E2E-001',
          deadline: '2026-12-30T14:00:00+03:00',
          responseLanguage: 'bilingual',
          currency: 'SAR',
          bidType: 'IT_SI',
          confidentiality: 'confidential',
          crmNotes: 'Focus on zero-trust OIDC SSO and Arabic RTL support.',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { bid } = await createRes.json();
    const bidId = bid.id as string;

    // 2. Upload valid RFP text file
    const rfpContent = [
      'Section 1: Technical',
      '1.1 The vendor SHALL deliver a cloud portal with Arabic RTL layout.',
      '1.2 The system MUST integrate via OIDC SSO and enforce RBAC.',
      'Section 2: Delivery',
      '2.1 The bidder SHALL complete delivery within 12 weeks.',
    ].join('\n');

    const fd = new FormData();
    fd.append('file', new File([Buffer.from(rfpContent, 'utf8')], 'rfp-e2e.txt', { type: 'text/plain' }));
    const upRes = await uploadFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/files`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        formData: fd,
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(upRes.status).toBe(201);
    const { file } = await upRes.json();

    // 3. Process file & extract requirements with citations
    const procRes = await processFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/files/${file.id}/process`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: bidId, fileId: file.id }) }
    );
    expect(procRes.status).toBe(200);
    const procData = await procRes.json();
    expect(procData.insertedCount).toBe(3);

    // 4. Review all extracted requirements
    const detail1 = await (
      await getBidDetail(
        buildAuthedRequest({
          url: `http://localhost:3000/api/bids/${bidId}`,
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: bidId }) }
      )
    ).json();

    for (const req of detail1.requirements) {
      const updRes = await updateRequirement(
        buildAuthedRequest({
          url: `http://localhost:3000/api/bids/${bidId}/requirements/${req.id}`,
          method: 'PATCH',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
          body: {
            reviewStatus: 'compliant',
            responseText: `Addressed via approved architecture & delivery baseline (${req.stable_code}).`,
          },
        }),
        { params: Promise.resolve({ id: bidId, requirementId: req.id }) }
      );
      expect(updRes.status).toBe(200);
    }

    // 5. Generate grounded drafts for both Technical Proposal (4 sections) and Commercial Proposal (4 sections)
    const draftRes = await runDrafts(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/draft-runs`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(draftRes.status).toBe(201);
    const draftData = await draftRes.json();
    // 15 technical sections (covering letter, project management and appendices are now standard)
    // and 7 commercial sections.
    expect(draftData.runs.length).toBe(22);

    // 6. Save below-floor estimate first (10% margin < 22% floor)
    const lowMarginRes = await saveEstimate(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/estimates`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          overallDiscountPct: '0',
          assumptions: 'Standard working hours',
          exclusions: 'Third-party licenses',
          lineItems: [
            {
              id: 'l1',
              roleCode: 'SOL_ARCH',
              roleName: 'Principal Solution Architect',
              quantity: '10',
              unit: 'day',
              unitSellRate: '3000.00',
              unitCostRate: '2700.00',
              discountPct: '0',
              sourceRef: 'Phase 1',
            },
          ],
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(lowMarginRes.status).toBe(201);
    const lowEst = await lowMarginRes.json();
    expect(lowEst.computed.belowFloor).toBe(true);

    // Watermarked draft preview IS allowed pre-approval
    const draftPreviewRes = await postExport(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/exports`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'pdf', mode: 'draft_preview' },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(draftPreviewRes.status).toBe(201);
    const previewJson = await draftPreviewRes.json();
    expect(previewJson.isDraftWatermark).toBe(true);

    // Save compliant estimate (> 22% floor)
    const goodEstRes = await saveEstimate(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/estimates`,
        userId: 'usr_comm_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          overallDiscountPct: '0',
          assumptions: 'Standard Riyadh working hours',
          exclusions: 'Hardware excluded',
          lineItems: [
            {
              id: 'l1',
              roleCode: 'SOL_ARCH',
              roleName: 'Principal Solution Architect',
              quantity: '20',
              unit: 'day',
              unitSellRate: '4800.00',
              unitCostRate: '2900.00',
              discountPct: '0',
              sourceRef: 'Phase 1',
            },
          ],
        },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(goodEstRes.status).toBe(201);
    const goodEst = await goodEstRes.json();
    expect(goodEst.computed.belowFloor).toBe(false);

    // Final export is blocked while unresolved [NEEDS CONFIRMATION] markers remain in the drafts.
    const markerBlocked = await postExport(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/exports`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { documentType: 'technical', format: 'pdf', mode: 'final' },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(markerBlocked.status).toBe(403);
    expect(JSON.stringify(await markerBlocked.json())).toContain('NEEDS CONFIRMATION');

    // A human reviewer resolves every marker through the section editor.
    expect(await confirmAllDraftMarkers(ctx.db, bidId)).toBeGreaterThan(0);

    // 7. Fetch latest version hashes for BOTH Technical and Commercial documents and approve independently
    const preApprovalDetail = await (
      await getBidDetail(
        buildAuthedRequest({
          url: `http://localhost:3000/api/bids/${bidId}`,
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: bidId }) }
      )
    ).json();
    const techVer = preApprovalDetail.versions.find(
      (v: { document_type: string }) => v.document_type === 'technical'
    );
    const commVer = preApprovalDetail.versions.find(
      (v: { document_type: string }) => v.document_type === 'commercial'
    );

    const stageApprovers = [
      { stage: 'bid_owner', userId: 'usr_owner_a' },
      { stage: 'technical_reviewer', userId: 'usr_tech_a' },
      { stage: 'commercial_reviewer', userId: 'usr_comm_a' },
      { stage: 'executive_approver', userId: 'usr_exec_a' },
    ];

    // Approve Technical Proposal ONLY first
    for (const sa of stageApprovers) {
      const aprRes = await postApproval(
        buildAuthedRequest({
          url: `http://localhost:3000/api/bids/${bidId}/approvals`,
          userId: sa.userId,
          tenantId: 'ten_demo_riyadh',
          body: {
            documentType: 'technical',
            stage: sa.stage,
            decision: 'approved',
            reason: `Approved Technical stage ${sa.stage}`,
            isExceptionApproval: false,
            bidVersionId: techVer.id,
            versionHash: techVer.content_hash,
          },
        }),
        { params: Promise.resolve({ id: bidId }) }
      );
      expect(aprRes.status).toBe(201);
    }

    // Commercial Proposal MUST still be blocked (403) while Technical is unlocked
    const blockedComm = await postExport(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/exports`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { documentType: 'commercial', format: 'pdf', mode: 'final' },
      }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(blockedComm.status).toBe(403);

    // Approve Commercial Proposal independently
    for (const sa of stageApprovers) {
      const aprRes = await postApproval(
        buildAuthedRequest({
          url: `http://localhost:3000/api/bids/${bidId}/approvals`,
          userId: sa.userId,
          tenantId: 'ten_demo_riyadh',
          body: {
            documentType: 'commercial',
            stage: sa.stage,
            decision: 'approved',
            reason: `Approved Commercial stage ${sa.stage}`,
            isExceptionApproval: false,
            bidVersionId: commVer.id,
            versionHash: commVer.content_hash,
          },
        }),
        { params: Promise.resolve({ id: bidId }) }
      );
      expect(aprRes.status).toBe(201);
    }

    // 8. The agents review the approved content (required before final export), then final export
    // PDF & DOCX succeed for BOTH Technical and Commercial Proposals.
    expect(await runAgentReview(ctx.db, bidId)).toEqual([]);
    for (const docType of ['technical', 'commercial'] as const) {
      for (const format of ['pdf', 'docx'] as const) {
        const expRes = await postExport(
          buildAuthedRequest({
            url: `http://localhost:3000/api/bids/${bidId}/exports`,
            userId: 'usr_owner_a',
            tenantId: 'ten_demo_riyadh',
            body: { documentType: docType, format, mode: 'final' },
          }),
          { params: Promise.resolve({ id: bidId }) }
        );
        const expData = await expRes.json();
        // Show the gate's reasons when a final export is refused, so a CI failure says why.
        expect(expRes.status, `${docType} ${format}: ${JSON.stringify(expData)}`).toBe(201);
        expect(expData.isDraftWatermark).toBe(false);
        expect(expData.documentType).toBe(docType);
        expect(expData.fileName).toContain(docType);
        expect(expData.downloadUrl).toContain('token=');

        const urlObj = new URL(`http://localhost:3000${expData.downloadUrl}`);
        const dlRes = await downloadExport(
          buildAuthedRequest({
            url: urlObj.toString(),
            method: 'GET',
            userId: 'usr_owner_a',
            tenantId: 'ten_demo_riyadh',
          }),
          { params: Promise.resolve({ id: bidId, exportId: expData.exportId }) }
        );
        expect(dlRes.status).toBe(200);
        const bytes = await dlRes.arrayBuffer();
        expect(bytes.byteLength).toBeGreaterThan(500);
      }
    }

    // 9. Verify full audit chain integrity after entire E2E run
    const chain = await verifyAuditChain(ctx.db, 'ten_demo_riyadh');
    expect(chain.valid).toBe(true);
  });
});
