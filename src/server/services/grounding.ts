/**
 * Grounding enforcement for draft text.
 *
 * Rule (AGENTS.md §3.2): every factual claim in a draft section must link to an accessible
 * citation or be visibly marked [NEEDS CONFIRMATION]. This module is what makes that rule
 * mechanical instead of a request in a prompt:
 *   - a citation to an ID the tenant cannot access is a hard failure (the draft is rejected);
 *   - pricing in a technical document is a hard failure;
 *   - any substantive line with neither a valid citation nor a marker gets the marker appended.
 */

import { verifyClaimGrounding } from './hybrid-retrieval';

export const NEEDS_CONFIRMATION = '[NEEDS CONFIRMATION]';
export const REQUIRED_EVIDENCE_PLACEHOLDER = '[REQUIRED – COMPANY TO PROVIDE VERIFIED EVIDENCE]';

const ASSET_CITATION = /\[(ka_[A-Za-z0-9_-]+)\]/g;
const SOURCE_CITATION = /\[Source:\s*([A-Za-z0-9_-]+)[^\]]*\]/g;
const REQUIREMENT_CODE = /\bREQ-\d{3,}\b/;
/** Details a person on the bid team entered and confirmed against a statement (section_confirmation_details). */
const TEAM_CITATION = /\[Team:\s*(cd_[A-Za-z0-9_-]+)\]/g;
/** A fact from the bid's own record: tender reference, customer, deadline, duration. */
const BID_RECORD_CITATION = '[Bid record]';
export const PRICING_PATTERN =
  /(?:\b(?:SAR|AED|QAR|KWD|OMR|BHD|USD|EUR|GBP)\s?\d|\d[\d,.]*\s?(?:SAR|AED|QAR|KWD|OMR|BHD|USD|EUR|GBP)\b|[$€£]\s?\d|ريال|درهم|دينار|ر\.\s?[سقع]|د\.\s?[إكب])/i;

export interface GroundingContext {
  accessibleAssetIds: ReadonlySet<string>;
  accessibleSourceFileIds: ReadonlySet<string>;
  /** Pricing figures are allowed (commercial document, or a template that explicitly asks for them). */
  allowPricing: boolean;
  /** Optional map of accessible citation ID -> excerpt text for semantic overlap verification. */
  citedTextsById?: ReadonlyMap<string, string>;
  /**
   * Confirmed details the bid team entered for this section. When given, a [Team: id] citation must name
   * one of them; when left out, [Team: ...] citations are not checked (callers that never see them).
   */
  accessibleTeamDetailIds?: ReadonlySet<string>;
}

export interface ExtractedCitations {
  citedAssetIds: string[];
  citedSourceFileIds: string[];
  citedTeamDetailIds: string[];
  unknownIds: string[];
  needsConfirmationCount: number;
}

export function countNeedsConfirmation(content: string): number {
  return (
    content.match(
      /\[NEEDS CONFIRMATION\]|\[REQUIRED\s*[–-]\s*COMPANY TO PROVIDE VERIFIED EVIDENCE\]/gi
    ) ?? []
  ).length;
}

/** Finds every citation token in the text and separates accessible IDs from unknown ones. */
export function extractCitations(content: string, ctx: Omit<GroundingContext, 'allowPricing'>): ExtractedCitations {
  const assets = new Set<string>();
  const sources = new Set<string>();
  const team = new Set<string>();
  const unknown = new Set<string>();

  for (const m of content.matchAll(ASSET_CITATION)) {
    const id = m[1]!;
    if (ctx.accessibleAssetIds.has(id)) assets.add(id);
    else unknown.add(id);
  }
  for (const m of content.matchAll(SOURCE_CITATION)) {
    const id = m[1]!;
    if (ctx.accessibleSourceFileIds.has(id)) sources.add(id);
    else unknown.add(id);
  }
  if (ctx.accessibleTeamDetailIds) {
    for (const m of content.matchAll(TEAM_CITATION)) {
      const id = m[1]!;
      if (ctx.accessibleTeamDetailIds.has(id)) team.add(id);
      else unknown.add(id);
    }
  }

  return {
    citedAssetIds: [...assets],
    citedSourceFileIds: [...sources],
    citedTeamDetailIds: [...team],
    unknownIds: [...unknown],
    needsConfirmationCount: countNeedsConfirmation(content),
  };
}

