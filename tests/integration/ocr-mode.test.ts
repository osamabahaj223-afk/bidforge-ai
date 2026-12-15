import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as processFile } from '@/app/api/bids/[id]/files/[fileId]/process/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { inspectUploadedFile } from '@/server/security/file-guard';
import { readImageInfo } from '@/server/security/image-info';
import type { OcrAdapter, OcrPageResult } from '@/server/services/ocr';
import { confidenceFromTsv, tesseractMathMode } from '@/server/services/ocr-local';
import { parseDocumentBuffer } from '@/server/services/parser';
import { assessTextQuality, isManualReviewMarker, normalizeExtractedText } from '@/server/services/text-quality';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

const FIXTURES = path.resolve(__dirname, '../fixtures/ocr');
const scanPng = fs.readFileSync(path.join(FIXTURES, 'scanned-arabic-page.png'));
const scanPdf = fs.readFileSync(path.join(FIXTURES, 'scanned-tender.pdf'));

function hasTool(bin: string, args: string[]): boolean {
  try {
    execFileSync(bin, args, { stdio: 'pipe' });
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ENOENT' && bin === 'pdftoppm';
  }
}
const tesseractLangs = (() => {
  try {
    return execFileSync('tesseract', ['--list-langs'], { stdio: 'pipe' }).toString();
  } catch {
    return '';
  }
})();
/** Real OCR runs where Tesseract with Arabic data and Poppler are installed (CI installs them). */
const realOcr = /\bara\b/.test(tesseractLangs) && hasTool('pdftoppm', ['-v']);
if (!realOcr && process.env.CI) throw new Error('CI must install tesseract-ocr-ara and poppler-utils for the OCR tests');

/** An OCR engine that returns fixed answers, so the page checks can be tested without Tesseract. */
function fakeOcr(answer: (page: number) => Partial<OcrPageResult>): OcrAdapter & { calls: number[] } {
  const calls: number[] = [];
  return {
    name: 'fake-ocr',
    calls,
    async extractWithMetadata(page: number) {
      calls.push(page);
      return { text: '', confidence: 0.9, requiresManualReview: false, provider: 'fake-ocr', ...answer(page) };
    },
    async extractScannedPage() {
      return '';
    },
  };
}

describe('page text checks', () => {
  it('turns Arabic presentation forms into ordinary letters', () => {
    // "يجب" written with presentation forms, as many Arabic PDFs store it.
    expect(normalizeExtractedText('ﻳﺠﺐ')).toBe('يجب');
  });

  it('refuses empty, near-empty and garbled text', () => {
    expect(assessTextQuality('').usable).toBe(false);
    expect(assessTextQuality('  12  ').problems).toContain('too little text');
    expect(assessTextQuality('�� abc def ghi jkl mno pqr stu').problems).toContain('broken characters');
    expect(assessTextQuality('(cid:12)(cid:13)(cid:14)(cid:15)(cid:16)(cid:17) word').usable).toBe(false);
    expect(assessTextQuality('يجب على المتنافس تقديم الضمان الابتدائي مع العرض').usable).toBe(true);
  });

  it('reads word confidences from Tesseract TSV output', () => {
    const tsv = [
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
      '5\t1\t1\t1\t1\t1\t0\t0\t10\t10\t90\tabcd',
      '5\t1\t1\t1\t1\t2\t0\t0\t10\t10\t50\tab',
      '4\t1\t1\t1\t1\t0\t0\t0\t10\t10\t-1\t',
    ].join('\n');
    expect(confidenceFromTsv(tsv)).toBeCloseTo((90 * 4 + 50 * 2) / 6 / 100, 3);
  });
});

describe('Tesseract maths setting', () => {
  it('uses the same plain maths on every machine unless told otherwise', () => {
    expect(tesseractMathMode(undefined)).toBe('generic');
    expect(tesseractMathMode('')).toBe('generic');
    expect(tesseractMathMode('AUTO')).toBe('auto');
    expect(tesseractMathMode('avx2')).toBe('avx2');
    expect(tesseractMathMode('dotproduct=auto -c x=1')).toBe('generic');
  });
});

