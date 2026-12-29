import type { DatabaseAdapter } from '../db/adapter';
import { riyadhDate } from '@/lib/saudi-tender/dates';
import { selectFrameworks, type FrameworkSelection } from '@/lib/regulatory/registry';
import { bidBuyer } from '@/lib/bid-sector/sectors';
import { loadCurrentConfiguration } from '@/server/services/project-configuration';

const GOVERNMENT_CATEGORIES = new Set(['government', 'semi_government']);
const NON_GOVERNMENT_CATEGORIES = new Set(['private', 'corporate', 'international_org', 'mdb']);

function pagesOf(json: string | null): Array<{ page: number; text: string }> {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as Array<{ page: number; text: string }>;
    return Array.isArray(parsed) ? parsed.filter((p) => typeof p?.text === 'string') : [];
  } catch {
    return [];
  }
}

export interface BidFrameworks extends FrameworkSelection {
  dates: { announcedOn: string | null; submissionOn: string | null };
  buyerIsGovernment: boolean | null;
}

/**
 * Which legal framework and which version of each instrument apply to this bid. Uses the project
 * setup (jurisdiction, client category), the dates on the submission profile (or the bid deadline)
 * and the current tender files for citations. Reads only; nothing is stored.
 */
export async function loadBidFrameworks(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  now?: Date;
}): Promise<BidFrameworks | null> {
  const { db, tenantId, bidId } = params;
  const bid = await db.queryOne<{ deadline: string | null; customer_name: string | null; buyer_sector: string | null; oil_gas_buyer: string | null }>(
    `SELECT deadline, customer_name, buyer_sector, oil_gas_buyer FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  if (!bid) return null;
  const { configuration } = await loadCurrentConfiguration(db, tenantId, bidId);
  const profile = await db.queryOne<{ announcement_date: string | null; opening_date: string | null }>(
    `SELECT announcement_date, opening_date FROM bid_submission_profiles WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const files = await db.query<{ original_name: string; extracted_pages_json: string | null }>(
    `SELECT original_name, extracted_pages_json FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND duplicate_of IS NULL ORDER BY created_at ASC`,
    [tenantId, bidId]
  );

  const jurisdictions = configuration.jurisdictions.state === 'set' ? configuration.jurisdictions.values : [];
  const categories = configuration.clientCategories.state === 'set' ? configuration.clientCategories.values : [];
  let buyerIsGovernment: boolean | null = null;
  if (categories.some((c) => GOVERNMENT_CATEGORIES.has(c))) buyerIsGovernment = true;
  else if (categories.length > 0 && categories.every((c) => NON_GOVERNMENT_CATEGORIES.has(c))) buyerIsGovernment = false;
  // With no client category set, a private or oil and gas buyer type on the bid settles it: the government
  // tenders law covers government agencies only. A government buyer type leaves it open, as before.
  else if (categories.length === 0 && bidBuyer(bid).sector !== 'government') buyerIsGovernment = false;

  const announcedOn = profile?.announcement_date ? riyadhDate(profile.announcement_date) : null;
  const submissionSource = profile?.opening_date ?? bid.deadline;
  const submissionOn = submissionSource ? riyadhDate(submissionSource) : null;
  const pages = files.flatMap((f) => pagesOf(f.extracted_pages_json).map((p) => ({ fileName: f.original_name, page: p.page, text: p.text })));

  const today = riyadhDate(params.now ?? new Date()) ?? new Date().toISOString().slice(0, 10);
  const selection = selectFrameworks({ jurisdictions, buyerIsGovernment, announcedOn, submissionOn, pages }, today);
  return { ...selection, dates: { announcedOn, submissionOn }, buyerIsGovernment };
}
