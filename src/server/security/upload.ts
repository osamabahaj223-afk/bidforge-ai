import type { NextRequest } from 'next/server';

export type CappedFormDataResult =
  | { ok: true; formData: FormData }
  | { ok: false; status: 400 | 413; error: string };

/** Multipart framing (boundaries, part headers, small text fields) on top of the file itself. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/**
 * Reads a multipart upload without ever buffering more than `maxFileBytes` (+ framing overhead).
 *
 * `request.formData()` buffers the whole body before any size check can run, so a client could
 * make the server hold an arbitrarily large upload in memory. This reads the stream in chunks,
 * aborts as soon as the cap is crossed, and only then parses what was received.
 */
export async function readCappedFormData(request: NextRequest, maxFileBytes: number): Promise<CappedFormDataResult> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    return { ok: false, status: 400, error: 'Expected multipart/form-data upload' };
  }

  const cap = maxFileBytes + MULTIPART_OVERHEAD_BYTES;
  const tooLarge: CappedFormDataResult = {
    ok: false,
    status: 413,
    error: `Upload exceeds the maximum allowed size of ${maxFileBytes} bytes`,
  };

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cap) return tooLarge;

  if (!request.body) {
    return { ok: false, status: 400, error: 'Expected multipart/form-data upload' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > cap) {
        await reader.cancel().catch(() => undefined);
        return tooLarge;
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Upload stream was interrupted' };
  }

  try {
    const formData = await new Response(Buffer.concat(chunks), {
      headers: { 'content-type': contentType },
    }).formData();
    return { ok: true, formData };
  } catch {
    return { ok: false, status: 400, error: 'Expected multipart/form-data upload' };
  }
}
