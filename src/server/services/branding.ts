import type { DatabaseAdapter } from '../db/adapter';
import { randomId, sha256Hex } from '../security/crypto';
import { escapeHtml } from '../security/injection';

export interface ResolvedBrandingPayload {
  companyProfileId: string;
  companyProfileVersionId: string;
  profileVersionNumber: number;
  profileName: string;
  legalName: string;
  displayName: string;
  registrationId: string | null;
  taxId: string | null;
  address: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  brandColor: string;
  headerText: string;
  footerText: string;
  coverSubtitle: string;
  brandAssetId: string | null;
  logoStorageKey: string | null;
  logoMimeType: string | null;
  templateVersionId: string | null;
}

export async function resolveProfileBrandingPayload(params: {
  db: DatabaseAdapter;
  tenantId: string;
  companyProfileId?: string | null;
}): Promise<ResolvedBrandingPayload | null> {
  const { db, tenantId, companyProfileId } = params;

  const profile = companyProfileId
    ? await db.queryOne<{
        id: string;
        current_version_id: string | null;
        profile_name: string;
        legal_name: string;
        display_name: string;
        registration_id: string;
        tax_id: string;
        address: string;
        contact_email: string;
        contact_phone: string;
        brand_color: string;
        header_text: string;
        footer_text: string;
        cover_subtitle: string;
        show_registration_id: number | boolean;
        show_tax_id: number | boolean;
        show_address: number | boolean;
        show_contact: number | boolean;
      }>(`SELECT * FROM company_profiles WHERE id = ? AND tenant_id = ?`, [companyProfileId, tenantId])
    : await db.queryOne<{
        id: string;
        current_version_id: string | null;
        profile_name: string;
        legal_name: string;
        display_name: string;
        registration_id: string;
        tax_id: string;
        address: string;
        contact_email: string;
        contact_phone: string;
        brand_color: string;
        header_text: string;
        footer_text: string;
        cover_subtitle: string;
        show_registration_id: number | boolean;
        show_tax_id: number | boolean;
        show_address: number | boolean;
        show_contact: number | boolean;
      }>(
        `SELECT * FROM company_profiles WHERE tenant_id = ? AND status = 'enabled' ORDER BY is_default DESC, updated_at DESC LIMIT 1`,
        [tenantId]
      );

  if (!profile || !profile.current_version_id) return null;

  const ver = await db.queryOne<{
    id: string;
    version_number: number;
    brand_asset_id: string | null;
  }>(
    `SELECT id, version_number, brand_asset_id FROM company_profile_versions WHERE id = ? AND tenant_id = ?`,
    [profile.current_version_id, tenantId]
  );

  const logo = ver?.brand_asset_id
    ? await db.queryOne<{ id: string; storage_key: string; mime_type: string }>(
        `SELECT id, storage_key, mime_type FROM brand_assets WHERE id = ? AND tenant_id = ?`,
        [ver.brand_asset_id, tenantId]
      )
    : null;

  const template = await db.queryOne<{ current_version_id: string | null }>(
    `SELECT current_version_id FROM document_templates WHERE tenant_id = ? ORDER BY is_default DESC LIMIT 1`,
    [tenantId]
  );

  return {
    companyProfileId: profile.id,
    companyProfileVersionId: ver?.id ?? profile.current_version_id,
    profileVersionNumber: ver?.version_number ?? 1,
    profileName: profile.profile_name,
    legalName: profile.legal_name,
    displayName: profile.display_name,
    // Sensitive identifiers hidden unless explicitly enabled by admin
    registrationId: Boolean(profile.show_registration_id) && profile.registration_id ? profile.registration_id : null,
    taxId: Boolean(profile.show_tax_id) && profile.tax_id ? profile.tax_id : null,
    address: Boolean(profile.show_address) && profile.address ? profile.address : null,
    contactEmail: Boolean(profile.show_contact) && profile.contact_email ? profile.contact_email : null,
    contactPhone: Boolean(profile.show_contact) && profile.contact_phone ? profile.contact_phone : null,
    brandColor: profile.brand_color || '#0f4c81',
    headerText: profile.header_text || `${profile.display_name} — Proposal`,
    footerText: profile.footer_text || 'Confidential — Prepared for Customer Evaluation',
    coverSubtitle: profile.cover_subtitle || 'Technical & Commercial Proposal',
    brandAssetId: logo?.id ?? null,
    logoStorageKey: logo?.storage_key ?? null,
    logoMimeType: logo?.mime_type ?? null,
    templateVersionId: template?.current_version_id ?? null,
  };
}

/**
 * Captures or returns the immutable branding snapshot bound to a specific BidVersion.
 * If a snapshot already exists for (bidId, bidVersionId), it returns the frozen snapshot
 * so later edits to the company profile NEVER alter an already-approved/exported bid.
 */
