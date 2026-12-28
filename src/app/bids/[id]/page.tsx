import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { BidWorkspaceClient } from '@/components/BidWorkspaceClient';
import { extractBoqItemsFromBidSources, type BoqRequirementInput, type BoqSourceFileInput } from '@/lib/boq-parser';
import { bidPricesForRole } from '@/server/auth/price-visibility';
import { getServerSession, pendingAccountSetup, requirePageSession } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { evaluateExportGate } from '@/server/services/exporter';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const session = await getServerSession();
  if (!session || pendingAccountSetup(session)) return { title: 'Bid' };
  const { id } = await params;
  const db = await tenantDb(session.tenantId);
  // Tenant-scoped: a bid from another workspace never leaks its title into the tab.
  const row = await db.queryOne<{ title: string }>(`SELECT title FROM bids WHERE id = ? AND tenant_id = ?`, [
    id,
    session.tenantId,
  ]);
  return { title: row?.title ?? 'Bid not found' };
}

export default async function BidPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePageSession();

  const { id: bidId } = await params;
  const db = await tenantDb(session.tenantId);

  const bid = await db.queryOne(`SELECT * FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    session.tenantId,
  ]);
  if (!bid) notFound();

  // Evaluate both Technical and Commercial export gates so findings & approval state are current
  const [technicalExportGate, commercialExportGate] = await Promise.all([
    evaluateExportGate({ db, tenantId: session.tenantId, bidId, documentType: 'technical' }),
    evaluateExportGate({ db, tenantId: session.tenantId, bidId, documentType: 'commercial' }),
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
    knowledge,
    companyProfiles,
    brandingSnapshot,
    templates,
  ] = await Promise.all([
    db.query(
      `SELECT * FROM bid_versions WHERE bid_id = ? AND tenant_id = ? ORDER BY version_number DESC`,
      [bidId, session.tenantId]
    ),
    db.query<BoqSourceFileInput>(
      `SELECT id, original_name, sha256_hash, mime_type, size_bytes, page_count, scan_status, scan_note, parse_status, parse_error, ocr_used, source_type, classification, allowed_reuse, version_number, superseded_by, extracted_pages_json, created_at
       FROM source_files WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC`,
      [bidId, session.tenantId]
    ),
    db.query<BoqRequirementInput>(
      `SELECT * FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ? ORDER BY stable_code ASC`,
      [bidId, session.tenantId]
    ),
    db.query(
      `SELECT ds.*, dv.version_number, dv.content, dv.citations_json, dv.needs_confirmation_count,
              dv.is_demo_output, dv.model_provider, dv.model_name
       FROM draft_sections ds
       LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id AND dv.tenant_id = ds.tenant_id
       WHERE ds.bid_id = ? AND ds.tenant_id = ?
       ORDER BY ds.sort_order ASC`,
      [bidId, session.tenantId]
    ),
    db.queryOne(
      `SELECT * FROM estimates WHERE bid_id = ? AND tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [bidId, session.tenantId]
    ),
    db.query(
      `SELECT a.*, u.name AS reviewer_name
       FROM approvals a LEFT JOIN users u ON u.id = a.reviewer_id
       WHERE a.bid_id = ? AND a.tenant_id = ? ORDER BY a.decided_at DESC`,
      [bidId, session.tenantId]
    ),
    db.query(
      `SELECT * FROM findings WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC`,
      [bidId, session.tenantId]
    ),
    db.query(
      `SELECT * FROM export_artifacts WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC`,
      [bidId, session.tenantId]
    ),
    db.query<{ asset_id: string }>(
      `SELECT asset_id FROM bid_disabled_assets WHERE bid_id = ? AND tenant_id = ?`,
      [bidId, session.tenantId]
    ),
    db.query(
      `SELECT rv.*, rc.name AS rate_card_name, rc.currency
       FROM rate_versions rv JOIN rate_cards rc ON rc.id = rv.rate_card_id
       WHERE rv.tenant_id = ? ORDER BY rv.version_number DESC`,
      [session.tenantId]
    ),
    db.query(
      `SELECT ruv.*, rs.name AS rule_set_name
       FROM rule_versions ruv JOIN rule_sets rs ON rs.id = ruv.rule_set_id
       WHERE ruv.tenant_id = ? ORDER BY ruv.version_number DESC`,
      [session.tenantId]
    ),
    db.queryOne(
      `SELECT * FROM approval_policies WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [session.tenantId]
    ),
    db.query(
      `SELECT ka.*, av.version_number, av.content, av.source_provenance
       FROM knowledge_assets ka
       JOIN asset_versions av ON av.id = ka.current_version_id
       WHERE ka.tenant_id = ? ORDER BY ka.updated_at DESC`,
      [session.tenantId]
    ),
    db.query(
      `SELECT id, profile_name, legal_name, display_name, status, is_default, brand_color
       FROM company_profiles WHERE tenant_id = ? AND status = 'enabled' ORDER BY is_default DESC`,
      [session.tenantId]
    ),
    db.queryOne(
      `SELECT * FROM bid_branding_snapshots WHERE bid_id = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT 1`,
      [bidId, session.tenantId]
    ),
    db.query(
      `SELECT dt.id, dt.name, dt.client_segment, dt.industry, dt.proposal_type, dt.document_scope, dt.language_mode, tv.layout_config_json
       FROM document_templates dt
       JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
       WHERE dt.tenant_id = ? AND dt.status = 'approved' ORDER BY dt.is_default DESC`,
      [session.tenantId]
    ),
  ]);

  const boqExtraction = extractBoqItemsFromBidSources(sourceFiles, requirements);
  const priced = bidPricesForRole(session.role, {
    versions,
    approvals,
    findings,
    estimate,
    rateVersions,
    derivedBoqItems: boqExtraction.lineItems,
  });
  const sanitizedSourceFiles = sourceFiles.map((sf) => {
    const rest = { ...(sf as unknown as Record<string, unknown>) };
    delete rest.extracted_pages_json;
    return rest;
  });

  return (
    <AppShell session={session} compactNav>
      <BidWorkspaceClient
        session={session}
        bidId={bidId}
        initialData={{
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
        }}
        initialKnowledge={knowledge}
      />
    </AppShell>
  );
}
