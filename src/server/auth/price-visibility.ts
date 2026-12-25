import type { Role } from '@/lib/types';
import { stripEstimateFigures } from '@/lib/estimate-figures';
import { hasPermission } from './session';

/**
 * Prices, internal costs and margins are shown only to roles that price or approve commercially.
 * The same rule the BOQ, tracking and assistant routes use.
 */
export function canSeePrices(role: Role): boolean {
  return (
    hasPermission(role, 'estimate:write') ||
    hasPermission(role, 'approve:commercial') ||
    hasPermission(role, 'approve:executive') ||
    hasPermission(role, 'admin:manage')
  );
}

export const PRICES_FORBIDDEN = 'Forbidden: your role is not authorized to view prices, costs or margins.';

type Row = Record<string, unknown>;

/**
 * The parts of a bid workspace that carry prices, for the API and the server-rendered page alike.
 * Roles that may not see prices learn that an estimate exists and whether it passes the margin rule,
 * never a figure. An allow-list, so a column added to `estimates` later stays hidden by default.
 */
export function bidPricesForRole<L>(
  role: Role,
  data: { versions: Row[]; approvals: Row[]; findings: Row[]; estimate: Row | null | undefined; rateVersions: Row[]; derivedBoqItems: L[] }
) {
  const visible = canSeePrices(role);
  if (visible) return { ...data, estimate: data.estimate ?? null, pricesRedacted: false };
  const e = data.estimate;
  return {
    versions: data.versions.map((v) => ({ ...v, summary_note: stripEstimateFigures(String(v.summary_note ?? '')) })),
    approvals: data.approvals.map((a) => ({ ...a, reason: stripEstimateFigures(String(a.reason ?? '')) })),
    findings: data.findings.map((f) => ({ ...f, title: stripEstimateFigures(String(f.title ?? '')) })),
    estimate: e
      ? {
          id: e.id,
          bid_id: e.bid_id,
          currency: e.currency,
          below_floor: e.below_floor,
          requires_confirmation: e.requires_confirmation,
          updated_at: e.updated_at,
        }
      : null,
    rateVersions: [] as Row[],
    derivedBoqItems: [] as L[],
    pricesRedacted: true,
  };
}

const PRICE_KEY = /(price|cost|margin|amount|rate)(Sar|Pct)?$/i;

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return stripEstimateFigures(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, PRICE_KEY.test(k) && typeof v !== 'boolean' ? '[REDACTED]' : redactValue(v)])
    );
  }
  return value;
}

/**
 * Audit events for display. Stored events are never changed (the hash chain covers them), so figures
 * written by earlier versions are hidden here from roles that may not see prices.
 */
export function auditEventsForRole<T extends object>(role: Role, events: T[]): T[] {
  if (canSeePrices(role)) return events;
  return events.map((ev) => {
    const raw = (ev as { metadata_json?: unknown }).metadata_json;
    if (typeof raw !== 'string') return { ...ev, metadata_json: redactValue(raw) };
    try {
      return { ...ev, metadata_json: JSON.stringify(redactValue(JSON.parse(raw))) };
    } catch {
      return { ...ev, metadata_json: stripEstimateFigures(raw) };
    }
  });
}
