/**
 * Notes that are for the bid team only. They show on screen and in draft exports, and never in an
 * approved (final) export. New notes start with the marker below; the other patterns catch notes
 * that earlier versions wrote into sections that are still saved.
 */
export const DRAFT_NOTE_EN = 'Draft note:';
export const DRAFT_NOTE_AR = 'ملاحظة المسودة:';

export function draftNote(lang: 'en' | 'ar', en: string, ar: string): string {
  return lang === 'ar' ? `> ${DRAFT_NOTE_AR} ${ar}` : `> ${DRAFT_NOTE_EN} ${en}`;
}

const NOTE_LINE =
  /^\s*>\s*(?:\*\*)?(?:Draft note:|ملاحظة المسودة:|Demo Commercial Governance Notice|Template draft notice|تنويه \(العرض|ملاحظة حوكمة)/;
const INTERNAL_LINE = /\*\*Requires Authorized Review\*\*/;
const INTERNAL_PHRASES: RegExp[] = [
  /\s*\((?:Requires Finance Confirmation|خاضعة لمراجعة المالية)\)/g,
  /\s*المقدرة \(خاضعة لمراجعة المالية\)/g,
  /\s*\*\(Shares conflict group [^\n]*?Verify before citing\.\)\*/g,
];

export function hasDraftNotes(content: string): boolean {
  return stripDraftNotes(content) !== content;
}

/** The text as a client may see it. Tender text a person wrote is never touched. */
export function stripDraftNotes(content: string): string {
  const lines = content.split('\n');
  const kept = lines.filter((l) => !NOTE_LINE.test(l) && !INTERNAL_LINE.test(l));
  let out = kept.join('\n');
  for (const p of INTERNAL_PHRASES) out = out.replace(p, '');
  if (kept.length !== lines.length) out = out.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
  return out;
}
