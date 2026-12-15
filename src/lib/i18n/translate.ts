/**
 * Screen-text translation for BidForge AI.
 *
 * Screens write their English text as the key: `tr('Upload files')`, or with values:
 * `tr('{0} requirements need review', count)`. In Arabic the key is looked up in the Arabic
 * catalogue (`ar-catalogue.ts`); a missing entry falls back to the English text, so a screen never
 * goes blank. Text that the server builds (agent summaries, alerts) is matched against the
 * catalogue's patterns, which use the same `{0}` placeholders.
 *
 * Arabic values may use an ICU-style plural, which picks the right Arabic form for the count:
 *   '{0, plural, one {متطلب واحد} two {متطلبان} few {# متطلبات} many {# متطلباً} other {# متطلب}}'
 * `#` is the count written with Arabic-Indic digits.
 *
 * Pure functions only: safe to use on the server and in the browser.
 */

import type { AppLanguage } from './dictionary';
import { AR_CATALOGUE, AR_PATTERNS } from './ar-catalogue';

export type TrArg = string | number | null | undefined;
/** Literal keys are catalogued; a runtime value (a label from a map) is translated when known. Nullish gives ''. */
export type TrFunction = (key: string | null | undefined, ...args: TrArg[]) => string;

const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/** 1234 → "١٢٣٤". Separators and other characters are left as they are. */
export function toArabicIndicDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)] ?? d);
}

/** Format a number for a sentence in the given language (Arabic-Indic digits in Arabic). */
export function formatCount(n: number | string, lang: AppLanguage): string {
  const num = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(num)) return String(n);
  const english = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(num);
  if (lang !== 'ar') return english;
  return toArabicIndicDigits(english).replace(/,/g, '٬').replace(/\./g, '٫');
}

const arPluralRules = new Intl.PluralRules('ar');
const enPluralRules = new Intl.PluralRules('en');

function argText(arg: TrArg, lang: AppLanguage): string {
  if (arg === null || arg === undefined) return '';
  if (typeof arg === 'number') return formatCount(arg, lang);
  if (lang !== 'ar') return arg;
  // A list of numbers ("3, 4, 7 +2") is written with Arabic digits and the Arabic comma.
  if (/^[\d\s,+]+$/.test(arg)) return toArabicIndicDigits(arg).replace(/,/g, '،');
  return translateDynamic(arg);
}

