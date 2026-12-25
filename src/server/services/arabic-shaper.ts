/**
 * Pure-JS Arabic Contextual Shaper & Visual BiDi Line Reorderer for PDFKit.
 *
 * PDFKit renders glyphs sequentially left-to-right without HarfBuzz or ICU BiDi.
 * This module shapes Arabic characters (0x0621..0x064A) into Unicode Presentation
 * Forms-B (0xFE70..0xFEFF) including Lam-Alef ligatures, and visually reorders
 * RTL lines so Arabic reads right-to-left while embedded LTR segments (English
 * terms, SAR amounts, URLs, [1] citations) stay in natural left-to-right order.
 */

// [isolated, final, initial, medial]
const ARABIC_FORMS: Record<number, [number, number, number?, number?]> = {
  0x0621: [0xfe80, 0xfe80], // Hamza
  0x0622: [0xfe81, 0xfe82], // Alef Madda
  0x0623: [0xfe83, 0xfe84], // Alef Hamza Above
  0x0624: [0xfe85, 0xfe86], // Waw Hamza
  0x0625: [0xfe87, 0xfe88], // Alef Hamza Below
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // Yeh Hamza
  0x0627: [0xfe8d, 0xfe8e], // Alef
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // Beh
  0x0629: [0xfe93, 0xfe94], // Teh Marbuta
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // Teh
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // Theh
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // Jeem
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // Hah
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // Khah
  0x062f: [0xfea9, 0xfeaa], // Dal
  0x0630: [0xfeab, 0xfeac], // Thal
  0x0631: [0xfead, 0xfeae], // Reh
  0x0632: [0xfeaf, 0xfeb0], // Zain
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // Seen
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // Sheen
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // Sad
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // Dad
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // Tah
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // Zah
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // Ain
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // Ghain
  0x0640: [0x0640, 0x0640, 0x0640, 0x0640], // Tatweel
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // Feh
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // Qaf
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // Kaf
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // Lam
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // Meem
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // Noon
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // Heh
  0x0648: [0xfeed, 0xfeee], // Waw
  0x0649: [0xfeef, 0xfef0], // Alef Maksura
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // Yeh
};

const LAM_ALEF_LIGATURES: Record<number, [number, number]> = {
  0x0622: [0xfef5, 0xfef6],
  0x0623: [0xfef7, 0xfef8],
  0x0625: [0xfef9, 0xfefa],
  0x0627: [0xfefb, 0xfefc],
};

function isTashkeel(code: number): boolean {
  return (code >= 0x064b && code <= 0x065f) || code === 0x0670;
}

function connectsLeft(code: number): boolean {
  const f = ARABIC_FORMS[code];
  return Boolean(f && f[2] !== undefined);
}

function connectsRight(code: number): boolean {
  return Boolean(ARABIC_FORMS[code]);
}

export function shapeArabicWord(word: string): string {
  const chars = Array.from(word);
  const codes = chars.map((c) => c.charCodeAt(0));
  const out: number[] = [];

  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]!;
    if (isTashkeel(code)) continue;

    if (!ARABIC_FORMS[code]) {
      out.push(code);
      continue;
    }

    // Look back for previous non-tashkeel char
    let prevCode = 0;
    for (let j = i - 1; j >= 0; j--) {
      if (!isTashkeel(codes[j]!)) {
        prevCode = codes[j]!;
        break;
      }
    }

    // Check Lam + Alef ligature
    if (code === 0x0644) {
      let nextIdx = i + 1;
      while (nextIdx < codes.length && isTashkeel(codes[nextIdx]!)) nextIdx++;
      const nextCode = codes[nextIdx] ?? 0;
      const lig = LAM_ALEF_LIGATURES[nextCode];
      if (lig) {
        const hasPrevJoin = connectsLeft(prevCode);
        out.push(hasPrevJoin ? lig[1] : lig[0]);
        i = nextIdx;
        continue;
      }
    }

    // Look ahead for next non-tashkeel char
    let nextCode = 0;
    for (let j = i + 1; j < codes.length; j++) {
      if (!isTashkeel(codes[j]!)) {
        nextCode = codes[j]!;
        break;
      }
    }

    const forms = ARABIC_FORMS[code]!;
    const joinPrev = connectsLeft(prevCode) && connectsRight(code);
    const joinNext = connectsLeft(code) && connectsRight(nextCode);

    if (joinPrev && joinNext && forms[3] !== undefined) {
      out.push(forms[3]);
    } else if (joinPrev) {
      out.push(forms[1]);
    } else if (joinNext && forms[2] !== undefined) {
      out.push(forms[2]);
    } else {
      out.push(forms[0]);
    }
  }

  return String.fromCharCode(...out);
}

