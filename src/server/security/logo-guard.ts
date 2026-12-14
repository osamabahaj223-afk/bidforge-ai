import path from 'node:path';
import zlib from 'node:zlib';

export const ALLOWED_LOGO_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.svg'] as const;
export const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_LOGO_DIMENSION_PX = 2048;

export interface LogoGuardResult {
  ok: boolean;
  extension?: '.png' | '.jpg' | '.jpeg' | '.svg';
  mimeType?: string;
  sanitizedBuffer?: Buffer;
  widthPx?: number;
  heightPx?: number;
  scanStatus: 'clean' | 'quarantined' | 'failed';
  reason?: string;
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  // IHDR chunk starts at byte 12 ("IHDR")
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function verifyPngIdatIntegrity(buf: Buffer): boolean {
  let offset = 8;
  const idatChunks: Buffer[] = [];
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (offset + 12 + len > buf.length) return false;
    if (type === 'IDAT') {
      idatChunks.push(buf.subarray(offset + 8, offset + 8 + len));
    }
    offset += 12 + len;
    if (type === 'IEND') break;
  }
  if (idatChunks.length === 0) return false;
  try {
    zlib.inflateSync(Buffer.concat(idatChunks), { maxOutputLength: MAX_PNG_INFLATED_BYTES });
    return true;
  } catch {
    return false;
  }
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1] ?? 0;
    // SOF0 / SOF2 markers
    if (marker === 0xc0 || marker === 0xc2) {
      if (offset + 8 >= buf.length) break;
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}

/** Upper bound for inflating PNG image data while validating it (a 2000x2000 RGBA image is 16 MB). */
const MAX_PNG_INFLATED_BYTES = 64 * 1024 * 1024;

const NAMED_XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  tab: '\t',
  newline: '\n',
  sol: '/',
  lpar: '(',
  rpar: ')',
};

function decodeXmlCharacterReferences(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1]?.toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED_XML_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/**
 * Validates and sanitizes uploaded company logo assets.
 * Rejects remote URLs, active scripts/event handlers, executables, and oversized dimensions.
 */
export function inspectAndSanitizeLogo(
  originalName: string,
  buffer: Buffer
): LogoGuardResult {
  const ext = path.extname(originalName).toLowerCase() as '.png' | '.jpg' | '.jpeg' | '.svg';
  if (!ALLOWED_LOGO_EXTENSIONS.includes(ext)) {
    return {
      ok: false,
      scanStatus: 'failed',
      reason: `Unsupported logo format "${ext}". Allowed: ${ALLOWED_LOGO_EXTENSIONS.join(', ')}`,
    };
  }

  if (buffer.length === 0) {
    return { ok: false, scanStatus: 'failed', reason: 'Empty logo file is not permitted' };
  }
  if (buffer.length > MAX_LOGO_BYTES) {
    return {
      ok: false,
      scanStatus: 'failed',
      reason: `Logo exceeds maximum size of ${MAX_LOGO_BYTES} bytes`,
    };
  }

  // Reject PE/ELF binary executables
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) ||
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46)
  ) {
    return { ok: false, scanStatus: 'quarantined', reason: 'Executable header detected in logo upload' };
  }

  if (ext === '.png') {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buffer.length < 24 || !buffer.subarray(0, 8).equals(pngSig)) {
      return { ok: false, scanStatus: 'failed', reason: 'Invalid PNG magic bytes' };
    }
    const dims = parsePngDimensions(buffer);
    if (!dims || dims.width === 0 || dims.height === 0) {
      return { ok: false, scanStatus: 'failed', reason: 'Corrupt PNG IHDR dimensions' };
    }
    if (dims.width > MAX_LOGO_DIMENSION_PX || dims.height > MAX_LOGO_DIMENSION_PX) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: `PNG dimensions (${dims.width}x${dims.height}) exceed ${MAX_LOGO_DIMENSION_PX}px limit`,
      };
    }
    if (!verifyPngIdatIntegrity(buffer)) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: 'Corrupt PNG image stream (invalid zlib IDAT checksum)',
      };
    }
    return {
      ok: true,
      extension: '.png',
      mimeType: 'image/png',
      sanitizedBuffer: buffer,
      widthPx: dims.width,
      heightPx: dims.height,
      scanStatus: 'clean',
    };
  }

  if (ext === '.jpg' || ext === '.jpeg') {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      return { ok: false, scanStatus: 'failed', reason: 'Invalid JPEG magic bytes' };
    }
    const dims = parseJpegDimensions(buffer);
    if (dims && (dims.width > MAX_LOGO_DIMENSION_PX || dims.height > MAX_LOGO_DIMENSION_PX)) {
      return {
        ok: false,
        scanStatus: 'failed',
        reason: `JPEG dimensions (${dims.width}x${dims.height}) exceed ${MAX_LOGO_DIMENSION_PX}px limit`,
      };
    }
    return {
      ok: true,
      extension: ext,
      mimeType: 'image/jpeg',
      sanitizedBuffer: buffer,
      widthPx: dims?.width,
      heightPx: dims?.height,
      scanStatus: 'clean',
    };
  }

  // .svg: inspect and strictly reject active content or external references.
  const svgText = buffer.toString('utf8');
  if (!/<svg[\s>]/i.test(svgText)) {
    return { ok: false, scanStatus: 'failed', reason: 'File extension is .svg but missing <svg> root element' };
  }

  // Check the text the browser will actually see: character references such as
  // "&#x6A;avascript:" or "java&Tab;script:" decode to live URLs, so patterns are matched against
  // the decoded form, and custom entity declarations are refused outright.
  const decoded = decodeXmlCharacterReferences(svgText);
  const compact = decoded.replace(/[\u0000-\u0020]+/g, '');

  const activeSvgPatterns: Array<[RegExp, string]> = [
    [/<!ENTITY/i, svgText],
    [/<script\b/i, decoded],
    [/\bon[a-z]+\s*=/i, decoded],
    [/(?:javascript|vbscript|livescript):/i, compact],
    [/data:(?!image\/(?:png|jpeg|gif|webp);base64,)/i, compact],
    [/<(?:foreignObject|iframe|object|embed|a|animate|animateTransform|animateMotion|set|handler|listener)\b/i, decoded],
    [/(?:xlink:href|href|src)=["']?(?:https?:|ftp:|\/\/|file:)/i, compact],
    [/url\(["']?(?:https?:|ftp:|\/\/|file:)/i, compact],
    [/@import/i, compact],
  ];

  for (const [pat, haystack] of activeSvgPatterns) {
    if (pat.test(haystack)) {
      return {
        ok: false,
        scanStatus: 'quarantined',
        reason: 'SVG contains prohibited active content, event handler, or external URL reference',
      };
    }
  }

  // Strip XML processing instructions / comments before saving
  const cleanedSvg = svgText
    .replace(/<\?xml[^>]*\?>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  return {
    ok: true,
    extension: '.svg',
    mimeType: 'image/svg+xml',
    sanitizedBuffer: Buffer.from(cleanedSvg, 'utf8'),
    scanStatus: 'clean',
  };
}
