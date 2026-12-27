import type { TemplateConfig } from './types';

export type InlineRun =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string }
  | { type: 'citation'; label: string }
  | { type: 'needsConfirmation'; text: string };

export type RichBlock =
  | { type: 'heading'; level: 1 | 2 | 3; runs: InlineRun[] }
  | { type: 'paragraph'; runs: InlineRun[] }
  | { type: 'list'; ordered: boolean; items: Array<{ level: number; runs: InlineRun[] }> }
  | { type: 'table'; headers: InlineRun[][]; rows: InlineRun[][][] }
  | { type: 'callout'; runs: InlineRun[] }
  | { type: 'pageBreak' };

export interface NormalizedCitationEntry {
  number: number;
  label: string;
  detail: string;
}

/**
 * Formats ISO dates according to template localization preferences (English or Arabic-ready).
 */
export function formatLocalDate(
  isoDate: string,
  dateFormat: TemplateConfig['dateFormat'] = 'DD MMM YYYY',
  lang: 'en' | 'ar' | 'bilingual' = 'en'
): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate.slice(0, 10);

  if (dateFormat === 'YYYY-MM-DD') {
    return parsed.toISOString().slice(0, 10);
  }
  if (dateFormat === 'DD/MM/YYYY') {
    const d = String(parsed.getUTCDate()).padStart(2, '0');
    const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const y = parsed.getUTCFullYear();
    return `${d}/${m}/${y}`;
  }
  return parsed.toLocaleDateString(lang === 'ar' ? 'ar-SA' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Formats monetary amounts cleanly with thousands separators and template prefix/suffix style.
 */
export function formatLocalCurrency(
  amount: string | number,
  currency = 'SAR',
  style: TemplateConfig['currencyDisplay'] = 'prefix'
): string {
  const num = typeof amount === 'number' ? amount : Number(amount);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : String(amount);
  return style === 'suffix' ? `${formatted} ${currency}` : `${currency} ${formatted}`;
}

/**
 * Strips any residual raw Markdown symbols that were unmatched (unpaired **, backticks, heading hashes).
 */
export function sanitizeResidualMarkdown(text: string): string {
  return text
    .replace(/\*\*/g, '')
    .replace(/(^|\s)\*(?=\S)|(?<=\S)\*(\s|$)/g, '$1$2')
    .replace(/`/g, '')
    .replace(/^#{1,6}\s+/gm, '');
}

/**
 * Parses inline formatting (**bold**, *italic*, `code`, [1] citations, [NEEDS CONFIRMATION])
 * into clean typed runs with zero Markdown delimiter characters left behind.
 */
export function parseInlineRuns(raw: string): InlineRun[] {
  const runs: InlineRun[] = [];
  const tokenRegex =
    /(\[NEEDS CONFIRMATION\]|\[REQUIRED\s*[–-]\s*COMPANY TO PROVIDE VERIFIED EVIDENCE\]|\[\d+\]|\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|`[^`\n]+?`)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const plain = sanitizeResidualMarkdown(raw.slice(lastIndex, match.index));
      if (plain) runs.push({ type: 'text', text: plain });
    }
    const token = match[0];
    if (token === '[NEEDS CONFIRMATION]') {
      runs.push({ type: 'needsConfirmation', text: 'Needs Reviewer Confirmation' });
    } else if (/^\[REQUIRED\s*[–-]\s*COMPANY TO PROVIDE VERIFIED EVIDENCE\]$/i.test(token)) {
      runs.push({ type: 'needsConfirmation', text: 'Required — Company to Provide Verified Evidence' });
    } else if (/^\[\d+\]$/.test(token)) {
      runs.push({ type: 'citation', label: token });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      runs.push({ type: 'bold', text: sanitizeResidualMarkdown(token.slice(2, -2)) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push({ type: 'italic', text: sanitizeResidualMarkdown(token.slice(1, -1)) });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      runs.push({ type: 'code', text: token.slice(1, -1) });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < raw.length) {
    const tail = sanitizeResidualMarkdown(raw.slice(lastIndex));
    if (tail) runs.push({ type: 'text', text: tail });
  }

  return runs.length > 0 ? runs : [{ type: 'text', text: '' }];
}

function isTableSeparatorLine(line: string): boolean {
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-*:?\s*\|?$/.test(line.trim());
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

/**
 * Converts proposal section text (whether rich Markdown, plain prose, tables, or nested lists)
 * into a structured RichBlock AST with zero raw Markdown symbols.
 */
export function parseRichBlocks(rawContent: string): RichBlock[] {
  const lines = rawContent.replace(/\r\n/g, '\n').split('\n');
  const blocks: RichBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Explicit page break directive
    if (/^(---|===|\[PAGE BREAK\]|<!--\s*pagebreak\s*-->)$/i.test(trimmed)) {
      blocks.push({ type: 'pageBreak' });
      i += 1;
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1]!.length) as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, runs: parseInlineRuns(headingMatch[2]!) });
      i += 1;
      continue;
    }

    // Table (| col1 | col2 |)
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1] ?? '')) {
      const headers = splitTableCells(trimmed).map((cell) => parseInlineRuns(cell));
      i += 2;
      const rows: InlineRun[][][] = [];
      while (i < lines.length) {
        const rowLine = (lines[i] ?? '').trim();
        if (!rowLine.includes('|')) break;
        rows.push(splitTableCells(rowLine).map((cell) => parseInlineRuns(cell)));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote / Callout (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'callout', runs: parseInlineRuns(quoteLines.join(' ')) });
      continue;
    }

    // Bullet or numbered list (supports 2-space / tab indentation)
    const listItemMatch = rawLine.match(/^(\s*)([-*•]|\d+[.)])\s+(.+)$/);
    if (listItemMatch) {
      const ordered = /^\d+[.)]$/.test(listItemMatch[2]!);
      const items: Array<{ level: number; runs: InlineRun[] }> = [];
      while (i < lines.length) {
        const cur = lines[i] ?? '';
        const m = cur.match(/^(\s*)([-*•]|\d+[.)])\s+(.+)$/);
        if (!m) break;
        const indentSpaces = (m[1] ?? '').replace(/\t/g, '  ').length;
        const level = indentSpaces >= 2 ? 1 : 0;
        items.push({ level, runs: parseInlineRuns(m[3]!) });
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Standard paragraph (join consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = (lines[i] ?? '').trim();
      if (
        !next ||
        /^(#{1,3}\s+|>\s?|[-*•]\s+|\d+[.)]\s+|---$|===$|\[PAGE BREAK\])/i.test(next) ||
        (next.includes('|') && isTableSeparatorLine(lines[i + 1] ?? ''))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({ type: 'paragraph', runs: parseInlineRuns(paraLines.join(' ')) });
  }

  return blocks;
}

/**
 * Shared document-wide citation registry so identical sources reuse the same footnote number
 * across all sections instead of duplicating entries per section.
 */
export class CitationRegistry {
  private seen = new Map<string, number>();
  private entries: NormalizedCitationEntry[] = [];
  private nextNum = 1;

  constructor(private readonly sourceLookup: Map<string, string> = new Map()) {}

  register(detail: string, shortLabel?: string): string {
    const key = detail.trim();
    const existing = this.seen.get(key);
    if (existing !== undefined) {
      return `[${existing}]`;
    }
    const num = this.nextNum++;
    this.seen.set(key, num);
    this.entries.push({
      number: num,
      label: shortLabel ?? key,
      detail: key,
    });
    return `[${num}]`;
  }

  normalizeText(rawText: string): string {
    let text = rawText;

    text = text.replace(/\[Source:\s*`?([^\]`,]+)`?,\s*([^\]]+)\]/gi, (_m, id: string, loc: string) => {
      const friendly = this.sourceLookup.get(id.trim()) ?? id.trim();
      return this.register(`${friendly} (${loc.trim()})`, friendly);
    });

    text = text.replace(/\(المصدر:\s*ملف\s*`?([^`،)]+)`?،\s*([^)]+)\)/g, (_m, id: string, loc: string) => {
      const friendly = this.sourceLookup.get(id.trim()) ?? id.trim();
      return this.register(`${friendly} (${loc.trim()})`, friendly);
    });

    text = text.replace(/\[((?:ka|sf)_[a-zA-Z0-9_-]+)\]/g, (_m, id: string) => {
      const friendly = this.sourceLookup.get(id.trim()) ?? id.trim();
      return this.register(friendly, friendly);
    });

    // Details a person on the bid team confirmed for a statement, and facts from the bid's own record.
    text = text.replace(/\[Team:\s*(cd_[a-zA-Z0-9_-]+)\]/g, (_m, id: string) => {
      const friendly = this.sourceLookup.get(id.trim()) ?? this.sourceLookup.get('team') ?? 'Confirmed by the bid team';
      return this.register(friendly, friendly);
    });
    text = text.replace(/\[Bid record\]/g, () => {
      const friendly = this.sourceLookup.get('bid_record') ?? 'Bid record';
      return this.register(friendly, friendly);
    });

    return text;
  }

  getEntries(): NormalizedCitationEntry[] {
    return [...this.entries];
  }
}

/**
 * Converts noisy inline source citations into clean numbered footnote/endnote markers (`[1]`, `[2]`)
 * and returns a deduplicated Source References table.
 */
export function normalizeCitationsToEndnotes(
  rawText: string,
  sourceLookup: Map<string, string> = new Map(),
  _startIndex = 1
): {
  cleanText: string;
  citations: NormalizedCitationEntry[];
} {
  const registry = new CitationRegistry(sourceLookup);
  const cleanText = registry.normalizeText(rawText);
  return { cleanText, citations: registry.getEntries() };
}
