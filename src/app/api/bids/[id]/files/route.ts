import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { tenantDb } from '@/server/db';
import { randomId, sha256Hex } from '@/server/security/crypto';
import { inspectUploadedFile } from '@/server/security/file-guard';
import { readCappedFormData } from '@/server/security/upload';
import { recordAuditEvent } from '@/server/services/audit';
import { dwgReaderAvailable } from '@/server/services/cad-dwg';
import { enforceLimit } from '@/server/services/subscription-gate';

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
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const upload = await readCappedFormData(request, getConfig().maxUploadBytes);
  if (!upload.ok) {
    return NextResponse.json({ error: upload.error }, { status: upload.status });
  }
  const formData = upload.formData;

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing file field' }, { status: 400 });
  }

  const storageRefusal = await enforceLimit(db, auth.session.tenantId, 'storageMb', file.size / (1024 * 1024));
  if (storageRefusal) return storageRefusal;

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
      metadata: { fileName: file.name, scanStatus: guard.scanStatus, reason: guard.reason, code: guard.code ?? null },
    });
    return NextResponse.json(
      { error: guard.reason, code: guard.code ?? null, scanStatus: guard.scanStatus },
      { status: 400 }
    );
  }

  // DWG is read only where the server has the optional converter; otherwise say so up front
  // instead of storing a file that cannot be read.
  if (guard.extension === '.dwg' && !(await dwgReaderAvailable())) {
    await recordAuditEvent(db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'file.upload_rejected',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { fileName: file.name, scanStatus: 'clean', code: 'dwg_reader_unavailable' },
    });
    return NextResponse.json(
      {
        error: 'This server cannot read DWG files right now. In AutoCAD, save the drawing as DXF or plot it to PDF, then upload that copy.',
        code: 'dwg_reader_unavailable',
        scanStatus: 'clean',
      },
      { status: 415 }
    );
  }

  // When built-in scripts were removed from a PDF, only the cleaned copy is stored and read.
  const stored = guard.sanitizedBuffer ?? buffer;
  const originalSha256 = sha256Hex(buffer);
  const removed = guard.removedActiveContent ?? [];
  const scanNote = removed.length > 0 ? JSON.stringify({ removed, originalSha256 }) : null;

  const sha256Hash = sha256Hex(stored);

  // The same content already in this bid (current versions only). Re-uploading an identical file
  // under the same name changes nothing, so it is refused instead of creating a version whose
  // requirements would replace identical ones. Under another name it is kept, linked to the first
  // copy and not mined for requirements a second time.
  const sameContent = await db.queryOne<{ id: string; original_name: string; version_number: number }>(
    `SELECT id, original_name, version_number FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND sha256_hash = ? AND superseded_by IS NULL AND duplicate_of IS NULL
     ORDER BY created_at ASC LIMIT 1`,
    [auth.session.tenantId, bidId, sha256Hash]
  );
  if (sameContent && sameContent.original_name === file.name) {
    return NextResponse.json(
      {
        error: `This file is identical to version ${sameContent.version_number} of ${sameContent.original_name}, which is already uploaded.`,
        code: 'duplicate_file',
        duplicateOf: { id: sameContent.id, name: sameContent.original_name },
      },
      { status: 409 }
    );
  }

  const fileId = randomId('sf');
  const cfg = getConfig();
  const storageKey = `${auth.session.tenantId}/sources/${fileId}${guard.extension}`;
  const fullPath = path.join(cfg.storageRoot, storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(fullPath, stored, { mode: 0o600 });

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
       (id, tenant_id, bid_id, original_name, storage_key, sha256_hash, mime_type, size_bytes, page_count, scan_status, scan_note, parse_status, source_type, classification, allowed_reuse, uploader_id, version_number, created_at, duplicate_of)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        fileId,
        auth.session.tenantId,
        bidId,
        file.name,
        storageKey,
        sha256Hash,
        guard.detectedMime ?? 'application/octet-stream',
        stored.length,
        1,
        guard.scanStatus,
        scanNote,
        'uploaded',
        sourceType,
        classification,
        allowedReuse,
        auth.session.userId,
        versionNumber,
        now,
        sameContent?.id ?? null,
      ]
    );

    if (prior) {
      await tx.execute(
        `UPDATE source_files SET superseded_by = ? WHERE id = ? AND tenant_id = ?`,
        [fileId, prior.id, auth.session.tenantId]
      );
      await tx.execute(
        `UPDATE extracted_requirements SET stale = TRUE, updated_at = ?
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
        sizeBytes: stored.length,
        ...(removed.length > 0 ? { removedActiveContent: removed, originalSha256 } : {}),
        versionNumber,
        supersededFileId: prior?.id ?? null,
        duplicateOf: sameContent?.id ?? null,
      },
    });
  }, auth.session.tenantId);

  const created = await db.queryOne(
    `SELECT id, original_name, sha256_hash, mime_type, size_bytes, page_count, scan_status, scan_note, parse_status, version_number, created_at, duplicate_of
     FROM source_files WHERE id = ? AND tenant_id = ?`,
    [fileId, auth.session.tenantId]
  );

  return NextResponse.json(
    {
      file: created,
      sanitized: removed.length > 0 ? { removed } : null,
      duplicateOf: sameContent ? { id: sameContent.id, name: sameContent.original_name } : null,
    },
    { status: 201 }
  );
}
