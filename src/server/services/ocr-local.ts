import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { OcrAdapter, OcrPageResult } from './ocr';
import { assessTextQuality, mainScript, manualReviewMarker } from './text-quality';

/**
 * OCR on this server with Tesseract (Arabic + English models) and Poppler's pdftoppm. Nothing
 * leaves the machine: the page is written to a private temp folder, read, and the folder is
 * removed. Both programs are run directly (no shell) with fixed arguments and a time limit.
 */

export const LOCAL_OCR_PROVIDER = 'local-tesseract';

const DEFAULT_PAGE_TIMEOUT_MS = 90_000;
const DEFAULT_MIN_CONFIDENCE = 0.6;

/**
 * Tesseract picks its maths code by the processor (SSE, AVX2, AVX-512 ...), and the results differ a
 * little between them: on one machine a faint line is read, on another it is left out. "generic" uses the
 * same plain code everywhere, so a page reads the same on a laptop, in CI and on the production server.
 * It is about 1.7x slower. OCR_TESSERACT_MATH=auto goes back to the fastest code for this processor.
 */
const TESSERACT_MATH_MODES = new Set(['generic', 'auto', 'native', 'sse', 'avx', 'avx2', 'avx512', 'fma', 'neon']);
export function tesseractMathMode(raw = process.env.OCR_TESSERACT_MATH): string {
  const mode = raw?.trim().toLowerCase();
  return mode && TESSERACT_MATH_MODES.has(mode) ? mode : 'generic';
}
/** Longest side of a rendered PDF page, in pixels (about 300 dpi for A4). */
const RENDER_LONG_SIDE_PX = 3500;

interface LocalOcrTools {
  tesseract: string | null;
  pdftoppm: string | null;
  languages: string[];
}

let toolsPromise: Promise<LocalOcrTools> | null = null;