describe('image uploads', () => {
  it('accepts a real PNG scan and reads its size from the header', async () => {
    expect(readImageInfo(scanPng)).toEqual({ format: 'png', width: 1654, height: 2339 });
    const guard = await inspectUploadedFile('etimad-screenshot.png', scanPng);
    expect(guard.ok).toBe(true);
    expect(guard.detectedMime).toBe('image/png');
  });

  it('refuses an image whose content does not match its name', async () => {
    const guard = await inspectUploadedFile('photo.jpg', scanPng);
    expect(guard.ok).toBe(false);
    const fake = await inspectUploadedFile('scan.png', Buffer.from('not really an image at all'));
    expect(fake.ok).toBe(false);
  });

  it('refuses an image too large to decode safely', async () => {
    const huge = Buffer.from(scanPng);
    huge.writeUInt32BE(30_000, 16);
    huge.writeUInt32BE(30_000, 20);
    const guard = await inspectUploadedFile('huge.png', huge);
    expect(guard.ok).toBe(false);
    expect(guard.reason).toMatch(/pixels/);
  });
});

describe('scanned PDF pages (fake OCR engine)', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('keeps the text layer, OCRs only pages without usable text and keeps page numbers', async () => {
    const ocr = fakeOcr((page) => ({ text: `يجب على المورد تقديم شهادة الضمان للصفحة ${page}`, confidence: 0.93 }));
    const parsed = await parseDocumentBuffer('.pdf', scanPdf, ocr);
    expect(ocr.calls).toEqual([2, 3]);
    expect(parsed.pages.map((p) => [p.page, p.source, p.quality])).toEqual([
      [1, 'text-layer', 'good'],
      [2, 'ocr', 'good'],
      [3, 'ocr', 'good'],
    ]);
    expect(parsed.pages[1]!.ocrConfidence).toBe(0.93);
    expect(parsed.ocr).toMatchObject({ ocrPages: 2, unreadablePages: [], lowConfidencePages: [] });
  });

  it('never passes garbled or empty OCR text on as tender text', async () => {
    const ocr = fakeOcr((page) =>
      page === 2 ? { text: '��� ### !!! ...', confidence: 0.8 } : { text: '   ', confidence: 0.1 }
    );
    const parsed = await parseDocumentBuffer('.pdf', scanPdf, ocr);
    for (const p of parsed.pages.slice(1)) {
      expect(p.quality).toBe('unreadable');
      expect(isManualReviewMarker(p.text)).toBe(true);
      expect(p.text).toContain(`page=${p.page}`);
    }
    expect(parsed.ocr?.unreadablePages).toEqual([2, 3]);
    expect(parsed.requiresManualReview).toBe(true);
  });

  it('keeps unsure OCR text but marks it for checking', async () => {
    const ocr = fakeOcr(() => ({ text: 'The supplier shall install the racks on site.', confidence: 0.41, requiresManualReview: true }));
    const parsed = await parseDocumentBuffer('.pdf', scanPdf, ocr);
    expect(parsed.pages[1]).toMatchObject({ quality: 'low', requiresManualReview: true, ocrConfidence: 0.41 });
    expect(parsed.ocr?.lowConfidencePages).toEqual([2, 3]);
  });

  it('stops at MAX_OCR_PAGES and marks the rest for manual review', async () => {
    process.env.MAX_OCR_PAGES = '1';
    const ocr = fakeOcr(() => ({ text: 'The supplier shall install the racks on site.' }));
    const parsed = await parseDocumentBuffer('.pdf', scanPdf, ocr);
    expect(ocr.calls).toEqual([2]);
    expect(parsed.pages[2]!.quality).toBe('unreadable');
    expect(parsed.ocr?.pagesOverLimit).toBe(1);
  });
});

