/**
 * Reads the text of an AutoCAD drawing saved as DXF (the open text exchange format), on our own
 * server and without any outside library or service.
 *
 * What is read: the drawing's format and units, layer names, block (title block) names, attribute
 * values such as drawing number, title and revision, text and multiline-text labels and notes,
 * leader text, table cell text, and dimension values. Geometry (lines, arcs, hatches) is not
 * turned into text.
 *
 * DXF content is untrusted tender data: it is only parsed as text, never executed, and capped in
 * size so a large or crafted file cannot exhaust memory.
 */

import { manualReviewMarker } from './text-quality';

export interface DxfSummary {
  format: 'dxf';
  /** e.g. "AutoCAD 2018". */
  version: string | null;
  units: string | null;
  layers: number;
  textItems: number;
  attributes: number;
  dimensions: number;
  /** True when the drawing had more text than one upload reads; the rest was left out. */
  truncated: boolean;
}

export interface DxfReadResult {
  pages: Array<{ page: number; text: string }>;
  summary: DxfSummary;
}

/** The header that marks a binary DXF, which this reader does not take. */
export const BINARY_DXF_SENTINEL = 'AutoCAD Binary DXF\r\n\u001a\u0000';

const MAX_TEXT_ITEMS = 20_000;
const MAX_LAYERS_LISTED = 300;
const MAX_DIMENSIONS_LISTED = 500;
const MAX_TOTAL_CHARS = 400_000;
const PAGE_CHARS = 8_000;

const ACAD_VERSIONS: Record<string, string> = {
  AC1006: 'AutoCAD R10',
  AC1009: 'AutoCAD R11/R12',
  AC1012: 'AutoCAD R13',
  AC1014: 'AutoCAD R14',
  AC1015: 'AutoCAD 2000',
  AC1018: 'AutoCAD 2004',
  AC1021: 'AutoCAD 2007',
  AC1024: 'AutoCAD 2010',
  AC1027: 'AutoCAD 2013',
  AC1032: 'AutoCAD 2018',
};

const INSUNITS: Record<string, string> = {
  '1': 'inches',
  '2': 'feet',
  '3': 'miles',
  '4': 'millimetres',
  '5': 'centimetres',
  '6': 'metres',
  '7': 'kilometres',
};

/** DXF code pages (used before AutoCAD 2007) mapped to text decoder labels. */
const CODEPAGES: Record<string, string> = {
  ANSI_1250: 'windows-1250',
  ANSI_1251: 'windows-1251',
  ANSI_1252: 'windows-1252',
  ANSI_1253: 'windows-1253',
  ANSI_1254: 'windows-1254',
  ANSI_1255: 'windows-1255',
  ANSI_1256: 'windows-1256',
  ANSI_1257: 'windows-1257',
  ANSI_874: 'windows-874',
  ANSI_932: 'shift_jis',
  ANSI_936: 'gbk',
  ANSI_949: 'euc-kr',
  ANSI_950: 'big5',
};

export function isBinaryDxf(buf: Buffer): boolean {
  return buf.subarray(0, BINARY_DXF_SENTINEL.length).toString('latin1') === BINARY_DXF_SENTINEL;
}

/** True when the start of the file looks like an ASCII DXF: group code 0 followed by SECTION. */
export function looksLikeAsciiDxf(buf: Buffer): boolean {
  if (buf.includes(0x00)) return false;
  const head = buf.subarray(0, 4096).toString('latin1').split(/\r?\n/).map((l) => l.trim());
  let i = 0;
  // Leading comments (group code 999) are allowed.
  while (i + 1 < head.length && head[i] === '999') i += 2;
  return head[i] === '0' && head[i + 1] === 'SECTION';
}

function headerValue(latin: string, variable: string): string | null {
  const name = variable.replace(/\$/g, '\\$');
  const m = latin.match(new RegExp(`\\n\\s*9\\r?\\n${name}\\r?\\n\\s*\\d+\\r?\\n([^\\r\\n]*)`));
  return m ? m[1]!.trim() : null;
}

function decode(buf: Buffer): { text: string; version: string | null; units: string | null } {
  // The header is ASCII, so it can be read before the text encoding is known.
  const latinHead = buf.subarray(0, 64 * 1024).toString('latin1');
  const version = headerValue(latinHead, '$ACADVER');
  const units = headerValue(latinHead, '$INSUNITS');
  const codepage = headerValue(latinHead, '$DWGCODEPAGE');
  const isUnicodeEra = version !== null && version >= 'AC1021';
  let label = 'utf-8';
  if (!isUnicodeEra && codepage) label = CODEPAGES[codepage.toUpperCase()] ?? 'windows-1252';
  let text: string;
  try {
    text = new TextDecoder(label).decode(buf);
  } catch {
    text = buf.toString('latin1');
  }
  return { text, version, units };
}