function run(
  file: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 32 * 1024 * 1024,
        windowsHide: true,
        // One thread per page keeps a large scan from taking every CPU on the server.
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', OMP_THREAD_LIMIT: '1', LC_ALL: 'C.UTF-8' } as unknown as NodeJS.ProcessEnv,
        encoding: 'utf8',
      },
      (err: Error | null, stdout: string, stderr: string) => {
        if (err) reject(Object.assign(err, { stderr: String(stderr) }));
        else resolve({ stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

async function probe(bin: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  try {
    const { stdout, stderr } = await run(bin, args, 10_000);
    return { ok: true, out: `${stdout}\n${stderr}` };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    // pdftoppm -v exits non-zero on some Poppler versions but still prints its version.
    if (e.code === 'ENOENT') return { ok: false, out: '' };
    return { ok: /version/i.test(e.stderr ?? ''), out: e.stderr ?? '' };
  }
}

/** Finds the OCR programs once per process. Set TESSERACT_BIN / PDFTOPPM_BIN to override paths. */
export function detectLocalOcrTools(): Promise<LocalOcrTools> {
  toolsPromise ??= (async () => {
    const tesseract = process.env.TESSERACT_BIN?.trim() || 'tesseract';
    const pdftoppm = process.env.PDFTOPPM_BIN?.trim() || 'pdftoppm';
    const [langs, poppler] = await Promise.all([probe(tesseract, ['--list-langs']), probe(pdftoppm, ['-v'])]);
    const languages = langs.ok
      ? langs.out
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => /^[a-z_]{3,}$/i.test(l))
      : [];
    return { tesseract: langs.ok ? tesseract : null, pdftoppm: poppler.ok ? pdftoppm : null, languages };
  })();
  return toolsPromise;
}

/** For tests: forget what was found so a changed PATH is seen. */
export function resetLocalOcrToolsCache(): void {
  toolsPromise = null;
}

function positiveNumber(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Word confidences from Tesseract's TSV output, weighted by word length, as 0..1. */
export function confidenceFromTsv(tsv: string): number {
  let weighted = 0;
  let chars = 0;
  for (const line of tsv.split('\n').slice(1)) {
    const cols = line.split('\t');
    if (cols.length < 12 || cols[0] !== '5') continue;
    const conf = Number(cols[10]);
    const word = (cols[11] ?? '').trim();
    if (!word || !Number.isFinite(conf) || conf < 0) continue;
    weighted += conf * word.length;
    chars += word.length;
  }
  return chars === 0 ? 0 : Math.round((weighted / chars / 100) * 1000) / 1000;
}

function unavailable(page: number, reason: string): OcrPageResult {
  return {
    text: manualReviewMarker(page, reason),
    confidence: 0,
    requiresManualReview: true,
    provider: LOCAL_OCR_PROVIDER,
    unavailable: true,
  };
}

const IMAGE_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/tiff': '.tiff',
};

export function createLocalTesseractAdapter(): OcrAdapter {
  const timeoutMs = positiveNumber(process.env.OCR_PAGE_TIMEOUT_MS, DEFAULT_PAGE_TIMEOUT_MS);
  const minConfidence = Math.min(1, positiveNumber(process.env.OCR_MIN_CONFIDENCE, DEFAULT_MIN_CONFIDENCE));
  const math = tesseractMathMode();

  async function extractWithMetadata(
    pageNumber: number,
    buffer: Buffer,
    mimeType = 'application/pdf'
  ): Promise<OcrPageResult> {
    const tools = await detectLocalOcrTools();
    if (!tools.tesseract) {
      return unavailable(pageNumber, 'Tesseract OCR is not installed on this server. Transcribe this page by hand or upload a text-based copy.');
    }
    const isPdf = mimeType === 'application/pdf';
    if (isPdf && !tools.pdftoppm) {
      return unavailable(pageNumber, 'pdftoppm (Poppler) is not installed, so scanned PDF pages cannot be read. Transcribe this page by hand or upload a text-based copy.');
    }
    const imageExt = isPdf ? '.pdf' : IMAGE_EXT[mimeType];
    if (!imageExt) return unavailable(pageNumber, `OCR does not accept ${mimeType} files.`);

    const languages = ['ara', 'eng'].filter((l) => tools.languages.includes(l));
    if (languages.length === 0) {
      return unavailable(pageNumber, 'Tesseract has neither the Arabic nor the English language data installed.');
    }

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bf-ocr-'));
    try {
      const input = path.join(dir, `input${imageExt}`);
      await fs.writeFile(input, buffer, { mode: 0o600 });
      let image = input;
      if (isPdf) {
        const prefix = path.join(dir, 'page');
        await run(
          tools.pdftoppm!,
          ['-f', String(pageNumber), '-l', String(pageNumber), '-gray', '-png', '-singlefile', '-scale-to', String(RENDER_LONG_SIDE_PX), input, prefix],
          timeoutMs
        );
        image = `${prefix}.png`;
      }
      const outBase = path.join(dir, 'out');
      await run(tools.tesseract, [image, outBase, '-l', languages.join('+'), '--psm', '3', '-c', `dotproduct=${math}`, 'txt', 'tsv'], timeoutMs);
      const [rawText, tsv] = await Promise.all([
        fs.readFile(`${outBase}.txt`, 'utf8'),
        fs.readFile(`${outBase}.tsv`, 'utf8').catch(() => ''),
      ]);
      const quality = assessTextQuality(rawText);
      const confidence = confidenceFromTsv(tsv);
      const missingArabic = !languages.includes('ara');
      if (!quality.usable) {
        return {
          text: manualReviewMarker(
            pageNumber,
            `OCR found no readable text (${quality.problems.join(', ')}). Check the original page and transcribe it by hand.`
          ),
          confidence,
          requiresManualReview: true,
          provider: LOCAL_OCR_PROVIDER,
          language: mainScript(quality.text),
        };
      }
      return {
        text: quality.text,
        confidence,
        requiresManualReview: confidence < minConfidence || missingArabic,
        provider: LOCAL_OCR_PROVIDER,
        language: mainScript(quality.text),
        note: missingArabic ? 'Arabic OCR data is not installed; read with English only.' : undefined,
      };
    } catch (err) {
      const e = err as NodeJS.ErrnoException & { killed?: boolean };
      const why = e.killed ? `OCR took longer than ${Math.round(timeoutMs / 1000)} seconds` : 'OCR could not read this page';
      return {
        text: manualReviewMarker(pageNumber, `${why}. Check the original page and transcribe it by hand.`),
        confidence: 0,
        requiresManualReview: true,
        provider: LOCAL_OCR_PROVIDER,
      };
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  return {
    name: LOCAL_OCR_PROVIDER,
    extractWithMetadata,
    async extractScannedPage(pageNumber, buffer, mimeType) {
      return (await extractWithMetadata(pageNumber, buffer, mimeType)).text;
    },
  };
}
