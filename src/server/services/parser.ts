import path from 'node:path';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { getConfig } from '../config';
import { createConfiguredOcrAdapter, type OcrAdapter } from './ocr';

export type { OcrAdapter };

export interface ParsedPage {
  page: number;
  text: string;
  requiresManualReview?: boolean;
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
  tables?: ParsedTable[];
  sheets?: ParsedSheet[];
  archiveEntries?: Array<{ name: string; result: DocumentParseResult }>;
}

const MAX_ZIP_ENTRIES = 50;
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

export async function parseDocumentBuffer(
  extension: '.pdf' | '.docx' | '.xlsx' | '.txt' | '.zip' | '.png' | '.jpg' | '.jpeg' | '.tiff',
  buffer: Buffer,
  ocrAdapter: OcrAdapter = createConfiguredOcrAdapter()
): Promise<DocumentParseResult> {
  const cfg = getConfig();

  if (extension === '.txt') {
    const text = buffer.toString('utf8').replace(/\r\n/g, '\n');
    return {
      pages: [{ page: 1, text }],
      ocrUsed: false,
    };
  }

  if (extension === '.png' || extension === '.jpg' || extension === '.jpeg' || extension === '.tiff') {
    const mimeMap: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.tiff': 'image/tiff',
    };
    const meta = ocrAdapter.extractWithMetadata
      ? await ocrAdapter.extractWithMetadata(1, buffer, mimeMap[extension])
      : {
          text: await ocrAdapter.extractScannedPage(1, buffer, mimeMap[extension]),
          confidence: 0,
          requiresManualReview: true,
          provider: ocrAdapter.name,
        };
    return {
      pages: [{ page: 1, text: meta.text, requiresManualReview: meta.requiresManualReview }],
      ocrUsed: true,
      ocrNote: `OCR adapter used: ${meta.provider}`,
      requiresManualReview: meta.requiresManualReview,
    };
  }

  if (extension === '.zip') {
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.values(zip.files).filter((f) => !f.dir);
    if (entries.length > MAX_ZIP_ENTRIES) {
      throw new Error(`ZIP archive contains ${entries.length} entries, exceeding limit of ${MAX_ZIP_ENTRIES}`);
    }

    const supportedExts = new Set(['.pdf', '.docx', '.xlsx', '.txt', '.png', '.jpg', '.jpeg', '.tiff']);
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
      const ext = path.posix.extname(normalized).toLowerCase();
      if (!supportedExts.has(ext)) continue;

      const entryBuf = await entry.async('nodebuffer');
      totalBytes += entryBuf.length;
      if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new Error(`ZIP uncompressed size exceeded ${MAX_ZIP_UNCOMPRESSED_BYTES} bytes`);
      }

      const subResult = await parseDocumentBuffer(
        ext as '.pdf' | '.docx' | '.xlsx' | '.txt' | '.png' | '.jpg' | '.jpeg' | '.tiff',
        entryBuf,
        ocrAdapter
      );
      archiveEntries.push({ name: normalized, result: subResult });
      if (subResult.ocrUsed) ocrUsed = true;
      if (subResult.requiresManualReview) requiresManualReview = true;
      if (subResult.tables) combinedTables.push(...subResult.tables);
      if (subResult.sheets) combinedSheets.push(...subResult.sheets);
      for (const p of subResult.pages) {
        combinedPages.push({
          page: pageCounter++,
          text: `[Archive File: ${normalized} | Page ${p.page}]\n${p.text}`,
          requiresManualReview: p.requiresManualReview,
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
  let requiresManualReview = false;

  for (let i = 0; i < totalPages; i++) {
    const rawPageText = (Array.isArray(pageTexts) ? pageTexts[i] : '') ?? '';
    const trimmed = rawPageText.trim();
    if (trimmed.length === 0) {
      ocrUsed = true;
      if (ocrAdapter.extractWithMetadata) {
        const meta = await ocrAdapter.extractWithMetadata(i + 1, buffer, 'application/pdf');
        if (meta.requiresManualReview) requiresManualReview = true;
        pages.push({ page: i + 1, text: meta.text, requiresManualReview: meta.requiresManualReview });
      } else {
        const ocrText = await ocrAdapter.extractScannedPage(i + 1, buffer);
        requiresManualReview = true;
        pages.push({ page: i + 1, text: ocrText, requiresManualReview: true });
      }
    } else {
      pages.push({ page: i + 1, text: trimmed });
    }
  }

  return {
    pages,
    ocrUsed,
    ocrNote: ocrUsed ? `OCR adapter used: ${ocrAdapter.name}` : undefined,
    requiresManualReview,
  };
}