const SPECIAL_CODES: Record<string, string> = { c: '⌀', d: '°', p: '±', '%': '%' };

/** Turns DXF control codes into plain text: %%d, %%c, \U+0627 and similar. */
function cleanText(raw: string): string {
  return raw
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/%%([cdp%])/gi, (_, c: string) => SPECIAL_CODES[c.toLowerCase()] ?? '')
    .replace(/%%[uok]/gi, '')
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 && ch !== '\n' && ch !== '\t' ? ' ' : ch;
    })
    .join('')
    .trim();
}

/** Removes MTEXT formatting (fonts, colours, heights, stacking) and keeps the words. */
export function cleanMText(raw: string): string {
  let s = raw.replace(/\\U\+([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  s = s
    .replace(/\\\\/g, '\uE000')
    .replace(/\\\{/g, '\uE001')
    .replace(/\\\}/g, '\uE002')
    .replace(/\\P/g, '\n')
    .replace(/\\~/g, ' ')
    .replace(/\\S([^;]*?)[\^/#]([^;]*?);/g, '$1/$2')
    .replace(/\\[fFhHwWqQtTaAcCpH][^;]*;/g, '')
    .replace(/\\[LlOoKkNn]/g, '')
    .replace(/[{}]/g, '')
    .replace(/\uE000/g, '\\')
    .replace(/\uE001/g, '{')
    .replace(/\uE002/g, '}');
  return cleanText(s)
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

interface Entity {
  type: string;
  codes: Array<[number, string]>;
}

function first(e: Entity, code: number): string | undefined {
  return e.codes.find(([c]) => c === code)?.[1];
}

function all(e: Entity, code: number): string[] {
  return e.codes.filter(([c]) => c === code).map(([, v]) => v);
}

function formatMeasurement(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

function num(e: Entity, code: number): number | null {
  const v = first(e, code);
  if (v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * The measured value of a linear or aligned dimension. AutoCAD stores it in code 42, but other
 * programs often leave that out, so it is worked out from the two points the dimension measures.
 */
function dimensionMeasurement(e: Entity): string | null {
  const stored = formatMeasurement(first(e, 42));
  if (stored) return stored;
  const x1 = num(e, 13), y1 = num(e, 23), x2 = num(e, 14), y2 = num(e, 24);
  if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
  const kind = (num(e, 70) ?? 0) & 7;
  const dx = x2 - x1;
  const dy = y2 - y1;
  let value: number;
  if (kind === 0) {
    const angle = ((num(e, 50) ?? 0) * Math.PI) / 180;
    value = Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle));
  } else if (kind === 1) {
    value = Math.hypot(dx, dy);
  } else {
    return null;
  }
  return formatMeasurement(String(value));
}

function chunk(lines: string[], title: string): string[] {
  const pages: string[] = [];
  let current = title;
  for (const line of lines) {
    if (current.length + line.length + 1 > PAGE_CHARS && current !== title) {
      pages.push(current);
      current = `${title} (continued)`;
    }
    current += `\n${line}`;
  }
  if (current !== title) pages.push(current);
  return pages;
}

export function readDxf(buf: Buffer): DxfReadResult {
  if (isBinaryDxf(buf)) throw new Error('Binary DXF is not supported. Save the drawing as an ASCII DXF.');
  const { text, version, units } = decode(buf);
  const lines = text.split(/\r?\n/);

  const layers: string[] = [];
  const layerSeen = new Set<string>();
  const blockRefs = new Map<string, number>();
  const attributes: Array<{ tag: string; value: string }> = [];
  const attrSeen = new Set<string>();
  const notesByLayer = new Map<string, string[]>();
  const noteSeen = new Set<string>();
  const dimensions: string[] = [];
  const dimSeen = new Set<string>();
  let textItems = 0;
  let totalChars = 0;
  let truncated = false;

  const addNote = (layer: string, value: string) => {
    if (!value) return;
    const key = value.toLowerCase();
    if (noteSeen.has(key)) return;
    if (textItems >= MAX_TEXT_ITEMS || totalChars + value.length > MAX_TOTAL_CHARS) {
      truncated = true;
      return;
    }
    noteSeen.add(key);
    textItems += 1;
    totalChars += value.length;
    const list = notesByLayer.get(layer) ?? [];
    list.push(value);
    notesByLayer.set(layer, list);
  };

  // Name of the block definition being read in the BLOCKS section. Dimension pictures (*D blocks)
  // repeat each dimension's text, so text inside them is skipped; the DIMENSION entity has it.
  let currentBlock = '';

  const finish = (e: Entity | null, section: string) => {
    if (!e) return;
    if (e.type === 'BLOCK') {
      currentBlock = first(e, 2) ?? '';
      return;
    }
    if (e.type === 'ENDBLK') {
      currentBlock = '';
      return;
    }
    if (section === 'BLOCKS' && /^\*D\d*$/i.test(currentBlock)) return;
    const layer = first(e, 8) ?? '0';
    switch (e.type) {
      case 'LAYER': {
        const name = first(e, 2);
        if (section === 'TABLES' && name && !layerSeen.has(name)) {
          layerSeen.add(name);
          layers.push(name);
        }
        break;
      }
      case 'TEXT':
        addNote(layer, cleanText(first(e, 1) ?? ''));
        break;
      case 'MTEXT':
        addNote(layer, cleanMText([...all(e, 3), first(e, 1) ?? ''].join('')));
        break;
      case 'MULTILEADER':
      case 'MLEADER':
        addNote(layer, cleanMText(first(e, 304) ?? ''));
        break;
      case 'ACAD_TABLE':
        for (const cell of [...all(e, 1), ...all(e, 302)]) addNote(layer, cleanMText(cell));
        break;
      case 'ATTRIB': {
        const tag = cleanText(first(e, 2) ?? '');
        const value = cleanText(first(e, 1) ?? '');
        const key = `${tag}\n${value}`;
        if (tag && value && !attrSeen.has(key) && attributes.length < MAX_TEXT_ITEMS) {
          attrSeen.add(key);
          attributes.push({ tag, value });
        }
        break;
      }
      case 'DIMENSION': {
        const measured = dimensionMeasurement(e);
        const override = cleanMText(first(e, 1) ?? '');
        let shown: string | null = measured;
        if (override && override !== '<>') {
          shown = override.includes('<>') ? override.replace('<>', measured ?? '').trim() : override;
        }
        if (shown && !dimSeen.has(shown)) {
          dimSeen.add(shown);
          dimensions.push(shown);
        }
        break;
      }
      case 'INSERT': {
        const name = first(e, 2);
        if (name && !name.startsWith('*')) blockRefs.set(name, (blockRefs.get(name) ?? 0) + 1);
        break;
      }
      default:
        break;
    }
  };

  let section = '';
  let entity: Entity | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i]!.trim(), 10);
    const value = lines[i + 1]!.replace(/\r$/, '');
    if (!Number.isFinite(code)) {
      // Out of step (a stray blank line); move on by one line to find the next pair.
      i -= 1;
      continue;
    }
    if (code === 0) {
      finish(entity, section);
      entity = null;
      const v = value.trim();
      if (v === 'SECTION') {
        const nameCode = lines[i + 2]?.trim();
        if (nameCode === '2') {
          section = (lines[i + 3] ?? '').trim();
          i += 2;
        }
      } else if (v === 'ENDSEC') {
        section = '';
      } else if (v === 'EOF') {
        break;
      } else {
        entity = { type: v, codes: [] };
      }
    } else if (entity && entity.codes.length < 10_000) {
      entity.codes.push([code, value]);
    }
  }
  finish(entity, section);

  const versionName = version ? (ACAD_VERSIONS[version] ?? version) : null;
  const unitName = units ? (INSUNITS[units] ?? null) : null;

  const overview: string[] = ['AutoCAD drawing (DXF)'];
  if (versionName) overview.push(`Format: ${versionName}`);
  if (unitName) overview.push(`Drawing units: ${unitName}`);
  if (attributes.length > 0) {
    overview.push('', 'Title block and attributes:');
    for (const a of attributes.slice(0, 500)) overview.push(`${a.tag}: ${a.value}`);
  }
  if (blockRefs.size > 0) {
    overview.push('', `Blocks used: ${[...blockRefs.keys()].slice(0, 100).join(', ')}`);
  }
  if (layers.length > 0) {
    const shown = layers.slice(0, MAX_LAYERS_LISTED);
    overview.push('', `Layers (${layers.length}): ${shown.join(', ')}${layers.length > shown.length ? ', …' : ''}`);
  }

  const noteLines: string[] = [];
  for (const [layer, notes] of notesByLayer) {
    noteLines.push(`[Layer ${layer}]`);
    noteLines.push(...notes);
  }

  const pageTexts = [overview.join('\n')];
  pageTexts.push(...chunk(noteLines, 'Drawing notes and labels'));
  if (dimensions.length > 0) {
    pageTexts.push(...chunk(dimensions.slice(0, MAX_DIMENSIONS_LISTED), 'Dimensions'));
  }
  if (truncated) {
    pageTexts.push(
      manualReviewMarker(
        pageTexts.length + 1,
        `This drawing has more text than one upload reads (${MAX_TEXT_ITEMS} labels). The rest was left out; check the drawing for further notes.`
      )
    );
  }

  return {
    pages: pageTexts.map((t, idx) => ({ page: idx + 1, text: t })),
    summary: {
      format: 'dxf',
      version: versionName,
      units: unitName,
      layers: layers.length,
      textItems,
      attributes: attributes.length,
      dimensions: dimensions.length,
      truncated,
    },
  };
}