function isStructuralLine(trimmed: string): boolean {
  if (trimmed.length === 0) return true;
  if (trimmed.startsWith('#')) return true; // headings
  if (trimmed.startsWith('>')) return true; // governance notices
  if (/^\|?\s*:?-{2,}/.test(trimmed)) return true; // table separator
  if (/^[-*_]{3,}$/.test(trimmed)) return true; // horizontal rule
  return false;
}

function isTableHeaderRow(lines: string[], index: number): boolean {
  const next = lines[index + 1]?.trim() ?? '';
  return lines[index]!.trim().startsWith('|') && /^\|?\s*:?-{2,}/.test(next);
}

function plainLength(trimmed: string): number {
  return trimmed.replace(/[|*_`#>\-\s]/g, '').length;
}

function appendMarker(line: string): string {
  const trimmedEnd = line.replace(/\s+$/, '');
  if (trimmedEnd.trimStart().startsWith('|') && trimmedEnd.endsWith('|')) {
    return `${trimmedEnd.slice(0, -1).replace(/\s+$/, '')} ${NEEDS_CONFIRMATION} |`;
  }
  return `${trimmedEnd} ${NEEDS_CONFIRMATION}`;
}

export type GroundingOutcome =
  | { ok: true; content: string; addedMarkers: number; citations: ExtractedCitations }
  | { ok: false; reason: 'unknown_citation' | 'pricing_in_technical_document' | 'empty_output'; detail: string };

/**
 * Validates model-written draft text and makes unsupported lines visible.
 * Model output is untrusted: this never executes or interprets it, it only inspects text.
 */
export function enforceGrounding(rawContent: string, ctx: GroundingContext): GroundingOutcome {
  const content = rawContent.replace(/\r\n/g, '\n').trim();
  if (content.length < 20) {
    return { ok: false, reason: 'empty_output', detail: 'Draft text is too short to be a section' };
  }

  const initial = extractCitations(content, ctx);
  if (initial.unknownIds.length > 0) {
    return {
      ok: false,
      reason: 'unknown_citation',
      detail: `Draft cites ${initial.unknownIds.length} ID(s) that are not accessible evidence for this bid`,
    };
  }

  const lines = content.split('\n');
  if (!ctx.allowPricing) {
    const offending = lines.find((l) => PRICING_PATTERN.test(l));
    if (offending) {
      return {
        ok: false,
        reason: 'pricing_in_technical_document',
        detail: 'Draft contains pricing figures, which belong only in the commercial document',
      };
    }
  }

  let addedMarkers = 0;
  const out = lines.map((line, i) => {
    const trimmed = line.trim();
    if (isStructuralLine(trimmed) || isTableHeaderRow(lines, i)) return line;
    if (plainLength(trimmed) < 40) return line; // labels, short bullets, list lead-ins

    const assetMatch = line.match(new RegExp(ASSET_CITATION.source));
    const sourceMatch = line.match(new RegExp(SOURCE_CITATION.source));
    // A [Team: id] citation counts only when the caller passed the section's confirmed details, so it
    // has already been checked against them above.
    const teamMatch = ctx.accessibleTeamDetailIds ? line.match(new RegExp(TEAM_CITATION.source)) : null;
    const hasToken =
      line.includes(NEEDS_CONFIRMATION) ||
      REQUIREMENT_CODE.test(line) ||
      line.includes(BID_RECORD_CITATION) ||
      Boolean(teamMatch) ||
      Boolean(assetMatch) ||
      Boolean(sourceMatch);

    if (!hasToken) {
      addedMarkers += 1;
      return appendMarker(line);
    }

    // If caller supplied source excerpts, verify the cited excerpt actually supports the claim.
    if (ctx.citedTextsById && !line.includes(NEEDS_CONFIRMATION)) {
      const citedId = assetMatch?.[1] ?? sourceMatch?.[1];
      const citedExcerpt = citedId ? ctx.citedTextsById.get(citedId) : undefined;
      if (citedExcerpt) {
        const check = verifyClaimGrounding(line, citedExcerpt);
        if (!check.supported) {
          addedMarkers += 1;
          return appendMarker(line);
        }
      }
    }

    return line;
  });

  const finalContent = out.join('\n');
  return { ok: true, content: finalContent, addedMarkers, citations: extractCitations(finalContent, ctx) };
}
