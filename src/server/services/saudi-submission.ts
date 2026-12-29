import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { bidItemsWithCompanyDocuments, type CompanyProfileRef } from './company-documents';
import { requirementByKey } from '@/lib/saudi-tender/catalogue';
import { gulfDocumentByKey } from '@/lib/gulf-tender/countries';
import { bidBuyer, isSaudiAramco, procurementSectorOf, type BuyerChoice } from '@/lib/bid-sector/sectors';
import { suggestRegime } from '@/lib/saudi-tender/dates';
import {
  DEFAULT_PROFILE,
  evaluateSubmissionReadiness,
  findTenderMentions,
  type ChecklistItemState,
  type ItemStatus,
  type ReadinessResult,
  type SubmissionProfile,
} from '@/lib/saudi-tender/readiness';

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Calendar date in Riyadh (UTC+3, no daylight saving) for an instant. */
export function riyadhDate(value: string | Date): string | null {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
}

function flag(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 't' || v === 'true';
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

interface ProfileRow {
  sector: string;
  regime: string;
  announcement_date: string | null;
  opening_date: string | null;
  offer_value_sar: string | null;
  initial_guarantee_pct: string;
  is_local_sme: unknown;
  is_foreign_licensed: unknown;
  requires_classification: unknown;
  is_contracting_works: unknown;
  is_engineering_services: unknown;
  local_content_required: unknown;
  includes_supply_items: unknown;
  notes: string;
  updated_at: string | null;
}

export interface StoredProfile extends SubmissionProfile {
  notes: string;
  saved: boolean;
  /** True when the buyer is Saudi Aramco, which takes offers through its own e-bidding portal. */
  isAramco: boolean;
  updatedAt: string | null;
}

/** Who the bid is for, from its buyer type (older bids: from the customer name). */
export async function loadBidBuyer(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<BuyerChoice> {
  const bid = await db.queryOne<{ customer_name: string | null; buyer_sector: string | null; oil_gas_buyer: string | null }>(
    `SELECT customer_name, buyer_sector, oil_gas_buyer FROM bids WHERE tenant_id = ? AND id = ?`,
    [tenantId, bidId]
  );
  return bidBuyer(bid ?? {});
}

/** True when the bid's buyer is Saudi Aramco. */
export async function isAramcoBid(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<boolean> {
  return isSaudiAramco(await loadBidBuyer(db, tenantId, bidId));
}

export async function loadSubmissionProfile(
  db: DatabaseAdapter,
  tenantId: string,
  bid: { id: string; deadline: string; created_at?: string | null }
): Promise<StoredProfile> {
  const row = await db.queryOne<ProfileRow>(
    `SELECT sector, regime, announcement_date, opening_date, offer_value_sar, initial_guarantee_pct,
            is_local_sme, is_foreign_licensed, requires_classification, is_contracting_works,
            is_engineering_services, local_content_required, includes_supply_items, notes, updated_at
     FROM bid_submission_profiles WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bid.id]
  );
  const buyer = await loadBidBuyer(db, tenantId, bid.id);
  const isAramco = isSaudiAramco(buyer);
  if (!row) {
    // Until someone saves the profile, the bid deadline stands in for the opening date and the
    // regime follows the bid's creation date. Both are shown to the user as editable defaults.
    const announcement = bid.created_at ? riyadhDate(bid.created_at) : null;
    return {
      ...DEFAULT_PROFILE,
      // Only government agencies fall under the government tenders law and Etimad. Aramco, other oil and
      // gas buyers and private companies buy under their own terms.
      sector: procurementSectorOf(buyer.sector),
      isAramco,
      regime: suggestRegime(announcement),
      openingDate: riyadhDate(bid.deadline),
      notes: '',
      saved: false,
      updatedAt: null,
    };
  }
  return {
    isAramco,
    sector: row.sector === 'private' ? 'private' : 'government',
    regime: row.regime === 'gtpl_1448' ? 'gtpl_1448' : 'gtpl_1440',
    announcementDate: str(row.announcement_date),
    openingDate: str(row.opening_date),
    offerValueSar: str(row.offer_value_sar),
    initialGuaranteePct: str(row.initial_guarantee_pct) ?? '1',
    isLocalSme: flag(row.is_local_sme),
    isForeignLicensed: flag(row.is_foreign_licensed),
    requiresClassification: flag(row.requires_classification),
    isContractingWorks: flag(row.is_contracting_works),
    isEngineeringServices: flag(row.is_engineering_services),
    localContentRequired: flag(row.local_content_required),
    includesSupplyItems: flag(row.includes_supply_items),
    notes: row.notes ?? '',
    saved: true,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

export async function saveSubmissionProfile(
  db: DatabaseAdapter,
  params: { tenantId: string; bidId: string; userId: string; profile: SubmissionProfile; notes: string }
): Promise<void> {
  const { tenantId, bidId, userId, profile, notes } = params;
  const now = new Date().toISOString();
  const values = [
    profile.sector,
    profile.regime,
    profile.announcementDate,
    profile.openingDate,
    profile.offerValueSar,
    profile.initialGuaranteePct,
    profile.isLocalSme,
    profile.isForeignLicensed,
    profile.requiresClassification,
    profile.isContractingWorks,
    profile.isEngineeringServices,
    profile.localContentRequired,
    profile.includesSupplyItems,
    notes,
    userId,
    now,
  ];
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM bid_submission_profiles WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  if (existing) {
    await db.execute(
      `UPDATE bid_submission_profiles SET sector = ?, regime = ?, announcement_date = ?, opening_date = ?,
         offer_value_sar = ?, initial_guarantee_pct = ?, is_local_sme = ?, is_foreign_licensed = ?,
         requires_classification = ?, is_contracting_works = ?, is_engineering_services = ?,
         local_content_required = ?, includes_supply_items = ?, notes = ?, updated_by = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [...values, existing.id, tenantId]
    );
    return;
  }
  await db.execute(
    `INSERT INTO bid_submission_profiles (
       id, tenant_id, bid_id, sector, regime, announcement_date, opening_date, offer_value_sar,
       initial_guarantee_pct, is_local_sme, is_foreign_licensed, requires_classification,
       is_contracting_works, is_engineering_services, local_content_required, includes_supply_items,
       notes, updated_by, updated_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('sbp'), tenantId, bidId, ...values, now]
  );
}

export async function loadChecklistItems(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<ChecklistItemState[]> {
  const rows = await db.query<{
    item_key: string;
    status: string;
    reference_no: string;
    issue_date: string | null;
    expiry_date: string | null;
    notes: string;
    updated_at: string | null;
  }>(
    `SELECT item_key, status, reference_no, issue_date, expiry_date, notes, updated_at
     FROM bid_submission_items WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  return rows
    .filter((r) => requirementByKey(r.item_key) || gulfDocumentByKey(r.item_key))
    .map((r) => ({
      itemKey: r.item_key,
      status: r.status as ItemStatus,
      referenceNo: r.reference_no ?? '',
      issueDate: str(r.issue_date),
      expiryDate: str(r.expiry_date),
      notes: r.notes ?? '',
      updatedAt: r.updated_at ? String(r.updated_at) : null,
    }));
}

export async function saveChecklistItem(
  db: DatabaseAdapter,
  params: { tenantId: string; bidId: string; userId: string; item: ChecklistItemState }
): Promise<void> {
  const { tenantId, bidId, userId, item } = params;
  const now = new Date().toISOString();
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM bid_submission_items WHERE tenant_id = ? AND bid_id = ? AND item_key = ?`,
    [tenantId, bidId, item.itemKey]
  );
  if (existing) {
    await db.execute(
      `UPDATE bid_submission_items SET status = ?, reference_no = ?, issue_date = ?, expiry_date = ?, notes = ?,
         updated_by = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [item.status, item.referenceNo, item.issueDate, item.expiryDate, item.notes, userId, now, existing.id, tenantId]
    );
    return;
  }
  await db.execute(
    `INSERT INTO bid_submission_items (
       id, tenant_id, bid_id, item_key, status, reference_no, issue_date, expiry_date, notes, updated_by, updated_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('sbi'), tenantId, bidId, item.itemKey, item.status, item.referenceNo, item.issueDate, item.expiryDate, item.notes, userId, now, now]
  );
}

export interface SubmissionReadinessPayload {
  profile: StoredProfile;
  readiness: ReadinessResult;
  today: string;
  /** True when the offer value and guarantee amounts were removed for a role that may not see prices. */
  pricesRedacted?: boolean;
  /** The company profile whose documents this bid uses, or null when the tenant has none. */
  companyProfile?: Pick<CompanyProfileRef, 'id' | 'name'> | null;
  /** False while document expiry dates are optional for the company. */
  checkDocumentExpiry?: boolean;
}

/** Removes the offer value and guarantee amounts for roles that may not see prices. */
export function redactSubmissionPrices(payload: SubmissionReadinessPayload): SubmissionReadinessPayload {
  return {
    ...payload,
    profile: { ...payload.profile, offerValueSar: null },
    readiness: {
      ...payload.readiness,
      guarantees: { ...payload.readiness.guarantees, initialAmountSar: null, finalAmountSar: null },
    },
    pricesRedacted: true,
  };
}

/** Loads everything for one bid and evaluates it. The caller must have checked the bid belongs to the tenant. */
export async function buildSubmissionReadiness(
  db: DatabaseAdapter,
  tenantId: string,
  bid: { id: string; deadline: string; created_at?: string | null },
  now: Date = new Date()
): Promise<SubmissionReadinessPayload> {
  const profile = await loadSubmissionProfile(db, tenantId, bid);
  const items = await loadChecklistItems(db, tenantId, bid.id);
  const files = await db.query<{ id: string; original_name: string; superseded_by: string | null; extracted_pages_json: string | null }>(
    `SELECT id, original_name, superseded_by, extracted_pages_json FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND parse_status != 'failed'`,
    [tenantId, bid.id]
  );
  const today = riyadhDate(now)!;
  const company = await bidItemsWithCompanyDocuments(db, tenantId, bid.id, items);
  const readiness = evaluateSubmissionReadiness({
    profile,
    items: company.items,
    today,
    mentions: findTenderMentions(files),
    checkDocumentExpiry: company.checkDocumentExpiry,
    offerLanguage: company.offerLanguage,
  });
  return {
    profile,
    readiness,
    today,
    companyProfile: company.companyProfile ? { id: company.companyProfile.id, name: company.companyProfile.name } : null,
    checkDocumentExpiry: company.checkDocumentExpiry,
  };
}
