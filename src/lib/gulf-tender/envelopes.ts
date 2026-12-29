/**
 * Readiness of the technical and the commercial envelope of a bid, for any Gulf country in
 * `countries.ts`. Pure and deterministic: the server loads the facts, `today` is passed in, and
 * money is computed with decimal.js.
 *
 * For Saudi Arabia the documents, guarantees and dates come from the Saudi readiness engine and
 * are only sorted into the two envelopes here, so the two views never disagree.
 */

import Decimal from 'decimal.js';
import { addCalendarDays, daysBetween, formatDualDate, parseIsoDate } from '../saudi-tender/dates';
import type { ChecklistItemState, ReadinessIssue, ReadinessResult, TenderMention } from '../saudi-tender/readiness';
import type { SourceRef, VerificationStatus } from '../saudi-tender/catalogue';
import { OIL_GAS_BUYER_INFO, type BuyerChoice } from '../bid-sector/sectors';
import {
  COUNTRIES,
  ENVELOPE_MODE_TEXT,
  documentsForCountry,
  saudiEnvelopeFor,
  type BondValidity,
  type CountryCode,
  type CountryProfile,
  type Envelope,
  type EnvelopeDocument,
  type EnvelopeMode,
} from './countries';

export const ENVELOPES: readonly Envelope[] = ['technical', 'commercial'];

/** Tender facts the bidder records for a country other than Saudi Arabia. */
export interface GulfTenderSettings {
  openingDate: string | null;
  /** Offer value in the tender currency, including any VAT the tender asks to include. */
  offerValue: string | null;
  /** The buyer's estimated value, when published. Some countries take the bid bond from it. */
  estimatedValue: string | null;
  /** Bid bond percentage stated in the tender documents. */
  bidBondPct: string | null;
  /** Amount of the bid bond the bank issued or will issue. */
  bidBondAmount: string | null;
  bidBondValidUntil: string | null;
  /** Offer validity stated in the tender documents, in days from opening. */
  offerValidityDays: number | null;
  /** The tender documents ask for separate technical and commercial envelopes. */
  tenderRequiresTwoEnvelopes: boolean | null;
}

export const EMPTY_GULF_SETTINGS: GulfTenderSettings = {
  openingDate: null,
  offerValue: null,
  estimatedValue: null,
  bidBondPct: null,
  bidBondAmount: null,
  bidBondValidUntil: null,
  offerValidityDays: null,
  tenderRequiresTwoEnvelopes: null,
};

/** What the drafts and the estimate hold, as read by the server. */
export interface EnvelopeContentFacts {
  technical: {
    sections: number;
    emptySections: string[];
    needsConfirmation: number;
    /** Price figures found in technical drafts. Excerpts are short and already redacted by the server where needed. */
    priceLeakage: Array<{ section: string; excerpt: string }>;
  };
  commercial: {
    sections: number;
    emptySections: string[];
    needsConfirmation: number;
    estimate: {
      currency: string;
      /** Null when the viewer may not see prices. */
      totalPrice: string | null;
      requiresConfirmation: boolean;
      belowFloor: boolean;
      unpricedLines: number;
    } | null;
  };
}

export interface EnvelopeDocumentView {
  key: string;
  origin: 'saudi' | 'gulf';
  envelope: Envelope;
  titleEn: string;
  titleAr: string;
  guidance: string;
  required: 'mandatory' | 'recommended' | 'not_applicable';
  verification: VerificationStatus;
  sources: SourceRef[];
  checkExpiry: boolean;
  state: ChecklistItemState;
  mentionedInTender: TenderMention[];
  issues: ReadinessIssue[];
}

export interface EnvelopeView {
  envelope: Envelope;
  documents: EnvelopeDocumentView[];
  issues: ReadinessIssue[];
  counts: { mandatory: number; readyMandatory: number; blockers: number; warnings: number };
  readinessPct: number;
}

