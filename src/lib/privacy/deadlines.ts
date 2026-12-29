/**
 * Reply and notification dates for the privacy register. Pure functions, used by the server and the screens.
 *
 * The periods are the ones published at the time of writing (PDPL Implementing Regulation: reply to a data
 * subject within 30 days, extendable once by 30; tell SDAIA of a personal data breach within 72 hours of
 * becoming aware of it). They Require Authorized Review; see docs/saudi-legal-register.md.
 */

const DAY_MS = 86_400_000;
const OPEN = ['open', 'in_progress', 'blocked_legal_hold'];
/** Reply period for a data subject request (Implementing Regulation; extendable once by the same). */
export const DSR_REPLY_DAYS = 30;
/** Notice to SDAIA after becoming aware of a personal data breach. */
export const BREACH_NOTICE_HOURS = 72;

export function dsrDueAt(createdAt: string): string {
  return new Date(new Date(createdAt).getTime() + DSR_REPLY_DAYS * DAY_MS).toISOString();
}

export function breachNoticeDueAt(detectedAt: string): string {
  return new Date(new Date(detectedAt).getTime() + BREACH_NOTICE_HOURS * 3_600_000).toISOString();
}

export interface DeadlineInfo {
  kind: 'reply' | 'authority_notice';
  dueAt: string;
  done: boolean;
  overdue: boolean;
}

/** The date a register record is tracked against, worked out from older rows that have no due date too. */
export function recordDeadline(
  record: {
    record_type: string;
    status: string;
    created_at?: string | null;
    due_at?: string | null;
    detected_at?: string | null;
    authority_notified_at?: string | null;
  },
  now: Date = new Date()
): DeadlineInfo | null {
  if (!record.created_at && !record.due_at) return null;
  if (record.record_type === 'incident') {
    const detected = record.detected_at ?? record.created_at!;
    const dueAt = record.due_at ?? breachNoticeDueAt(String(detected));
    const done = Boolean(record.authority_notified_at) || !OPEN.includes(record.status);
    return { kind: 'authority_notice', dueAt: String(dueAt), done, overdue: !done && new Date(dueAt).getTime() < now.getTime() };
  }
  const dueAt = record.due_at ?? dsrDueAt(String(record.created_at));
  const done = !OPEN.includes(record.status);
  return { kind: 'reply', dueAt: String(dueAt), done, overdue: !done && new Date(dueAt).getTime() < now.getTime() };
}

