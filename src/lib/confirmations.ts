export type ConfirmationKind = 'needs_confirmation' | 'required_evidence';

export interface PendingConfirmation {
  id: string;
  lineIndex: number;
  kind: ConfirmationKind;
  marker: string;
  statement: string;
  rawLine: string;
}

const MARKER_REGEX =
  /\[NEEDS CONFIRMATION\]|\[REQUIRED\s*[–-]\s*COMPANY TO PROVIDE VERIFIED EVIDENCE\]/gi;

function stripMarkers(line: string): string {
  return line
    .replace(MARKER_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^\s*[-*•]\s*/, '')
    .trim();
}

export function extractPendingConfirmations(content: string): PendingConfirmation[] {
  if (!content) return [];
  const lines = content.split(/\r?\n/);
  const items: PendingConfirmation[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    const matches = rawLine.match(MARKER_REGEX);
    if (!matches || matches.length === 0) continue;

    const hasRequiredEvidence = matches.some((m) => /REQUIRED/i.test(m));
    const kind: ConfirmationKind = hasRequiredEvidence ? 'required_evidence' : 'needs_confirmation';
    const marker = matches[0]!;
    const statement = stripMarkers(rawLine) || rawLine.trim();

    items.push({
      id: `conf_${i}`,
      lineIndex: i,
      kind,
      marker,
      statement,
      rawLine,
    });
  }

  return items;
}

/** A blank to fill in: an empty table cell, "Label: marker", or a marker in the middle of a sentence. */
function hasUnansweredBlank(line: string): boolean {
  const marker = new RegExp(`^(?:${MARKER_REGEX.source})$`, 'i');
  const trimmed = line.trim();
  if (trimmed.startsWith('|')) return trimmed.split('|').some((c) => marker.test(c.trim()));
  const body = trimmed.replace(/^(?:[-*•]|\d+\.)\s*/, '');
  return new RegExp(`:\\s*(?:${MARKER_REGEX.source})(?:\\s|$)|[^\\s.:\\]]\\s+(?:${MARKER_REGEX.source})\\s+[^\\s[]`, 'i').test(body);
}

export function resolveConfirmationInContent(
  content: string,
  lineIndex: number,
  replacementText?: string
): string {
  const lines = content.split(/\r?\n/);
  if (lineIndex < 0 || lineIndex >= lines.length) return content;

  const line = lines[lineIndex] ?? '';
  const trimmedReplacement = replacementText?.trim();

  if (trimmedReplacement && hasUnansweredBlank(line)) {
    // A form field: the answer goes into the first open blank and the rest of the line stays.
    const answer = trimmedReplacement.replace(MARKER_REGEX, '').replace(/\|/g, line.trimStart().startsWith('|') ? '/' : '|').replace(/\s*\n\s*/g, ' ').trim();
    let filled = false;
    lines[lineIndex] = line.replace(MARKER_REGEX, (marker) => {
      if (filled) return marker;
      filled = true;
      return answer;
    });
  } else if (trimmedReplacement) {
    const prefixMatch = line.match(/^(\s*[-*•]\s*)/);
    const prefix = prefixMatch ? prefixMatch[1]! : '';
    const cleanReplacement = trimmedReplacement.replace(MARKER_REGEX, '').trim();
    lines[lineIndex] = `${prefix}${cleanReplacement}`;
  } else if (hasUnansweredBlank(line)) {
    // Nothing is there to confirm yet: a form field needs an answer, so it stays open.
    return content;
  } else {
    lines[lineIndex] = line
      .replace(MARKER_REGEX, '')
      .replace(/\s+\|/g, ' |')
      .replace(/\|\s{2,}/g, '| ')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([.,;:])/g, '$1')
      .trimEnd();
  }

  return lines.join('\n');
}

export function resolveAllConfirmationsInContent(content: string): string {
  const pending = extractPendingConfirmations(content);
  let next = content;
  for (const item of pending) {
    next = resolveConfirmationInContent(next, item.lineIndex);
  }
  return next;
}
