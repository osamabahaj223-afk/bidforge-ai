import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { diffDocumentPages } from '@/server/services/addendum-diff';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; fileId: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId, fileId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const currentFile = await db.queryOne<{
    id: string;
    original_name: string;
    version_number: number;
    extracted_pages_json: string | null;
  }>(
    `SELECT id, original_name, version_number, extracted_pages_json
     FROM source_files WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [fileId, bidId, auth.session.tenantId]
  );

  if (!currentFile) {
    return NextResponse.json({ error: 'Source file not found' }, { status: 404 });
  }

  const prevFile = await db.queryOne<{
    id: string;
    version_number: number;
    extracted_pages_json: string | null;
  }>(
    `SELECT id, version_number, extracted_pages_json
     FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND original_name = ? AND version_number < ?
     ORDER BY version_number DESC LIMIT 1`,
    [auth.session.tenantId, bidId, currentFile.original_name, currentFile.version_number]
  );

  if (!prevFile) {
    return NextResponse.json({
      hasPreviousVersion: false,
      diff: { totalChanges: 0, addedCount: 0, removedCount: 0, changes: [] },
    });
  }

  const parsePages = (raw: string | null): Array<{ page: number; text: string }> => {
    if (!raw) return [];
    try {
      return JSON.parse(raw) as Array<{ page: number; text: string }>;
    } catch {
      return [];
    }
  };

  const diff = diffDocumentPages(
    parsePages(prevFile.extracted_pages_json),
    parsePages(currentFile.extracted_pages_json)
  );

  return NextResponse.json({
    hasPreviousVersion: true,
    previousFileId: prevFile.id,
    previousVersion: prevFile.version_number,
    currentVersion: currentFile.version_number,
    diff,
  });
}
