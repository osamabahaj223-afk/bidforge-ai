/**
 * Small helpers shared by the "Suggest with AI" services (confirmation details, requirement rows,
 * estimate assumptions and exclusions). They only compare and trim text; none of them decides what is true.
 */
import { enforceGrounding, NEEDS_CONFIRMATION } from './grounding';

const STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'must', 'shall', 'should', 'will', 'have', 'been',
  'prior', 'before', 'after', 'confirm', 'confirmation', 'needs', 'need', 'technical', 'proposal', 'section', 'provide',
  'verified', 'evidence', 'required', 'company', 'vendor', 'bidder', 'tender', 'client',
]);

/** Distinct content words of four letters or more, English or Arabic. */
export function words(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9\u0600-\u06ff]+/)
        .filter((t) => t.length >= 4 && !STOP.has(t))
    ),
  ];
}

export function overlap(a: string[], text: string): number {
  const hay = text.toLowerCase();
  return a.filter((w) => hay.includes(w)).length;
}

export function firstSentences(text: string, max = 320): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('。'), cut.lastIndexOf('؛'));
  return (stop > 80 ? cut.slice(0, stop + 1) : `${cut.trimEnd()}…`).trim();
}

/** Text that is going into a prompt line outside a framed block: no angle brackets or square brackets. */
export function plain(text: string | null | undefined): string {
  return String(text ?? '').replace(/[<>\[\]]/g, '').trim();
}

const CITED = /\bREQ-\d{3,}\b|\[Source:|\[ka_[A-Za-z0-9_-]+\]|\[Bid record\]/;
const KNOWLEDGE_CITED = /\[ka_[A-Za-z0-9_-]+\]/;

export interface GroundedField {
  /** The sentences that cite a source the bid holds; empty when none survived. */
  text: string;
  /** Sentences left out because they cited nothing, or nothing the field accepts. */
  dropped: number;
  /** Set when the guardrail refused the whole text (an unknown citation, or a price). */
  refused?: string;
}

/**
 * Runs one field of model text through the grounding guardrail and keeps only cited sentences. A short
 * line such as a person's name is exactly what must not be invented, so length does not excuse a sentence.
 * `needKnowledge` keeps only sentences that cite approved knowledge: proof of what the company has done can
 * come from its library, never from the tender itself.
 */
export function groundField(
  raw: string,
  ctx: { assetIds: ReadonlySet<string>; sourceFileIds: ReadonlySet<string>; needKnowledge?: boolean }
): GroundedField {
  const body = raw.replace(/\s+/g, ' ').trim();
  if (!body || /^(none|n\/a|-|لا شيء|لا يوجد)\.?$/i.test(body)) return { text: '', dropped: 0 };
  const sentences = body.split(/(?<=[.!?؟])\s+/).filter(Boolean);
  // The guardrail rejects text under 20 characters as empty; a short cited line is still checked below.
  const joined = sentences.join('\n');
  const grounded = enforceGrounding(joined.length >= 20 ? joined : `${joined}\n${'.'.repeat(20)}`, {
    accessibleAssetIds: ctx.assetIds,
    accessibleSourceFileIds: ctx.sourceFileIds,
    allowPricing: false,
    accessibleTeamDetailIds: new Set(),
  });
  if (!grounded.ok) return { text: '', dropped: sentences.length, refused: grounded.reason };
  const lines = grounded.content
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\.+$/.test(l));
  const kept = lines.filter(
    (l) => CITED.test(l) && !l.includes(NEEDS_CONFIRMATION) && (!ctx.needKnowledge || KNOWLEDGE_CITED.test(l))
  );
  return { text: kept.join(' '), dropped: lines.length - kept.length };
}

/** Reads "LABEL: value" lines from a model reply. A value may run on over the lines that follow it. */
export function readLabelled(raw: string, labels: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const re = new RegExp(`^\\s*(${labels.join('|')})\\s*:\\s*(.*)$`, 'i');
  let current: string | null = null;
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    const m = re.exec(line);
    if (m) {
      current = m[1]!.toUpperCase();
      out[current] = m[2]!.trim();
    } else if (current && line.trim()) {
      out[current] = `${out[current]} ${line.trim()}`.trim();
    }
  }
  return out;
}

/** The MISSING line of a model reply as a short list, without "none". */
export function readMissing(value: string | undefined): string[] {
  return String(value ?? '')
    .split(/;|؛/)
    .map((m) => m.replace(/[<>]/g, '').trim())
    .filter((m) => m && !/^none\.?$/i.test(m) && m !== 'لا شيء')
    .slice(0, 6);
}