export interface EnvelopeResult {
  country: {
    code: CountryCode;
    nameEn: string;
    nameAr: string;
    currency: CountryProfile['currency'];
    portal: string;
    lawEn: string;
  };
  envelopeMode: EnvelopeMode;
  envelopeModeText: string;
  /** True when separate envelopes are needed, false when one is allowed, null when the tender decides. */
  separateEnvelopes: boolean | null;
  rules: Array<{ label: string; value: string; verification: VerificationStatus; source: SourceRef }>;
  bidBond: {
    pct: string | null;
    base: 'offer_value' | 'estimated_value' | null;
    requiredAmount: string | null;
    mustRunUntil: string | null;
    mustRunUntilDisplay: string | null;
  };
  offerValidUntil: string | null;
  technical: EnvelopeView;
  commercial: EnvelopeView;
  /** Issues that concern the bid as a whole. */
  issues: ReadinessIssue[];
  disclaimer: string;
}

export const ENVELOPE_DISCLAIMER =
  'Prepared from the procurement laws and official pages listed for each rule, as read in December 2026. Items marked "requires authorized review" come from a secondary source or apply to one buyer only. The tender documents of each competition always take precedence. This is not legal advice.';

function parseMoney(value: string | null | undefined): Decimal | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  try {
    const d = new Decimal(String(value).trim());
    return d.isFinite() && d.gte(0) ? d : null;
  } catch {
    return null;
  }
}

function moneyUp(d: Decimal, decimals: number): string {
  // A guarantee may not be short by the smallest unit, so amounts round up.
  return d.toDecimalPlaces(decimals, Decimal.ROUND_UP).toFixed(decimals);
}

function isoOrNull(v: string | null | undefined): string | null {
  return v && parseIsoDate(v) ? v.slice(0, 10) : null;
}

function emptyState(itemKey: string): ChecklistItemState {
  return { itemKey, status: 'pending', referenceNo: '', issueDate: null, expiryDate: null, notes: '' };
}

const EXPIRY_WARNING_DAYS = 14;

function evaluateGulfDocument(
  doc: EnvelopeDocument,
  state: ChecklistItemState,
  opening: string | null,
  today: string,
  mentions: TenderMention[],
  checkDocumentExpiry: boolean
): EnvelopeDocumentView {
  const issues: ReadinessIssue[] = [];
  const name = doc.titleEn;
  if (doc.required === 'mandatory') {
    if (state.status === 'not_applicable') {
      issues.push({
        severity: 'warning',
        itemKey: doc.key,
        message: `${name} is marked not applicable, but bids here normally need it. Confirm against the tender documents.`,
      });
    } else if (state.status !== 'ready') {
      issues.push({ severity: 'blocker', itemKey: doc.key, message: `${name} is not ready yet.` });
    }
  } else if (state.status !== 'ready' && state.status !== 'not_applicable' && mentions.length > 0) {
    issues.push({
      severity: 'warning',
      itemKey: doc.key,
      message: `The tender pack mentions ${name.toLowerCase()} (${mentions[0]!.fileName}, page ${mentions[0]!.page}). Prepare it or confirm it is not needed.`,
    });
  }

  if (state.status === 'ready' && doc.checkExpiry && doc.key !== 'gulf.bid_bond' && checkDocumentExpiry) {
    const expiry = isoOrNull(state.expiryDate);
    if (!expiry) {
      issues.push({
        severity: 'warning',
        itemKey: doc.key,
        message: `Add the expiry date of the ${name.toLowerCase()} so it can be checked against the opening date.`,
      });
    } else if (expiry < today) {
      issues.push({ severity: 'blocker', itemKey: doc.key, message: `${name} expired on ${formatDualDate(expiry)}.` });
    } else if (opening && expiry < opening) {
      issues.push({
        severity: 'blocker',
        itemKey: doc.key,
        message: `${name} expires on ${formatDualDate(expiry)}, before the opening on ${formatDualDate(opening)}.`,
      });
    } else if (opening) {
      const margin = daysBetween(opening, expiry);
      if (margin !== null && margin < EXPIRY_WARNING_DAYS) {
        issues.push({
          severity: 'warning',
          itemKey: doc.key,
          message: `${name} expires ${margin} days after the opening. Renew it early in case the opening date moves.`,
        });
      }
    }
  }

  return {
    key: doc.key,
    origin: 'gulf',
    envelope: doc.envelope,
    titleEn: doc.titleEn,
    titleAr: doc.titleAr,
    guidance: doc.guidance,
    required: doc.required,
    verification: doc.verification,
    sources: doc.source ? [doc.source] : [],
    checkExpiry: doc.checkExpiry,
    state,
    mentionedInTender: mentions,
    issues,
  };
}

