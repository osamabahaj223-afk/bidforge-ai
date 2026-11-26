import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { randomId, sha256Hex } from '@/server/security/crypto';
import { inspectAndSanitizeLogo } from '@/server/security/logo-guard';
import { recordAuditEvent } from '@/server/services/audit';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: profileId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();

  const row = await db.queryOne<{ storage_key: string; mime_type: string }>(
    `SELECT ba.storage_key, ba.mime_type
     FROM company_profiles cp
     JOIN company_profile_versions cpv ON cpv.id = cp.current_version_id AND cpv.tenant_id = cp.tenant_id
     JOIN brand_assets ba ON ba.id = cpv.brand_asset_id AND ba.tenant_id = cp.tenant_id
     WHERE cp.id = ? AND cp.tenant_id = ?`,
    [profileId, auth.session.tenantId]
  );

  if (!row) {
    return NextResponse.json({ error: 'Logo not found' }, { status: 404 });
  }

  const cfg = getConfig();
  const fullPath = path.join(cfg.storageRoot, row.storage_key);
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: 'Logo file missing' }, { status: 404 });
  }

  const bytes = fs.readFileSync(fullPath);
  const isSvg = row.mime_type === 'image/svg+xml';
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      'Content-Type': row.mime_type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      ...(isSvg ? { 'Content-Disposition': 'inline; filename="brand-logo.svg"' } : {}),
    },
  });
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'admin:manage', {
    name: 'logo_upload',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: profileId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();

  const profile = await db.queryOne<{
    id: string;
    current_version_id: string | null;
    legal_name: string;
  }>(`SELECT id, current_version_id, legal_name FROM company_profiles WHERE id = ? AND tenant_id = ?`, [
    profileId,
    auth.session.tenantId,
  ]);
  if (!profile) {
    return NextResponse.json({ error: 'Company profile not found' }, { status: 404 });
  }

  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return NextResponse.json(
      { error: 'Remote logo URLs are prohibited; upload an image file via multipart/form-data' },
      { status: 400 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data upload' }, { status: 400 });
  }

  const file = formData.get('logo');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing "logo" file field' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const guard = inspectAndSanitizeLogo(file.name, buf);
  if (!guard.ok || !guard.sanitizedBuffer) {
    await recordAuditEvent(db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'branding.logo_rejected',
      resourceType: 'company_profile',
      resourceId: profileId,
      metadata: { fileName: file.name, scanStatus: guard.scanStatus, reason: guard.reason },
    });
    return NextResponse.json({ error: guard.reason, scanStatus: guard.scanStatus }, { status: 400 });
  }

  const assetId = randomId('ba');
  const sha256Hash = sha256Hex(guard.sanitizedBuffer);
  const storageKey = `${auth.session.tenantId}/brand/${assetId}${guard.extension}`;
  const cfg = getConfig();
  const fullPath = path.join(cfg.storageRoot, storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, guard.sanitizedBuffer);

  const now = new Date().toISOString();
  const currentVer = profile.current_version_id
    ? await db.queryOne<{ version_number: number; profile_data_json: string }>(
        `SELECT version_number, profile_data_json FROM company_profile_versions WHERE id = ? AND tenant_id = ?`,
        [profile.current_version_id, auth.session.tenantId]
      )
    : null;

  const newVerNum = (currentVer?.version_number ?? 0) + 1;
  const newVerId = randomId('cpv');
  const verPayload = currentVer?.profile_data_json
    ? typeof currentVer.profile_data_json === 'string'
      ? currentVer.profile_data_json
      : JSON.stringify(currentVer.profile_data_json)
    : JSON.stringify({ legalName: profile.legal_name });

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO brand_assets
       (id, tenant_id, company_profile_id, original_name, storage_key, mime_type, sha256_hash, size_bytes, width_px, height_px, scan_status, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        assetId,
        auth.session.tenantId,
        profileId,
        file.name,
        storageKey,
        guard.mimeType ?? 'application/octet-stream',
        sha256Hash,
        guard.sanitizedBuffer!.length,
        guard.widthPx ?? null,
        guard.heightPx ?? null,
        guard.scanStatus,
        auth.session.userId,
        now,
      ]
    );

    await tx.execute(
      `INSERT INTO company_profile_versions
       (id, tenant_id, company_profile_id, version_number, brand_asset_id, profile_data_json, content_hash, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newVerId,
        auth.session.tenantId,
        profileId,
        newVerNum,
        assetId,
        verPayload,
        sha256Hex(`${verPayload}:${sha256Hash}`),
        auth.session.userId,
        now,
      ]
    );

    await tx.execute(
      `UPDATE company_profiles SET current_version_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [newVerId, now, profileId, auth.session.tenantId]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'branding.logo_uploaded',
      resourceType: 'brand_asset',
      resourceId: assetId,
      metadata: {
        profileId,
        originalName: file.name,
        mimeType: guard.mimeType,
        sha256Hash,
        versionNumber: newVerNum,
      },
    });

    const profileBids = await tx.query<{
      id: string;
      technical_version_id: string | null;
      commercial_version_id: string | null;
    }>(
      `SELECT id, technical_version_id, commercial_version_id FROM bids WHERE tenant_id = ? AND company_profile_id = ?`,
      [auth.session.tenantId, profileId]
    );
    for (const pb of profileBids) {
      if (pb.technical_version_id) {
        const frozenTech = await tx.queryOne(
          `SELECT 1 FROM bid_branding_snapshots WHERE tenant_id = ? AND bid_id = ? AND bid_version_id = ?`,
          [auth.session.tenantId, pb.id, pb.technical_version_id]
        );
        if (!frozenTech) {
          await snapshotBidAndInvalidateApprovals({
            db: tx,
            tenantId: auth.session.tenantId,
            bidId: pb.id,
            documentType: 'technical',
            actorId: auth.session.userId,
            summaryNote: `Company logo updated (${file.name})`,
          });
        }
      }
      if (pb.commercial_version_id) {
        const frozenComm = await tx.queryOne(
          `SELECT 1 FROM bid_branding_snapshots WHERE tenant_id = ? AND bid_id = ? AND bid_version_id = ?`,
          [auth.session.tenantId, pb.id, pb.commercial_version_id]
        );
        if (!frozenComm) {
          await snapshotBidAndInvalidateApprovals({
            db: tx,
            tenantId: auth.session.tenantId,
            bidId: pb.id,
            documentType: 'commercial',
            actorId: auth.session.userId,
            summaryNote: `Company logo updated (${file.name})`,
          });
        }
      }
    }
  }, auth.session.tenantId);

  return NextResponse.json(
    {
      assetId,
      versionId: newVerId,
      versionNumber: newVerNum,
      mimeType: guard.mimeType,
      widthPx: guard.widthPx,
      heightPx: guard.heightPx,
    },
    { status: 201 }
  );
  });
}
