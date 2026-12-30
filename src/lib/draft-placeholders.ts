/**
 * Visible placeholders in suggested drafts.
 *
 * When nothing in the tender or approved knowledge backs a statement, "Suggest with AI" still writes a
 * draft, but every specific fact (a name, a number, a date, a licence or certificate) is left as a
 * placeholder such as `[ADD: CR number and expiry date]` for a person to fill in. A statement cannot be
 * confirmed while one is left (checked on the server), so a draft never passes as checked text.
 *
 * Shared by the server and the browser, so it must stay free of server imports.
 */

export type DraftLang = 'en' | 'ar';

/** `[ADD: …]` or `[أضف: …]`. */
export const DRAFT_PLACEHOLDER = /\[(?:ADD|أضف)\s*:[^\]]*\]/g;

export function placeholder(label: string, lang: DraftLang): string {
  const clean = label.replace(/[[\]]/g, '').trim();
  return lang === 'ar' ? `[أضف: ${clean}]` : `[ADD: ${clean}]`;
}

/** How many placeholders a text still holds. */
export function countPlaceholders(text: string | null | undefined): number {
  return (String(text ?? '').match(new RegExp(DRAFT_PLACEHOLDER.source, 'g')) ?? []).length;
}

export function hasUnfilledPlaceholder(text: string | null | undefined): boolean {
  return countPlaceholders(text) > 0;
}
