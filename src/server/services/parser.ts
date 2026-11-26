import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { getConfig } from '../config';

export interface ParsedPage {
  page: number;
  text: string;
}

export interface DocumentParseResult {
  pages: ParsedPage[];
  ocrUsed: boolean;
  ocrNote?: string;
}

export interface OcrAdapter {
  readonly name: string;
  extractScannedPage(pageNumber: number, pdfBuffer: Buffer): Promise<string>;
}

const demoOcrFallbackAdapter: OcrAdapter = {
  name: 'demo-ocr-fallback',
  async extractScannedPage(pageNumber: number): Promise<string> {
    return `[OCR_FALLBACK page=${pageNumber}] Scanned image page detected; external OCR provider not configured. Please verify or transcribe manually.`;
  },
};

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export async function parseDocumentBuffer(
  extension: '.pdf' | '.docx' | '.xlsx' | '.txt',
  buffer: Buffer,
  ocrAdapter: OcrAdapter = demoOcrFallbackAdapter
): Promise<DocumentParseResult> {
  const cfg = getConfig();

  if (extension === '.txt') {
    const text = buffer.toString('utf8').replace(/\r\n/g, '\n');
    return {
      pages: [{ page: 1, text }],
      ocrUsed: false,
    };
  }

  if (extension === '.docx') {
    const zip = await JSZip.loadAsync(buffer);
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (!docXml) {
      throw new Error('DOCX archive missing word/document.xml');
    }
    const paragraphs = docXml
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, ' ')
      .split('\n')
      .map((line) => decodeXmlEntities(line).replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const joined = paragraphs.join('\n');
    return {
      pages: [{ page: 1, text: joined || '[Empty DOCX document]' }],
      ocrUsed: false,
    };
  }

  if (extension === '.xlsx') {
    const workbook = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await workbook.xlsx.load(buffer as any);
    const pages: ParsedPage[] = [];
    workbook.eachSheet((sheet, sheetIndex) => {
      const lines: string[] = [`Sheet: ${sheet.name}`];
      sheet.eachRow((row, rowNumber) => {
        const vals = Array.isArray(row.values)
          ? row.values.slice(1).map((v) => (v === null || v === undefined ? '' : String(v)))
          : [];
        if (vals.some((v) => v.trim().length > 0)) {
          lines.push(`Row ${rowNumber}: ${vals.join(' | ')}`);
        }
      });
      pages.push({ page: sheetIndex, text: lines.join('\n') });
    });
    return {
      pages: pages.length > 0 ? pages : [{ page: 1, text: '[Empty XLSX workbook]' }],
      ocrUsed: false,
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

  for (let i = 0; i < totalPages; i++) {
    const rawPageText = (Array.isArray(pageTexts) ? pageTexts[i] : '') ?? '';
    const trimmed = rawPageText.trim();
    if (trimmed.length === 0) {
      ocrUsed = true;
      const ocrText = await ocrAdapter.extractScannedPage(i + 1, buffer);
      pages.push({ page: i + 1, text: ocrText });
    } else {
      pages.push({ page: i + 1, text: trimmed });
    }
  }

  return {
    pages,
    ocrUsed,
    ocrNote: ocrUsed ? `OCR adapter used: ${ocrAdapter.name}` : undefined,
  };
}