/** Replace {n} and {n, plural, ...} placeholders. */
export function fillTemplate(template: string, args: TrArg[], lang: AppLanguage): string {
  let out = '';
  let i = 0;
  while (i < template.length) {
    const ch = template[i];
    if (ch !== '{') {
      out += ch;
      i += 1;
      continue;
    }
    // find the matching closing brace, allowing nested braces for plural branches
    let depth = 0;
    let j = i;
    for (; j < template.length; j++) {
      if (template[j] === '{') depth += 1;
      else if (template[j] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const body = template.slice(i + 1, j);
    out += renderPlaceholder(body, args, lang);
    i = j + 1;
  }
  return out;
}

function renderPlaceholder(body: string, args: TrArg[], lang: AppLanguage): string {
  const simple = /^\s*(\d+)\s*$/.exec(body);
  if (simple) return argText(args[Number(simple[1])], lang);
  const plural = /^\s*(\d+)\s*,\s*plural\s*,([\s\S]*)$/.exec(body);
  if (!plural) return `{${body}}`;
  const raw = args[Number(plural[1])];
  const n = typeof raw === 'number' ? raw : Number(raw);
  const branches = parsePluralBranches(plural[2] ?? '');
  const rules = lang === 'ar' ? arPluralRules : enPluralRules;
  const category = Number.isFinite(n) ? rules.select(n) : 'other';
  const exact = branches.get(`=${n}`);
  const chosen = exact ?? branches.get(category) ?? branches.get('other') ?? '';
  const counted = chosen.replace(/#/g, formatCount(Number.isFinite(n) ? n : 0, lang));
  // A branch may hold other values, as in "one {page {1}} other {pages {1}}".
  return counted.includes('{') ? fillTemplate(counted, args, lang) : counted;
}

function parsePluralBranches(src: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /\s*(=?\w+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 1;
    let k = re.lastIndex;
    for (; k < src.length && depth > 0; k++) {
      if (src[k] === '{') depth += 1;
      else if (src[k] === '}') depth -= 1;
    }
    map.set(m[1] ?? 'other', src.slice(re.lastIndex, k - 1));
    re.lastIndex = k;
  }
  return map;
}

interface CompiledPattern {
  re: RegExp;
  ar: string;
}

let compiled: CompiledPattern[] | null = null;

function fixedLength(key: string): number {
  return key.replace(/\{\d+\}|\(s\)|⟨[^⟩]*⟩/g, '').length;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Fixed wording of a pattern key. Two small notations cover English plural endings the server
 * builds by hand: "page(s)" matches "page" and "pages", and "⟨ is|s are⟩" matches either choice.
 */
function literalRe(text: string): string {
  return text
    .split(/(\(s\)|⟨[^⟩]*⟩)/)
    .map((piece) => {
      if (piece === '(s)') return '(?:s|\\(s\\))?';
      if (piece.startsWith('⟨') && piece.endsWith('⟩')) return `(?:${piece.slice(1, -1).split('|').map(escapeRe).join('|')})`;
      return escapeRe(piece);
    })
    .join('');
}

function compilePatterns(): CompiledPattern[] {
  if (compiled) return compiled;
  compiled = Object.entries(AR_PATTERNS)
    // Most specific first: the pattern with the most fixed wording wins.
    .sort(([a], [b]) => fixedLength(b) - fixedLength(a))
    .map(([en, ar]) => {
      const parts = en.split(/\{(\d+)\}/);
      let src = '^';
      for (let p = 0; p < parts.length; p++) {
        if (p % 2 === 0) src += literalRe(parts[p] ?? '');
        else {
          // A value the Arabic counts with a plural must be a number, so "{0} pages" never
          // swallows a word such as "Upload pages".
          const counted = new RegExp(`\\{${parts[p]},\\s*plural`).test(ar);
          // A value never runs past the end of a sentence, so joined sentences are matched one by one.
          src += counted ? `(?<a${parts[p]}>-?\\d[\\d,]*)` : `(?<a${parts[p]}>(?:(?![.!?…]\\s+[A-Z0-9“"(])[\\s\\S])+?)`;
        }
      }
      src += '$';
      return { re: new RegExp(src), ar };
    });
  return compiled;
}

function translateOne(text: string): string | null {
  const exact = AR_CATALOGUE[text];
  if (exact !== undefined) return exact;
  for (const p of compilePatterns()) {
    const m = p.re.exec(text);
    if (!m) continue;
    const args: TrArg[] = [];
    const groups = m.groups ?? {};
    for (const [name, value] of Object.entries(groups)) {
      const idx = Number(name.slice(1));
      const plain = value.replace(/,/g, '');
      args[idx] = /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : value;
    }
    return fillTemplate(p.ar, args, 'ar');
  }
  return null;
}

/**
 * Arabic for a text the screen did not write itself (server-made summaries, labels, alerts).
 * Exact catalogue entries first, then patterns; anything unknown is returned unchanged, so names,
 * file names and tender wording typed by people are never altered.
 */
export function translateDynamic(text: string): string {
  if (!text) return text;
  const whole = translateOne(text) ?? translateOne(text.trim());
  if (whole !== null) return whole;
  // Server messages are often several sentences joined; translate each one we know and keep the rest.
  const sentences = text.trim().split(/(?<=[.!?…])\s+(?=[A-Z0-9“"(])/);
  if (sentences.length < 2) return text;
  let changed = false;
  const out = sentences.map((s) => {
    const ar = translateOne(s);
    if (ar === null) return s;
    changed = true;
    return ar;
  });
  return changed ? out.join(' ') : text;
}

/** Build the tr() function for a language. */
export function makeTr(lang: AppLanguage): TrFunction {
  if (lang !== 'ar') {
    return (key, ...args) => {
      if (!key) return '';
      return args.length > 0 ? fillTemplate(key, args, 'en') : key;
    };
  }
  return (key, ...args) => {
    if (!key) return '';
    const ar = AR_CATALOGUE[key] ?? AR_PATTERNS[key];
    if (ar === undefined) {
      // Unknown key: keep English wording, but still show numbers as the language shows them.
      return args.length > 0 ? fillTemplate(key, args, 'en') : translateDynamic(key);
    }
    return args.length > 0 ? fillTemplate(ar, args, 'ar') : ar;
  };
}

/** Is there an Arabic entry for this key (exact or pattern key)? Used by the coverage test. */
export function hasArabic(key: string): boolean {
  return AR_CATALOGUE[key] !== undefined || AR_PATTERNS[key] !== undefined;
}
