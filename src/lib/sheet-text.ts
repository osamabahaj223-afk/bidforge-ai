/**
 * Requirements read from a spreadsheet keep the row as its cells joined by " | ". Before the parser
 * skipped the hidden cells of a merged range, a note merged across several columns came out once per
 * column ("DISCLAIMER: … | DISCLAIMER: …"), and the stored quote was often cut in the middle of the last
 * copy. This removes a cell that repeats the cell before it, or is the start of it, so requirements
 * extracted before the fix read correctly without uploading the file again.
 *
 * Only long cells count (a short value such as "Yes | Yes" can be a real repeat), and nothing else in the
 * text changes.
 */
const MIN_REPEAT = 24;

export function collapseRepeatedCells(text: string): string {
  if (!text || !text.includes(' | ')) return text;
  const cells = text.split(' | ');
  const out: string[] = [];
  for (const cell of cells) {
    const prev = out[out.length - 1];
    const a = cell.trim();
    if (prev !== undefined && a.length >= MIN_REPEAT) {
      // The first cell can carry the parser's "Row 2:" label in front of the same text.
      const b = prev.trim().replace(/^Row \d+:\s*/, '');
      // The same text again, or a copy cut short where the quote was trimmed (with or without "…").
      const cut = a.replace(/[.…\s]+$/, '');
      if (a === b || (cut.length >= MIN_REPEAT && b.startsWith(cut))) continue;
    }
    out.push(cell);
  }
  return out.join(' | ');
}
