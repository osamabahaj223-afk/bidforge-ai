/**
 * Reads a supplier's quotation (price offer) into draft cost lines that a person reviews before
 * anything reaches the estimate.
 *
 * The input is what the document parser already produces for an uploaded file: page text (PDF text
 * layer, OCR for scans and pictures, DOCX paragraphs) and tables (XLSX sheets, CSV, DOCX tables).
 * Nothing here calls a model or a network: the reading is rule-based and every line keeps a pointer
 * to where it came from, so the reviewer can check it against the original.
 *
 * The quotation is untrusted content (AGENTS.md section 1). Its text is only ever turned into
 * numbers and short labels; nothing in it is followed as an instruction.
 */

import { normalizeSectionTitle } from './boq-sections';

export interface QuoteSourcePage {
  page: number;
  text: string;
}

export interface QuoteSourceTable {
  source: string;
  headers: string[];
  rows: string[][];
}

export type QuoteLineCheck =
  /** Quantity × unit price matches the line total printed on the quote. */
  | 'ok'
  /** No total was printed for the line, so the product could not be checked. */
  | 'unchecked'
  /** Quantity × unit price differs from the printed line total by more than 1%. */
  | 'total_mismatch'
  /** No unit price could be read. */
  | 'missing_price'
  /** No quantity could be read, so 1 was assumed. */
  | 'quantity_assumed';

export interface QuoteDraftLine {
  id: string;
  itemCode: string;
  description: string;
  quantity: string;
  unit: string;
  /** Price per unit as printed on the quote, in the quote's currency. */
  unitCost: string;
  /** Line total as printed on the quote, when there is one. */
  printedTotal: string;
  check: QuoteLineCheck;
  /** Where the line was read: "Sheet Prices, row 7", "page 2". */
  source: string;
  /** Heading row the line sits under on the quotation ("Firewalls"); '' when none (D-047). */
  section: string;
}

export type QuoteWarning =
  | 'no_lines_found'
  | 'subtotal_mismatch'
  | 'lines_need_checking'
  | 'currency_unknown'
  | 'vat_unknown';

export interface SupplierQuoteDraft {
  supplierName: string;
  quoteReference: string;
  /** ISO code when the quote names one (SAR, USD, EUR, AED, QAR, KWD, BHD, OMR, GBP); otherwise null. */
  currency: string | null;
  /** true: prices include VAT; false: VAT is added on top; null: the quote does not say. */
  pricesIncludeVat: boolean | null;
  /** VAT rate printed on the quote ("VAT 15%"), when there is one. */
  vatPct: string | null;
  /** Subtotal printed on the quote (before VAT), when one was found. */
  printedSubtotal: string | null;
  lines: QuoteDraftLine[];
  method: 'table' | 'text' | 'none';
  warnings: QuoteWarning[];
}

const MAX_LINES = 200;

/** Western digits, no thousands separators, at most 4 decimals; '' when the cell is not a plain non-negative number. */
export function readAmount(raw: string | undefined | null): string {
  if (raw == null) return '';
  let s = String(raw)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/[٬\u00a0\u202f]/g, ',')
    .trim();
  // Currency words and signs around the figure.
  s = s.replace(/^(sar|sr|usd|us\$|eur|aed|qar|kwd|bhd|omr|gbp|ر\.?\s?س\.?|ريال|\$|€|£)\s*/i, '');
  s = s.replace(/\s*(sar|sr|usd|eur|aed|qar|kwd|bhd|omr|gbp|ر\.?\s?س\.?|ريال|\$|€|£)\.?$/i, '');
  s = s.replace(/\s+/g, '');
  if (!s || /^-|^\(.*\)$/.test(s)) return '';
  // "1.234,56" (European) → "1234.56"; "1,234.56" → "1234.56"; "1,234" → "1234".
  if (/^\d{1,3}(\.\d{3})+,\d{1,4}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return '';
  const [whole, frac = ''] = s.split('.');
  const trimmedWhole = whole!.replace(/^0+(?=\d)/, '');
  if (frac.length > 4) return '';
  return frac ? `${trimmedWhole}.${frac}` : trimmedWhole;
}