function bondRunsUntil(rule: BondValidity, opening: string, offerValidityDays: number | null): string | null {
  switch (rule.kind) {
    case 'days_after_opening':
      return addCalendarDays(opening, rule.days);
    case 'days_after_closing':
      // The closing date and the opening date are the same day on most Gulf portals; the opening
      // date is the one the bidder records.
      return addCalendarDays(opening, rule.days);
    case 'days_after_offer_validity':
      return offerValidityDays ? addCalendarDays(opening, offerValidityDays + rule.days) : null;
    case 'same_as_offer_validity':
      return offerValidityDays ? addCalendarDays(opening, offerValidityDays) : null;
  }
}

function contentIssues(envelope: Envelope, facts: EnvelopeContentFacts | null, country: CountryProfile): ReadinessIssue[] {
  if (!facts) return [];
  const issues: ReadinessIssue[] = [];
  const part = facts[envelope];
  const label = envelope === 'technical' ? 'technical' : 'commercial';
  if (part.sections === 0) {
    issues.push({ severity: 'warning', message: `The ${label} proposal has no sections yet. Generate or add them in this step.` });
  }
  if (part.emptySections.length > 0) {
    const names = part.emptySections.slice(0, 3).join(', ');
    const more = part.emptySections.length > 3 ? ` and ${part.emptySections.length - 3} more` : '';
    issues.push({ severity: 'warning', message: `These ${label} sections are still empty: ${names}${more}.` });
  }
  if (part.needsConfirmation > 0) {
    issues.push({
      severity: 'warning',
      message: `${part.needsConfirmation} statement${part.needsConfirmation === 1 ? '' : 's'} in the ${label} proposal still need confirmation.`,
    });
  }
  if (envelope === 'technical') {
    const leaks = facts.technical.priceLeakage;
    if (leaks.length > 0) {
      issues.push({
        severity: 'blocker',
        message: `Prices appear in the technical proposal (${leaks[0]!.section}: "${leaks[0]!.excerpt}"${leaks.length > 1 ? `, and ${leaks.length - 1} more` : ''}). In a two-envelope tender this can disqualify the bid. Move them to the commercial proposal.`,
      });
    }
  } else {
    const est = facts.commercial.estimate;
    if (!est) {
      issues.push({ severity: 'blocker', message: 'There is no estimate yet, so the commercial offer has no price. Build it in the Estimate step.' });
    } else {
      if (est.currency.toUpperCase() !== country.currency) {
        issues.push({
          severity: 'warning',
          message: `The estimate is in ${est.currency}, but ${country.nameEn} tenders are usually priced in ${country.currency}. Check the currency the tender asks for.`,
        });
      }
      if (est.unpricedLines > 0) {
        issues.push({
          severity: 'blocker',
          message: `${est.unpricedLines} line${est.unpricedLines === 1 ? ' has' : 's have'} no price. Most buyers reject a bill of quantities with blank lines.`,
        });
      }
      if (est.belowFloor) {
        issues.push({ severity: 'warning', message: 'The margin is below the company floor. A commercial approver has to accept it.' });
      }
    }
  }
  return issues;
}

