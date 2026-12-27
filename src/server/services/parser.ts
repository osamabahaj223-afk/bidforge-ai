import path from 'node:path';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { getConfig } from '../config';
import { isArchiveJunk } from '../security/file-guard';
import { readDxf, type DxfSummary } from './cad-dxf';
import { convertDwg, type DwgConverter } from './cad-dwg';
import { createConfiguredOcrAdapter, type OcrAdapter, type OcrPageResult } from './ocr';
import {
  assessTextQuality,
  isManualReviewMarker,
  manualReviewMarker,
  type PageTextQuality,
} from './text-quality';

export type { OcrAdapter };

export interface ParsedPage {
  page: number;
  text: string;
  requiresManualReview?: boolean;
  /** Where the text came from: the file's own text, OCR, or nothing usable (manual review). */
  source?: 'text-layer' | 'ocr' | 'none';
  /** good: usable; low: OCR was unsure, check against the original; unreadable: no usable text. */
  quality?: PageTextQuality;
  /** 0..1, for pages read with OCR. */
  ocrConfidence?: number;
  ocrProvider?: string;
  /** Main script of the page text: arabic, latin, mixed or none. */
  language?: string;
  note?: string;
}

/** What OCR did for one file, for the upload notice and the file list. */
export interface OcrSummary {
  provider: string;
  ocrPages: number;
  lowConfidencePages: number[];
  unreadablePages: number[];
  /** Scanned pages beyond MAX_OCR_PAGES, left for manual review. */
  pagesOverLimit: number;
}

export interface ParsedTable {
  source: string;
  headers: string[];
  rows: string[][];
}

export interface ParsedSheetCell {
  address: string;
  row: number;
  col: number;
  text: string;
  formula?: string;
  numFmt?: string;
}

export interface ParsedSheetRow {
  rowNumber: number;
  cells: ParsedSheetCell[];
}

export interface ParsedSheet {
  name: string;
  hidden: boolean;
  merges: string[];
  rows: ParsedSheetRow[];
}

export interface DocumentParseResult {
  pages: ParsedPage[];
  ocrUsed: boolean;
  ocrNote?: string;
  requiresManualReview?: boolean;
  ocr?: OcrSummary;
  tables?: ParsedTable[];
  sheets?: ParsedSheet[];
  archiveEntries?: Array<{ name: string; result: DocumentParseResult }>;
  /** For AutoCAD drawings: what was read (layers, labels, dimensions). */
  cad?: Omit<DxfSummary, 'format'> & { format: 'dxf' | 'dwg' };
}

export type ParseExtension =
  | '.pdf'
  | '.docx'
  | '.xlsx'
  | '.txt'
  | '.csv'
  | '.pptx'
  | '.zip'
  | '.png'
  | '.jpg'
  | '.jpeg'
  | '.webp'
  | '.tiff'
  | '.dxf'
  | '.dwg';

export interface ParseOptions {
  /** Converts DWG to DXF. Defaults to the LibreDWG reader the server has switched on (DWG_READER). */
  dwgConverter?: DwgConverter;
}

const MAX_ZIP_ENTRIES = 50;
const MAX_STORED_TABLES = 200;
const MAX_STORED_TABLE_ROWS = 2000;

/**
 * Tables kept with a source file (`source_files.tables_json`). Large workbooks are capped by
 * table and row count; the cap is recorded so nothing is cut without saying so.
 */
export function serializeTables(tables: ParsedTable[] | undefined): string | null {
  if (!tables || tables.length === 0) return null;
  let truncated = tables.length > MAX_STORED_TABLES;
  const kept = tables.slice(0, MAX_STORED_TABLES).map((t) => {
    if (t.rows.length > MAX_STORED_TABLE_ROWS) truncated = true;
    return { source: t.source, headers: t.headers, rows: t.rows.slice(0, MAX_STORED_TABLE_ROWS) };
  });
  return JSON.stringify({ tables: kept, truncated });
}

/**
 * RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. A semicolon
 * file (common in Arabic and European Excel exports) is read with ';' when it has more of them
 * than commas on the first line.
 */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.slice(0, clean.indexOf('\n') === -1 ? clean.length : clean.indexOf('\n'));
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim().length > 0)) rows.push(row.map((c) => c.trim()));
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim().length > 0)) rows.push(row.map((c) => c.trim()));
  return rows;
}

function slideNumber(name: string): number {
  return Number(/slide(\d+)\.xml$/.exec(name)?.[1] ?? 0);
}
const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;