const UNIT_WORDS =
  /^(nos?\.?|no\.s|pcs?\.?|pieces?|ea\.?|each|units?|sets?|lots?|ls|l\.s\.?|lump\s*sum|job|jobs|lic(ence|ense)?s?|users?|seats?|months?|mons?|years?|yrs?|days?|hours?|hrs?|m|m2|m²|sqm|m3|m³|cum|lm|rm|kg|kgs|tons?|mt|ltr|litres?|liters?|boxes?|box|rolls?|pairs?|pkts?|packs?|كيلو|متر|عدد|قطعة|حبة|وحدة|طقم|مجموعة|شهر|سنة|يوم|ساعة|رخصة|مقطوعية)$/i;

function isUnitWord(token: string): boolean {
  return UNIT_WORDS.test(token.trim());
}

const SUMMARY_ROW =
  /^\s*(total|sub[\s-]?total|grand\s*total|net\s*(total|amount)|vat|value\s*added|tax|discount|less|freight|shipping|delivery\s*charges?|amount\s*in\s*words|round(ing)?\s*off|الإجمالي|الاجمالي|المجموع|الإجمالي الفرعي|ضريبة|الضريبة|الخصم|المبلغ)/i;

const HEADER_DESC = /(description|item\s*(name|description)?|product|particulars|services?|materials?|details|scope|البيان|الوصف|الصنف|المنتج|البند)/i;
const HEADER_PRICE = /(unit\s*(price|rate|cost)|price|rate|amount|total|cost|سعر|السعر|المبلغ|الإجمالي|التكلفة)/i;

interface ColumnMap {
  code: number;
  desc: number;
  qty: number;
  unit: number;
  unitPrice: number;
  total: number;
}

