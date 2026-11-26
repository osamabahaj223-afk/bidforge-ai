import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { randomId, sha256Hex } from '@/server/security/crypto';
import { inspectUploadedFile } from '@/server/security/file-guard';
import { recordAuditEvent } from '@/server/services/audit';
import { snapshotAllDocumentsOnSharedChange } from '@/server/services/versioning';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'file:upload', {
    name: 'file_upload',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();

  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data upload' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing file field' }, { status: 400 });
  }

  const sourceType = String(formData.get('sourceType') || 'rfp').slice(0, 40);
  const classification = String(formData.get('classification') || 'confidential').slice(0, 40);
  const allowedReuse = formData.get('allowedReuse') === 'true' ? 1 : 0;

  const arrayBuf = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  const guard = await inspectUploadedFile(file.name, buffer);

  if (!guard.ok) {
    await recordAuditEvent(db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'file.upload_rejected',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { fileName: file.name, scanStatus: guard.scanStatus, reason: guard.reason },
    });
    return NextResponse.json({ error: guard.reason, scanStatus: guard.scanStatus }, { status: 400 });
  }

  const fileId = randomId('sf');
  const sha256Hash = sha256Hex(buffer);
  const cfg = getConfig();
  const storageKey = `${auth.session.tenantId}/sources/${fileId}${guard.extension}`;
  const fullPath = path.join(cfg.storageRoot, storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);

  const now = new Date().toISOString();

  // Check if a prior file with the same original_name exists -> increment version & mark requirements stale
  const prior = await db.queryOne<{ id: string; version_number: number }>(
    `SELECT id, version_number FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND original_name = ? AND superseded_by IS NULL
     ORDER BY version_number DESC LIMIT 1`,
    [auth.session.tenantId, bidId, file.name]
  );

  const versionNumber = prior ? prior.version_number + 1 : 1;

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO source_files
       (id, tenant_id, bid_id, original_name, storage_key, sha256_hash, mime_type, size_bytes, page_count, scan_status, parse_status, source_type, classification, allowed_reuse, uploader_id, version_number, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        fileId,
        auth.session.tenantId,
        bidId,
        file.name,
        storageKey,
        sha256Hash,
        guard.detectedMime ?? 'application/octet-stream',
        buffer.length,
        1,
        guard.scanStatus,
        'uploaded',
        sourceType,
        classification,
        allowedReuse,
        auth.session.userId,
        versionNumber,
        now,
      ]
    );

    if (prior) {
      await tx.execute(
        `UPDATE source_files SET superseded_by = ? WHERE id = ? AND tenant_id = ?`,
        [fileId, prior.id, auth.session.tenantId]
      );
      await tx.execute(
        `UPDATE extracted_requirements SET stale = 1, updated_at = ?
         WHERE tenant_id = ? AND bid_id = ? AND source_file_id = ?`,
        [now, auth.session.tenantId, bidId, prior.id]
      );
    }

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'file.uploaded',
      resourceType: 'source_file',
      resourceId: fileId,
      metadata: {
        bidId,
        originalName: file.name,
        sha256Hash,
        sizeBytes: buffer.length,
        versionNumber,
        supersededFileId: prior?.id ?? null,
      },
    });

    await snapshotAllDocumentsOnSharedChange({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      actorId: auth.session.userId,
      summaryNote: prior
        ? `Source file "${file.name}" superseded (v${versionNumber})`
        : `Source file "${file.name}" uploaded`,
    });
  }, auth.session.tenantId);

  const created = await db.queryOne(
    `SELECT id, original_name, sha256_hash, mime_type, size_bytes, page_count, scan_status, parse_status, version_number, created_at
     FROM source_files WHERE id = ? AND tenant_id = ?`,
    [fileId, auth.session.tenantId]
  );

  return NextResponse.json({ file: created }, { status: 201 });
  });
}
