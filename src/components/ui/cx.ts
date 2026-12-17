import { daysLeftInRiyadh } from '@/lib/saudi-tender/dates';

/** Join class names, skipping falsy values. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** `technical_reviewer` / `dsr_export` / `camelCase` → "Technical reviewer" / "Dsr export" / "Camel case". */
export function humanize(value: string | null | undefined): string {
  if (!value) return '';
  const spaced = String(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Turn an API error payload into a sentence a person can act on.
 * Handles plain strings, `{ error: string }`, `{ reasons: string[] }` and Zod `flatten()` output.
 */
export function apiErrorText(payload: unknown, fallback: string): string {
  if (!payload) return fallback;
  if (typeof payload === 'string') return payload;
  if (typeof payload !== 'object') return fallback;
  const obj = payload as Record<string, unknown>;
  if (Array.isArray(obj.reasons) && obj.reasons.length > 0) {
    return obj.reasons.map(String).join(' ');
  }
  const err = obj.error;
  if (typeof err === 'string' && err.trim()) return err;
  if (err && typeof err === 'object') {
    const flat = err as { formErrors?: unknown; fieldErrors?: unknown };
    const messages: string[] = [];
    if (Array.isArray(flat.formErrors)) messages.push(...flat.formErrors.map(String));
    if (flat.fieldErrors && typeof flat.fieldErrors === 'object') {
      for (const [field, list] of Object.entries(flat.fieldErrors as Record<string, unknown>)) {
        if (Array.isArray(list) && list.length > 0) {
          messages.push(`${humanize(field)}: ${list.map(String).join(', ')}`);
        }
      }
    }
    if (messages.length > 0) return messages.join(' · ');
  }
  return fallback;
}

/** Read a JSON body without throwing when the server returned something else (e.g. an HTML 500). */
export async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const data: unknown = await res.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Short, locale-stable date such as "30 Dec 2026" (Riyadh time). Falls back to the raw value. */
/** Arabic screens keep the Gregorian calendar (as the English ones do) with Arabic month names and digits. */
const DATE_LOCALE = { en: 'en-GB', ar: 'ar-SA-u-ca-gregory-nu-arab' } as const;

export function formatDate(value: string | null | undefined, lang: 'en' | 'ar' = 'en'): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return new Intl.DateTimeFormat(DATE_LOCALE[lang], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Riyadh',
  }).format(d);
}

/** "26 Nov 2026, 14:05" in Riyadh time. */
export function formatDateTime(value: string | null | undefined, lang: 'en' | 'ar' = 'en'): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 19);
  return new Intl.DateTimeFormat(DATE_LOCALE[lang], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Riyadh',
  }).format(d);
}

/**
 * Whole calendar days from today until the deadline, both read as dates in Riyadh (negative when
 * it has passed, 0 on the day). Shared with the server so every "days left" on screen agrees.
 */
export function daysUntil(value: string | null | undefined, now: Date = new Date()): number | null {
  return daysLeftInRiyadh(value, now);
}

/** Group the digits of a decimal string for display without converting it to a float. */
export function formatAmount(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const raw = String(value);
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(raw);
  if (!match) return raw;
  const [, sign, int, frac] = match;
  return `${sign ?? ''}${(int ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ?? ''}`;
}
