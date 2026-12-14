import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { CompanyProfileInputSchema, onlyProvidedKeys } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId, sha256Hex } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const PatchCompanyProfileSchema = CompanyProfileInputSchema.partial().extend({
  id: z.string().min(1),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const db = await tenantDb(auth.session.tenantId);
  const profiles = await db.query(
    `SELECT cp.*, cpv.version_number, cpv.brand_asset_id, ba.original_name AS logo_name, ba.mime_type AS logo_mime
     FROM company_profiles cp
     LEFT JOIN company_profile_versions cpv ON cpv.id = cp.current_version_id AND cpv.tenant_id = cp.tenant_id
     LEFT JOIN brand_assets ba ON ba.id = cpv.brand_asset_id AND ba.tenant_id = cp.tenant_id
     WHERE cp.tenant_id = ?
     ORDER BY cp.is_default DESC, cp.updated_at DESC`,
    [auth.session.tenantId]
  );

  return NextResponse.json({ profiles });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = CompanyProfileInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const db = await tenantDb(auth.session.tenantId);
  const profileId = randomId('cp');
  const versionId = randomId('cpv');
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (d.isDefault) {
      await tx.execute(`UPDATE company_profiles SET is_default = FALSE WHERE tenant_id = ?`, [
        auth.session.tenantId,
      ]);
    }

    await tx.execute(
      `INSERT INTO company_profiles
       (id, tenant_id, profile_name, legal_name, display_name, registration_id, tax_id, address, contact_email, contact_phone, brand_color, header_text, footer_text, cover_subtitle, show_registration_id, show_tax_id, show_address, show_contact, status, is_default, current_version_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        profileId,
        auth.session.tenantId,
        d.profileName,
        d.legalName,
        d.displayName,
        d.registrationId,
        d.taxId,
        d.address,
        d.contactEmail,
        d.contactPhone,
        d.brandColor,
        d.headerText,
        d.footerText,
        d.coverSubtitle,
        d.showRegistrationId ? 1 : 0,
        d.showTaxId ? 1 : 0,
        d.showAddress ? 1 : 0,
        d.showContact ? 1 : 0,
        d.status,
        d.isDefault ? 1 : 0,
        versionId,
        auth.session.userId,
        now,
        now,
      ]
    );

    const profileJson = JSON.stringify(d);
    await tx.execute(
      `INSERT INTO company_profile_versions
       (id, tenant_id, company_profile_id, version_number, brand_asset_id, profile_data_json, content_hash, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        versionId,
        auth.session.tenantId,
        profileId,
        1,
        null,
        profileJson,
        sha256Hex(profileJson),
        auth.session.userId,
        now,
      ]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'branding.profile_created',
      resourceType: 'company_profile',
      resourceId: profileId,
      metadata: { profileName: d.profileName, status: d.status, versionId },
    });
  }, auth.session.tenantId);

  const created = await db.queryOne(`SELECT * FROM company_profiles WHERE id = ? AND tenant_id = ?`, [
    profileId,
    auth.session.tenantId,
  ]);
  return NextResponse.json({ profile: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = PatchCompanyProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const d = onlyProvidedKeys(parsed.data, body);
  const db = await tenantDb(auth.session.tenantId);
  const existing = await db.queryOne<{
    id: string;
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
    status: string;
    is_default: number | boolean;
    current_version_id: string | null;
  }>(`SELECT * FROM company_profiles WHERE id = ? AND tenant_id = ?`, [d.id, auth.session.tenantId]);

  if (!existing) {
    return NextResponse.json({ error: 'Company profile not found' }, { status: 404 });
  }

  const currentVer = existing.current_version_id
    ? await db.queryOne<{ version_number: number; brand_asset_id: string | null }>(
        `SELECT version_number, brand_asset_id FROM company_profile_versions WHERE id = ? AND tenant_id = ?`,
        [existing.current_version_id, auth.session.tenantId]
      )
    : null;

  const nextData = {
    profileName: d.profileName ?? existing.profile_name,
    legalName: d.legalName ?? existing.legal_name,
    displayName: d.displayName ?? existing.display_name,
    registrationId: d.registrationId ?? existing.registration_id,
    taxId: d.taxId ?? existing.tax_id,
    address: d.address ?? existing.address,
    contactEmail: d.contactEmail ?? existing.contact_email,
    contactPhone: d.contactPhone ?? existing.contact_phone,
    brandColor: d.brandColor ?? existing.brand_color,
    headerText: d.headerText ?? existing.header_text,
    footerText: d.footerText ?? existing.footer_text,
    coverSubtitle: d.coverSubtitle ?? existing.cover_subtitle,
    showRegistrationId: d.showRegistrationId ?? Boolean(existing.show_registration_id),
    showTaxId: d.showTaxId ?? Boolean(existing.show_tax_id),
    showAddress: d.showAddress ?? Boolean(existing.show_address),
    showContact: d.showContact ?? Boolean(existing.show_contact),
    status: d.status ?? existing.status,
    isDefault: d.isDefault ?? Boolean(existing.is_default),
  };

  const newVersionId = randomId('cpv');
  const nextVersionNum = (currentVer?.version_number ?? 0) + 1;
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (nextData.isDefault) {
      await tx.execute(`UPDATE company_profiles SET is_default = FALSE WHERE tenant_id = ?`, [
        auth.session.tenantId,
      ]);
    }

    const profileJson = JSON.stringify(nextData);
    await tx.execute(
      `INSERT INTO company_profile_versions
       (id, tenant_id, company_profile_id, version_number, brand_asset_id, profile_data_json, content_hash, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newVersionId,
        auth.session.tenantId,
        d.id,
        nextVersionNum,
        currentVer?.brand_asset_id ?? null,
        profileJson,
        sha256Hex(profileJson),
        auth.session.userId,
        now,
      ]
    );

    await tx.execute(
      `UPDATE company_profiles
       SET profile_name = ?, legal_name = ?, display_name = ?, registration_id = ?, tax_id = ?, address = ?, contact_email = ?, contact_phone = ?, brand_color = ?, header_text = ?, footer_text = ?, cover_subtitle = ?, show_registration_id = ?, show_tax_id = ?, show_address = ?, show_contact = ?, status = ?, is_default = ?, current_version_id = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        nextData.profileName,
        nextData.legalName,
        nextData.displayName,
        nextData.registrationId,
        nextData.taxId,
        nextData.address,
        nextData.contactEmail,
        nextData.contactPhone,
        nextData.brandColor,
        nextData.headerText,
        nextData.footerText,
        nextData.coverSubtitle,
        nextData.showRegistrationId ? 1 : 0,
        nextData.showTaxId ? 1 : 0,
        nextData.showAddress ? 1 : 0,
        nextData.showContact ? 1 : 0,
        nextData.status,
        nextData.isDefault ? 1 : 0,
        newVersionId,
        now,
        d.id,
        auth.session.tenantId,
      ]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'branding.profile_updated',
      resourceType: 'company_profile',
      resourceId: d.id,
      metadata: { versionNumber: nextVersionNum, versionId: newVersionId, status: nextData.status },
    });
  }, auth.session.tenantId);

  const updated = await db.queryOne(`SELECT * FROM company_profiles WHERE id = ? AND tenant_id = ?`, [
    d.id,
    auth.session.tenantId,
  ]);
  return NextResponse.json({ profile: updated, versionNumber: nextVersionNum });
}
