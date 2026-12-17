import path from 'node:path';
import JSZip from 'jszip';
import { getConfig } from '../config';
import { readImageInfo } from './image-info';

/** Images are scans or screenshots of tender pages; they are read with OCR. */
export const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.txt', '.png', '.jpg', '.jpeg'] as const;
export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

export interface FileGuardResult {
  ok: boolean;
  extension?: AllowedExtension;
  detectedMime?: string;
  scanStatus: 'clean' | 'quarantined' | 'failed';
  reason?: string;
}

// Standard EICAR antivirus test signature
const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function hasBinaryExecutableMagic(buf: Buffer): boolean {
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) return true; // MZ (Windows PE)
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true; // ELF
  if (buf.length >= 4 && buf[0] === 0x23 && buf[1] === 0x21) return true; // #! shebang script
  return false;
}

function looksLikeHtmlOrScript(buf: Buffer): boolean {
  const sample = buf.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  return sample.startsWith('<!doctype html') || sample.startsWith('<html') || sample.startsWith('<script');
}

function isValidUtf8Text(buf: Buffer): boolean {
  // Reject NUL bytes (binary masquerading as .txt)
  if (buf.includes(0x00)) return false;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    decoder.decode(buf);
    return true;
  } catch {
    return false;
  }
}

interface ZipStreamHelper {
  on(event: 'data', cb: (chunk: Uint8Array) => void): ZipStreamHelper;
  on(event: 'error', cb: (err: Error) => void): ZipStreamHelper;
  on(event: 'end', cb: () => void): ZipStreamHelper;
  pause(): ZipStreamHelper;
  resume(): ZipStreamHelper;
}
interface ZipEntryWithInternalStream {
  internalStream(type: 'uint8array'): ZipStreamHelper;
}

/**
 * Inflates one archive entry while counting bytes, and stops the moment `budget` is exceeded.
 * Calling entry.async() instead would materialise the whole entry first, which is exactly what a
 * ZIP bomb exploits.
 */
function inflatedSizeWithin(entry: JSZip.JSZipObject, budget: number): Promise<number | null> {
  return new Promise((resolve, reject) => {
    let total = 0;
    let settled = false;
    // internalStream exists on every JSZip 3 entry but is missing from the bundled typings.
    const stream = (entry as unknown as ZipEntryWithInternalStream).internalStream('uint8array');
    stream
      .on('data', (chunk: Uint8Array) => {
        if (settled) return;
        total += chunk.byteLength;
        if (total > budget) {
          settled = true;
          stream.pause();
          resolve(null);
        }
      })
      .on('error', (err: Error) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      })
      .on('end', () => {
        if (!settled) {
          settled = true;
          resolve(total);
        }
      })
      .resume();
  });
}

