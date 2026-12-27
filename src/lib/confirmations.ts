export type ConfirmationKind = 'needs_confirmation' | 'required_evidence';

export interface PendingConfirmation {
  id: string;
  lineIndex: number;
  kind: ConfirmationKind;
  marker: string;
  statement: string;
  rawLine: string;
}

/** A statement backed by details that a person on the bid team entered and confirmed. */
export const TEAM_CITATION = /\[Team:\s*(cd_[A-Za-z0-9_-]+)\]/g;
/** A statement taken from the bid's own record in the app (tender reference, customer, deadline). */
export const BID_RECORD_CITATION = '[Bid record]';

export function teamCitation(detailId: string): string {
  return `[Team: ${detailId}]`;
}

function stripTeamCitations(text: string): string {
  return text.replace(new RegExp(TEAM_CITATION.source, 'g'), '').replace(/\s{2,}/g, ' ');
}

const MAX_DETAILS = 2000;
export const CONFIRMATION_DETAILS_MAX = MAX_DETAILS;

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

/** True when the line is a blank to fill in, so it cannot be confirmed without an answer. */
export function needsAnswer(line: string): boolean {
  return hasUnansweredBlank(line);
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
  replacementText?: string,
  /** Id of the saved details row, written after the answer as a [Team: id] citation. */
  detailId?: string
): string {
  const lines = content.split(/\r?\n/);
  if (lineIndex < 0 || lineIndex >= lines.length) return content;

  const line = lines[lineIndex] ?? '';
  const cite = detailId && /^cd_[A-Za-z0-9_-]+$/.test(detailId) ? ` ${teamCitation(detailId)}` : '';
  // Details stay on the statement's own line, so the line numbers of the other statements do not move.
  const trimmedReplacement = replacementText?.trim()
    ? `${stripTeamCitations(replacementText).replace(/\s*\n\s*/g, ' ').trim()}${cite}`
    : undefined;

  if (trimmedReplacement && hasUnansweredBlank(line)) {
    // A form field: the answer goes into the first open blank and the rest of the line stays.
    const answer = trimmedReplacement.replace(MARKER_REGEX, '').replace(/\|/g, line.trimStart().startsWith('|') ? '/' : '|').replace(/\s*\n\s*/g, ' ').trim();
    let filled = false;
    lines[lineIndex] = line.replace(MARKER_REGEX, (marker) => {
      if (filled) return marker;
      filled = true;
      return answer;
    });
  } else if (trimmedReplacement && line.trimStart().startsWith('|')) {
    // A table row keeps its columns: the details take the place of the cell that holds the marker.
    const answer = trimmedReplacement.replace(MARKER_REGEX, '').replace(/\|/g, '/').trim();
    const cells = line.split('|');
    const at = cells.findIndex((c) => new RegExp(MARKER_REGEX.source, 'i').test(c));
    if (at < 0) return content;
    cells[at] = ` ${answer} `;
    lines[lineIndex] = cells.join('|');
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

/**
 * A stable key for a statement: its wording with markers, citations, list bullets, punctuation and case
 * removed. The same statement keeps its key when its line moves or the section is redrafted, so the details
 * a person entered stay attached to it. FNV-1a, twice with different seeds, so client and server agree
 * without a crypto library.
 */
export function statementKey(statement: string): string {
  const normalized = stripTeamCitations(statement)
    .replace(MARKER_REGEX, ' ')
    .replace(/\[Source:[^\]]*\]|\[(?:ka|sf)_[A-Za-z0-9_-]+\]|\[Bid record\]/gi, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < normalized.length; i++) {
      h ^= normalized.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return `sk_${fnv(0x811c9dc5)}${fnv(0x01000193)}`;
}

export interface SavedConfirmationDetail {
  id: string;
  statementKey: string;
  details: string;
  status: 'provided' | 'confirmed';
}

/**
 * Writes saved, confirmed details back into text that still has the markers, for example after a redraft.
 * A confirmed statement with details becomes those details with a [Team: id] citation. A statement a person
 * confirmed without details loses its marker, unless it is a blank to fill in, which stays open.
 * Details that were only saved (not confirmed) do not change the text: the statement waits for its Confirm.
 */
export function applySavedConfirmationDetails(
  content: string,
  saved: ReadonlyArray<SavedConfirmationDetail>
): { content: string; applied: number } {
  if (!content || saved.length === 0) return { content, applied: 0 };
  const byKey = new Map(saved.filter((d) => d.status === 'confirmed').map((d) => [d.statementKey, d]));
  if (byKey.size === 0) return { content, applied: 0 };
  let next = content;
  let applied = 0;
  for (const item of extractPendingConfirmations(content)) {
    const match = byKey.get(statementKey(item.statement));
    if (!match) continue;
    const resolved = match.details.trim()
      ? resolveConfirmationInContent(next, item.lineIndex, match.details, match.id)
      : resolveConfirmationInContent(next, item.lineIndex);
    if (resolved !== next) {
      next = resolved;
      applied += 1;
    }
  }
  return { content: next, applied };
}

/**
 * Confirm all, the safe way: only statements that have details are confirmed. A statement without
 * details stays open, so nothing is marked as checked unless a person wrote what makes it true or
 * confirmed that one line on its own.
 */
export function resolveConfirmationsWithDetails(
  content: string,
  detailsByLine: ReadonlyMap<number, { details: string; detailId?: string }>
): { content: string; confirmed: number; skipped: number } {
  // Bottom to top, so a change on one line can never shift the line of a statement still to come.
  const pending = extractPendingConfirmations(content).reverse();
  let next = content;
  let confirmed = 0;
  let skipped = 0;
  for (const item of pending) {
    const entry = detailsByLine.get(item.lineIndex);
    if (!entry || !entry.details.trim()) {
      skipped += 1;
      continue;
    }
    const resolved = resolveConfirmationInContent(next, item.lineIndex, entry.details.slice(0, MAX_DETAILS), entry.detailId);
    if (resolved !== next) {
      next = resolved;
      confirmed += 1;
    } else {
      skipped += 1;
    }
  }
  return { content: next, confirmed, skipped };
}
