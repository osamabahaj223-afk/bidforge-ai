import path from 'node:path';
import JSZip from 'jszip';
import { getConfig } from '../config';
import { isBinaryDxf, looksLikeAsciiDxf } from '../services/cad-dxf';
import { isDwg } from '../services/cad-dwg';
import { scanBuffer } from './antivirus';
import { readImageInfo } from './image-info';
import { sanitizePdf, type PdfActiveContentKind } from './pdf-sanitizer';

/**
 * Images are scans, screenshots or marked-up plans; they are read with OCR. DXF and DWG are
 * AutoCAD drawings; their text, title block, layers and dimensions are read on this server.
 */
export const ALLOWED_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx',
  '.txt',
  '.csv',
  '.zip',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.dxf',
  '.dwg',
] as const;

/** Files a tender ZIP may carry. A ZIP inside a ZIP and DWG drawings are not read from archives. */
const ARCHIVE_MEMBER_EXTENSIONS = new Set<string>(['.pdf', '.docx', '.xlsx', '.pptx', '.txt', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.dxf']);
const MAX_ARCHIVE_MEMBERS = 50;

/** Finder metadata that macOS adds to archives (`__MACOSX/`, `._name`); never a tender file. */
export function isArchiveJunk(name: string): boolean {
  const n = name.replace(/\\/g, '/');
  return n.startsWith('__MACOSX/') || n.includes('/__MACOSX/') || path.posix.basename(n).startsWith('._') || path.posix.basename(n) === '.DS_Store';
}
export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

/**
 * Stable reasons the screens translate into English or Arabic. Older reasons have no code and are
 * shown as the English `reason`.
 */
export type FileGuardCode =
  | 'pdf_encrypted_active_content'
  | 'pdf_unreadable_active_content'
  | 'pdf_clean_failed'
  | 'dxf_binary'
  | 'dxf_invalid'
  | 'dwg_invalid'
  | 'dwg_reader_unavailable'
  | 'zip_member_rejected'
  | 'zip_member_needs_cleaning'
  | 'antivirus_infected'
  | 'antivirus_unavailable';

export interface FileGuardResult {
  ok: boolean;
  extension?: AllowedExtension;
  detectedMime?: string;
  scanStatus: 'clean' | 'quarantined' | 'failed';
  reason?: string;
  code?: FileGuardCode;
  /**
   * Set when the check changed the file (built-in scripts removed from a PDF). This cleaned copy
   * is the one to store and read; the original is not kept.
   */
  sanitizedBuffer?: Buffer;
  /** What was removed, for the audit log and the note on the file list. */
  removedActiveContent?: PdfActiveContentKind[];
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

/**
 * The upload check: the built-in rules first, then ClamAV when MALWARE_SCANNER=clamd. With ClamAV on,
 * an infected file is quarantined and a file ClamAV could not scan is refused (fail closed). The bytes
 * that came in are scanned, before any cleaning.
 */
export async function inspectUploadedFile(originalName: string, buffer: Buffer): Promise<FileGuardResult> {
  const builtin = await inspectUploadedFileBuiltin(originalName, buffer);
  if (!builtin.ok) return builtin;
  const scan = await scanBuffer(buffer);
  if (scan.status === 'infected') {
    return { ok: false, scanStatus: 'quarantined', code: 'antivirus_infected', reason: `The virus scanner found ${scan.signature} and quarantined the file` };
  }
  if (scan.status === 'error') {
    return { ok: false, scanStatus: 'failed', code: 'antivirus_unavailable', reason: `The virus scanner could not check this file (${scan.reason}), so it was not accepted` };
  }
  return builtin;
}

async function inspectUploadedFileBuiltin(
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
    // Scripts, auto-run actions and attached files are found in the PDF's real structure (not by
    // searching raw bytes, which gave false alarms on compressed drawings) and removed. A file that
    // cannot be cleaned with confidence is refused. See pdf-sanitizer.ts.
    const cleaned = await sanitizePdf(buffer);
    if (cleaned.status === 'rejected') {
      return { ok: false, scanStatus: 'quarantined', code: cleaned.code, reason: cleaned.reason };
    }
    if (cleaned.status === 'sanitized') {
      return {
        ok: true,
        extension: '.pdf',
        detectedMime: 'application/pdf',
        scanStatus: 'clean',
        sanitizedBuffer: cleaned.buffer,
        removedActiveContent: cleaned.removed,
      };
    }
    return { ok: true, extension: '.pdf', detectedMime: 'application/pdf', scanStatus: 'clean' };
  }

  if (ext === '.dxf') {
    if (isBinaryDxf(buffer)) {
      return {
        ok: false,
        scanStatus: 'failed',
        code: 'dxf_binary',
        reason: 'Binary DXF files are not read. Save the drawing as an ASCII DXF and upload that.',
      };
    }
    if (!looksLikeAsciiDxf(buffer)) {
      return { ok: false, scanStatus: 'failed', code: 'dxf_invalid', reason: 'File extension is .dxf but the file is not an AutoCAD DXF drawing' };
    }
    return { ok: true, extension: '.dxf', detectedMime: 'image/vnd.dxf', scanStatus: 'clean' };
  }

  if (ext === '.dwg') {
    if (!isDwg(buffer)) {
      return { ok: false, scanStatus: 'failed', code: 'dwg_invalid', reason: 'File extension is .dwg but the file is not an AutoCAD DWG drawing' };
    }
    return { ok: true, extension: '.dwg', detectedMime: 'image/vnd.dwg', scanStatus: 'clean' };
  }

  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
    const info = readImageInfo(buffer);
    const expected = ext === '.png' ? 'png' : ext === '.webp' ? 'webp' : 'jpeg';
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

  if (ext === '.txt' || ext === '.csv') {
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
    return { ok: true, extension: ext, detectedMime: ext === '.csv' ? 'text/csv' : 'text/plain', scanStatus: 'clean' };
  }

  // .docx, .xlsx, .pptx or a tender .zip — ZIP container with strict archive-bomb & content checks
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
    let hasPptxRoot = false;
    const members: JSZip.JSZipObject[] = [];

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
      if (entry.name === 'ppt/presentation.xml') hasPptxRoot = true;
      if (ext === '.zip' && !entry.dir) members.push(entry);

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

    if (ext === '.pptx' && !hasPptxRoot) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: 'Invalid PPTX archive: missing ppt/presentation.xml',
      };
    }

    if (ext === '.zip') {
      // Every file the archive carries passes the same checks as a file uploaded on its own.
      // A member that would have to be cleaned (a PDF with scripts) cannot be cleaned inside the
      // archive, so the archive is refused and the person uploads that file separately.
      if (members.length > MAX_ARCHIVE_MEMBERS) {
        return {
          ok: false,
          scanStatus: 'failed',
          reason: `The ZIP holds ${members.length} files; at most ${MAX_ARCHIVE_MEMBERS} are read. Split it or upload the files separately.`,
        };
      }
      for (const member of members) {
        if (isArchiveJunk(member.name)) continue;
        const memberExt = path.posix.extname(member.name).toLowerCase();
        if (!ARCHIVE_MEMBER_EXTENSIONS.has(memberExt)) continue;
        const memberBuf = await member.async('nodebuffer');
        const memberCheck = await inspectUploadedFileBuiltin(path.posix.basename(member.name), memberBuf);
        if (!memberCheck.ok) {
          return {
            ok: false,
            scanStatus: memberCheck.scanStatus,
            code: 'zip_member_rejected',
            reason: `${member.name} inside the ZIP was refused: ${memberCheck.reason ?? 'failed the upload checks'}`,
          };
        }
        if (memberCheck.sanitizedBuffer) {
          return {
            ok: false,
            scanStatus: 'quarantined',
            code: 'zip_member_needs_cleaning',
            reason: `${member.name} inside the ZIP contains built-in scripts. Upload that file on its own so it can be cleaned.`,
          };
        }
      }
      return { ok: true, extension: '.zip', detectedMime: 'application/zip', scanStatus: 'clean' };
    }

    return {
      ok: true,
      extension: ext,
      detectedMime:
        ext === '.docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : ext === '.pptx'
            ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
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
