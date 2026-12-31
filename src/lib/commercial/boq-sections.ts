import Decimal from 'decimal.js';

/**
 * Section headings in the estimate's BOQ lines (D-047).
 *
 * A heading is not a row of its own: every line carries the title of the section it sits under in
 * `section`, and consecutive lines with the same title form one section. That keeps every priced
 * line exactly as it was (totals, tax, margin, the supplier-quote cost basis and every reader of
 * line_items_json ignore the field), and estimates saved before sections existed simply have one
 * untitled group. A heading therefore always has at least one line under it.
 */

export const SECTION_TITLE_MAX = 120;

export interface SectionedLine {
  section?: string | null;
}

export interface SectionGroup<T> {
  /** The section's title; '' for lines that sit under no heading. */
  title: string;
  /** Index of the group's first line in the full list. */
  start: number;
  /** Index after the group's last line. */
  end: number;
  lines: T[];
}

/** Trims, collapses spaces and caps a section title; '' when there is none. */
export function normalizeSectionTitle(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SECTION_TITLE_MAX);
}

/** True when at least one line sits under a heading. */
export function hasSections(lines: readonly SectionedLine[]): boolean {
  return lines.some((l) => normalizeSectionTitle(l.section) !== '');
}

/** Consecutive lines with the same section title, in order. */
export function groupBySection<T extends SectionedLine>(lines: readonly T[]): Array<SectionGroup<T>> {
  const groups: Array<SectionGroup<T>> = [];
  lines.forEach((line, i) => {
    const title = normalizeSectionTitle(line.section);
    const last = groups[groups.length - 1];
    if (last && last.title === title) {
      last.lines.push(line);
      last.end = i + 1;
    } else {
      groups.push({ title, start: i, end: i + 1, lines: [line] });
    }
  });
  return groups;
}

export interface SectionFigures {
  title: string;
  lineCount: number;
  /** Quantity × sell rate, before any discount. The section figures add up to the estimate's subtotal. */
  grossSell: string | null;
  /** After line discounts, before the overall discount and VAT. */
  netSell: string | null;
  lineCost: string | null;
}

type PricedLine = SectionedLine & { grossSell?: string; netSell?: string; lineCost?: string };

function sum(lines: readonly PricedLine[], key: 'grossSell' | 'netSell' | 'lineCost'): string | null {
  let total = new Decimal(0);
  for (const l of lines) {
    const raw = l[key];
    if (raw === undefined || raw === null || !/^-?\d+(\.\d+)?$/.test(String(raw))) return null;
    total = total.plus(new Decimal(String(raw)));
  }
  return total.toFixed(2);
}

/**
 * Totals of each section from lines the server has already priced (each line's amounts are rounded
 * to the cent on the server, so the sums are exact). A figure is null when any line in the section
 * has not been priced yet, for example a line added since the last save.
 */
export function sectionFigures(lines: readonly PricedLine[]): SectionFigures[] {
  return groupBySection(lines).map((g) => ({
    title: g.title,
    lineCount: g.lines.length,
    grossSell: sum(g.lines, 'grossSell'),
    netSell: sum(g.lines, 'netSell'),
    lineCost: sum(g.lines, 'lineCost'),
  }));
}

// ---------------------------------------------------------------- editing (pure, used by the screen)

function groupAt<T extends SectionedLine>(lines: readonly T[], start: number): SectionGroup<T> | undefined {
  return groupBySection(lines).find((g) => g.start === start);
}

/** Gives every line of the section that starts at `start` a new title. An empty title is ignored. */
export function renameSection<T extends SectionedLine>(lines: readonly T[], start: number, title: string): T[] {
  const g = groupAt(lines, start);
  const next = normalizeSectionTitle(title);
  if (!g || !next) return [...lines];
  return lines.map((l, i) => (i >= g.start && i < g.end ? { ...l, section: next } : l));
}

/**
 * Removes the heading of the section that starts at `start` but keeps its lines: they join the
 * section above, or sit under no heading when it was the first section.
 */
export function removeSectionHeading<T extends SectionedLine>(lines: readonly T[], start: number): T[] {
  const g = groupAt(lines, start);
  if (!g) return [...lines];
  const above = start > 0 ? normalizeSectionTitle(lines[start - 1]!.section) : '';
  return lines.map((l, i) => (i >= g.start && i < g.end ? { ...l, section: above } : l));
}

/** Moves the whole section that starts at `start` (heading and lines) one section up or down. */
export function moveSection<T extends SectionedLine>(lines: readonly T[], start: number, direction: -1 | 1): T[] {
  const groups = groupBySection(lines);
  const idx = groups.findIndex((g) => g.start === start);
  const other = idx + direction;
  if (idx < 0 || other < 0 || other >= groups.length) return [...lines];
  const order = groups.map((_, i) => i);
  order[idx] = other;
  order[other] = idx;
  return order.flatMap((i) => groups[i]!.lines);
}

/** Starts a new section at the end of the list, with `line` as its first line. */
export function addSection<T extends SectionedLine>(lines: readonly T[], title: string, line: T): T[] {
  return [...lines, { ...line, section: normalizeSectionTitle(title) }];
}

/** Adds `line` as the last line of the section that starts at `start`. */
export function addLineToSection<T extends SectionedLine>(lines: readonly T[], start: number, line: T): T[] {
  const g = groupAt(lines, start);
  if (!g) return [...lines, line];
  const placed = { ...line, section: g.title };
  return [...lines.slice(0, g.end), placed, ...lines.slice(g.end)];
}

/** A title not used by any section yet: "New section", "New section 2", … */
export function nextSectionTitle(lines: readonly SectionedLine[], base: string): string {
  const used = new Set(lines.map((l) => normalizeSectionTitle(l.section)));
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base} ${n}`;
    if (!used.has(candidate)) return candidate;
  }
  return base;
}

/**
 * Moves the line at `index` to the end of the section that starts at `targetStart` (a start index in
 * the list as it is now). A section left with no lines loses its heading.
 */
export function moveLineToSection<T extends SectionedLine>(lines: readonly T[], index: number, targetStart: number): T[] {
  const target = groupAt(lines, targetStart);
  const line = lines[index];
  if (!target || !line || (index >= target.start && index < target.end)) return [...lines];
  const without = lines.filter((_, i) => i !== index);
  const insertAt = index < target.end ? target.end - 1 : target.end;
  const placed = { ...line, section: target.title };
  return [...without.slice(0, insertAt), placed, ...without.slice(insertAt)];
}
