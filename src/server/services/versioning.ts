import type { ProposalDocumentType, TemplateConfig } from '@/lib/types';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId, sha256Hex } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { templateExplicitlyRequiresPricing } from './template-analyzer';

export async function computeBidContentHash(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  documentType: ProposalDocumentType = 'technical',
  forBidVersionId?: string | null
): Promise<string> {
  const [bidMeta, allReqs, sourceFiles, sections, latestEstimate] = await Promise.all([
    db.queryOne<{
      title: string;
      customer_name: string;
      opportunity_code: string;
      jurisdiction: string;
      deadline: string;
      currency: string;
      response_language: string;
      company_profile_id: string | null;
      template_id: string | null;
      technical_template_id: string | null;
      commercial_template_id: string | null;
      technical_version_id: string | null;
      commercial_version_id: string | null;
      current_version_id: string | null;
    }>(
      `SELECT title, customer_name, opportunity_code, jurisdiction, deadline, currency, response_language,
              company_profile_id, template_id, technical_template_id, commercial_template_id,
              technical_version_id, commercial_version_id, current_version_id
       FROM bids WHERE id = ? AND tenant_id = ?`,
      [bidId, tenantId]
    ),
    db.query<{
      id: string;
      stable_code: string;
      text: string;
      category: string;
      review_status: string;
      response_text: string;
      mandatory: number | boolean;
      stale: number | boolean;
      source_file_id: string;
      location_page: number;
      location_section: string;
      mapped_section_key: string | null;
      mapped_document_type: string | null;
      unmapped_review_required: number | boolean;
    }>(
      `SELECT id, stable_code, text, category, review_status, response_text, mandatory, stale,
              source_file_id, location_page, location_section, mapped_section_key, mapped_document_type, unmapped_review_required
       FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ? ORDER BY stable_code ASC`,
      [tenantId, bidId]
    ),
    db.query<{
      id: string;
      original_name: string;
      sha256_hash: string;
      parse_status: string;
      version_number: number;
      superseded_by: string | null;
    }>(
      `SELECT id, original_name, sha256_hash, parse_status, version_number, superseded_by
       FROM source_files WHERE tenant_id = ? AND bid_id = ? ORDER BY id ASC`,
      [tenantId, bidId]
    ),
    db.query<{
      section_key: string;
      title: string;
      section_number: string;
      sort_order: number;
      is_optional: number | boolean;
      current_version_id: string | null;
      rtl_direction: string;
      content: string | null;
      citations_json: unknown;
      needs_confirmation_count: number | null;
    }>(
      `SELECT ds.section_key, ds.title, ds.section_number, ds.sort_order, ds.is_optional,
              ds.current_version_id, ds.rtl_direction, dv.content, dv.citations_json, dv.needs_confirmation_count
       FROM draft_sections ds
       LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id AND dv.tenant_id = ds.tenant_id
       WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.document_type = ?
       ORDER BY ds.sort_order ASC, ds.section_key ASC`,
      [tenantId, bidId, documentType]
    ),
    db.queryOne<{
      id: string;
      total_price: string;
      delivery_cost: string;
      gross_margin_pct: string;
      tax_amount: string;
      subtotal: string;
      discount_total: string;
      assumptions: string;
      exclusions: string;
      rate_card_version_id: string | null;
      tax_profile_id: string | null;
      line_items_json: unknown;
    }>(
      `SELECT id, total_price, delivery_cost, gross_margin_pct, tax_amount, subtotal, discount_total,
              assumptions, exclusions, rate_card_version_id, tax_profile_id, line_items_json
       FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [tenantId, bidId]
    ),
  ]);

  const activeTplId =
    documentType === 'commercial'
      ? (bidMeta?.commercial_template_id ?? bidMeta?.template_id ?? null)
      : (bidMeta?.technical_template_id ?? bidMeta?.template_id ?? null);

  const tplVer = activeTplId
    ? await db.queryOne<{ version_id: string; layout_config_json: unknown }>(
        `SELECT tv.id AS version_id, tv.layout_config_json
         FROM document_templates dt
         JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
         WHERE dt.id = ? AND dt.tenant_id = ?`,
        [activeTplId, tenantId]
      )
    : null;

  let parsedTplCfg: TemplateConfig | null = null;
  if (tplVer?.layout_config_json) {
    parsedTplCfg =
      typeof tplVer.layout_config_json === 'string'
        ? (JSON.parse(tplVer.layout_config_json) as TemplateConfig)
        : (tplVer.layout_config_json as TemplateConfig);
  }

  // Branding: use frozen snapshot hash if already captured for this version; otherwise current profile version hash.
  const targetVerId =
    forBidVersionId ??
    (documentType === 'commercial'
      ? bidMeta?.commercial_version_id
      : (bidMeta?.technical_version_id ?? bidMeta?.current_version_id)) ??
    null;

  const frozenSnap = targetVerId
    ? await db.queryOne<{ cpv_hash: string | null }>(
        `SELECT cpv.content_hash AS cpv_hash
         FROM bid_branding_snapshots bbs
         LEFT JOIN company_profile_versions cpv ON cpv.id = bbs.company_profile_version_id AND cpv.tenant_id = bbs.tenant_id
         WHERE bbs.tenant_id = ? AND bbs.bid_id = ? AND bbs.bid_version_id = ? LIMIT 1`,
        [tenantId, bidId, targetVerId]
      )
    : null;

  const currentProfileVer =
    !frozenSnap && bidMeta?.company_profile_id
      ? await db.queryOne<{ id: string; content_hash: string }>(
          `SELECT cpv.id, cpv.content_hash
           FROM company_profiles cp
           JOIN company_profile_versions cpv ON cpv.id = cp.current_version_id AND cpv.tenant_id = cp.tenant_id
           WHERE cp.id = ? AND cp.tenant_id = ?`,
          [bidMeta.company_profile_id, tenantId]
        )
      : null;

  const reqs = allReqs.filter((r) => {
    const docMap = r.mapped_document_type ?? (r.category === 'Commercial' ? 'commercial' : 'technical');
    if (docMap === 'both') return true;
    return docMap === documentType;
  });

  const includeEstimate =
    documentType === 'commercial' || (documentType === 'technical' && templateExplicitlyRequiresPricing(parsedTplCfg));

  return sha256Hex(
    JSON.stringify({
      documentType,
      bidHeader: bidMeta
        ? {
            title: bidMeta.title,
            customerName: bidMeta.customer_name,
            opportunityCode: bidMeta.opportunity_code,
            jurisdiction: bidMeta.jurisdiction,
            deadline: typeof bidMeta.deadline === 'string' ? bidMeta.deadline.slice(0, 10) : String(bidMeta.deadline),
            currency: bidMeta.currency,
            responseLanguage: bidMeta.response_language,
          }
        : null,
      brandingHash: frozenSnap?.cpv_hash ?? currentProfileVer?.content_hash ?? bidMeta?.company_profile_id ?? null,
      template: {
        templateId: activeTplId,
        templateVersionId: tplVer?.version_id ?? null,
        layout: parsedTplCfg,
      },
      sourceFiles,
      reqs,
      sections: sections.map((s) => ({
        ...s,
        citations_json: typeof s.citations_json === 'string' ? s.citations_json : JSON.stringify(s.citations_json ?? []),
      })),
      estimate: includeEstimate
        ? latestEstimate
          ? {
              ...latestEstimate,
              line_items_json:
                typeof latestEstimate.line_items_json === 'string'
                  ? latestEstimate.line_items_json
                  : JSON.stringify(latestEstimate.line_items_json ?? []),
            }
          : null
        : null,
    })
  );
}

export interface SnapshotResult {
  documentType: ProposalDocumentType;
  bidVersionId: string;
  versionNumber: number;
  contentHash: string;
  invalidatedApprovals: number;
}

/**
 * Creates an immutable document-specific BidVersion snapshot when controlled content changes
 * and invalidates any existing 'approved' approvals bound to stale hashes for that document.
 */
export async function snapshotBidAndInvalidateApprovals(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  documentType?: ProposalDocumentType;
  actorId: string;
  summaryNote: string;
}): Promise<SnapshotResult> {
  const { db, tenantId, bidId, actorId, summaryNote, documentType = 'technical' } = params;
  const now = new Date().toISOString();
  const contentHash = await computeBidContentHash(db, tenantId, bidId, documentType);

  const currentBid = await db.queryOne<{
    current_version_id: string | null;
    technical_version_id: string | null;
    commercial_version_id: string | null;
  }>(
    `SELECT current_version_id, technical_version_id, commercial_version_id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );

  const curDocVerId =
    documentType === 'commercial'
      ? currentBid?.commercial_version_id
      : (currentBid?.technical_version_id ?? currentBid?.current_version_id);

  if (curDocVerId) {
    const existingVer = await db.queryOne<{ id: string; version_number: number; content_hash: string }>(
      `SELECT id, version_number, content_hash FROM bid_versions WHERE id = ? AND tenant_id = ? AND document_type = ?`,
      [curDocVerId, tenantId, documentType]
    );
    if (existingVer && existingVer.content_hash === contentHash) {
      return {
        documentType,
        bidVersionId: existingVer.id,
        versionNumber: existingVer.version_number,
        contentHash,
        invalidatedApprovals: 0,
      };
    }
  }

  const latestVer = await db.queryOne<{ max_ver: number | null }>(
    `SELECT MAX(version_number) AS max_ver FROM bid_versions WHERE bid_id = ? AND tenant_id = ? AND document_type = ?`,
    [bidId, tenantId, documentType]
  );
  const versionNumber = (latestVer?.max_ver ?? 0) + 1;
  const bidVersionId = randomId('bv');

  await db.execute(
    `INSERT INTO bid_versions (id, tenant_id, bid_id, document_type, version_number, content_hash, summary_note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [bidVersionId, tenantId, bidId, documentType, versionNumber, contentHash, summaryNote, actorId, now]
  );

  if (documentType === 'commercial') {
    await db.execute(
      `UPDATE bids SET commercial_version_id = ?, current_version_id = COALESCE(technical_version_id, ?), updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [bidVersionId, bidVersionId, now, bidId, tenantId]
    );
  } else {
    await db.execute(
      `UPDATE bids SET technical_version_id = ?, current_version_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [bidVersionId, bidVersionId, now, bidId, tenantId]
    );
  }

  // Invalidate prior approvals for THIS document that do not match the new contentHash
  const invRes = await db.execute(
    `UPDATE approvals
     SET decision = 'invalidated', reason = reason || ' [Invalidated by subsequent edit: ' || ? || ']'
     WHERE tenant_id = ? AND bid_id = ? AND document_type = ? AND decision = 'approved' AND version_hash != ?`,
    [summaryNote, tenantId, bidId, documentType, contentHash]
  );

  if (invRes.changes > 0) {
    const statusCol = documentType === 'commercial' ? 'commercial_status' : 'technical_status';
    await db.execute(
      `UPDATE bids SET ${statusCol} = 'in_review', status = 'in_review', updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [now, bidId, tenantId]
    );
    await recordAuditEvent(db, {
      tenantId,
      actorId,
      eventType: 'approval.invalidated',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { documentType, bidVersionId, contentHash, invalidatedCount: invRes.changes, summaryNote },
    });
  }

  return {
    documentType,
    bidVersionId,
    versionNumber,
    contentHash,
    invalidatedApprovals: invRes.changes,
  };
}

export async function snapshotAllDocumentsOnSharedChange(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  summaryNote: string;
}): Promise<{ technical: SnapshotResult; commercial: SnapshotResult }> {
  const technical = await snapshotBidAndInvalidateApprovals({ ...params, documentType: 'technical' });
  const commercial = await snapshotBidAndInvalidateApprovals({ ...params, documentType: 'commercial' });
  return { technical, commercial };
}