export async function getOrCaptureBidBrandingSnapshot(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  bidVersionId: string;
  companyProfileId?: string | null;
  freezeNew?: boolean;
}): Promise<{ snapshotId: string; payload: ResolvedBrandingPayload; snapshotHash: string } | null> {
  const { db, tenantId, bidId, bidVersionId, companyProfileId, freezeNew = true } = params;

  const existing = await db.queryOne<{
    id: string;
    snapshot_json: string;
    snapshot_hash: string;
  }>(
    `SELECT id, snapshot_json, snapshot_hash FROM bid_branding_snapshots
     WHERE tenant_id = ? AND bid_id = ? AND bid_version_id = ? LIMIT 1`,
    [tenantId, bidId, bidVersionId]
  );

  if (existing) {
    const parsed =
      typeof existing.snapshot_json === 'string'
        ? (JSON.parse(existing.snapshot_json) as ResolvedBrandingPayload)
        : (existing.snapshot_json as unknown as ResolvedBrandingPayload);
    return {
      snapshotId: existing.id,
      payload: parsed,
      snapshotHash: existing.snapshot_hash,
    };
  }

  const resolved = await resolveProfileBrandingPayload({ db, tenantId, companyProfileId });
  if (!resolved) return null;

  const snapshotHash = sha256Hex(JSON.stringify(resolved));
  const snapshotId = randomId('bbs');

  if (freezeNew) {
    await db.execute(
      `INSERT INTO bid_branding_snapshots
       (id, tenant_id, bid_id, bid_version_id, company_profile_id, company_profile_version_id, brand_asset_id, template_version_id, snapshot_json, snapshot_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        snapshotId,
        tenantId,
        bidId,
        bidVersionId,
        resolved.companyProfileId,
        resolved.companyProfileVersionId,
        resolved.brandAssetId,
        resolved.templateVersionId,
        JSON.stringify(resolved),
        snapshotHash,
        new Date().toISOString(),
      ]
    );
  }

  return { snapshotId, payload: resolved, snapshotHash };
}

export function renderBrandingPreviewHtml(params: {
  branding: ResolvedBrandingPayload;
  bidTitle: string;
  customerName: string;
  opportunityCode: string;
  logoDataUri?: string | null;
  isDraftPreview?: boolean;
}): string {
  const { branding, bidTitle, customerName, opportunityCode, logoDataUri, isDraftPreview = true } = params;
  const color = /^#[0-9a-fA-F]{6}$/.test(branding.brandColor) ? branding.brandColor : '#0f4c81';

  return `
<div style="font-family: system-ui, sans-serif; border: 1px solid #cbd5e1; border-radius: 12px; overflow: hidden; background: #ffffff; color: #0f172a;">
  <div style="background: ${escapeHtml(color)}; color: #ffffff; padding: 14px 20px; display: flex; justify-content: space-between; align-items: center;">
    <span style="font-size: 12px; font-weight: 600;">${escapeHtml(branding.headerText)}</span>
    ${isDraftPreview ? '<span style="font-size: 11px; background: rgba(255,255,255,0.2); padding: 2px 8px; border-radius: 999px;">NON-FINAL BRANDING PREVIEW</span>' : ''}
  </div>
  <div style="padding: 28px 24px;">
    ${logoDataUri ? `<img src="${logoDataUri}" alt="${escapeHtml(branding.displayName)} logo" style="max-height: 56px; margin-bottom: 16px;" />` : ''}
    <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: ${escapeHtml(color)}; font-weight: 700;">
      ${escapeHtml(branding.displayName)} (${escapeHtml(branding.legalName)})
    </div>
    <h2 style="margin: 8px 0 4px; font-size: 20px;">${escapeHtml(bidTitle)}</h2>
    <div style="font-size: 13px; color: #475569; margin-bottom: 16px;">${escapeHtml(branding.coverSubtitle)}</div>
    <div style="font-size: 12px; color: #334155; line-height: 1.7; border-top: 1px solid #e2e8f0; padding-top: 12px;">
      <div><strong>Prepared For:</strong> ${escapeHtml(customerName)}</div>
      <div><strong>Opportunity Reference:</strong> ${escapeHtml(opportunityCode)}</div>
      <div><strong>Profile Snapshot:</strong> ${escapeHtml(branding.profileName)} (v${branding.profileVersionNumber})</div>
      ${branding.address ? `<div><strong>Address:</strong> ${escapeHtml(branding.address)}</div>` : ''}
      ${branding.contactEmail || branding.contactPhone ? `<div><strong>Proposal Contact:</strong> ${escapeHtml([branding.contactEmail, branding.contactPhone].filter(Boolean).join(' · '))}</div>` : ''}
      ${branding.registrationId ? `<div><strong>Registration ID:</strong> ${escapeHtml(branding.registrationId)}</div>` : ''}
      ${branding.taxId ? `<div><strong>Tax ID:</strong> ${escapeHtml(branding.taxId)}</div>` : ''}
    </div>
  </div>
  <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 10px 20px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between;">
    <span>${escapeHtml(branding.footerText)}</span>
    <span>${escapeHtml(branding.legalName)}</span>
  </div>
</div>`.trim();
}
