import Decimal from 'decimal.js';

/** Writes an amount in words, in English and Arabic, as Saudi offers ask next to the figure. */

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];

function under1000En(n: number): string {
  const parts: string[] = [];
  if (n >= 100) parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
  const r = n % 100;
  if (r > 0) parts.push(r < 20 ? ONES[r]! : `${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ''}`);
  return parts.join(' and ');
}

function groups(n: number): number[] {
  const out: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 1000)) out.push(v % 1000);
  return out;
}

function integerEn(n: number): string {
  if (n === 0) return 'zero';
  return groups(n)
    .map((g, i) => (g ? `${under1000En(g)}${SCALES[i] ? ` ${SCALES[i]}` : ''}` : ''))
    .filter(Boolean)
    .reverse()
    .join(', ');
}

const AR_ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const AR_TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const AR_HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
/** singular, dual, plural (3 to 10), accusative singular (11 to 99) */
const AR_SCALES: Array<[string, string, string, string]> = [
  ['', '', '', ''],
  ['ألف', 'ألفان', 'آلاف', 'ألفًا'],
  ['مليون', 'مليونان', 'ملايين', 'مليونًا'],
  ['مليار', 'ملياران', 'مليارات', 'مليارًا'],
  ['تريليون', 'تريليونان', 'تريليونات', 'تريليونًا'],
];

function under1000Ar(n: number): string {
  const parts: string[] = [];
  if (n >= 100) parts.push(AR_HUNDREDS[Math.floor(n / 100)]!);
  const r = n % 100;
  if (r > 0 && r < 20) parts.push(AR_ONES[r]!);
  else if (r >= 20) {
    if (r % 10) parts.push(AR_ONES[r % 10]!);
    parts.push(AR_TENS[Math.floor(r / 10)]!);
  }
  return parts.join(' و');
}

function integerAr(n: number): string {
  if (n === 0) return 'صفر';
  return groups(n)
    .map((g, i) => {
      if (!g) return '';
      if (i === 0) return under1000Ar(g);
      const [one, two, few, many] = AR_SCALES[i]!;
      if (g === 1) return one;
      if (g === 2) return two;
      const r = g % 100;
      // "Two hundred thousand" loses the final noon before its noun: مائتا ألف.
      const count = r === 0 ? under1000Ar(g).replace(/مائتان$/, 'مائتا') : under1000Ar(g);
      return `${count} ${r >= 3 && r <= 10 ? few : r >= 11 ? many : one}`;
    })
    .filter(Boolean)
    .reverse()
    .join(' و');
}

/** Feminine counts for halalas (هللة); the other subunits are masculine. */
const AR_ONES_F = ['', 'واحدة', 'اثنتان', 'ثلاث', 'أربع', 'خمس', 'ست', 'سبع', 'ثماني', 'تسع', 'عشر', 'إحدى عشرة', 'اثنتا عشرة', 'ثلاث عشرة', 'أربع عشرة', 'خمس عشرة', 'ست عشرة', 'سبع عشرة', 'ثماني عشرة', 'تسع عشرة'];

/** [after round numbers, plural for 3 to 10, for 11 to 99] */
type ArNoun = [string, string, string];
const SR: ArNoun = ['ريال سعودي', 'ريالات سعودية', 'ريالًا سعوديًا'];
const CURRENCIES: Record<string, { en: string; enSub: string; ar: ArNoun; arSub: ArNoun; feminineSub?: boolean; digits: number }> = {
  SAR: { en: 'Saudi riyals', enSub: 'halalas', ar: SR, arSub: ['هللة', 'هللات', 'هللة'], feminineSub: true, digits: 2 },
  AED: { en: 'UAE dirhams', enSub: 'fils', ar: ['درهم إماراتي', 'دراهم إماراتية', 'درهمًا إماراتيًا'], arSub: ['فلس', 'فلوس', 'فلسًا'], digits: 2 },
  QAR: { en: 'Qatari riyals', enSub: 'dirhams', ar: ['ريال قطري', 'ريالات قطرية', 'ريالًا قطريًا'], arSub: ['درهم', 'دراهم', 'درهمًا'], digits: 2 },
  KWD: { en: 'Kuwaiti dinars', enSub: 'fils', ar: ['دينار كويتي', 'دنانير كويتية', 'دينارًا كويتيًا'], arSub: ['فلس', 'فلوس', 'فلسًا'], digits: 3 },
  USD: { en: 'US dollars', enSub: 'cents', ar: ['دولار أمريكي', 'دولارات أمريكية', 'دولارًا أمريكيًا'], arSub: ['سنت', 'سنتات', 'سنتًا'], digits: 2 },
};

function countedAr(n: number, noun: ArNoun, feminine = false): string {
  const r = n % 100;
  if (feminine && n < 100) {
    if (n === 1) return `${noun[0]} واحدة`;
    if (n === 2) return 'هللتان';
    const words = n < 20 ? AR_ONES_F[n]! : [AR_ONES_F[n % 10], AR_TENS[Math.floor(n / 10)]].filter(Boolean).join(' و');
    return `${words} ${n <= 10 ? noun[1] : noun[2]}`;
  }
  // Before its noun a round number drops its ending: ألفا ريال، عشرون ألف ريال.
  const words = r === 0 ? integerAr(n).replace(/ان$/, 'ا').replace(/ًا$/, '') : integerAr(n);
  return `${words} ${r >= 3 && r <= 10 ? noun[1] : r >= 11 ? noun[2] : noun[0]}`;
}

/** Null when the figure cannot be written in words (not a number, negative, or beyond trillions). */
export function amountInWords(amount: string, currency: string, lang: 'en' | 'ar'): string | null {
  let value: Decimal;
  try {
    value = new Decimal(amount);
  } catch {
    return null;
  }
  const cur = CURRENCIES[currency] ?? { en: currency, enSub: 'hundredths', ar: [currency, currency, currency] as ArNoun, arSub: ['جزء من المائة', 'أجزاء من المائة', 'جزءًا من المائة'] as ArNoun, digits: 2 };
  if (!value.isFinite() || value.isNegative() || value.gte('1e15')) return null;
  const rounded = value.toDecimalPlaces(cur.digits, Decimal.ROUND_HALF_UP);
  const whole = rounded.trunc().toNumber();
  const part = rounded.minus(rounded.trunc()).times(new Decimal(10).pow(cur.digits)).toNumber();
  if (lang === 'ar') {
    return `فقط ${countedAr(whole, cur.ar)}${part ? ` و${countedAr(part, cur.arSub, 'feminineSub' in cur && cur.feminineSub)}` : ''} لا غير`;
  }
  const text = `${integerEn(whole)} ${cur.en}${part ? ` and ${integerEn(part)} ${cur.enSub}` : ''} only`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