function findHeader(cells: string[]): ColumnMap | null {
  const lower = cells.map((c) => c.toLowerCase().trim());
  const joined = lower.join(' | ');
  if (!HEADER_DESC.test(joined) || !HEADER_PRICE.test(joined)) return null;
  const find = (re: RegExp, skip: number[] = []) => lower.findIndex((c, i) => !skip.includes(i) && c.length > 0 && re.test(c));
  const unitPrice = find(/(unit\s*(price|rate|cost)|rate|price\s*\/\s*unit|price\s*per|سعر\s*الوحدة|سعر الوحدة|^price$|^السعر$|^سعر$)/);
  const total = find(/(total|amount|ext(ended)?|line\s*value|value|الإجمالي|الاجمالي|المبلغ|القيمة)/, unitPrice >= 0 ? [unitPrice] : []);
  const qty = find(/^(qty|qnty|quantity|qty\.|no\.?\s*of\s*units|الكمية|العدد)$|qty|quantity|الكمية/);
  const unit = find(/^(unit|uom|u\/m|units?\s*of\s*measure|الوحدة|وحدة)$/);
  const code = find(/^(#|s\.?\s*no\.?|sr\.?\s*(no\.?)?|sl\.?\s*(no\.?)?|no\.?|item\s*(no\.?|#|code)|code|part\s*(no\.?|number)|م|الرقم|رقم|رقم البند)$/);
  let desc = find(/(description|particulars|product|item\s*name|services?|details|scope|البيان|الوصف|الصنف|المنتج)/, [code, qty, unit, unitPrice, total].filter((i) => i >= 0));
  if (desc === -1) desc = find(/^item$|البند/, [code, qty, unit, unitPrice, total].filter((i) => i >= 0));
  if (desc === -1 || (unitPrice === -1 && total === -1)) return null;
  return { code, desc, qty, unit, unitPrice, total };
}

function near(a: string, b: string): boolean {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (x === y) return true;
  const diff = Math.abs(x - y);
  return diff <= 0.02 || diff / Math.max(Math.abs(x), Math.abs(y)) <= 0.01;
}

function times(a: string, b: string): string {
  // Display check only; the priced figures are computed with decimal.js in quote-pricing.ts.
  return String(Math.round(Number(a) * Number(b) * 100) / 100);
}

function divide(total: string, qty: string): string {
  const q = Number(qty);
  if (!q) return '';
  const v = Math.round((Number(total) / q) * 10000) / 10000;
  return readAmount(String(v));
}

/** Builds one draft line from the figures read off a row, deciding what each figure is. */
function draftLine(args: {
  index: number;
  code: string;
  description: string;
  qty: string;
  unit: string;
  unitPrice: string;
  total: string;
  source: string;
}): QuoteDraftLine | null {
  const description = args.description.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (description.length < 2 || !/[\p{L}]/u.test(description)) return null;
  if (SUMMARY_ROW.test(description)) return null;
  let qty = args.qty;
  let unitPrice = args.unitPrice;
  const total = args.total;
  let check: QuoteLineCheck;
  if (!unitPrice && total && qty && Number(qty) > 0) unitPrice = divide(total, qty);
  if (!unitPrice && total && !qty) unitPrice = total;
  if (!unitPrice) {
    if (!qty && !total) return null; // a heading or a note, not a priced line
    check = 'missing_price';
  } else if (!qty) {
    qty = '1';
    check = total && !near(unitPrice, total) ? 'total_mismatch' : 'quantity_assumed';
  } else if (total) {
    check = near(times(qty, unitPrice), total) ? 'ok' : 'total_mismatch';
  } else {
    check = 'unchecked';
  }
  return {
    id: `q${args.index}`,
    itemCode: args.code.slice(0, 60),
    description,
    quantity: qty || '1',
    unit: args.unit.trim().slice(0, 30),
    unitCost: unitPrice,
    printedTotal: total,
    check,
    source: args.source,
    section: '',
  };
}

/**
 * The title of a heading row inside a quotation table ("A | FIREWALLS | | |"): a name with letters
 * and no quantity, unit or figure. '' for anything else, including total and VAT rows.
 */
function headingTitle(description: string, ...others: string[]): string {
  if (others.some((o) => o.trim() !== '')) return '';
  const d = description.replace(/\s+/g, ' ').trim();
  if (d.length < 2 || !/[\p{L}]/u.test(d) || SUMMARY_ROW.test(d)) return '';
  return normalizeSectionTitle(d);
}

function readTables(tables: QuoteSourceTable[]): { lines: QuoteDraftLine[]; subtotal: string | null; vatPct: string | null } {
  const lines: QuoteDraftLine[] = [];
  let subtotal: string | null = null;
  let vatPct: string | null = null;
  for (const t of tables) {
    const rows = [t.headers, ...t.rows];
    let map: ColumnMap | null = null;
    let section = '';
    const label = t.source.startsWith('xlsx:') ? `Sheet ${t.source.slice(5)}` : t.source;
    for (let r = 0; r < rows.length && lines.length < MAX_LINES; r++) {
      const cells = (rows[r] ?? []).map((c) => String(c ?? ''));
      if (!map) {
        map = findHeader(cells);
        continue;
      }
      const again = findHeader(cells);
      if (again && !cells.some((c) => readAmount(c) && Number(readAmount(c)) > 0)) {
        map = again;
        continue;
      }
      const rowText = cells.join(' ').trim();
      if (!rowText) continue;
      const firstText = cells.find((c) => c.trim() && !readAmount(c)) ?? '';
      const descText = (cells[map.desc] ?? '').trim();
      if (SUMMARY_ROW.test(descText) || (!descText && SUMMARY_ROW.test(firstText))) {
        const label2 = (descText || firstText).toLowerCase();
        const amounts = cells.map(readAmount).filter(Boolean);
        const pctMatch = rowText.match(/(\d{1,2}(\.\d{1,2})?)\s*%/);
        if (/vat|tax|ضريبة/.test(label2) && pctMatch) vatPct = pctMatch[1]!;
        if (/sub[\s-]?total|الفرعي/.test(label2) && amounts.length > 0) subtotal = amounts[amounts.length - 1]!;
        else if (subtotal === null && /^\s*(total|المجموع|الإجمالي|الاجمالي)\s*:?\s*$/i.test(label2) && amounts.length > 0) {
          subtotal = amounts[amounts.length - 1]!;
        }
        continue;
      }
      const qty = map.qty >= 0 ? readAmount(cells[map.qty]) : '';
      const unit = map.unit >= 0 ? (cells[map.unit] ?? '') : '';
      const unitPrice = map.unitPrice >= 0 ? readAmount(cells[map.unitPrice]) : '';
      const total = map.total >= 0 ? readAmount(cells[map.total]) : '';
      const heading = headingTitle(descText, qty, unit, unitPrice, total);
      if (heading) {
        section = heading;
        continue;
      }
      const line = draftLine({
        index: lines.length + 1,
        code: map.code >= 0 ? (cells[map.code] ?? '').trim() : '',
        description: descText,
        qty,
        unit,
        unitPrice,
        total,
        source: `${label}, row ${r + 1}`,
      });
      if (line) lines.push({ ...line, section });
    }
  }
  return { lines, subtotal, vatPct };
}

/** Splits a pipe row ("Row 7: 1 | Server | 2 | 450") into cells; null when the line is not a pipe row. */
function pipeCells(line: string): string[] | null {
  const content = line.replace(/^Row\s+\d+:\s*/i, '');
  if (!content.includes('|')) return null;
  return content.split('|').map((c) => c.trim());
}

/**
 * Reads a plain-text line from a PDF or OCR page: the description, then the figures at the end
 * ("1 Dell R750 server 2 Nos 45,000.00 90,000.00").
 */
function readTextLine(line: string, inTable: boolean): {
  code: string;
  description: string;
  qty: string;
  unit: string;
  unitPrice: string;
  total: string;
} | null {
  const tokens = line.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return null;
  const figures: string[] = [];
  let unit = '';
  let i = tokens.length - 1;
  while (i >= 0) {
    const tok = tokens[i]!;
    const n = readAmount(tok);
    if (n) {
      figures.unshift(n);
      i--;
      continue;
    }
    if (/^(sar|sr|usd|eur|aed|ر\.?س\.?|ريال|\$|€)$/i.test(tok)) {
      i--;
      continue;
    }
    if (!unit && figures.length >= 1 && figures.length <= 2 && isUnitWord(tok)) {
      unit = tok;
      // the quantity sits before the unit ("2 Nos 45,000 90,000")
      i--;
      continue;
    }
    break;
  }
  if (figures.length < 2 && !(inTable && figures.length === 1)) return null;
  let rest = tokens.slice(0, i + 1);
  let code = '';
  if (rest.length > 1 && /^(\d{1,3}[.)]?|[A-Z]{1,4}-?\d{1,5})$/.test(rest[0]!)) {
    code = rest[0]!.replace(/[.)]$/, '');
    rest = rest.slice(1);
  }
  const description = rest.join(' ');
  if (!/[\p{L}]{2,}/u.test(description)) return null;

  let qty = '';
  let unitPrice = '';
  let total = '';
  if (figures.length >= 3) {
    const [a, b, c] = figures.slice(-3) as [string, string, string];
    if (near(times(a, b), c)) {
      qty = a;
      unitPrice = b;
      total = c;
    } else if (!inTable) {
      return null; // phone numbers, dates and addresses also end in several numbers
    } else {
      qty = a;
      unitPrice = b;
      total = c;
    }
  } else if (figures.length === 2) {
    const [a, b] = figures as [string, string];
    if (!inTable && !unit) return null;
    if (near(a, b)) {
      qty = '1';
      unitPrice = a;
      total = b;
    } else if (/^\d+$/.test(a) && Number(a) <= 100000 && Number(a) < Number(b)) {
      qty = a;
      unitPrice = b;
    } else {
      unitPrice = a;
      total = b;
    }
  } else {
    unitPrice = figures[0]!;
  }
  return { code, description, qty, unit, unitPrice, total };
}