/**
 * ExcelJS returns objects for rich text, formulas, hyperlinks and errors. String() on those gives
 * "[object Object]" and the requirement in that cell is lost, so each shape is unwrapped.
 */
function cellValueToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== 'object') return String(value);
  const v = value as {
    richText?: Array<{ text?: string }>;
    text?: unknown;
    result?: unknown;
    hyperlink?: string;
    error?: string;
    formula?: string;
    sharedFormula?: string;
  };
  if (Array.isArray(v.richText)) return v.richText.map((r) => r.text ?? '').join('');
  if (v.result !== undefined) return cellValueToText(v.result);
  if (v.text !== undefined) return cellValueToText(v.text);
  if (typeof v.error === 'string') return '';
  if (typeof v.formula === 'string' || typeof v.sharedFormula === 'string') return '';
  return '';
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripXmlTagsToText(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDocxTablesAndParagraphs(docXml: string): { lines: string[]; tables: ParsedTable[] } {
  const lines: string[] = [];
  const tables: ParsedTable[] = [];

  // Match top-level <w:tbl>...</w:tbl> or <w:p>...</w:p> blocks in body order
  const blockRegex = /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g;
  const matches = docXml.match(blockRegex) ?? [];

  let tableIdx = 0;
  for (const block of matches) {
    if (block.startsWith('<w:tbl')) {
      tableIdx += 1;
      const rowMatches = block.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) ?? [];
      const parsedRows: string[][] = [];
      for (const rowXml of rowMatches) {
        const cellMatches = rowXml.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) ?? [];
        const cells = cellMatches.map((cellXml) => {
          const pMatches = cellXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [cellXml];
          return pMatches.map(stripXmlTagsToText).filter(Boolean).join(' ').trim();
        });
        if (cells.some((c) => c.length > 0)) {
          parsedRows.push(cells);
          lines.push(cells.join(' | '));
        }
      }
      if (parsedRows.length > 0) {
        tables.push({
          source: `docx:table-${tableIdx}`,
          headers: parsedRows[0] ?? [],
          rows: parsedRows.slice(1),
        });
      }
    } else {
      const styleMatch = block.match(/<w:pStyle\s+w:val="([^"]+)"/);
      const styleVal = styleMatch?.[1] ?? '';
      const text = stripXmlTagsToText(block);
      if (text) {
        if (styleVal && /^Heading(\d)$/i.test(styleVal)) {
          const level = Number(styleVal.replace(/\D/g, '')) || 2;
          lines.push(`${'#'.repeat(Math.min(level, 4))} ${text}`);
        } else {
          lines.push(text);
        }
      }
    }
  }

  return { lines, tables };
}

async function readPageWithOcr(
  adapter: OcrAdapter,
  pageNumber: number,
  buffer: Buffer,
  mimeType: string
): Promise<ParsedPage> {
  const meta: OcrPageResult = adapter.extractWithMetadata
    ? await adapter.extractWithMetadata(pageNumber, buffer, mimeType)
    : {
        text: await adapter.extractScannedPage(pageNumber, buffer, mimeType),
        confidence: 0,
        requiresManualReview: true,
        provider: adapter.name,
      };
  const base = { page: pageNumber, ocrConfidence: meta.confidence, ocrProvider: meta.provider, note: meta.note };
  if (isManualReviewMarker(meta.text)) {
    return { ...base, text: meta.text.trim(), requiresManualReview: true, source: 'none', quality: 'unreadable' };
  }
  // Every engine's output gets the same check, so garbled or near-empty OCR text never reaches
  // the requirement extractor or the agents as if it were real tender wording.
  const q = assessTextQuality(meta.text);
  if (!q.usable) {
    return {
      ...base,
      text: manualReviewMarker(pageNumber, `OCR text was not usable (${q.problems.join(', ')}). Check the original page and transcribe it by hand.`),
      requiresManualReview: true,
      source: 'none',
      quality: 'unreadable',
    };
  }
  const low = meta.requiresManualReview;
  return { ...base, text: q.text, requiresManualReview: low, source: 'ocr', quality: low ? 'low' : 'good', language: meta.language };
}

