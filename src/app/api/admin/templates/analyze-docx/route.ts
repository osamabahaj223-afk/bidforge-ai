import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { inspectUploadedFile } from '@/server/security/file-guard';
import { readCappedFormData } from '@/server/security/upload';
import { analyzeReferenceDocx } from '@/server/services/template-analyzer';

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', {
    name: 'analyze_template_docx',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const upload = await readCappedFormData(request, getConfig().maxUploadBytes);
  if (!upload.ok) {
    return NextResponse.json({ error: upload.error }, { status: upload.status });
  }
  const formData = upload.formData;

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing "file" (.docx) field' }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith('.docx')) {
    return NextResponse.json({ error: 'Only approved .docx reference files are supported' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const guard = await inspectUploadedFile(file.name, buf);
  if (!guard.ok) {
    return NextResponse.json({ error: guard.reason, scanStatus: guard.scanStatus }, { status: 400 });
  }

  try {
    const analysis = await analyzeReferenceDocx(buf, file.name);
    return NextResponse.json({
      sourceDocxName: file.name,
      ...analysis,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to analyze DOCX structure';
    return NextResponse.json({ error: msg }, { status: 422 });
  }
}
