import Decimal from 'decimal.js';
import type { DatabaseAdapter } from '../db/adapter';
import { getTenantTracking, type UpcomingDate } from './bid-tracking';
import type { WinLossSummary } from '@/lib/bid-tracking';

export interface DashboardKpis {
  activeTenders: number;
  /** Open bids whose deadline is today or within the next 14 days (overdue ones are counted separately). */
  upcomingDeadlines14d: number;
  overdueDeadlines: number;
  avgCompletionPct: number;
  highRiskTenders: number;
  /** Null for roles that may not see prices. */
  estimatedTotalValue: string | null;
  /** Tenders that have a saved estimate (BOQ priced). */
  pricedTenders: number;
  currency: string;
  winLoss: WinLossSummary;
  /** Open key dates (enquiries, site visits, openings) that are overdue or due in the next 14 days. */
  upcomingKeyDates: UpcomingDate[];
}

export async function getTenantDashboardKpis(
  db: DatabaseAdapter,
  tenantId: string,
  now: Date = new Date(),
  options: { canSeePrices: boolean } = { canSeePrices: false }
): Promise<DashboardKpis> {
  const [bids, secRows, riskRows, estRows, tracking] = await Promise.all([
    db.query<{ id: string; status: string; deadline: string; currency: string }>(
      `SELECT id, status, deadline, currency FROM bids WHERE tenant_id = ?`,
      [tenantId]
    ),
    db.query<{ total_sections: number; drafted_sections: number }>(
      `SELECT
         COUNT(*) AS total_sections,
         SUM(CASE WHEN dv.content IS NOT NULL AND TRIM(dv.content) != '' THEN 1 ELSE 0 END) AS drafted_sections
       FROM draft_sections ds
       LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id
       WHERE ds.tenant_id = ?`,
      [tenantId]
    ),
    db.query<{ bid_id: string }>(
      `SELECT DISTINCT bid_id FROM contract_risk_findings
       WHERE tenant_id = ? AND risk_level IN ('high', 'critical')
       UNION
       SELECT DISTINCT bid_id FROM extracted_requirements
       WHERE tenant_id = ? AND risk_level = 'high'`,
      [tenantId, tenantId]
    ),
    db.query<{ bid_id: string; total_price: string }>(
      `SELECT e.bid_id, e.total_price
       FROM estimates e
       WHERE e.tenant_id = ?
         AND e.updated_at = (
           SELECT MAX(e2.updated_at) FROM estimates e2 WHERE e2.bid_id = e.bid_id AND e2.tenant_id = e.tenant_id
         )`,
      [tenantId]
    ),
    getTenantTracking(db, tenantId, { now }),
  ]);

  const doneStatuses = new Set(['approved', 'exported', 'archived']);
  const active = bids.filter((b) => !doneStatuses.has(b.status));
  const nowMs = now.getTime();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  let upcomingDeadlines14d = 0;
  let overdueDeadlines = 0;
  for (const b of active) {
    const ts = Date.parse(b.deadline);
    if (!Number.isFinite(ts)) continue;
    if (ts < nowMs) overdueDeadlines += 1;
    else if (ts - nowMs <= fourteenDaysMs) upcomingDeadlines14d += 1;
  }

  const totalSec = Number(secRows[0]?.total_sections ?? 0);
  const draftedSec = Number(secRows[0]?.drafted_sections ?? 0);
  const avgCompletionPct = totalSec > 0 ? Math.round((draftedSec / totalSec) * 100) : 0;

  let estimatedSum = new Decimal(0);
  const seenBids = new Set<string>();
  for (const row of estRows) {
    if (seenBids.has(row.bid_id)) continue;
    seenBids.add(row.bid_id);
    try {
      estimatedSum = estimatedSum.plus(new Decimal(String(row.total_price || '0').replace(/,/g, '')));
    } catch {
      // ignore malformed numeric string
    }
  }

  return {
    activeTenders: active.length,
    upcomingDeadlines14d,
    overdueDeadlines,
    avgCompletionPct,
    highRiskTenders: riskRows.length,
    estimatedTotalValue: options.canSeePrices ? estimatedSum.toFixed(2) : null,
    pricedTenders: seenBids.size,
    currency: bids[0]?.currency || 'SAR',
    winLoss: options.canSeePrices ? tracking.winLoss : { ...tracking.winLoss, wonValueSar: null },
    upcomingKeyDates: tracking.upcoming,
  };
}
