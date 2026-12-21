import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { tenantDb } from '@/server/db';
import { randomId, sha256Hex } from '@/server/security/crypto';
import { inspectAndSanitizeLogo, MAX_LOGO_BYTES } from '@/server/security/logo-guard';
import { scanBuffer } from '@/server/security/antivirus';
import { readCappedFormData } from '@/server/security/upload';
import { recordAuditEvent } from '@/server/services/audit';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: profileId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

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
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      'Content-Type': row.mime_type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      // Defence in depth for SVG: even if a crafted file slipped past the upload filter, the
      // browser will not run script, load sub-resources or treat it as same-origin when the
      // URL is opened directly.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'Content-Disposition': 'inline; filename="logo"',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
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
  const db = await tenantDb(auth.session.tenantId);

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

  const upload = await readCappedFormData(request, MAX_LOGO_BYTES);
  if (!upload.ok) {
    return NextResponse.json({ error: upload.error }, { status: upload.status });
  }
  const formData = upload.formData;

  const file = formData.get('logo');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing "logo" file field' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  let guard = inspectAndSanitizeLogo(file.name, buf);
  if (guard.ok && guard.sanitizedBuffer) {
    // ClamAV, when switched on, checks the file as it came in. Fail closed.
    const scan = await scanBuffer(buf);
    if (scan.status === 'infected') guard = { ok: false, scanStatus: 'quarantined', reason: `The virus scanner found ${scan.signature} and quarantined the file` };
    else if (scan.status === 'error') guard = { ok: false, scanStatus: 'failed', reason: `The virus scanner could not check this file (${scan.reason}), so it was not accepted` };
  }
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
}
