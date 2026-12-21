import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { runRequirementExtractionStage } from '@/server/services/orchestrator';
import { DwgConversionError } from '@/server/services/cad-dwg';
import { parseDocumentBuffer, type ParseExtension } from '@/server/services/parser';
import { snapshotAllDocumentsOnSharedChange } from '@/server/services/versioning';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; fileId: string }> }
) {
  const auth = await requireApiAuth(request, 'file:upload', {
    name: 'file_process',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId, fileId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const fileRow = await db.queryOne<{
    id: string;
    original_name: string;
    storage_key: string;
    scan_status: string;
  }>(
    `SELECT id, original_name, storage_key, scan_status FROM source_files WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [fileId, bidId, auth.session.tenantId]
  );

  if (!fileRow) {
    return NextResponse.json({ error: 'Source file not found' }, { status: 404 });
  }
  if (fileRow.scan_status !== 'clean') {
    return NextResponse.json({ error: 'File did not pass malware inspection' }, { status: 400 });
  }

  const cfg = getConfig();
  const fullPath = path.join(cfg.storageRoot, fileRow.storage_key);
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: 'Stored file missing from private storage' }, { status: 404 });
  }

  const ext = path.extname(fileRow.original_name).toLowerCase() as ParseExtension;
  const buffer = fs.readFileSync(fullPath);

  try {
    await db.execute(
      `UPDATE source_files SET parse_status = 'processing', parse_error = NULL WHERE id = ? AND tenant_id = ?`,
      [fileId, auth.session.tenantId]
    );

    const parsed = await parseDocumentBuffer(ext, buffer);

    await db.execute(
      `UPDATE source_files SET parse_status = 'parsed', page_count = ?, extracted_pages_json = ?, ocr_used = ?
       WHERE id = ? AND tenant_id = ?`,
      [parsed.pages.length, JSON.stringify(parsed.pages), parsed.ocrUsed ? 1 : 0, fileId, auth.session.tenantId]
    );

    const extraction = await runRequirementExtractionStage({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      sourceFileId: fileId,
      fileName: fileRow.original_name,
      pages: parsed.pages,
      actorId: auth.session.userId,
    });

    await recordAuditEvent(db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'file.processed',
      resourceType: 'source_file',
      resourceId: fileId,
      metadata: {
        bidId,
        pages: parsed.pages.length,
        ocrUsed: parsed.ocrUsed,
        ocrProvider: parsed.ocr?.provider ?? null,
        ocrUnreadablePages: parsed.ocr?.unreadablePages.length ?? 0,
        cad: parsed.cad ?? null,
        extractedRequirements: extraction.insertedCount,
        droppedRequirementCandidates: extraction.droppedCount,
        alreadyProcessed: extraction.alreadyProcessed,
        injectionFlags: extraction.injectionFlags,
      },
    });

    // New requirements change what both documents must answer, so approvals on the previous
    // content no longer apply.
    const snapshots =
      extraction.insertedCount > 0
        ? await db.transaction(
            (tx) =>
              snapshotAllDocumentsOnSharedChange({
                db: tx,
                tenantId: auth.session.tenantId,
                bidId,
                actorId: auth.session.userId,
                summaryNote: `${extraction.insertedCount} requirement(s) extracted from ${fileRow.original_name}`,
              }),
            auth.session.tenantId
          )
        : null;

    return NextResponse.json({
      status: 'parsed',
      pages: parsed.pages.length,
      ocrUsed: parsed.ocrUsed,
      ocrNote: parsed.ocrNote ?? null,
      ocr: parsed.ocr ?? null,
      cad: parsed.cad ?? null,
      ...extraction,
      snapshots,
    });
  } catch (err) {
    const message = (err instanceof Error ? err.message : 'Failed to parse document').slice(0, 500);
    await db.execute(
      `UPDATE source_files SET parse_status = 'failed', parse_error = ? WHERE id = ? AND tenant_id = ?`,
      [message, fileId, auth.session.tenantId]
    );
    return NextResponse.json(
      { error: message, code: err instanceof DwgConversionError ? 'dwg_convert_failed' : null },
      { status: 422 }
    );
  }
}
