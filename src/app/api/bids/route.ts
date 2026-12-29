import { NextRequest, NextResponse } from 'next/server';
import { CreateBidSchema, type TemplateConfig } from '@/lib/types';
import { structureForBuyer, structureSectionRows, usesSaudiFormats } from '@/lib/proposal-templates/structures';
import { normaliseBuyer, suggestBuyerFromName, type BuyerChoice } from '@/lib/bid-sector/sectors';
import { countryFromJurisdiction, defaultSectionRows, sectionOutlineText } from '@/lib/gulf-tender/proposal-sections';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId, sha256Hex } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { applyTemplateToBidSections } from '@/server/services/template-analyzer';
import { enforceLimit } from '@/server/services/subscription-gate';

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const db = await tenantDb(auth.session.tenantId);
  const bids = await db.query(
    `SELECT b.*, u.name AS owner_name,
       (SELECT COUNT(*) FROM extracted_requirements r WHERE r.bid_id = b.id AND r.tenant_id = b.tenant_id) AS req_count,
       (SELECT COUNT(*) FROM extracted_requirements r WHERE r.bid_id = b.id AND r.tenant_id = b.tenant_id AND r.mandatory = TRUE AND r.review_status = 'unreviewed') AS unreviewed_mandatory_count
     FROM bids b
     LEFT JOIN users u ON u.id = b.owner_id
     WHERE b.tenant_id = ?
     ORDER BY b.updated_at DESC`,
    [auth.session.tenantId]
  );

  return NextResponse.json({ bids });
}

/**
 * The sections a new bid starts with. Private and oil and gas buyers set their own format in every
 * country; government bids follow the Saudi government forms, or each Gulf country's own list.
 */