export async function inspectUploadedFile(
  originalName: string,
  buffer: Buffer
): Promise<FileGuardResult> {
  const cfg = getConfig();
  const ext = path.extname(originalName).toLowerCase() as AllowedExtension;

  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return {
      ok: false,
      scanStatus: 'failed',
      reason: `Unsupported file extension "${ext}". Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`,
    };
  }

  if (buffer.length === 0) {
    return { ok: false, scanStatus: 'failed', reason: 'Empty file is not permitted' };
  }

  if (buffer.length > cfg.maxUploadBytes) {
    return {
      ok: false,
      scanStatus: 'failed',
      reason: `File exceeds maximum allowed size of ${cfg.maxUploadBytes} bytes`,
    };
  }

  // Malware / EICAR / binary executable guard
  if (hasBinaryExecutableMagic(buffer)) {
    return {
      ok: false,
      scanStatus: 'quarantined',
      reason: 'Executable binary signature detected and quarantined',
    };
  }

  const textProbe = buffer.toString('latin1');
  if (textProbe.includes(EICAR_SIGNATURE)) {
    return {
      ok: false,
      scanStatus: 'quarantined',
      reason: 'Malware test signature (EICAR) detected and quarantined',
    };
  }

  if (ext === '.pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: 'File extension is .pdf but magic bytes do not match %PDF-',
      };
    }
    // Check for dangerous JavaScript / Launch actions inside PDF stream
    if (/\/(JavaScript|JS|Launch)\b/i.test(textProbe)) {
      return {
        ok: false,
        scanStatus: 'quarantined',
        reason: 'PDF contains active /JavaScript or /Launch action and was quarantined',
      };
    }
    return { ok: true, extension: '.pdf', detectedMime: 'application/pdf', scanStatus: 'clean' };
  }

  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
    const info = readImageInfo(buffer);
    const expected = ext === '.png' ? 'png' : 'jpeg';
    if (!info || info.format !== expected) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: `File extension is ${ext} but the file is not a ${expected.toUpperCase()} image`,
      };
    }
    if (info.width === 0 || info.height === 0) {
      return { ok: false, scanStatus: 'failed', reason: 'Image has no size' };
    }
    if (info.width * info.height > cfg.maxImagePixels) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: `Image is ${info.width} x ${info.height} pixels, more than the limit of ${cfg.maxImagePixels} pixels. Resize it or upload a PDF.`,
      };
    }
    return { ok: true, extension: ext, detectedMime: `image/${expected}`, scanStatus: 'clean' };
  }

  if (ext === '.txt') {
    if (looksLikeHtmlOrScript(buffer)) {
      return {
        ok: false,
        scanStatus: 'quarantined',
        reason: 'HTML/script content disguised as .txt rejected',
      };
    }
    if (!isValidUtf8Text(buffer)) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: 'Text file is not valid UTF-8 or contains binary NUL bytes',
      };
    }
    return { ok: true, extension: '.txt', detectedMime: 'text/plain', scanStatus: 'clean' };
  }

  // .docx or .xlsx — ZIP container with strict archive-bomb & content checks
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
    return {
      ok: false,
      scanStatus: 'failed',
      reason: `File extension is ${ext} but magic bytes do not match ZIP/OOXML container`,
    };
  }

  try {
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.values(zip.files);
    if (entries.length > 500) {
      return {
        ok: false,
        scanStatus: 'quarantined',
        reason: 'Archive exceeds maximum entry count (500); potential ZIP bomb',
      };
    }

    let totalUncompressed = 0;
    let hasDocxRoot = false;
    let hasXlsxRoot = false;

    for (const entry of entries) {
      if (entry.name.includes('..') || entry.name.startsWith('/')) {
        return {
          ok: false,
          scanStatus: 'quarantined',
          reason: 'Archive contains path traversal entry',
        };
      }
      if (/vbaProject\.bin$/i.test(entry.name)) {
        return {
          ok: false,
          scanStatus: 'quarantined',
          reason: 'Macro-enabled OOXML payload (vbaProject.bin) rejected',
        };
      }
      if (entry.name === 'word/document.xml') hasDocxRoot = true;
      if (entry.name === 'xl/workbook.xml') hasXlsxRoot = true;

      if (!entry.dir) {
        const entrySize = await inflatedSizeWithin(entry, cfg.maxArchiveUncompressedBytes - totalUncompressed);
        if (entrySize === null) {
          return {
            ok: false,
            scanStatus: 'quarantined',
            reason: `Archive uncompressed size exceeds ${cfg.maxArchiveUncompressedBytes} bytes (ZIP bomb protection)`,
          };
        }
        totalUncompressed += entrySize;
        const ratio = buffer.length > 0 ? totalUncompressed / buffer.length : 0;
        if (totalUncompressed > 1024 * 1024 && ratio > 100) {
          return {
            ok: false,
            scanStatus: 'quarantined',
            reason: 'Suspicious compression ratio (>100:1); potential ZIP bomb',
          };
        }
      }
    }

    if (ext === '.docx' && !hasDocxRoot) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: 'Invalid DOCX archive: missing word/document.xml',
      };
    }
    if (ext === '.xlsx' && !hasXlsxRoot) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: 'Invalid XLSX archive: missing xl/workbook.xml',
      };
    }

    return {
      ok: true,
      extension: ext,
      detectedMime:
        ext === '.docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      scanStatus: 'clean',
    };
  } catch {
    return {
      ok: false,
      scanStatus: 'failed',
      reason: `Corrupt or unreadable ${ext} archive`,
    };
  }
}
