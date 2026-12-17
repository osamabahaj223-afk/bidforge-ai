/**
 * Date helpers for Saudi tenders: Umm al-Qura (Hijri) display next to Gregorian dates, calendar and
 * working-day arithmetic, and the procurement regime that applies to a tender's announcement date.
 *
 * All dates are plain ISO calendar dates (YYYY-MM-DD) handled in UTC, so the result never depends
 * on the server's or browser's time zone.
 */

import { GTPL_1448_ESTIMATED_EFFECTIVE_DATE, type ProcurementRegime } from './catalogue';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = ISO_DATE.exec(value.trim().slice(0, 10));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  // Reject dates JavaScript silently rolls over, such as 2026-02-31.
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) {
    return null;
  }
  return d;
}

export function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addCalendarDays(iso: string, days: number): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

/** Saudi weekend: Friday (5) and Saturday (6). */
export function isSaudiWeekend(d: Date): boolean {
  const day = d.getUTCDay();
  return day === 5 || day === 6;
}

/**
 * Adds working days, skipping Fridays and Saturdays. Official holidays (the Eid holidays and
 * national days) are not skipped, so results are a lower bound and are labelled approximate.
 */
export function addWorkingDays(iso: string, days: number): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  let added = 0;
  while (added < days) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!isSaudiWeekend(d)) added += 1;
  }
  return toIsoDate(d);
}

/** Whole days from `fromIso` to `toIso` (negative when `toIso` is earlier). */
export function daysBetween(fromIso: string, toIso: string): number | null {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Riyadh is UTC+03:00 all year (no daylight saving). */
export const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * The calendar date in Riyadh (YYYY-MM-DD) of a timestamp, or of a plain ISO date. Saudi tender
 * deadlines are Riyadh times, so a deadline late on the 20th in UTC can already be the 21st here.
 */
export function riyadhDate(value: string | Date): string | null {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Whole calendar days from today in Riyadh to the deadline's calendar date in Riyadh: 0 on the
 * day itself, negative once it has passed. Every screen that shows "days left" uses this, so the
 * bid header, the bids list and Bid intelligence always agree, whatever the browser's time zone
 * and whatever the time of day.
 */
export function daysLeftInRiyadh(deadline: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!deadline) return null;
  const target = riyadhDate(deadline);
  const today = riyadhDate(now);
  if (!target || !today) return null;
  return daysBetween(today, target);
}

/** e.g. "22 Rabiʻ I 1448 AH" (lang en) or "٢٢ ربيع الأول ١٤٤٨ هـ" (lang ar). */
export function formatHijri(iso: string | null | undefined, lang: 'en' | 'ar' = 'en'): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  const locale = lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura' : 'en-u-ca-islamic-umalqura-nu-latn';
  try {
    return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch {
    return null;
  }
}

/** Numeric Hijri date as DD/MM/YYYY, the form used in Saudi official documents. */
export function formatHijriNumeric(iso: string | null | undefined): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      timeZone: 'UTC',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('day')}/${get('month')}/${get('year')}`;
  } catch {
    return null;
  }
}

export function formatGregorian(iso: string | null | undefined, lang: 'en' | 'ar' = 'en'): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-arab' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

/** "4 Sept 2026 (22/03/1448H)" */
export function formatDualDate(iso: string | null | undefined, lang: 'en' | 'ar' = 'en'): string | null {
  const g = formatGregorian(iso, lang);
  if (!g) return null;
  if (lang === 'ar') {
    // Arabic screens show the Umm al-Qura date in words, the way Saudi documents write it.
    const h = formatHijri(iso, 'ar');
    return h ? `${g} (${h})` : g;
  }
  const h = formatHijriNumeric(iso);
  return h ? `${g} (${h}H)` : g;
}

/**
 * The law that governs a government tender follows the date it was announced: tenders announced
 * while the 1440H law is in force stay under it (Royal Decree M/76, item 3). The switch date is our
 * estimate, so the caller lets the bidder override the suggestion.
 */
export function suggestRegime(announcementIso: string | null | undefined): ProcurementRegime {
  const d = parseIsoDate(announcementIso);
  if (!d) return 'gtpl_1440';
  return toIsoDate(d) >= GTPL_1448_ESTIMATED_EFFECTIVE_DATE ? 'gtpl_1448' : 'gtpl_1440';
}
