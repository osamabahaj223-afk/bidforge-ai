import Decimal from 'decimal.js';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { inspectTechnicalPriceLeakage } from './leakage-guard';
import { loadChecklistItems, buildSubmissionReadiness, loadBidBuyer, riyadhDate, type StoredProfile } from './saudi-submission';
import { procurementSectorOf } from '@/lib/bid-sector/sectors';
import { bidItemsWithCompanyDocuments } from './company-documents';
import { COUNTRIES, isCountryCode, type CountryCode } from '@/lib/gulf-tender/countries';
import {
  EMPTY_GULF_SETTINGS,
  evaluateEnvelopes,
  findGulfMentions,
  type EnvelopeContentFacts,
  type EnvelopeResult,
  type GulfTenderSettings,
} from '@/lib/gulf-tender/envelopes';

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

function nullableFlag(v: unknown): boolean | null {
  if (v === null || v === undefined) return null;
  return v === true || v === 1 || v === '1' || v === 't' || v === 'true';
}

export interface StoredGulfSettings {
  country: CountryCode;
  settings: GulfTenderSettings;
  saved: boolean;
}

/** The tender country and the envelope facts of one bid. Defaults to Saudi Arabia. */
export async function loadGulfSettings(
  db: DatabaseAdapter,
  tenantId: string,
  bid: { id: string; deadline: string }
): Promise<StoredGulfSettings> {
  const row = await db.queryOne<{
    country_code: string | null;
    opening_date: string | null;
    offer_value: string | null;
    estimated_value: string | null;
    bid_bond_pct: string | null;
    bid_bond_amount: string | null;
    bid_bond_valid_until: string | null;
    offer_validity_days: number | string | null;
    two_envelopes: unknown;
  }>(
    `SELECT country_code, opening_date, offer_value, estimated_value, bid_bond_pct, bid_bond_amount,
            bid_bond_valid_until, offer_validity_days, two_envelopes
     FROM bid_submission_profiles WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bid.id]
  );
  if (!row) {
    return {
      country: 'SA',
      settings: { ...EMPTY_GULF_SETTINGS, openingDate: riyadhDate(bid.deadline) },
      saved: false,
    };
  }
  const days = row.offer_validity_days === null || row.offer_validity_days === undefined ? null : Number(row.offer_validity_days);
  return {
    country: isCountryCode(row.country_code) ? row.country_code : 'SA',
    settings: {
      openingDate: str(row.opening_date) ?? riyadhDate(bid.deadline),
      offerValue: str(row.offer_value),
      estimatedValue: str(row.estimated_value),
      bidBondPct: str(row.bid_bond_pct),
      bidBondAmount: str(row.bid_bond_amount),
      bidBondValidUntil: str(row.bid_bond_valid_until),
      offerValidityDays: days !== null && Number.isFinite(days) ? days : null,
      tenderRequiresTwoEnvelopes: nullableFlag(row.two_envelopes),
    },
    saved: true,
  };
}

/**
 * Saves the country and the envelope facts. The opening date is shared with the Saudi profile, so
 * a new row starts from the Saudi defaults and only the Gulf columns are written here.
 */
export async function saveGulfSettings(
  db: DatabaseAdapter,
  params: { tenantId: string; bidId: string; userId: string; country: CountryCode; settings: GulfTenderSettings }
): Promise<void> {
  const { tenantId, bidId, userId, country, settings } = params;
  const now = new Date().toISOString();
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM bid_submission_profiles WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const values = [
    country,
    settings.openingDate,
    settings.offerValue,
    settings.estimatedValue,
    settings.bidBondPct,
    settings.bidBondAmount,
    settings.bidBondValidUntil,
    settings.offerValidityDays,
    settings.tenderRequiresTwoEnvelopes,
    userId,
    now,
  ];
  if (existing) {
    await db.execute(
      `UPDATE bid_submission_profiles SET country_code = ?, opening_date = ?, offer_value = ?, estimated_value = ?,
         bid_bond_pct = ?, bid_bond_amount = ?, bid_bond_valid_until = ?, offer_validity_days = ?, two_envelopes = ?,
         updated_by = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [...values, existing.id, tenantId]
    );
    return;
  }
  const sector = procurementSectorOf((await loadBidBuyer(db, tenantId, bidId)).sector);
  await db.execute(
    `INSERT INTO bid_submission_profiles (
       id, tenant_id, bid_id, sector, country_code, opening_date, offer_value, estimated_value, bid_bond_pct,
       bid_bond_amount, bid_bond_valid_until, offer_validity_days, two_envelopes, updated_by, updated_at, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId('sbp'), tenantId, bidId, sector, ...values, now]
  );
}

const EMPTY_TEXT = /^\s*(?:<p>\s*<\/p>|\[?\s*(?:tbd|to be drafted|placeholder)\s*\]?)?\s*$/i;

/** Reads what the technical and commercial drafts and the latest estimate hold. */
export async function loadEnvelopeContentFacts(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  options: { canSeePrices: boolean }
): Promise<EnvelopeContentFacts> {
  const sections = await db.query<{
    document_type: string;
    title: string;
    is_optional: number | boolean | null;
    content: string | null;
    needs_confirmation_count: number | null;
  }>(
    `SELECT s.document_type, s.title, s.is_optional, v.content, v.needs_confirmation_count
     FROM draft_sections s
     LEFT JOIN draft_versions v ON v.id = s.current_version_id AND v.tenant_id = s.tenant_id
     WHERE s.tenant_id = ? AND s.bid_id = ?
     ORDER BY s.document_type, s.sort_order`,
    [tenantId, bidId]
  );

  const facts: EnvelopeContentFacts = {
    technical: { sections: 0, emptySections: [], needsConfirmation: 0, priceLeakage: [] },
    commercial: { sections: 0, emptySections: [], needsConfirmation: 0, estimate: null },
  };

  for (const s of sections) {
    const part = s.document_type === 'commercial' ? facts.commercial : facts.technical;
    part.sections += 1;
    const content = s.content ?? '';
    const optional = s.is_optional === true || s.is_optional === 1;
    if (EMPTY_TEXT.test(content) && !optional) part.emptySections.push(s.title);
    part.needsConfirmation += Number(s.needs_confirmation_count ?? 0) || 0;
    if (s.document_type !== 'commercial' && content) {
      const report = inspectTechnicalPriceLeakage(content);
      for (const f of report.findings.slice(0, 3)) {
        facts.technical.priceLeakage.push({
          section: s.title,
          // A role that may not see prices is told where the figure is, not what it is.
          excerpt: options.canSeePrices ? f.excerpt.slice(0, 60) : 'a price figure',
        });
      }
    }
  }

  const estimate = await db.queryOne<{
    currency: string;
    total_price: string;
    requires_confirmation: number | boolean;
    below_floor: number | boolean;
    line_items_json: string;
  }>(
    `SELECT currency, total_price, requires_confirmation, below_floor, line_items_json
     FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC LIMIT 1`,
    [tenantId, bidId]
  );
  if (estimate) {
    let unpriced = 0;
    try {
      const lines = JSON.parse(estimate.line_items_json) as Array<{ quantity?: string; unitSellRate?: string }>;
      if (Array.isArray(lines)) {
        for (const l of lines) {
          try {
            const qty = new Decimal(String(l.quantity ?? '0'));
            const rate = new Decimal(String(l.unitSellRate ?? '0'));
            if (qty.gt(0) && rate.lte(0)) unpriced += 1;
          } catch {
            unpriced += 1;
          }
        }
      }
    } catch {
      // A malformed estimate is reported by the estimate step itself.
    }
    facts.commercial.estimate = {
      currency: estimate.currency || 'SAR',
      totalPrice: options.canSeePrices ? estimate.total_price : null,
      requiresConfirmation: estimate.requires_confirmation === true || estimate.requires_confirmation === 1,
      belowFloor: estimate.below_floor === true || estimate.below_floor === 1,
      unpricedLines: unpriced,
    };
  }
  return facts;
}

export interface EnvelopePayload {
  country: CountryCode;
  settings: GulfTenderSettings;
  saudiProfile: StoredProfile | null;
  result: EnvelopeResult;
  pricesRedacted: boolean;
  today: string;
  /** The company profile whose documents this bid uses, or null when the tenant has none. */
  companyProfile: { id: string; name: string } | null;
}

/** Loads everything for one bid and evaluates both envelopes. The caller must have checked the bid belongs to the tenant. */
export async function buildEnvelopes(
  db: DatabaseAdapter,
  tenantId: string,
  bid: { id: string; deadline: string; created_at?: string | null },
  options: { canSeePrices: boolean },
  now: Date = new Date()
): Promise<EnvelopePayload> {
  const { country, settings } = await loadGulfSettings(db, tenantId, bid);
  const content = await loadEnvelopeContentFacts(db, tenantId, bid.id, options);
  const today = riyadhDate(now)!;

  if (country === 'SA') {
    const saudi = await buildSubmissionReadiness(db, tenantId, bid, now);
    const result = evaluateEnvelopes({ country, today, saudi: saudi.readiness, aramco: saudi.profile.isAramco, content });
    if (!options.canSeePrices) result.bidBond.requiredAmount = null;
    const saudiProfile = options.canSeePrices ? saudi.profile : { ...saudi.profile, offerValueSar: null };
    return {
      country,
      settings,
      saudiProfile,
      result,
      pricesRedacted: !options.canSeePrices,
      today,
      companyProfile: saudi.companyProfile ?? null,
    };
  }

  const company = await bidItemsWithCompanyDocuments(db, tenantId, bid.id, await loadChecklistItems(db, tenantId, bid.id));
  const files = await db.query<{ id: string; original_name: string; superseded_by: string | null; extracted_pages_json: string | null }>(
    `SELECT id, original_name, superseded_by, extracted_pages_json FROM source_files
     WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND parse_status != 'failed'`,
    [tenantId, bid.id]
  );
  const visibleSettings = options.canSeePrices
    ? settings
    : { ...settings, offerValue: null, estimatedValue: null, bidBondAmount: null };
  const result = evaluateEnvelopes({
    country,
    today,
    settings: settings,
    items: company.items,
    mentions: findGulfMentions(files, country),
    content,
    checkDocumentExpiry: company.checkDocumentExpiry,
    buyer: await loadBidBuyer(db, tenantId, bid.id),
  });
  if (!options.canSeePrices) {
    result.bidBond.requiredAmount = null;
    // Messages that quote amounts are replaced by a neutral line for roles that may not see prices.
    for (const view of [result.technical, result.commercial]) {
      for (const issue of view.issues) {
        if (/\d[\d,.]*\s*(?:SAR|AED|QAR|KWD|OMR|BHD)|\(\d[\d.,]*\)/.test(issue.message)) {
          issue.message = 'An amount in the commercial offer needs attention. Someone who can see prices should check it.';
        }
      }
    }
  }
  return {
    country,
    settings: visibleSettings,
    saudiProfile: null,
    result,
    pricesRedacted: !options.canSeePrices,
    today,
    companyProfile: company.companyProfile ? { id: company.companyProfile.id, name: company.companyProfile.name } : null,
  };
}

export function currencyOf(country: CountryCode): string {
  return COUNTRIES[country].currency;
}