function summarizeOcr(pages: ParsedPage[], provider: string, pagesOverLimit: number): OcrSummary | undefined {
  const ocrTried = pages.filter((p) => p.source === 'ocr' || p.ocrProvider);
  if (ocrTried.length === 0 && pagesOverLimit === 0) return undefined;
  return {
    provider: ocrTried.find((p) => p.ocrProvider)?.ocrProvider ?? provider,
    ocrPages: pages.filter((p) => p.source === 'ocr').length,
    lowConfidencePages: pages.filter((p) => p.quality === 'low').map((p) => p.page),
    unreadablePages: pages.filter((p) => p.quality === 'unreadable').map((p) => p.page),
    pagesOverLimit,
  };
}

function ocrNoteFor(summary: OcrSummary | undefined): string | undefined {
  if (!summary) return undefined;
  return `OCR adapter used: ${summary.provider}`;
}

function cadResult(dxf: Buffer, format: 'dxf' | 'dwg'): DocumentParseResult {
  const read = readDxf(dxf);
  return {
    pages: read.pages.map((p): ParsedPage =>
      isManualReviewMarker(p.text)
        ? { ...p, source: 'none', quality: 'unreadable', requiresManualReview: true }
        : { ...p, source: 'text-layer', quality: 'good' }
    ),
    ocrUsed: false,
    cad: { ...read.summary, format },
    requiresManualReview: read.summary.truncated,
  };
}

