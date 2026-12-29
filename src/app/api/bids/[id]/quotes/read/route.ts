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
import { logEvent } from '@/server/logger';
import { ocrAdapterForWorkspace } from '@/server/services/ocr-policy';
import { parseDocumentBuffer, type ParseExtension } from '@/server/services/parser';
import { enforceLimit } from '@/server/services/subscription-gate';
import {
  QUOTE_FILE_EXTENSIONS,
  bidVatRatePct,
  draftFromParsedQuote,
  matchSupplier,
} from '@/server/services/supplier-quote-import';

/**
 * Upload a supplier's quotation and read its lines. Nothing is priced or applied here: the reply is
 * a draft for the person to check and correct, then send to /quotes/apply.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'estimate:write', { name: 'quote_read', limit: 20, windowMs: 60_000 });
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const tenantId = auth.session.tenantId;
  const db = await tenantDb(tenantId);

  const bid = await db.queryOne<{ id: string; currency: string }>(`SELECT id, currency FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const upload = await readCappedFormData(request, getConfig().maxUploadBytes);
  if (!upload.ok) return NextResponse.json({ error: upload.error }, { status: upload.status });
  const file = upload.formData.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Missing file field' }, { status: 400 });

  const ext = path.extname(file.name).toLowerCase();
  if (!QUOTE_FILE_EXTENSIONS.has(ext)) {
    return NextResponse.json(
      {
        error: 'Upload the quotation as a PDF, Excel (.xlsx), CSV, Word (.docx), text file or a photo (PNG or JPG).',
        code: 'quote_file_type',
      },
      { status: 415 }
    );
  }

  const storageRefusal = await enforceLimit(db, tenantId, 'storageMb', file.size / (1024 * 1024));
  if (storageRefusal) return storageRefusal;

  const buffer = Buffer.from(await file.arrayBuffer());
  const guard = await inspectUploadedFile(file.name, buffer);
  if (!guard.ok || !guard.extension) {
    await recordAuditEvent(db, {
      tenantId,
      actorId: auth.session.userId,
      eventType: 'supplier_quote_file.upload_rejected',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { fileName: file.name, scanStatus: guard.scanStatus, reason: guard.reason ?? null, code: guard.code ?? null },
    });
    return NextResponse.json({ error: guard.reason ?? 'The file was not accepted', code: guard.code ?? null }, { status: 400 });
  }

  const stored = guard.sanitizedBuffer ?? buffer;
  let parsed;
  try {
    parsed = await parseDocumentBuffer(guard.extension as ParseExtension, stored, await ocrAdapterForWorkspace(db, tenantId));
  } catch (err) {
    logEvent('warn', 'supplier_quote.read_failed', { bidId, error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json(
      { error: 'We couldn’t read this file. Try the Excel or PDF copy of the quotation, or add the lines by hand.', code: 'quote_unreadable' },
      { status: 422 }
    );
  }
  const draft = draftFromParsedQuote(parsed);

  const fileId = randomId('sqf');
  const storageKey = `${tenantId}/supplier-quotes/${fileId}${guard.extension}`;
  const fullPath = path.join(getConfig().storageRoot, storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(fullPath, stored, { mode: 0o600 });

  await db.execute(
    `INSERT INTO supplier_quote_files
       (id, tenant_id, bid_id, original_name, storage_key, sha256_hash, mime_type, size_bytes, scan_status, read_method, lines_found, uploader_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      fileId,
      tenantId,
      bidId,
      file.name.slice(0, 255),
      storageKey,
      sha256Hex(stored),
      guard.detectedMime ?? 'application/octet-stream',
      stored.length,
      guard.scanStatus,
      draft.method,
      draft.lines.length,
      auth.session.userId,
      new Date().toISOString(),
    ]
  );
  await recordAuditEvent(db, {
    tenantId,
    actorId: auth.session.userId,
    eventType: 'supplier_quote_file.uploaded',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { quoteFileId: fileId, fileName: file.name, linesFound: draft.lines.length, readMethod: draft.method },
  });

  const suppliers = await db.query<{ id: string; name: string }>(`SELECT id, name FROM suppliers WHERE tenant_id = ? ORDER BY name ASC`, [
    tenantId,
  ]);

  return NextResponse.json(
    {
      file: { id: fileId, name: file.name },
      draft,
      bidCurrency: bid.currency,
      bidVatPct: await bidVatRatePct(db, tenantId),
      suppliers,
      suggestedSupplierId: draft.supplierName ? await matchSupplier(db, tenantId, draft.supplierName) : null,
      ocrNote: parsed.ocrNote ?? null,
    },
    { status: 201 }
  );
}
