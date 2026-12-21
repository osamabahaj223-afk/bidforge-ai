import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { applyCompanyDocuments, isCompanyDocument, type SourcedItemState } from '@/lib/company-documents';
import type { ChecklistItemState, ItemStatus } from '@/lib/saudi-tender/readiness';

function flag(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 't' || v === 'true';
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

export interface CompanyProfileRef {
  id: string;
  name: string;
  checkDocumentExpiry: boolean;
}

/** One company profile of the tenant, or null when it does not exist there. */
export async function loadCompanyProfileRef(db: DatabaseAdapter, tenantId: string, profileId: string): Promise<CompanyProfileRef | null> {
  const row = await db.queryOne<{ id: string; profile_name: string; display_name: string; check_document_expiry: unknown }>(
    `SELECT id, profile_name, display_name, check_document_expiry FROM company_profiles WHERE id = ? AND tenant_id = ?`,
    [profileId, tenantId]
  );
  if (!row) return null;
  return { id: row.id, name: row.display_name || row.profile_name, checkDocumentExpiry: flag(row.check_document_expiry) };
}

/**
 * The company profile whose documents a bid uses: the profile chosen on the bid, or else the
 * tenant's default profile, or else its most recently updated one.
 */
export async function companyProfileForBid(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<CompanyProfileRef | null> {
  const bid = await db.queryOne<{ company_profile_id: string | null }>(
    `SELECT company_profile_id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  if (bid?.company_profile_id) {
    const chosen = await loadCompanyProfileRef(db, tenantId, bid.company_profile_id);
    if (chosen) return chosen;
  }
  const fallback = await db.queryOne<{ id: string }>(
    `SELECT id FROM company_profiles WHERE tenant_id = ? ORDER BY is_default DESC, updated_at DESC LIMIT 1`,
    [tenantId]
  );
  return fallback ? loadCompanyProfileRef(db, tenantId, fallback.id) : null;
}

export async function loadCompanyDocuments(db: DatabaseAdapter, tenantId: string, profileId: string): Promise<ChecklistItemState[]> {
  const rows = await db.query<{
    doc_key: string;
    status: string;
    reference_no: string;
    issue_date: string | null;
    expiry_date: string | null;
    notes: string;
    updated_at: string | null;
  }>(
    `SELECT doc_key, status, reference_no, issue_date, expiry_date, notes, updated_at
     FROM company_documents WHERE tenant_id = ? AND company_profile_id = ?`,
    [tenantId, profileId]
  );
  return rows
    .filter((r) => isCompanyDocument(r.doc_key))
    .map((r) => ({
      itemKey: r.doc_key,
      status: r.status as ItemStatus,
      referenceNo: r.reference_no ?? '',
      issueDate: str(r.issue_date),
      expiryDate: str(r.expiry_date),
      notes: r.notes ?? '',
      updatedAt: r.updated_at ? String(r.updated_at) : null,
      source: 'company_profile' as const,
    }));
}

export async function saveCompanyDocument(
  db: DatabaseAdapter,
  params: { tenantId: string; profileId: string; userId: string; item: ChecklistItemState }
): Promise<void> {
  const { tenantId, profileId, userId, item } = params;
  const now = new Date().toISOString();
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM company_documents WHERE tenant_id = ? AND company_profile_id = ? AND doc_key = ?`,
    [tenantId, profileId, item.itemKey]
  );
  if (existing) {
    await db.execute(
      `UPDATE company_documents SET status = ?, reference_no = ?, issue_date = ?, expiry_date = ?, notes = ?,
         updated_by = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [item.status, item.referenceNo, item.issueDate, item.expiryDate, item.notes, userId, now, existing.id, tenantId]
    );
    return;
  }
  await db.execute(
    `INSERT INTO company_documents (
       id, tenant_id, company_profile_id, doc_key, status, reference_no, issue_date, expiry_date, notes, updated_by, updated_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('cdoc'), tenantId, profileId, item.itemKey, item.status, item.referenceNo, item.issueDate, item.expiryDate, item.notes, userId, now, now]
  );
}

export async function setCheckDocumentExpiry(db: DatabaseAdapter, tenantId: string, profileId: string, on: boolean): Promise<void> {
  await db.execute(`UPDATE company_profiles SET check_document_expiry = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
    on,
    new Date().toISOString(),
    profileId,
    tenantId,
  ]);
}

export interface BidCompanyContext {
  companyProfile: CompanyProfileRef | null;
  /** The bid's checklist items with the company documents applied. */
  items: SourcedItemState[];
  checkDocumentExpiry: boolean;
  offerLanguage: string;
}

/** Bid checklist items merged with the company documents of the bid's company profile. */
export async function bidItemsWithCompanyDocuments(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  bidItems: ChecklistItemState[]
): Promise<BidCompanyContext> {
  const companyProfile = await companyProfileForBid(db, tenantId, bidId);
  const docs = companyProfile ? await loadCompanyDocuments(db, tenantId, companyProfile.id) : [];
  const lang = await db.queryOne<{ response_language: string | null }>(
    `SELECT response_language FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  return {
    companyProfile,
    items: applyCompanyDocuments(bidItems, docs),
    checkDocumentExpiry: companyProfile?.checkDocumentExpiry ?? false,
    offerLanguage: lang?.response_language ?? 'en',
  };
}
