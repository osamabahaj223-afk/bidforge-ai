/**
 * Company documents: registrations and certificates that belong to the company, not to one tender
 * (commercial registration, zakat and tax, GOSI, chamber of commerce, Saudization...).
 *
 * They are entered once in the company profile and every tender of that company reads them. A bid
 * can still mark a document "not needed for this tender"; otherwise the company profile decides.
 *
 * Pure and shared by the server and the browser, so it must stay free of server imports.
 */

import { SAUDI_REQUIREMENTS } from './saudi-tender/catalogue';
import { GULF_DOCUMENTS, type CountryCode } from './gulf-tender/countries';
import type { ChecklistItemState, ItemStatus } from './saudi-tender/readiness';

/** Where the state of a checklist item came from. */
export type ItemSource = 'bid' | 'company_profile' | 'bid_language';

export interface CompanyDocumentDef {
  key: string;
  titleEn: string;
  titleAr: string;
  guidance: string;
  issuedBy?: string;
  /** Countries whose tenders ask for it. */
  countries: readonly CountryCode[];
  /** True when the document has a validity period worth recording. */
  hasValidity: boolean;
}

/** Gulf envelope documents that belong to the company rather than to one tender. */
const GULF_COMPANY_KEYS: readonly string[] = [
  'ae.supplier_register',
  'ae.trade_licence',
  'ae.icv_certificate',
  'dxb.central_supplier_register',
  'qa.classification',
  'qa.financial_statements',
  'kw.capt_registration',
  'kw.company_documents',
  'kw.manpower_certificate',
  'om.registration',
  'bh.registration',
];

export const COMPANY_DOCUMENTS: readonly CompanyDocumentDef[] = [
  ...SAUDI_REQUIREMENTS.filter((r) => r.category === 'company_documents').map((r) => ({
    key: r.key,
    titleEn: r.titleEn,
    titleAr: r.titleAr,
    guidance: r.guidance,
    issuedBy: r.issuedBy,
    countries: ['SA'] as const,
    hasValidity: Boolean(r.validity),
  })),
  ...GULF_DOCUMENTS.filter((d) => GULF_COMPANY_KEYS.includes(d.key)).map((d) => ({
    key: d.key,
    titleEn: d.titleEn,
    titleAr: d.titleAr,
    guidance: d.guidance,
    countries: d.countries,
    hasValidity: d.checkExpiry,
  })),
];

const COMPANY_KEYS = new Set(COMPANY_DOCUMENTS.map((d) => d.key));

export function isCompanyDocument(key: string): boolean {
  return COMPANY_KEYS.has(key);
}

export function companyDocumentByKey(key: string): CompanyDocumentDef | undefined {
  return COMPANY_DOCUMENTS.find((d) => d.key === key);
}

export type SourcedItemState = ChecklistItemState & { source: ItemSource };

/**
 * The state each checklist item takes once the company profile is applied.
 *
 * - A company document marked "not applicable" on the bid stays so: the tender does not ask for it.
 * - Otherwise a company document the profile has a status for takes the profile's state.
 * - Everything else keeps the bid's own state.
 */
export function applyCompanyDocuments(
  bidItems: readonly ChecklistItemState[],
  companyDocs: readonly ChecklistItemState[]
): SourcedItemState[] {
  const byKey = new Map<string, SourcedItemState>(bidItems.map((i) => [i.itemKey, { ...i, source: 'bid' as const }]));
  for (const doc of companyDocs) {
    if (!isCompanyDocument(doc.itemKey)) continue;
    const own = byKey.get(doc.itemKey);
    if (own?.status === 'not_applicable') continue;
    if (doc.status === 'pending') continue;
    byKey.set(doc.itemKey, { ...doc, source: 'company_profile' });
  }
  return [...byKey.values()];
}

/** Statuses a company document can have in the profile. */
export const COMPANY_DOCUMENT_STATUSES: readonly ItemStatus[] = ['ready', 'in_progress', 'pending', 'not_applicable'];
