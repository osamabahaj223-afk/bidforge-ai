import { isManualReviewMarker } from './text-quality';

/** Per-file summary of how each page was read, for the Documents list (no page text leaves the server). */
export interface StoredPageSummary {
  ocrPages: number;
  lowConfidencePages: number[];
  unreadablePages: number[];
  /** Lowest OCR confidence among the pages read with OCR, 0..1. */
  lowestConfidence: number | null;
  provider: string | null;
}

export function summarizeStoredPages(raw: unknown): StoredPageSummary | null {
  if (typeof raw !== 'string' || !raw) return null;
  let pages: unknown;
  try {
    pages = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(pages)) return null;
  const summary: StoredPageSummary = { ocrPages: 0, lowConfidencePages: [], unreadablePages: [], lowestConfidence: null, provider: null };
  let any = false;
  for (const p of pages as Array<Record<string, unknown>>) {
    const page = Number(p?.page) || 0;
    const unreadable = p?.quality === 'unreadable' || isManualReviewMarker(typeof p?.text === 'string' ? p.text : '');
    if (unreadable) {
      summary.unreadablePages.push(page);
      any = true;
    } else if (p?.quality === 'low') {
      summary.lowConfidencePages.push(page);
      any = true;
    }
    if (p?.source === 'ocr') {
      summary.ocrPages += 1;
      any = true;
      const c = Number(p.ocrConfidence);
      if (Number.isFinite(c)) summary.lowestConfidence = summary.lowestConfidence === null ? c : Math.min(summary.lowestConfidence, c);
    }
    if (typeof p?.ocrProvider === 'string') summary.provider ??= p.ocrProvider;
  }
  return any ? summary : null;
}