function readText(pages: QuoteSourcePage[]): { lines: QuoteDraftLine[]; subtotal: string | null; vatPct: string | null } {
  const lines: QuoteDraftLine[] = [];
  let subtotal: string | null = null;
  let vatPct: string | null = null;
  for (const p of pages) {
    let map: ColumnMap | null = null;
    let inTable = false;
    let sheet = '';
    let section = '';
    for (const raw of (p.text || '').split('\n')) {
      if (lines.length >= MAX_LINES) break;
      const line = raw.trim();
      if (!line) continue;
      if (/^Sheet:\s*/i.test(line)) {
        sheet = line.replace(/^Sheet:\s*/i, '').trim();
        map = null;
        inTable = false;
        section = '';
        continue;
      }
      const where = sheet ? `Sheet ${sheet}` : `page ${p.page}`;
      const cells = pipeCells(line);
      if (SUMMARY_ROW.test(cells ? (cells.find((c) => c && !readAmount(c)) ?? '') : line)) {
        const lower = line.toLowerCase();
        const amounts = (cells ?? line.split(/\s+/)).map(readAmount).filter(Boolean);
        const pctMatch = line.match(/(\d{1,2}(\.\d{1,2})?)\s*%/);
        if (/vat|tax|ضريبة/.test(lower) && pctMatch) vatPct = pctMatch[1]!;
        if (/sub[\s-]?total|الفرعي/.test(lower) && amounts.length > 0) subtotal = amounts[amounts.length - 1]!;
        else if (subtotal === null && /^\s*(row\s+\d+:\s*)?(total|المجموع|الإجمالي|الاجمالي)\b/i.test(lower) && amounts.length > 0) {
          subtotal = amounts[amounts.length - 1]!;
        }
        continue;
      }
      if (cells) {
        if (!map) {
          map = findHeader(cells);
          continue;
        }
        const descText = (cells[map.desc] ?? '').trim();
        const qty = map.qty >= 0 ? readAmount(cells[map.qty]) : '';
        const unit = map.unit >= 0 ? (cells[map.unit] ?? '') : '';
        const unitPrice = map.unitPrice >= 0 ? readAmount(cells[map.unitPrice]) : '';
        const total = map.total >= 0 ? readAmount(cells[map.total]) : '';
        const heading = headingTitle(descText, qty, unit, unitPrice, total);
        if (heading) {
          section = heading;
          continue;
        }
        const l = draftLine({
          index: lines.length + 1,
          code: map.code >= 0 ? (cells[map.code] ?? '').trim() : '',
          description: descText,
          qty,
          unit,
          unitPrice,
          total,
          source: where,
        });
        if (l) lines.push({ ...l, section });
        continue;
      }
      if (HEADER_DESC.test(line) && HEADER_PRICE.test(line) && !readTextLine(line, false)) {
        inTable = true;
        continue;
      }
      const read = readTextLine(line, inTable);
      if (!read) continue;
      const l = draftLine({ index: lines.length + 1, ...read, source: where });
      if (l) lines.push(l);
    }
  }
  return { lines, subtotal, vatPct };
}