function summarize(envelope: Envelope, documents: EnvelopeDocumentView[], extra: ReadinessIssue[]): EnvelopeView {
  const issues = [...extra, ...documents.flatMap((d) => d.issues)];
  const mandatory = documents.filter((d) => d.required === 'mandatory' && d.state.status !== 'not_applicable');
  const readyMandatory = mandatory.filter(
    (d) => d.state.status === 'ready' && !d.issues.some((i) => i.severity === 'blocker')
  ).length;
  return {
    envelope,
    documents,
    issues,
    counts: {
      mandatory: mandatory.length,
      readyMandatory,
      blockers: issues.filter((i) => i.severity === 'blocker').length,
      warnings: issues.filter((i) => i.severity === 'warning').length,
    },
    readinessPct: mandatory.length === 0 ? 100 : Math.round((readyMandatory / mandatory.length) * 100),
  };
}

function ruleRows(country: CountryProfile): EnvelopeResult['rules'] {
  const rows: EnvelopeResult['rules'] = [];
  const push = (label: string, r: { value: unknown; verification: VerificationStatus; source: SourceRef } | null, text: string | null) => {
    if (r && text) rows.push({ label, value: text, verification: r.verification, source: r.source });
  };
  push('Envelopes', country.envelopeMode, ENVELOPE_MODE_TEXT[country.envelopeMode.value]);
  if (country.bidBond) {
    const b = country.bidBond.value;
    const range =
      b.minPct && b.maxPct
        ? `${b.minPct}% to ${b.maxPct}%`
        : b.maxPct
          ? `up to ${b.maxPct}%`
          : b.minPct
            ? `${b.minPct}%`
            : 'as the tender sets';
    const base = b.base === 'estimated_value' ? 'of the estimated tender value' : 'of the offer value';
    push('Bid bond', country.bidBond, range === 'as the tender sets' ? 'Amount as the tender documents set' : `${range} ${base}`);
  }
  if (country.bidBondValidity) {
    const v = country.bidBondValidity.value;
    const text =
      v.kind === 'days_after_opening'
        ? `At least ${v.days} days after opening`
        : v.kind === 'days_after_closing'
          ? `At least ${v.days} days after closing`
          : v.kind === 'days_after_offer_validity'
            ? `At least ${v.days} days after the offer validity ends`
            : 'For the whole offer validity period';
    push('Bid bond validity', country.bidBondValidity, text);
  }
  if (country.performanceBondPct) {
    const p = country.performanceBondPct.value;
    push('Performance bond', country.performanceBondPct, /^\d/.test(p) ? `${p}% of the contract value` : p);
  }
  if (country.offerValidityDays) {
    const o = country.offerValidityDays.value;
    const parts = [
      o.usual ? `${o.usual} days usual` : null,
      o.min ? `at least ${o.min}` : null,
      o.max ? `at most ${o.max}` : null,
    ].filter(Boolean);
    push('Offer validity', country.offerValidityDays, parts.join(', '));
  }
  push('Local preference', country.localPreference, country.localPreference?.value ?? null);
  push('Language', country.language, country.language?.value ?? null);
  for (const n of country.notes) push('Note', n, n.value);
  return rows;
}

/** Finds where the tender pack mentions each Gulf envelope document. Mirrors the Saudi finder. */
export function findGulfMentions(
  files: Array<{ id: string; original_name: string; superseded_by?: string | null; extracted_pages_json?: string | null }>,
  country: CountryCode
): Record<string, TenderMention[]> {
  const docs = documentsForCountry(country);
  const out: Record<string, TenderMention[]> = {};
  for (const f of files) {
    if (f.superseded_by || !f.extracted_pages_json) continue;
    let pages: Array<{ page: number; text: string }> = [];
    try {
      const parsed = JSON.parse(f.extracted_pages_json) as unknown;
      if (Array.isArray(parsed)) pages = parsed as Array<{ page: number; text: string }>;
    } catch {
      continue;
    }
    for (const p of pages) {
      if (typeof p?.text !== 'string') continue;
      for (const d of docs) {
        const list = (out[d.key] ??= []);
        if (list.length >= 3) continue;
        if (d.tenderKeywords.test(p.text)) list.push({ fileId: f.id, fileName: f.original_name, page: Number(p.page) || 1 });
      }
    }
  }
  for (const key of Object.keys(out)) if (out[key]!.length === 0) delete out[key];
  return out;
}