describe.skipIf(!realOcr)('local Tesseract OCR (Arabic + English)', () => {
  const env = { ...process.env };
  beforeEach(() => {
    delete process.env.OCR_ENDPOINT_URL;
    delete process.env.OCR_PROVIDER;
    delete process.env.GEMINI_API_KEY;
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('reads Arabic and English from a scanned image', async () => {
    const parsed = await parseDocumentBuffer('.png', scanPng);
    const page = parsed.pages[0]!;
    expect(page.source).toBe('ocr');
    expect(page.ocrProvider).toBe('local-tesseract');
    // With the default OCR_TESSERACT_MATH=generic every machine runs the same maths, so every line must
    // come out, on a laptop and in CI alike.
    const lines = [
      'كراسة الشروط والمواصفات',
      'منافسة رقم 2026-14',
      'يجب على المتنافس تقديم الضمان الابتدائي',
      'يلتزم المورد بتسليم الأجهزة خلال 30 يوما',
      'Supply of network equipment',
      'The supplier shall provide on-site training.',
    ];
    for (const line of lines) expect(page.text, `read: ${page.text}`).toContain(line);
    expect(page.ocrConfidence).toBeGreaterThan(0.6);
    expect(page.language).toBe('mixed');
  }, 120_000);

  it('reads the scanned page of a PDF and marks the blank scan for manual review', async () => {
    const parsed = await parseDocumentBuffer('.pdf', scanPdf);
    expect(parsed.pages[0]!.source).toBe('text-layer');
    expect(parsed.pages[1]!.source).toBe('ocr');
    expect(parsed.pages[1]!.text).toContain('يلتزم المورد بتسليم الأجهزة');
    expect(parsed.pages[2]!.quality).toBe('unreadable');
    expect(parsed.ocr).toMatchObject({ provider: 'local-tesseract', ocrPages: 1, unreadablePages: [3] });
  }, 180_000);
});

describe.skipIf(!realOcr)('upload a scanned tender end to end', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  const env = { ...process.env };
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
    delete process.env.OCR_ENDPOINT_URL;
    delete process.env.OCR_PROVIDER;
    delete process.env.GEMINI_API_KEY;
  });
  afterEach(async () => {
    await ctx.cleanup();
    process.env = { ...env };
  });

  it('finds Arabic requirements on scanned pages and leaves the blank page out', async () => {
    const bidId = 'bid_demo_riyadh_01';
    const fd = new FormData();
    fd.append('file', new File([scanPdf], 'scanned-tender.pdf', { type: 'application/pdf' }));
    const up = await uploadFile(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${bidId}/files`, userId: 'usr_owner_a', tenantId: 'ten_demo_riyadh', formData: fd }),
      { params: Promise.resolve({ id: bidId }) }
    );
    expect(up.status).toBe(201);
    const fileId = (await up.json()).file.id as string;

    const res = await processFile(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${bidId}/files/${fileId}/process`, userId: 'usr_owner_a', tenantId: 'ten_demo_riyadh', method: 'POST' }),
      { params: Promise.resolve({ id: bidId, fileId }) }
    );
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.ocr).toMatchObject({ ocrPages: 1, unreadablePages: [3] });

    const reqs = await ctx.db.query<{ text: string; location_page: number; mandatory: unknown }>(
      `SELECT text, location_page, mandatory FROM extracted_requirements WHERE source_file_id = ? ORDER BY location_page`,
      [fileId]
    );
    expect(reqs.some((r) => r.location_page === 1 && /warranty/.test(r.text))).toBe(true);
    const arabic = reqs.filter((r) => r.location_page === 2);
    for (const phrase of ['الضمان الابتدائي', 'بتسليم الأجهزة']) {
      expect(
        arabic.some((r) => r.text.includes(phrase) && Number(r.mandatory) === 1),
        JSON.stringify(arabic)
      ).toBe(true);
    }
    expect(reqs.some((r) => r.location_page === 3)).toBe(false);

    const detail = await getBidDetail(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${bidId}`, userId: 'usr_owner_a', tenantId: 'ten_demo_riyadh', method: 'GET' }),
      { params: Promise.resolve({ id: bidId }) }
    );
    const files = (await detail.json()).sourceFiles as Array<{ id: string; ocr_summary: unknown; extracted_pages_json?: unknown }>;
    const row = files.find((f) => f.id === fileId)!;
    expect(row.extracted_pages_json).toBeUndefined();
    expect(row.ocr_summary).toMatchObject({ ocrPages: 1, unreadablePages: [3] });
  }, 240_000);
});