export async function parseDocumentBuffer(
  extension: ParseExtension,
  buffer: Buffer,
  ocrAdapter: OcrAdapter = createConfiguredOcrAdapter(),
  options: ParseOptions = {}
): Promise<DocumentParseResult> {
  const cfg = getConfig();

  if (extension === '.dxf') return cadResult(buffer, 'dxf');

  if (extension === '.dwg') {
    const convert = options.dwgConverter ?? convertDwg;
    return cadResult(await convert(buffer), 'dwg');
  }

  if (extension === '.txt') {
    const text = buffer.toString('utf8').replace(/\r\n/g, '\n');
    return {
      pages: [{ page: 1, text }],
      ocrUsed: false,
    };
  }

  if (extension === '.csv') {
    const rows = parseCsv(buffer.toString('utf8'));
    const lines = ['Sheet: CSV', ...rows.map((r, i) => `Row ${i + 1}: ${r.join(' | ')}`)];
    return {
      pages: [{ page: 1, text: rows.length > 0 ? lines.join('\n') : '[Empty CSV file]', source: 'text-layer', quality: 'good' }],
      ocrUsed: false,
      tables: rows.length > 0 ? [{ source: 'csv', headers: rows[0] ?? [], rows: rows.slice(1) }] : [],
    };
  }

  if (extension === '.pptx') {
    const zip = await JSZip.loadAsync(buffer);
    const slideNames = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => slideNumber(a) - slideNumber(b));
    const pages: ParsedPage[] = [];
    const tables: ParsedTable[] = [];
    for (const name of slideNames) {
      const xml = (await zip.file(name)?.async('string')) ?? '';
      const n = slideNumber(name);
      // Each paragraph <a:p> is one line; its runs <a:t> are joined.
      const paragraphs = (xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [])
        .map((p) => decodeXmlEntities((p.match(/<a:t>([\s\S]*?)<\/a:t>/g) ?? []).map((t) => t.replace(/<\/?a:t>/g, '')).join('')).trim())
        .filter(Boolean);
      for (const [ti, tbl] of (xml.match(/<a:tbl\b[\s\S]*?<\/a:tbl>/g) ?? []).entries()) {
        const rows = (tbl.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) ?? []).map((tr) =>
          (tr.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) ?? []).map((tc) =>
            decodeXmlEntities((tc.match(/<a:t>([\s\S]*?)<\/a:t>/g) ?? []).map((t) => t.replace(/<\/?a:t>/g, '')).join(' ')).trim()
          )
        );
        if (rows.length > 0) tables.push({ source: `pptx:slide-${n}-table-${ti + 1}`, headers: rows[0] ?? [], rows: rows.slice(1) });
      }
      pages.push({
        page: n || pages.length + 1,
        text: paragraphs.length > 0 ? `[Slide ${n}]\n${paragraphs.join('\n')}` : `[Slide ${n}: no text]`,
        source: 'text-layer',
        quality: paragraphs.length > 0 ? 'good' : 'unreadable',
      });
    }
    return {
      pages: pages.length > 0 ? pages : [{ page: 1, text: '[Empty PPTX presentation]' }],
      ocrUsed: false,
      tables,
    };
  }

  if (extension === '.png' || extension === '.jpg' || extension === '.jpeg' || extension === '.webp' || extension === '.tiff') {
    const mimeMap: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.tiff': 'image/tiff',
    };
    const page = await readPageWithOcr(ocrAdapter, 1, buffer, mimeMap[extension]!);
    const ocr = summarizeOcr([page], ocrAdapter.name, 0);
    return {
      pages: [page],
      ocrUsed: true,
      ocrNote: ocrNoteFor(ocr),
      ocr,
      requiresManualReview: Boolean(page.requiresManualReview),
    };
  }

  if (extension === '.zip') {
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.values(zip.files).filter((f) => !f.dir);
    if (entries.length > MAX_ZIP_ENTRIES) {
      throw new Error(`ZIP archive contains ${entries.length} entries, exceeding limit of ${MAX_ZIP_ENTRIES}`);
    }

    // DWG inside an archive is skipped: it needs the optional converter and is uploaded on its own.
    const supportedExts = new Set(['.pdf', '.docx', '.xlsx', '.txt', '.csv', '.pptx', '.png', '.jpg', '.jpeg', '.webp', '.tiff', '.dxf']);
    const archiveEntries: Array<{ name: string; result: DocumentParseResult }> = [];
    const combinedPages: ParsedPage[] = [];
    const combinedTables: ParsedTable[] = [];
    const combinedSheets: ParsedSheet[] = [];
    let totalBytes = 0;
    let pageCounter = 1;
    let ocrUsed = false;
    let requiresManualReview = false;

    for (const entry of entries) {
      // Zip-slip path traversal protection
      const rawName = entry.name.replace(/\\/g, '/');
      const normalized = path.posix.normalize(rawName);
      if (rawName.includes('..') || rawName.startsWith('/') || normalized.startsWith('../') || path.posix.isAbsolute(normalized)) {
        continue;
      }
      if (isArchiveJunk(normalized)) continue;
      const ext = path.posix.extname(normalized).toLowerCase();
      if (!supportedExts.has(ext)) continue;

      const entryBuf = await entry.async('nodebuffer');
      totalBytes += entryBuf.length;
      if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new Error(`ZIP uncompressed size exceeded ${MAX_ZIP_UNCOMPRESSED_BYTES} bytes`);
      }

      const subResult = await parseDocumentBuffer(ext as ParseExtension, entryBuf, ocrAdapter, options);
      archiveEntries.push({ name: normalized, result: subResult });
      if (subResult.ocrUsed) ocrUsed = true;
      if (subResult.requiresManualReview) requiresManualReview = true;
      if (subResult.tables) combinedTables.push(...subResult.tables);
      if (subResult.sheets) combinedSheets.push(...subResult.sheets);
      for (const p of subResult.pages) {
        const archivePage = pageCounter++;
        combinedPages.push({
          ...p,
          page: archivePage,
          // A page with no usable text keeps its marker first, so every reader still skips it.
          text: isManualReviewMarker(p.text)
            ? `${manualReviewMarker(archivePage, `(${normalized}, page ${p.page})`)} ${p.text.replace(/^\[MANUAL_REVIEW_REQUIRED page=\d+\]\s*/, '')}`
            : `[Archive File: ${normalized} | Page ${p.page}]\n${p.text}`,
        });
      }
    }

    return {
      pages: combinedPages.length > 0 ? combinedPages : [{ page: 1, text: '[Empty or unsupported ZIP package]' }],
      ocrUsed,
      requiresManualReview,
      tables: combinedTables,
      sheets: combinedSheets,
      archiveEntries,
    };
  }

  if (extension === '.docx') {
    const zip = await JSZip.loadAsync(buffer);
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (!docXml) {
      throw new Error('DOCX archive missing word/document.xml');
    }

    const { lines, tables } = extractDocxTablesAndParagraphs(docXml);

    // Also inspect headers & footers if present
    const headerFooterFiles = Object.keys(zip.files).filter((k) =>
      /^word\/(header|footer)\d*\.xml$/.test(k)
    );
    const hfLines: string[] = [];
    for (const hf of headerFooterFiles) {
      const hfXml = await zip.file(hf)?.async('string');
      if (hfXml) {
        const hfText = stripXmlTagsToText(hfXml);
        if (hfText) hfLines.push(`[${path.posix.basename(hf, '.xml')}] ${hfText}`);
      }
    }

    const allLines = [...hfLines, ...lines];
    const joined = allLines.join('\n');
    return {
      pages: [{ page: 1, text: joined || '[Empty DOCX document]' }],
      ocrUsed: false,
      tables,
    };
  }

  if (extension === '.xlsx') {
    const workbook = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await workbook.xlsx.load(buffer as any);
    const pages: ParsedPage[] = [];
    const sheets: ParsedSheet[] = [];
    const tables: ParsedTable[] = [];

    workbook.eachSheet((sheet, sheetIndex) => {
      const hidden = sheet.state !== 'visible';
      const merges = Array.isArray(sheet.model?.merges) ? [...sheet.model.merges] : [];
      const lines: string[] = [`Sheet: ${sheet.name}${hidden ? ' (hidden)' : ''}`];
      const parsedRows: ParsedSheetRow[] = [];
      const tableRows: string[][] = [];

      sheet.eachRow((row, rowNumber) => {
        const cells: ParsedSheetCell[] = [];
        const rowTexts: string[] = [];
        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          // ExcelJS gives every cell of a merged range the value of its top-left cell. Reading them all
          // repeated a merged note once per column ("DISCLAIMER: … | DISCLAIMER: …"), so only the
          // top-left cell keeps the text; the range itself is still listed in `merges`.
          if (cell.isMerged && cell.master && cell.master.address !== cell.address) return;
          const text = cellValueToText(cell.value).trim();
          const valObj = cell.value as { formula?: string } | null;
          const formula =
            valObj && typeof valObj === 'object' && typeof valObj.formula === 'string'
              ? valObj.formula
              : undefined;
          cells.push({
            address: cell.address,
            row: rowNumber,
            col: colNumber,
            text,
            formula,
            numFmt: typeof cell.numFmt === 'string' ? cell.numFmt : undefined,
          });
        });

        const maxCol = cells.reduce((m, c) => Math.max(m, c.col), 0);
        for (let c = 1; c <= maxCol; c++) {
          const found = cells.find((x) => x.col === c);
          rowTexts.push(found ? found.text : '');
        }

        if (rowTexts.some((v) => v.length > 0)) {
          parsedRows.push({ rowNumber, cells });
          tableRows.push(rowTexts);
          lines.push(`Row ${rowNumber}: ${rowTexts.join(' | ')}`);
        }
      });

      sheets.push({ name: sheet.name, hidden, merges, rows: parsedRows });
      if (tableRows.length > 0 && !hidden) {
        tables.push({
          source: `xlsx:${sheet.name}`,
          headers: tableRows[0] ?? [],
          rows: tableRows.slice(1),
        });
      }
      pages.push({ page: sheetIndex, text: lines.join('\n') });
    });

    return {
      pages: pages.length > 0 ? pages : [{ page: 1, text: '[Empty XLSX workbook]' }],
      ocrUsed: false,
      sheets,
      tables,
    };
  }

  // PDF extraction via unpdf
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const totalPages = pdf.numPages;

  if (totalPages > cfg.maxPdfPages) {
    throw new Error(`PDF has ${totalPages} pages, exceeding limit of ${cfg.maxPdfPages}`);
  }

  const { text: pageTexts } = await extractText(pdf, { mergePages: false });
  const pages: ParsedPage[] = [];
  let ocrUsed = false;
  let ocrCount = 0;
  let pagesOverLimit = 0;

  for (let i = 0; i < totalPages; i++) {
    const pageNumber = i + 1;
    const rawPageText = (Array.isArray(pageTexts) ? pageTexts[i] : '') ?? '';
    const layer = assessTextQuality(rawPageText);
    if (layer.usable) {
      pages.push({ page: pageNumber, text: layer.text, source: 'text-layer', quality: 'good' });
      continue;
    }

    // Scanned page, or a text layer that is broken or holds only a stamp or page number.
    if (ocrCount >= cfg.maxOcrPages) {
      pagesOverLimit += 1;
      pages.push({
        page: pageNumber,
        text: manualReviewMarker(
          pageNumber,
          `This file has more than ${cfg.maxOcrPages} scanned pages, the most read with OCR at once. Split the file or transcribe this page by hand.`
        ),
        requiresManualReview: true,
        source: 'none',
        quality: 'unreadable',
      });
      continue;
    }
    ocrUsed = true;
    ocrCount += 1;
    pages.push(await readPageWithOcr(ocrAdapter, pageNumber, buffer, 'application/pdf'));
  }

  const ocr = summarizeOcr(pages, ocrAdapter.name, pagesOverLimit);
  return {
    pages,
    ocrUsed,
    ocrNote: ocrNoteFor(ocr),
    ocr,
    requiresManualReview: pages.some((p) => p.requiresManualReview),
  };
}
