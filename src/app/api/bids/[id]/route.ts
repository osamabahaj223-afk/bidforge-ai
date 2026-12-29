import { NextRequest, NextResponse } from 'next/server';
import { summarizeStoredPages } from '@/server/services/page-summary';
import { z } from 'zod';
import { BUYER_SECTORS, OIL_GAS_BUYERS, bidBuyer, normaliseBuyer, procurementSectorOf } from '@/lib/bid-sector/sectors';
import { extractBoqItemsFromBidSources, type BoqRequirementInput, type BoqSourceFileInput } from '@/lib/boq-parser';
import type { TemplateConfig } from '@/lib/types';
import { bidPricesForRole } from '@/server/auth/price-visibility';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { evaluateExportGate } from '@/server/services/exporter';
import {
  applyTemplateToBidSections,
  computeRequirementSectionMappings,
} from '@/server/services/template-analyzer';
import {
  snapshotAllDocumentsOnSharedChange,
  snapshotBidAndInvalidateApprovals,
} from '@/server/services/versioning';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne(`SELECT * FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  // Evaluate both Technical and Commercial export gates so compliance findings are fresh
  const [technicalExportGate, commercialExportGate] = await Promise.all([
    evaluateExportGate({ db, tenantId: auth.session.tenantId, bidId, documentType: 'technical' }),
    evaluateExportGate({ db, tenantId: auth.session.tenantId, bidId, documentType: 'commercial' }),
  ]);

  const [
    versions,
    sourceFiles,
    requirements,
    sections,
    estimate,
    approvals,
    findings,
    exportsList,
    disabledAssets,
    rateVersions,
    ruleVersions,
    approvalPolicy,
    companyProfiles,
    brandingSnapshot,
    templates,
  ] = await Promise.all([
    db.query(
      `SELECT * FROM bid_versions WHERE bid_id = ? AND tenant_id = ? ORDER BY version_number DESC`,
      [bidId, auth.session.tenantId]
    ),
    db.query<BoqSourceFileInput>(
      `SELECT id, original_name, sha256_hash, mime_type, size_bytes, page_count, scan_status, scan_note, parse_status, parse_error, ocr_used, source_type, classification, allowed_reuse, version_number, superseded_by, extracted_pages_json, created_at,
              doc_class, doc_class_confidence, duplicate_of
       FROM source_files WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC`,
      [bidId, auth.session.tenantId]
    ),
    db.query<BoqRequirementInput>(
      `SELECT * FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ? ORDER BY stable_code ASC`,
      [bidId, auth.session.tenantId]
    ),
    db.query(
      `SELECT ds.*, dv.version_number, dv.content, dv.citations_json, dv.needs_confirmation_count,
              dv.is_demo_output, dv.model_provider, dv.model_name, dv.created_at AS version_created_at
       FROM draft_sections ds
       LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id AND dv.tenant_id = ds.tenant_id
       WHERE ds.bid_id = ? AND ds.tenant_id = ?
       ORDER BY ds.sort_order ASC`,
      [bidId, auth.session.tenantId]
    ),
    db.queryOne(
      `SELECT * FROM estimates WHERE bid_id = ? AND tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [bidId, auth.session.tenantId]
    ),
    db.query(
      `SELECT a.*, u.name AS reviewer_name
       FROM approvals a
       LEFT JOIN users u ON u.id = a.reviewer_id
       WHERE a.bid_id = ? AND a.tenant_id = ?
       ORDER BY a.decided_at DESC`,
      [bidId, auth.session.tenantId]
    ),
    db.query(
      `SELECT * FROM findings WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC`,
      [bidId, auth.session.tenantId]
    ),
    db.query(
      `SELECT * FROM export_artifacts WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC`,
      [bidId, auth.session.tenantId]
    ),
    db.query<{ asset_id: string }>(
      `SELECT asset_id FROM bid_disabled_assets WHERE bid_id = ? AND tenant_id = ?`,
      [bidId, auth.session.tenantId]
    ),
    db.query(
      `SELECT rv.*, rc.name AS rate_card_name, rc.currency
       FROM rate_versions rv
       JOIN rate_cards rc ON rc.id = rv.rate_card_id
       WHERE rv.tenant_id = ? ORDER BY rv.version_number DESC`,
      [auth.session.tenantId]
    ),
    db.query(
      `SELECT ruv.*, rs.name AS rule_set_name
       FROM rule_versions ruv
       JOIN rule_sets rs ON rs.id = ruv.rule_set_id
       WHERE ruv.tenant_id = ? ORDER BY ruv.version_number DESC`,
      [auth.session.tenantId]
    ),
    db.queryOne(
      `SELECT * FROM approval_policies WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [auth.session.tenantId]
    ),
    db.query(
      `SELECT id, profile_name, legal_name, display_name, status, is_default, brand_color
       FROM company_profiles WHERE tenant_id = ? AND status = 'enabled' ORDER BY is_default DESC`,
      [auth.session.tenantId]
    ),
    db.queryOne(
      `SELECT * FROM bid_branding_snapshots WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT 1`,
      [bidId, auth.session.tenantId]
    ),
    db.query(
      `SELECT dt.id, dt.name, dt.client_segment, dt.industry, dt.proposal_type, dt.document_scope, dt.language_mode, tv.layout_config_json
       FROM document_templates dt
       JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
       WHERE dt.tenant_id = ? AND dt.status = 'approved' ORDER BY dt.is_default DESC`,
      [auth.session.tenantId]
    ),
  ]);

  const boqExtraction = extractBoqItemsFromBidSources(sourceFiles, requirements);
  const priced = bidPricesForRole(auth.session.role, {
    versions,
    approvals,
    findings,
    estimate,
    rateVersions,
    derivedBoqItems: boqExtraction.lineItems,
  });
  const sanitizedSourceFiles = sourceFiles.map((sf) => {
    const rest = { ...(sf as unknown as Record<string, unknown>) };
    rest.ocr_summary = summarizeStoredPages(rest.extracted_pages_json);
    delete rest.extracted_pages_json;
    return rest;
  });

  return NextResponse.json({
    bid,
    ...priced,
    sourceFiles: sanitizedSourceFiles,
    requirements,
    sections,
    exports: exportsList,
    disabledAssetIds: disabledAssets.map((d) => d.asset_id),
    ruleVersions,
    approvalPolicy,
    exportGate: technicalExportGate,
    technicalExportGate,
    commercialExportGate,
    companyProfiles,
    brandingSnapshot,
    templates,
  });
}

const PatchBidSchema = z.object({
  companyProfileId: z.string().min(1).optional(),
  templateId: z.string().min(1).optional(),
  documentType: z.enum(['technical', 'commercial']).optional(),
  technicalTemplateId: z.string().min(1).optional(),
  commercialTemplateId: z.string().min(1).optional(),
  referenceNumber: z.string().trim().max(80).optional(),
  clientDepartment: z.string().trim().max(200).optional(),
  /** Tender fee as a plain decimal in the bid currency, or null to clear it. */
  tenderFee: z
    .string()
    .trim()
    .regex(/^\d{1,12}(?:\.\d{1,2})?$/)
    .nullable()
    .optional(),
  contractDuration: z.string().trim().max(80).optional(),
  /** A new submission deadline, for example after an addendum. It is part of what was approved, so approvals are withdrawn. */
  deadline: z.string().datetime({ offset: true }).optional(),
  /** Who the bid is for. Changes what is checked and suggested; written sections stay as they are. */
  buyerSector: z.enum(BUYER_SECTORS).optional(),
  oilGasBuyer: z.enum(OIL_GAS_BUYERS).nullable().optional(),
});

const DETAIL_COLUMNS = {
  referenceNumber: 'reference_number',
  clientDepartment: 'client_department',
  tenderFee: 'tender_fee',
  contractDuration: 'contract_duration',
} as const;

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = PatchBidSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string; deadline: string; customer_name: string; buyer_sector: string | null; oil_gas_buyer: string | null }>(
    `SELECT id, deadline, customer_name, buyer_sector, oil_gas_buyer FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const now = new Date().toISOString();

  const otherChanges =
    parsed.data.deadline !== undefined ||
    (Object.keys(DETAIL_COLUMNS) as Array<keyof typeof DETAIL_COLUMNS>).some((k) => parsed.data[k] !== undefined) ||
    Boolean(parsed.data.companyProfileId || parsed.data.templateId || parsed.data.technicalTemplateId || parsed.data.commercialTemplateId);
  if (parsed.data.buyerSector !== undefined) {
    const before = bidBuyer(bid);
    const after = normaliseBuyer(parsed.data.buyerSector, parsed.data.oilGasBuyer, bid.customer_name);
    if (before.sector !== after.sector || before.oilGasBuyer !== after.oilGasBuyer) {
      await db.transaction(async (tx) => {
        await tx.execute(`UPDATE bids SET buyer_sector = ?, oil_gas_buyer = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
          after.sector,
          after.oilGasBuyer,
          now,
          bidId,
          auth.session.tenantId,
        ]);
        // A saved submission profile follows: only government agencies fall under the government tenders law.
        await tx.execute(`UPDATE bid_submission_profiles SET sector = ? WHERE bid_id = ? AND tenant_id = ?`, [
          procurementSectorOf(after.sector),
          bidId,
          auth.session.tenantId,
        ]);
        await recordAuditEvent(tx, {
          tenantId: auth.session.tenantId,
          actorId: auth.session.userId,
          eventType: 'bid.buyer_changed',
          resourceType: 'bid',
          resourceId: bidId,
          metadata: { from: before, to: after },
        });
      }, auth.session.tenantId);
    }
    if (!otherChanges) return NextResponse.json({ ok: true, buyer: after });
  }

  const deadline = parsed.data.deadline;
  if (deadline && Date.parse(deadline) !== Date.parse(bid.deadline)) {
    await db.transaction(async (tx) => {
      await tx.execute(`UPDATE bids SET deadline = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [deadline, now, bidId, auth.session.tenantId]);
      await recordAuditEvent(tx, {
        tenantId: auth.session.tenantId,
        actorId: auth.session.userId,
        eventType: 'bid.deadline_changed',
        resourceType: 'bid',
        resourceId: bidId,
        metadata: { from: String(bid.deadline), to: deadline },
      });
      await snapshotAllDocumentsOnSharedChange({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        actorId: auth.session.userId,
        summaryNote: `Submission deadline changed to ${deadline.slice(0, 10)}`,
      });
    }, auth.session.tenantId);
  }

  const details = (Object.keys(DETAIL_COLUMNS) as Array<keyof typeof DETAIL_COLUMNS>).filter((k) => parsed.data[k] !== undefined);
  if (details.length > 0) {
    await db.transaction(async (tx) => {
      for (const key of details) {
        // Column names come from DETAIL_COLUMNS, never from the request.
        await tx.execute(`UPDATE bids SET ${DETAIL_COLUMNS[key]} = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
          parsed.data[key] ?? null,
          now,
          bidId,
          auth.session.tenantId,
        ]);
      }
      await recordAuditEvent(tx, {
        tenantId: auth.session.tenantId,
        actorId: auth.session.userId,
        eventType: 'bid.details_updated',
        resourceType: 'bid',
        resourceId: bidId,
        metadata: { fields: details },
      });
    }, auth.session.tenantId);
    if (!parsed.data.companyProfileId && !parsed.data.templateId && !parsed.data.technicalTemplateId && !parsed.data.commercialTemplateId) {
      return NextResponse.json({ ok: true, updated: details });
    }
  }
  if (deadline && !parsed.data.companyProfileId && !parsed.data.templateId && !parsed.data.technicalTemplateId && !parsed.data.commercialTemplateId) {
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.companyProfileId) {
    const prof = await db.queryOne<{ id: string; profile_name: string }>(
      `SELECT id, profile_name FROM company_profiles WHERE id = ? AND tenant_id = ? AND status = 'enabled'`,
      [parsed.data.companyProfileId, auth.session.tenantId]
    );
    if (!prof) {
      return NextResponse.json({ error: 'Company profile not found or not enabled' }, { status: 400 });
    }

    const snapshot = await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE bids SET company_profile_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
        [prof.id, now, bidId, auth.session.tenantId]
      );
      await recordAuditEvent(tx, {
        tenantId: auth.session.tenantId,
        actorId: auth.session.userId,
        eventType: 'bid.branding_profile_selected',
        resourceType: 'bid',
        resourceId: bidId,
        metadata: { companyProfileId: prof.id, profileName: prof.profile_name },
      });
      return snapshotAllDocumentsOnSharedChange({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        actorId: auth.session.userId,
        summaryNote: `Company profile changed to "${prof.profile_name}"`,
      });
    }, auth.session.tenantId);

    return NextResponse.json({ ok: true, companyProfileId: prof.id, snapshot: snapshot.technical, snapshots: snapshot });
  }

  const targetDocType =
    parsed.data.commercialTemplateId
      ? 'commercial'
      : parsed.data.documentType === 'commercial'
        ? 'commercial'
        : 'technical';
  const requestedTplId =
    parsed.data.commercialTemplateId ?? parsed.data.technicalTemplateId ?? parsed.data.templateId;

  if (requestedTplId) {
    const tpl = await db.queryOne<{ id: string; name: string; layout_config_json: string }>(
      `SELECT dt.id, dt.name, tv.layout_config_json
       FROM document_templates dt
       JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
       WHERE dt.id = ? AND dt.tenant_id = ? AND dt.status = 'approved'`,
      [requestedTplId, auth.session.tenantId]
    );
    if (!tpl) {
      return NextResponse.json({ error: 'Template not found or not approved' }, { status: 400 });
    }

    const layoutConfig = (
      typeof tpl.layout_config_json === 'string'
        ? JSON.parse(tpl.layout_config_json)
        : tpl.layout_config_json
    ) as TemplateConfig;

    const snapshot = await db.transaction(async (tx) => {
      const col = targetDocType === 'commercial' ? 'commercial_template_id' : 'technical_template_id';
      await tx.execute(
        `UPDATE bids SET ${col} = ?, template_id = COALESCE(?, template_id), updated_at = ? WHERE id = ? AND tenant_id = ?`,
        [tpl.id, targetDocType === 'technical' ? tpl.id : null, now, bidId, auth.session.tenantId]
      );
      await applyTemplateToBidSections({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        documentType: targetDocType,
        templateConfig: layoutConfig,
      });

      const [reqs, secs] = await Promise.all([
        tx.query<{ id: string; text: string; category: string; location_section: string | null; citation_quote: string | null }>(
          `SELECT id, text, category, location_section, citation_quote FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ?`,
          [bidId, auth.session.tenantId]
        ),
        tx.query<{ section_key: string; title: string; document_type: 'technical' | 'commercial' }>(
          `SELECT section_key, title, document_type FROM draft_sections WHERE bid_id = ? AND tenant_id = ? ORDER BY sort_order ASC`,
          [bidId, auth.session.tenantId]
        ),
      ]);
      const mappings = computeRequirementSectionMappings(reqs, secs);
      for (const m of mappings) {
        await tx.execute(
          `UPDATE extracted_requirements
           SET mapped_section_key = ?, mapped_document_type = ?, suggested_section_title = ?, unmapped_review_required = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            m.mappedSectionKey,
            m.mappedDocumentType,
            m.suggestedSectionTitle,
            m.unmappedReviewRequired ? 1 : 0,
            now,
            m.requirementId,
            auth.session.tenantId,
          ]
        );
      }

      await recordAuditEvent(tx, {
        tenantId: auth.session.tenantId,
        actorId: auth.session.userId,
        eventType: 'bid.template_selected',
        resourceType: 'bid',
        resourceId: bidId,
        metadata: { documentType: targetDocType, templateId: tpl.id, templateName: tpl.name },
      });

      return snapshotBidAndInvalidateApprovals({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        documentType: targetDocType,
        actorId: auth.session.userId,
        summaryNote: `${targetDocType} proposal template switched to "${tpl.name}"`,
      });
    }, auth.session.tenantId);

    return NextResponse.json({ ok: true, documentType: targetDocType, templateId: tpl.id, snapshot });
  }

  return NextResponse.json({ error: 'Specify companyProfileId or templateId' }, { status: 400 });
}
