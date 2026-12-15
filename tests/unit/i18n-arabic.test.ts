import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AR_CATALOGUE, AR_PATTERNS } from '@/lib/i18n/ar-catalogue';
import { formatCount, makeTr, toArabicIndicDigits, translateDynamic } from '@/lib/i18n/translate';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import { formatDate } from '@/components/ui/cx';

const ar = makeTr('ar');
const en = makeTr('en');

describe('screen text in Arabic', () => {
  it('translates exact screen text and leaves English alone in English mode', () => {
    expect(ar('Try again')).toBe(AR_CATALOGUE['Try again']);
    expect(en('Try again')).toBe('Try again');
    expect(en('{0} of {1}', 2, 5)).toBe('2 of 5');
  });

  it('uses Arabic plural forms and Arabic-Indic digits', () => {
    expect(toArabicIndicDigits('2026')).toBe('٢٠٢٦');
    expect(formatCount(12, 'ar')).toBe('١٢');
    const key = '{0} mandatory requirement(s) remain unreviewed';
    expect(translateDynamic(key.replace('{0}', '1'))).toContain('متطلب إلزامي واحد');
    expect(translateDynamic(key.replace('{0}', '2'))).toContain('متطلبان');
    expect(translateDynamic(key.replace('{0}', '3'))).toContain('٣ متطلبات');
    expect(translateDynamic(key.replace('{0}', '11'))).toContain('١١ متطلباً');
  });

  it('translates server sentences one by one and keeps unknown text as written', () => {
    expect(translateDynamic('[Technical Proposal] 3 mandatory requirement(s) remain unreviewed')).toBe(
      '[العرض الفني] ٣ متطلبات إلزامية لم تُراجع بعد'
    );
    expect(translateDynamic('Najd Systems: CR expires soon')).toBe('Najd Systems: CR expires soon');
    expect(translateDynamic('')).toBe('');
  });

  it('does not let a value swallow the next sentence', () => {
    const out = translateDynamic('Review the current version and approve it again. Unknown trailing words.');
    expect(out.startsWith(AR_CATALOGUE['Review the current version and approve it again.']!)).toBe(true);
    expect(out).toContain('Unknown trailing words.');
  });

  it('reads OCR and unreadable-page messages from the server', () => {
    expect(
      translateDynamic('2 pages could not be read, so I left them out: scan.pdf page 3, scan.pdf page 4. Check them against the original.')
    ).toBe('صفحتان تعذّرت قراءتهما فاستبعدتهما: scan.pdf page 3, scan.pdf page 4. طابقها مع الأصل.');
    expect(makeTr('en')('OCR was unsure on {0, plural, one {page {1}} other {pages {1}}}. Check the wording against the original.', 2, '3, 4')).toBe(
      'OCR was unsure on pages 3, 4. Check the wording against the original.'
    );
  });

  it('has a well-formed pattern list', () => {
    for (const [k, v] of Object.entries(AR_PATTERNS)) {
      const holes = k.match(/\{\d\}/g) ?? [];
      expect(new Set(holes).size, `${k} repeats a value`).toBe(holes.length);
      const keyHoles = new Set(holes);
      for (const hole of v.match(/\{\d\}/g) ?? []) expect(keyHoles.has(hole), `${k} -> ${v}`).toBe(true);
    }
  });
});

describe('dates in Arabic', () => {
  it('keeps the Gregorian date with Arabic digits and adds the Umm al-Qura date in words', () => {
    expect(formatDate('2026-12-15T09:00:00Z')).toBe('15 Dec 2026');
    const arDate = formatDate('2026-12-15T09:00:00Z', 'ar');
    expect(arDate).toContain('٢٠٢٦');
    expect(arDate).toBe('١٥ ديسمبر ٢٠٢٦');
    expect(formatDualDate('2026-12-15')).toMatch(/^15 Dec 2026 \(\d{2}\/\d{2}\/14\d{2}H\)$/);
    const dual = formatDualDate('2026-12-15', 'ar') ?? '';
    expect(dual).toContain('٢٠٢٦');
    expect(dual).toMatch(/١٤٤٨|١٤٤٧/);
  });
});

// Every literal passed to tr() in the screens needs Arabic, so no English is left behind in Arabic mode.
function trLiterals(dir: string): Array<{ file: string; key: string }> {
  const out: Array<{ file: string; key: string }> = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...trLiterals(full));
    else if (/\.tsx?$/.test(entry.name)) {
      const src = fs.readFileSync(full, 'utf8');
      for (const m of src.matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)) {
        out.push({ file: full, key: m[1]!.replace(/\\'/g, "'").replace(/\\\\/g, '\\').replace(/\\n/g, '\n') });
      }
    }
  }
  return out;
}

describe('Arabic coverage', () => {
  it('has Arabic for every screen text', () => {
    const root = path.resolve(__dirname, '../../src');
    const keys = [...trLiterals(path.join(root, 'components')), ...trLiterals(path.join(root, 'app'))];
    expect(keys.length).toBeGreaterThan(500);
    const missing = keys.filter(({ key }) => !(key in AR_CATALOGUE) && !(key in AR_PATTERNS));
    expect(missing.map((m) => `${path.relative(root, m.file)}: ${m.key}`)).toEqual([]);
  });
});