const CURRENCIES: Array<[string, RegExp]> = [
  ['SAR', /\b(sar|s\.r\.?|saudi\s+riyals?)\b|ر\.\s?س|ريال/gi],
  ['USD', /\b(usd|us\s?dollars?)\b|us\$|\$/gi],
  ['EUR', /\b(eur|euros?)\b|€/gi],
  ['AED', /\b(aed|dirhams?)\b|درهم/gi],
  ['QAR', /\b(qar|qatari\s+riyals?)\b/gi],
  ['KWD', /\b(kwd|kuwaiti\s+dinars?)\b/gi],
  ['BHD', /\b(bhd|bahraini\s+dinars?)\b/gi],
  ['OMR', /\b(omr|omani\s+riyals?)\b/gi],
  ['GBP', /\b(gbp|pounds?\s+sterling)\b|£/gi],
];

export function detectCurrency(text: string): string | null {
  let best: string | null = null;
  let bestCount = 0;
  for (const [code, re] of CURRENCIES) {
    const count = (text.match(re) ?? []).length;
    if (count > bestCount) {
      best = code;
      bestCount = count;
    }
  }
  return best;
}

export function detectVatIncluded(text: string): boolean | null {
  const t = text.toLowerCase();
  if (/(exclusive\s+of\s+vat|excluding\s+vat|excl\.?\s+(of\s+)?vat|ex\.?\s*vat|vat\s+(is\s+)?(extra|excluded|not\s+included)|plus\s+vat|\+\s*vat|before\s+vat|غير\s+شامل(ة)?\s+(ال)?ضريبة|لا\s+تشمل\s+(ال)?ضريبة)/i.test(t)) {
    return false;
  }
  if (/(inclusive\s+of\s+vat|including\s+vat|incl\.?\s+(of\s+)?vat|vat\s+(is\s+)?included|prices?\s+includes?\s+vat|شامل(ة)?\s+(ال)?ضريبة|تشمل\s+(ال)?ضريبة)/i.test(t)) {
    return true;
  }
  return null;
}