function startingSections(kind: 'technical' | 'commercial', d: { jurisdiction: string; responseLanguage: string }, buyer: BuyerChoice) {
  const country = countryFromJurisdiction(d.jurisdiction);
  return buyer.sector !== 'government' || usesSaudiFormats(country)
    ? structureSectionRows(structureForBuyer(buyer), kind, d.responseLanguage)
    : defaultSectionRows(kind, country, d.responseLanguage);
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:write', {
    name: 'create_bid',
    limit: 30,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = CreateBidSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const d = parsed.data;
  const buyer = d.buyerSector
    ? normaliseBuyer(d.buyerSector, d.oilGasBuyer, d.customerName)
    : (suggestBuyerFromName(d.customerName) ?? { sector: 'government' as const, oilGasBuyer: null });

  const bidRefusal = await enforceLimit(db, auth.session.tenantId, 'bidsPerMonth');
  if (bidRefusal) return bidRefusal;

  let chosenProfileId: string | null = null;
  if (d.companyProfileId) {
    const prof = await db.queryOne<{ id: string }>(
      `SELECT id FROM company_profiles WHERE id = ? AND tenant_id = ? AND status = 'enabled'`,
      [d.companyProfileId, auth.session.tenantId]
    );
    if (!prof) {
      return NextResponse.json({ error: 'Selected company profile is invalid or not enabled' }, { status: 400 });
    }
    chosenProfileId = prof.id;
  } else {
    const defProf = await db.queryOne<{ id: string }>(
      `SELECT id FROM company_profiles WHERE tenant_id = ? AND status = 'enabled' ORDER BY is_default DESC LIMIT 1`,
      [auth.session.tenantId]
    );
    chosenProfileId = defProf?.id ?? null;
  }

  const bidId = randomId('bid');
  const techVersionId = randomId('bv');
  const commVersionId = randomId('bv');
  const tenantId = auth.session.tenantId;
  const now = new Date().toISOString();

  async function resolveTemplate(requestedId: string | null | undefined, scope: 'technical' | 'commercial') {
    if (requestedId) {
      const found = await db.queryOne<{ id: string; layout_config_json: string }>(
        `SELECT dt.id, tv.layout_config_json
         FROM document_templates dt
         JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
         WHERE dt.id = ? AND dt.tenant_id = ? AND dt.status = 'approved'`,
        [requestedId, tenantId]
      );
      if (!found) return { error: `Selected ${scope} template not found or not approved` as const };
      const rawCfg =
        typeof found.layout_config_json === 'string'
          ? JSON.parse(found.layout_config_json)
          : found.layout_config_json;
      return { id: found.id, config: rawCfg?.sections ? (rawCfg as TemplateConfig) : null };
    }

    const fallback = await db.queryOne<{ id: string; layout_config_json: string }>(
      `SELECT dt.id, tv.layout_config_json
       FROM document_templates dt
       JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
       WHERE dt.tenant_id = ? AND dt.status = 'approved' AND dt.document_scope IN (?, 'both')
       ORDER BY CASE WHEN dt.document_scope = ? THEN 0 ELSE 1 END, dt.is_default DESC LIMIT 1`,
      [tenantId, scope, scope]
    );
    if (!fallback) return { id: null, config: null };
    const rawCfg =
      typeof fallback.layout_config_json === 'string'
        ? JSON.parse(fallback.layout_config_json)
        : fallback.layout_config_json;
    return { id: fallback.id, config: rawCfg?.sections ? (rawCfg as TemplateConfig) : null };
  }

  const [techTpl, commTpl] = await Promise.all([
    resolveTemplate(d.technicalTemplateId ?? d.templateId, 'technical'),
    resolveTemplate(d.commercialTemplateId, 'commercial'),
  ]);

  if ('error' in techTpl && techTpl.error) {
    return NextResponse.json({ error: techTpl.error }, { status: 400 });
  }
  if ('error' in commTpl && commTpl.error) {
    return NextResponse.json({ error: commTpl.error }, { status: 400 });
  }

  const chosenTechTplId = 'id' in techTpl ? techTpl.id : null;
  const chosenTechCfg = 'config' in techTpl ? techTpl.config : null;
  const chosenCommTplId = 'id' in commTpl ? commTpl.id : null;
  const chosenCommCfg = 'config' in commTpl ? commTpl.config : null;

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO bids (id, tenant_id, title, customer_name, opportunity_code, jurisdiction, deadline, response_language, currency, bid_type, confidentiality, crm_notes, status, technical_status, commercial_status, owner_id, current_version_id, technical_version_id, commercial_version_id, company_profile_id, template_id, technical_template_id, commercial_template_id, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        bidId,
        auth.session.tenantId,
        d.title,
        d.customerName,
        d.opportunityCode,
        d.jurisdiction,
        d.deadline,
        d.responseLanguage,
        d.currency,
        d.bidType,
        d.confidentiality,
        d.crmNotes,
        'intake',
        'intake',
        'intake',
        auth.session.userId,
        techVersionId,
        techVersionId,
        commVersionId,
        chosenProfileId,
        chosenTechTplId,
        chosenTechTplId,
        chosenCommTplId,
        auth.session.isDemoTenant ? 1 : 0,
        now,
        now,
      ]
    );
    await tx.execute(`UPDATE bids SET buyer_sector = ?, oil_gas_buyer = ? WHERE id = ? AND tenant_id = ?`, [
      buyer.sector,
      buyer.oilGasBuyer,
      bidId,
      auth.session.tenantId,
    ]);
    if (d.referenceNumber || d.clientDepartment) {
      await tx.execute(`UPDATE bids SET reference_number = ?, client_department = ? WHERE id = ? AND tenant_id = ?`, [
        d.referenceNumber,
        d.clientDepartment,
        bidId,
        auth.session.tenantId,
      ]);
    }

    await tx.execute(
      `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        techVersionId,
        auth.session.tenantId,
        bidId,
        'technical',
        1,
        sha256Hex(`init:tech:${bidId}:${now}`),
        'Technical Proposal created',
        auth.session.userId,
        now,
      ]
    );

    await tx.execute(
      `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        commVersionId,
        auth.session.tenantId,
        bidId,
        'commercial',
        1,
        sha256Hex(`init:comm:${bidId}:${now}`),
        'Commercial Proposal created',
        auth.session.userId,
        now,
      ]
    );

    if (chosenTechCfg && (d.technicalTemplateId || d.templateId)) {
      await applyTemplateToBidSections({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        documentType: 'technical',
        templateConfig: chosenTechCfg,
      });
    } else {
      const defaultTechSections = startingSections('technical', d, buyer);
      for (const sec of defaultTechSections) {
        await tx.execute(
          `INSERT INTO draft_sections (id, tenant_id, bid_id, document_type, section_key, title, title_ar, description, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
           VALUES (?, ?, ?, 'technical', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            randomId('sec'),
            auth.session.tenantId,
            bidId,
            sec.key,
            sec.title,
            sec.titleAr,
            sectionOutlineText(sec.key, d.responseLanguage),
            sec.num,
            sec.order,
            null,
            1,
            sec.opt,
            sec.dir,
            now,
          ]
        );
      }
    }

    if (chosenCommCfg && d.commercialTemplateId) {
      await applyTemplateToBidSections({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        documentType: 'commercial',
        templateConfig: chosenCommCfg,
      });
    } else {
      const defaultCommSections = startingSections('commercial', d, buyer);
      for (const sec of defaultCommSections) {
        await tx.execute(
          `INSERT INTO draft_sections (id, tenant_id, bid_id, document_type, section_key, title, title_ar, description, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
           VALUES (?, ?, ?, 'commercial', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            randomId('sec'),
            auth.session.tenantId,
            bidId,
            sec.key,
            sec.title,
            sec.titleAr,
            sectionOutlineText(sec.key, d.responseLanguage),
            sec.num,
            sec.order,
            null,
            1,
            sec.opt,
            sec.dir,
            now,
          ]
        );
      }
    }

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'bid.created',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: {
        title: d.title,
        opportunityCode: d.opportunityCode,
        technicalTemplateId: chosenTechTplId,
        commercialTemplateId: chosenCommTplId,
        buyerSector: buyer.sector,
        oilGasBuyer: buyer.oilGasBuyer,
      },
    });
  }, auth.session.tenantId);

  const created = await db.queryOne(`SELECT * FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  return NextResponse.json({ bid: created }, { status: 201 });
}