export function evaluateEnvelopes(params: {
  country: CountryCode;
  today: string;
  /** Required for Saudi Arabia: the result of the Saudi readiness engine. */
  saudi?: ReadinessResult | null;
  /** Saudi Arabia only: the buyer is Saudi Aramco. */
  aramco?: boolean;
  /**
   * Who the bid is for. Outside Saudi Arabia a private or oil and gas buyer sets its own terms, so
   * the country's public tender rules are not applied. In Saudi Arabia the submission profile's
   * sector decides, as before.
   */
  buyer?: BuyerChoice | null;
  /** Settings for countries other than Saudi Arabia. */
  settings?: GulfTenderSettings;
  items?: ChecklistItemState[];
  mentions?: Record<string, TenderMention[]>;
  content?: EnvelopeContentFacts | null;
  /**
   * When false, document expiry dates are optional and raise nothing. Defaults to true so callers
   * that predate the option keep the full checks. Bid bond dates are always checked.
   */
  checkDocumentExpiry?: boolean;
}): EnvelopeResult {
  const country = COUNTRIES[params.country] ?? COUNTRIES.SA;
  // A company buyer sets its own terms: the government law, its rules and portals do not apply.
  const companyBuyer =
    country.code === 'SA' ? params.saudi?.sector === 'private' : Boolean(params.buyer && params.buyer.sector !== 'government');
  const aramco = country.code === 'SA' && companyBuyer && params.aramco === true;
  const buyerChannel =
    companyBuyer && params.buyer?.sector === 'oil_gas' && params.buyer.oilGasBuyer ? OIL_GAS_BUYER_INFO[params.buyer.oilGasBuyer].channelEn : null;
  const today = params.today;
  const content = params.content ?? null;
  const general: ReadinessIssue[] = [];

  let documents: EnvelopeDocumentView[];
  let separateEnvelopes: boolean | null;
  let bidBond: EnvelopeResult['bidBond'];
  let offerValidUntil: string | null;
  let commercialExtra: ReadinessIssue[] = [];

  if (country.code === 'SA') {
    const saudi = params.saudi;
    if (!saudi) throw new Error('Saudi readiness is required for Saudi Arabia');
    documents = saudi.items
      .filter((i) => i.applicability !== 'not_applicable' || i.state.status === 'ready' || i.mentionedInTender.length > 0)
      .map((i) => ({
        key: i.key,
        origin: 'saudi' as const,
        envelope: saudiEnvelopeFor(i.key),
        titleEn: i.titleEn,
        titleAr: i.titleAr,
        guidance: i.guidance,
        required: i.applicability,
        verification: i.verification,
        sources: i.sources,
        checkExpiry: Boolean(i.validity),
        state: i.state,
        mentionedInTender: i.mentionedInTender,
        issues: i.issues,
      }));
    // Aramco's e-bidding response has a technical and a commercial envelope.
    separateEnvelopes = aramco ? true : saudi.twoFilesRequired;
    bidBond = {
      pct: saudi.guarantees.initialRequired ? saudi.guarantees.initialPct : null,
      base: saudi.guarantees.initialRequired ? 'offer_value' : null,
      requiredAmount: saudi.guarantees.initialAmountSar,
      mustRunUntil: saudi.keyDates.initialGuaranteeMinExpiry,
      mustRunUntilDisplay: saudi.keyDates.initialGuaranteeMinExpiryDisplay,
    };
    offerValidUntil = saudi.keyDates.offerValidUntil;
    // Issues that are not about one document (dates, regime, guarantee rate) stay general.
    general.push(...saudi.issues.filter((i) => !i.itemKey || !saudi.items.some((it) => it.key === i.itemKey && it.issues.includes(i))));
  } else {
    const s = params.settings ?? EMPTY_GULF_SETTINGS;
    const opening = isoOrNull(s.openingDate);
    const byKey = new Map((params.items ?? []).map((i) => [i.itemKey, i]));
    const mentions = params.mentions ?? {};
    documents = documentsForCountry(country.code).map((d) =>
      evaluateGulfDocument(
        d,
        byKey.get(d.key) ?? emptyState(d.key),
        opening,
        today,
        mentions[d.key] ?? [],
        params.checkDocumentExpiry ?? true
      )
    );

    if (!opening) {
      general.push({ severity: 'warning', message: 'Set the opening date so document and guarantee dates can be checked.' });
    } else if (opening < today) {
      general.push({ severity: 'warning', message: `The opening date (${formatDualDate(opening)}) has passed. Update it if it moved.` });
    }

    // Envelopes
    const mode = country.envelopeMode.value;
    separateEnvelopes = mode === 'required' && !companyBuyer ? true : s.tenderRequiresTwoEnvelopes;
    if ((mode !== 'required' || companyBuyer) && s.tenderRequiresTwoEnvelopes === null) {
      general.push({
        severity: 'info',
        message: 'Record whether the tender documents ask for separate technical and commercial envelopes.',
      });
    }

    // Offer validity
    const ov = companyBuyer ? undefined : country.offerValidityDays?.value;
    const validityDays = s.offerValidityDays ?? ov?.usual ?? null;
    if (s.offerValidityDays !== null && ov) {
      if (ov.min && s.offerValidityDays < ov.min) {
        general.push({
          severity: 'warning',
          message: `The offer validity is ${s.offerValidityDays} days; the rules read for ${country.nameEn} ask for at least ${ov.min}. Check the tender documents.`,
        });
      }
      if (ov.max && s.offerValidityDays > ov.max) {
        general.push({
          severity: 'warning',
          message: `The offer validity is ${s.offerValidityDays} days; the law read for ${country.nameEn} allows at most ${ov.max}. Check the tender documents.`,
        });
      }
    }
    offerValidUntil = opening && validityDays ? addCalendarDays(opening, validityDays) : null;

    // Bid bond
    // A company buyer's bond, if any, is set by its tender documents, not by the country's law.
    const rule = companyBuyer ? null : (country.bidBond?.value ?? null);
    const pct = parseMoney(s.bidBondPct);
    const base = rule?.base ?? 'offer_value';
    const offerValue = parseMoney(s.offerValue) ?? parseMoney(content?.commercial.estimate?.totalPrice ?? null);
    const baseValue = base === 'estimated_value' ? parseMoney(s.estimatedValue) : offerValue;
    let requiredAmount: string | null = null;
    if (pct && rule) {
      if (rule.minPct && pct.lt(rule.minPct)) {
        general.push({
          severity: 'warning',
          itemKey: 'gulf.bid_bond',
          message: `The bid bond rate is ${pct.toString()}%; the rule read for ${country.nameEn} starts at ${rule.minPct}%. Use the rate in the tender documents.`,
        });
      }
      if (rule.maxPct && pct.gt(rule.maxPct)) {
        general.push({
          severity: 'warning',
          itemKey: 'gulf.bid_bond',
          message: `The bid bond rate is ${pct.toString()}%; the rule read for ${country.nameEn} caps it at ${rule.maxPct}%. Check the tender documents.`,
        });
      }
    }
    if (pct && baseValue) {
      requiredAmount = moneyUp(baseValue.times(pct).div(100), country.currencyDecimals);
    } else if (pct && !baseValue) {
      general.push({
        severity: 'info',
        itemKey: 'gulf.bid_bond',
        message:
          base === 'estimated_value'
            ? `In ${country.nameEn} the bid bond is a share of the estimated tender value. Enter it to calculate the amount.`
            : 'Enter the offer value to calculate the bid bond amount.',
      });
    } else if (!pct && country.bidBond && !companyBuyer) {
      general.push({ severity: 'info', itemKey: 'gulf.bid_bond', message: 'Enter the bid bond rate from the tender documents.' });
    }

    const bondAmount = parseMoney(s.bidBondAmount);
    if (requiredAmount && bondAmount && bondAmount.lt(requiredAmount)) {
      commercialExtra.push({
        severity: 'blocker',
        itemKey: 'gulf.bid_bond',
        message: `The bid bond is ${bondAmount.toFixed(country.currencyDecimals)} ${country.currency}, short of the ${requiredAmount} ${country.currency} needed. Buyers reject a bid with a short bond.`,
      });
    }

    const validityRule = companyBuyer ? null : (country.bidBondValidity?.value ?? null);
    const mustRunUntil = opening && validityRule ? bondRunsUntil(validityRule, opening, validityDays) : null;
    const bondUntil = isoOrNull(s.bidBondValidUntil);
    const bondDoc = documents.find((d) => d.key === 'gulf.bid_bond');
    if (mustRunUntil && bondUntil && bondUntil < mustRunUntil) {
      commercialExtra.push({
        severity: 'blocker',
        itemKey: 'gulf.bid_bond',
        message: `The bid bond runs until ${formatDualDate(bondUntil)}; it has to run until at least ${formatDualDate(mustRunUntil)}.`,
      });
    } else if (bondDoc?.state.status === 'ready' && !bondUntil) {
      commercialExtra.push({ severity: 'warning', itemKey: 'gulf.bid_bond', message: 'Add the date the bid bond runs until.' });
    }
    if (bondUntil && bondUntil < today) {
      commercialExtra.push({ severity: 'blocker', itemKey: 'gulf.bid_bond', message: `The bid bond expired on ${formatDualDate(bondUntil)}.` });
    }

    // The bid letter total has to match the priced schedule.
    const estTotal = parseMoney(content?.commercial.estimate?.totalPrice ?? null);
    const entered = parseMoney(s.offerValue);
    if (estTotal && entered && !estTotal.eq(entered)) {
      commercialExtra.push({
        severity: 'warning',
        message: `The offer value entered (${entered.toFixed(country.currencyDecimals)}) differs from the estimate total (${estTotal.toFixed(country.currencyDecimals)}). The bid letter and the priced schedule must show the same total.`,
      });
    }

    bidBond = {
      pct: pct ? pct.toString() : null,
      base: country.bidBond && !companyBuyer ? base : null,
      requiredAmount,
      mustRunUntil,
      mustRunUntilDisplay: formatDualDate(mustRunUntil),
    };
  }

  const technicalExtra = contentIssues('technical', content, country);
  commercialExtra = [...commercialExtra, ...contentIssues('commercial', content, country)];
  // Price leakage only disqualifies where the envelopes are separate; otherwise it is a warning.
  if (separateEnvelopes === false) {
    for (const i of technicalExtra) if (i.severity === 'blocker' && i.message.startsWith('Prices appear')) i.severity = 'warning';
  }

  const technical = summarize(
    'technical',
    documents.filter((d) => d.envelope === 'technical'),
    technicalExtra
  );
  const commercial = summarize(
    'commercial',
    documents.filter((d) => d.envelope === 'commercial'),
    commercialExtra
  );

  return {
    country: {
      code: country.code,
      nameEn: country.nameEn,
      nameAr: country.nameAr,
      currency: country.currency,
      portal: aramco ? 'Saudi Aramco e-bidding portal' : buyerChannel ?? (companyBuyer ? 'The buyer’s own channel' : country.portal),
      lawEn: companyBuyer ? 'The buyer’s own tender terms' : country.lawEn,
    },
    envelopeMode: country.envelopeMode.value,
    envelopeModeText: aramco
      ? 'The response has a technical envelope and a commercial envelope.'
      : companyBuyer
        ? 'The buyer’s tender documents decide the envelopes.'
        : ENVELOPE_MODE_TEXT[country.envelopeMode.value],
    separateEnvelopes,
    rules: companyBuyer ? [] : ruleRows(country),
    bidBond,
    offerValidUntil,
    technical,
    commercial,
    issues: general,
    disclaimer: ENVELOPE_DISCLAIMER,
  };
}