export function detectQuoteReference(text: string): string {
  const re =
    /(?:quotation|quote|offer|proposal|ref(?:erence)?|عرض\s+سعر|رقم\s+العرض|المرجع)[ \t]*(?:no\.?|number|#|ref\.?)?[ \t]*[:#.\-]?[ \t]*([A-Z0-9][A-Z0-9\-/_.]{2,30})/gi;
  for (const m of text.matchAll(re)) {
    const ref = m[1]!.replace(/[.\-/]+$/, '');
    // A bare year or a plain word is not a reference.
    if (/\d/.test(ref) && !/^(19|20)\d{2}$/.test(ref)) return ref;
  }
  return '';
}

export function detectSupplierName(pages: QuoteSourcePage[]): string {
  const first = (pages[0]?.text ?? '').split('\n').map((l) => l.replace(/^Row\s+\d+:\s*/i, '').replace(/\|/g, ' ').trim()).filter(Boolean);
  for (const line of first.slice(0, 12)) {
    if (line.length > 90) continue;
    if (/(\bco\.|company|\bllc\b|\bl\.l\.c\b|\best\.?|establishment|trading|contracting|\bltd\b|limited|\binc\b|group|شركة|مؤسسة|للتجارة|للمقاولات)/i.test(line)) {
      if (/(to:|attn|attention|customer|client|bill\s*to|السادة|إلى)/i.test(line)) continue;
      return line.replace(/\s{2,}/g, ' ').slice(0, 200);
    }
  }
  return '';
}

/** Reads a supplier quotation into draft lines and the facts around them. */
export function readSupplierQuote(input: { pages: QuoteSourcePage[]; tables?: QuoteSourceTable[] }): SupplierQuoteDraft {
  const pages = input.pages ?? [];
  const tables = input.tables ?? [];
  const allText = [
    ...pages.map((p) => p.text || ''),
    ...tables.map((t) => [t.headers, ...t.rows].map((r) => r.join(' | ')).join('\n')),
  ].join('\n');

  let method: SupplierQuoteDraft['method'] = 'none';
  let read = tables.length > 0 ? readTables(tables) : { lines: [], subtotal: null, vatPct: null };
  if (read.lines.length > 0) method = 'table';
  else {
    read = readText(pages);
    if (read.lines.length > 0) method = 'text';
  }
  const lines = read.lines.slice(0, MAX_LINES).map((l, i) => ({ ...l, id: `q${i + 1}` }));

  const currency = detectCurrency(allText);
  let pricesIncludeVat = detectVatIncluded(allText);
  const vatPct = read.vatPct ?? (allText.match(/(?:vat|ضريبة[^\d\n]{0,25})\s*@?\s*\(?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i)?.[1] ?? null);
  // A VAT line under the subtotal means the line prices are before VAT.
  if (pricesIncludeVat === null && read.vatPct !== null) pricesIncludeVat = false;

  const warnings: QuoteWarning[] = [];
  if (lines.length === 0) warnings.push('no_lines_found');
  if (lines.some((l) => l.check === 'total_mismatch' || l.check === 'missing_price' || l.check === 'quantity_assumed')) {
    warnings.push('lines_need_checking');
  }
  if (read.subtotal && lines.length > 0) {
    const sum = lines.reduce((s, l) => s + (Number(l.printedTotal) || Number(l.quantity) * Number(l.unitCost) || 0), 0);
    if (!near(String(Math.round(sum * 100) / 100), read.subtotal)) warnings.push('subtotal_mismatch');
  }
  if (!currency) warnings.push('currency_unknown');
  if (pricesIncludeVat === null) warnings.push('vat_unknown');

  return {
    supplierName: detectSupplierName(pages),
    quoteReference: detectQuoteReference(allText),
    currency,
    pricesIncludeVat,
    vatPct,
    printedSubtotal: read.subtotal,
    lines,
    method,
    warnings,
  };
}