const MIRROR_BRACKETS: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
};

function isArabicChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 0x0600 && c <= 0x06ff) || (c >= 0xfe70 && c <= 0xfefc);
}

const ARABIC_WORD_RE = /^[\u0600-\u06FF\uFE70-\uFEFC]+$/;
const LTR_ATOM = '\\+?[A-Za-z0-9]+(?:[./:@+_-]+[A-Za-z0-9]+)*';
const LTR_PARENS = '\\([A-Za-z0-9][A-Za-z0-9\\s./:@+_,-]*\\)';
const LTR_BRACKETS = '\\[[A-Za-z0-9][A-Za-z0-9\\s./:@+_,-]*\\]';
const LTR_PHRASE = `(?:${LTR_BRACKETS}|${LTR_PARENS}|${LTR_ATOM}(?:(?:[:/,;-]?\\s+|,\\s*|\\s+[&\u2013\u2014-]\\s+)(?:${LTR_ATOM}|${LTR_PARENS}|${LTR_BRACKETS}))*)`;
const RTL_TOKEN_RE = new RegExp(
  `[\\u0600-\\u06FF\\uFE70-\\uFEFC]+|${LTR_PHRASE}|\\s+|[^\\s]`,
  'g'
);

export interface RtlLogicalToken {
  type: 'arabic' | 'ltr' | 'space' | 'punct';
  text: string;
}

/**
 * Tokenizes a single logical RTL line (right-to-left reading order) into single
 * Arabic words, forward LTR phrases/numbers/dates/citations, whitespace, and mirrored punctuation.
 * Keeping each Arabic word as an isolated logical word lets PDFKit's fontkit shaper shape it
 * natively with full contextual OpenType ligatures while avoiding fontkit's multi-word space/BiDi bug.
 */
export function tokenizeRtlLogicalRuns(line: string): RtlLogicalToken[] {
  const rawTokens = line.match(RTL_TOKEN_RE) ?? [];
  const out: RtlLogicalToken[] = [];

  for (const tok of rawTokens) {
    if (/^\s+$/.test(tok)) {
      if (out.length > 0 && out[out.length - 1]!.type !== 'space') {
        out.push({ type: 'space', text: ' ' });
      }
    } else if (ARABIC_WORD_RE.test(tok)) {
      out.push({ type: 'arabic', text: tok });
    } else if (tok.length === 1 && MIRROR_BRACKETS[tok]) {
      out.push({ type: 'punct', text: MIRROR_BRACKETS[tok]! });
    } else if (/^[A-Za-z0-9\[(\{]/.test(tok)) {
      out.push({ type: 'ltr', text: tok });
    } else {
      out.push({ type: 'punct', text: tok });
    }
  }

  while (out.length > 0 && out[out.length - 1]!.type === 'space') {
    out.pop();
  }
  return out;
}

/**
 * Reorders a single visual line containing Arabic and/or embedded LTR tokens
 * into visual left-to-right order (used by unit checks / plain-string visual preview).
 */
export function shapeAndReorderRtlLine(line: string): string {
  const tokens = tokenizeRtlLogicalRuns(line);
  const visualRuns = tokens.map((t) => {
    if (t.type === 'arabic') {
      const shaped = shapeArabicWord(t.text);
      return Array.from(shaped).reverse().join('');
    }
    return t.text;
  });

  return visualRuns.reverse().join('').replace(/\s+/g, ' ').trim();
}

export function containsArabic(text: string): boolean {
  return Array.from(text).some(isArabicChar);
}
