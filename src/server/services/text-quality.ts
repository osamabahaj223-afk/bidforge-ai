/**
 * Checks whether text taken from a document is fit to hand to the requirement extractor and the
 * agents. A page whose text layer is empty, broken (font-mapping garbage, replacement characters,
 * private-use glyphs) or too short is read again with OCR, and a page that still has no usable text
 * is marked for manual review instead of being passed on as if it were real tender wording.
 */

export type PageTextQuality = 'good' | 'low' | 'unreadable';

export interface TextQualityReport {
  /** NFKC-normalised text: Arabic presentation forms become ordinary letters. */
  text: string;
  /** Letters and digits in the text (Arabic or Latin). */
  meaningfulChars: number;
  /** Share of the non-space characters that are letters or digits. */
  letterRatio: number;
  /** Why the text is not usable as is (empty when it is). */
  problems: string[];
  usable: boolean;
}

/** Fewer letters than this on a page means the text layer holds next to nothing. */
export const MIN_MEANINGFUL_CHARS = 20;

const ARABIC_LETTER = /[ؠ-ي٠-٩ٮ-ۓۺ-ۿ]/u;

/**
 * Unicode normalisation for extracted text. Arabic PDFs often store presentation forms
 * (U+FB50–U+FDFF, U+FE70–U+FEFF), which look right but do not match search terms or the
 * requirement rules; NFKC turns them into the base letters. Tatweel and zero-width marks are
 * dropped, line ends are made consistent.
 */
export function normalizeExtractedText(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/[ـ​‌‍⁠﻿]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function assessTextQuality(raw: string): TextQualityReport {
  const text = normalizeExtractedText(raw);
  const problems: string[] = [];
  const compact = text.replace(/\s+/g, '');
  const meaningful = (compact.match(/[\p{L}\p{N}]/gu) ?? []).length;
  const letterRatio = compact.length > 0 ? meaningful / compact.length : 0;

  if (compact.length === 0) problems.push('no text');
  else if (meaningful < MIN_MEANINGFUL_CHARS) problems.push('too little text');

  const replacement = (text.match(/�/g) ?? []).length;
  const privateUse = (text.match(/[-]/g) ?? []).length;
  const control = (text.match(/[^\P{Cc}\n\r\t]/gu) ?? []).length;
  const cidGlyphs = (text.match(/\(cid:\d+\)/g) ?? []).length;
  if (compact.length > 0 && (replacement + privateUse + control) / compact.length > 0.02) {
    problems.push('broken characters');
  }
  if (cidGlyphs >= 5) problems.push('font codes instead of letters');
  if (compact.length >= MIN_MEANINGFUL_CHARS && letterRatio < 0.5) problems.push('mostly symbols');

  return { text, meaningfulChars: meaningful, letterRatio, problems, usable: problems.length === 0 };
}

/** Whether the text is mainly Arabic (used to pick OCR languages and for the page summary). */
export function mainScript(text: string): 'arabic' | 'latin' | 'mixed' | 'none' {
  let arabic = 0;
  let latin = 0;
  for (const ch of text) {
    if (ARABIC_LETTER.test(ch)) arabic += 1;
    else if (/[A-Za-z]/.test(ch)) latin += 1;
  }
  if (arabic + latin === 0) return 'none';
  if (arabic / (arabic + latin) > 0.8) return 'arabic';
  if (latin / (arabic + latin) > 0.8) return 'latin';
  return 'mixed';
}

/** The text a page carries when nothing usable could be read from it. */
export function manualReviewMarker(page: number, reason: string): string {
  return `[MANUAL_REVIEW_REQUIRED page=${page}] ${reason}`;
}

export function isManualReviewMarker(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.trimStart().startsWith('[MANUAL_REVIEW_REQUIRED');
}
