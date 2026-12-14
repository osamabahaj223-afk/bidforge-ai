import Decimal from 'decimal.js';
import type { DatabaseAdapter } from '../db/adapter';

export interface DashboardKpis {
  activeTenders: number;
  upcomingDeadlines14d: number;
  avgCompletionPct: number;
  highRiskTenders: number;
  estimatedTotalValue: string;
  currency: string;
}

export async function getTenantDashboardKpis(
  db: DatabaseAdapter,
  tenantId: string
): Promise<DashboardKpis> {
  const [bids, secRows, riskRows, estRows] = await Promise.all([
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
  ]);

  const doneStatuses = new Set(['approved', 'exported', 'archived']);
  const active = bids.filter((b) => !doneStatuses.has(b.status));
  const now = Date.now();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  const upcomingDeadlines14d = active.filter((b) => {
    const ts = Date.parse(b.deadline);
    return Number.isFinite(ts) && ts - now <= fourteenDaysMs;
  }).length;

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
    avgCompletionPct,
    highRiskTenders: riskRows.length,
    estimatedTotalValue: estimatedSum.toFixed(2),
    currency: bids[0]?.currency || 'SAR',
  };
}
