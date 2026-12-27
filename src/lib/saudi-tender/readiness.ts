/**
 * Pre-submission readiness for a Saudi tender: which documents apply, whether each one is ready
 * and still valid on the bid opening date, guarantee amounts, and the key dates.
 *
 * Pure and deterministic (no I/O, `today` is passed in), so the server computes it and tests can
 * pin every rule. Money uses decimal.js, never floating point.
 */

import Decimal from 'decimal.js';
import {
  CATEGORY_LABELS,
  DISCLAIMER,
  SAUDI_REQUIREMENTS,
  STANDARD_TERMS,
  type ProcurementRegime,
  type RequirementCategory,
  type SaudiRequirement,
  type SourceRef,
  type StandardTerm,
  type SubmissionProfileInput,
  type ValidityRule,
  type VerificationStatus,
} from './catalogue';
import {
  addCalendarDays,
  addWorkingDays,
  daysBetween,
  formatDualDate,
  formatHijriNumeric,
  parseIsoDate,
  suggestRegime,
} from './dates';

export const ITEM_STATUSES = ['pending', 'in_progress', 'ready', 'not_applicable'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export interface SubmissionProfile extends SubmissionProfileInput {
  announcementDate: string | null;
  openingDate: string | null;
  /** Offer value including VAT, as a decimal string in SAR. */
  offerValueSar: string | null;
  initialGuaranteePct: string;
}

export interface ChecklistItemState {
  itemKey: string;
  status: ItemStatus;
  referenceNo: string;
  issueDate: string | null;
  expiryDate: string | null;
  notes: string;
  updatedAt?: string | null;
  /**
   * Where the state came from: the bid itself, the company documents saved once in the company
   * profile, or the language the offer is written in. Missing means the bid.
   */
  source?: 'bid' | 'company_profile' | 'bid_language';
}

export interface TenderMention {
  fileId: string;
  fileName: string;
  page: number;
}

export type IssueSeverity = 'blocker' | 'warning' | 'info';

export interface ReadinessIssue {
  severity: IssueSeverity;
  itemKey?: string;
  message: string;
}

export interface EvaluatedItem {
  key: string;
  category: RequirementCategory;
  categoryLabel: { en: string; ar: string };
  titleEn: string;
  titleAr: string;
  guidance: string;
  issuedBy?: string;
  verification: VerificationStatus;
  sources: SourceRef[];
  validity?: ValidityRule;
  /** What the rules say for this tender, before the bidder's own status. */
  applicability: 'mandatory' | 'recommended' | 'not_applicable';
  /** Only some tenders ask for it: shown as "Optional", and "Not applicable" raises nothing. */
  optional?: boolean;
  state: ChecklistItemState;
  /** Date the document stops being usable, from its expiry date or its issue date and validity rule. */
  effectiveExpiry: string | null;
  mentionedInTender: TenderMention[];
  issues: ReadinessIssue[];
}

export interface ReadinessResult {
  regime: ProcurementRegime;
  suggestedRegime: ProcurementRegime;
  sector: SubmissionProfile['sector'];
  items: EvaluatedItem[];
  issues: ReadinessIssue[];
  counts: {
    mandatory: number;
    readyMandatory: number;
    recommended: number;
    readyRecommended: number;
    blockers: number;
    warnings: number;
  };
  /** Share of mandatory items marked ready and passing their date checks. */
  readinessPct: number;
  keyDates: {
    openingDate: string | null;
    openingDateDisplay: string | null;
    daysToOpening: number | null;
    offerValidUntil: string | null;
    offerValidUntilDisplay: string | null;
    /** True when the date counts working days without official holidays. */
    offerValidityApproximate: boolean;
    initialGuaranteeMinExpiry: string | null;
    initialGuaranteeMinExpiryDisplay: string | null;
  };
  guarantees: {
    initialRequired: boolean;
    initialPct: string;
    initialAmountSar: string | null;
    finalPct: string;
    finalAmountSar: string | null;
    finalExemptionThresholdSar: string;
    finalMayBeExempt: boolean | null;
  };
  /** True when the rules require separate technical and financial files; null when the tender decides. */
  twoFilesRequired: boolean | null;
  terms: readonly StandardTerm[];
  disclaimer: string;
}

export const DEFAULT_PROFILE: SubmissionProfile = {
  sector: 'government',
  regime: 'gtpl_1440',
  announcementDate: null,
  openingDate: null,
  offerValueSar: null,
  initialGuaranteePct: '1',
  isLocalSme: false,
  isForeignLicensed: false,
  requiresClassification: false,
  isContractingWorks: false,
  isEngineeringServices: false,
  localContentRequired: false,
  includesSupplyItems: false,
};

const TWO_FILE_THRESHOLD_SAR = new Decimal(5_000_000);
const FINAL_GUARANTEE_PCT = new Decimal(5);
const FINAL_EXEMPTION_THRESHOLD: Record<ProcurementRegime, Decimal> = {
  gtpl_1440: new Decimal(100_000),
  gtpl_1448: new Decimal(300_000),
};
/** Days before the opening date that count as "expires soon" for documents checked at opening. */
const EXPIRY_WARNING_DAYS = 14;

function parseMoney(value: string | null | undefined): Decimal | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  try {
    const d = new Decimal(value.trim());
    return d.isFinite() && d.gte(0) ? d : null;
  } catch {
    return null;
  }
}

function money(d: Decimal): string {
  // A guarantee may not be short by a halala, so amounts round up.
  return d.toDecimalPlaces(2, Decimal.ROUND_UP).toFixed(2);
}

function minIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

function emptyState(itemKey: string): ChecklistItemState {
  return { itemKey, status: 'pending', referenceNo: '', issueDate: null, expiryDate: null, notes: '' };
}

function effectiveExpiryFor(rule: ValidityRule | undefined, state: ChecklistItemState): string | null {
  const stated = parseIsoDate(state.expiryDate) ? state.expiryDate!.slice(0, 10) : null;
  if (rule?.kind === 'days_from_issue') {
    const fromIssue = state.issueDate ? addCalendarDays(state.issueDate, rule.days) : null;
    return minIso(stated, fromIssue);
  }
  return stated;
}

export interface EvaluationOptions {
  /**
   * When false (the default for now), document expiry and issue dates are optional: a missing or
   * past date raises nothing. Guarantee validity is always checked, because it is set per tender.
   */
  checkDocumentExpiry: boolean;
}

function evaluateItem(
  req: SaudiRequirement,
  state: ChecklistItemState,
  profile: SubmissionProfile,
  today: string,
  mentions: TenderMention[],
  options: EvaluationOptions
): EvaluatedItem {
  const applicability = req.applies(profile);
  const issues: ReadinessIssue[] = [];
  const effectiveExpiry = effectiveExpiryFor(req.validity, state);
  const opening = profile.openingDate;
  const name = req.titleEn;

  if (applicability === 'mandatory') {
    if (state.status === 'not_applicable') {
      issues.push({
        severity: 'warning',
        itemKey: req.key,
        message: `${name} is marked not applicable, but the rules list it for this kind of tender. Confirm against the tender booklet.`,
      });
    } else if (state.status !== 'ready') {
      issues.push({ severity: 'blocker', itemKey: req.key, message: `${name} is not ready yet.` });
    }
  } else if (applicability === 'recommended' && state.status !== 'ready' && state.status !== 'not_applicable') {
    if (mentions.length > 0) {
      issues.push({
        severity: 'warning',
        itemKey: req.key,
        message: `The tender pack mentions ${name.toLowerCase()} (${mentions[0]!.fileName}, page ${mentions[0]!.page}). Prepare it or confirm it is not needed.`,
      });
    }
  } else if (applicability === 'not_applicable' && mentions.length > 0 && state.status !== 'ready') {
    issues.push({
      severity: 'info',
      itemKey: req.key,
      message: `The tender pack mentions ${name.toLowerCase()} (${mentions[0]!.fileName}, page ${mentions[0]!.page}). Check whether it applies to you.`,
    });
  }

  const datesChecked = options.checkDocumentExpiry || req.category === 'guarantees';
  if (state.status === 'ready' && req.validity && datesChecked) {
    const rule = req.validity;
    if (req.key !== 'initial_guarantee' && applicability !== 'not_applicable') {
      if (rule.kind === 'days_from_issue' && !state.issueDate && !state.expiryDate) {
        issues.push({
          severity: 'warning',
          itemKey: req.key,
          message: `Add the issue date of the ${name.toLowerCase()}: it is valid for ${rule.days} days from issue.`,
        });
      } else if (rule.kind !== 'days_from_issue' && !effectiveExpiry) {
        issues.push({
          severity: 'warning',
          itemKey: req.key,
          message: `Add the expiry date of the ${name.toLowerCase()} so it can be checked against the bid opening date.`,
        });
      }
    }

    if (effectiveExpiry) {
      if (effectiveExpiry < today) {
        issues.push({ severity: 'blocker', itemKey: req.key, message: `${name} expired on ${formatDualDate(effectiveExpiry)}.` });
      } else if (opening) {
        const required = rule.kind === 'days_after_opening' ? addCalendarDays(opening, rule.days) : opening;
        if (required && effectiveExpiry < required) {
          issues.push({
            severity: 'blocker',
            itemKey: req.key,
            message:
              rule.kind === 'days_after_opening'
                ? `${name} runs until ${formatDualDate(effectiveExpiry)}; it must run until at least ${formatDualDate(required)} (${rule.days} days after opening).`
                : `${name} expires on ${formatDualDate(effectiveExpiry)}, before the bid opening on ${formatDualDate(opening)}.`,
          });
        } else if (rule.kind !== 'days_after_opening') {
          const margin = daysBetween(opening, effectiveExpiry);
          if (margin !== null && margin < EXPIRY_WARNING_DAYS) {
            issues.push({
              severity: 'warning',
              itemKey: req.key,
              message: `${name} expires on ${formatDualDate(effectiveExpiry)}, ${margin} days after opening. Renew it early in case the opening date moves.`,
            });
          }
        }
      }
    }
  }

  return {
    key: req.key,
    category: req.category,
    categoryLabel: CATEGORY_LABELS[req.category],
    titleEn: req.titleEn,
    titleAr: req.titleAr,
    guidance: req.guidance,
    issuedBy: req.issuedBy,
    verification: req.verification,
    sources: req.sources,
    validity: req.validity,
    applicability,
    ...(req.optional ? { optional: true } : {}),
    state,
    effectiveExpiry,
    mentionedInTender: mentions,
    issues,
  };
}

/** Keys of items that an offer written in Arabic, or in Arabic and English, already satisfies. */
const MET_BY_ARABIC_OFFER = new Set(['arabic_documents']);

export function evaluateSubmissionReadiness(params: {
  profile: SubmissionProfile;
  items: ChecklistItemState[];
  today: string;
  mentions?: Record<string, TenderMention[]>;
  /** Defaults to true so callers that predate the option keep the full date checks. */
  checkDocumentExpiry?: boolean;
  /** Language the offer is written in ('en', 'ar' or 'bilingual'). */
  offerLanguage?: string | null;
}): ReadinessResult {
  const { profile, today } = params;
  const options: EvaluationOptions = { checkDocumentExpiry: params.checkDocumentExpiry ?? true };
  const byKey = new Map(params.items.map((i) => [i.itemKey, i]));
  const mentions = params.mentions ?? {};
  const isGovernment = profile.sector === 'government';
  const writtenInArabic = params.offerLanguage === 'ar' || params.offerLanguage === 'bilingual';

  const stateFor = (key: string): ChecklistItemState => {
    const own = byKey.get(key);
    if (writtenInArabic && MET_BY_ARABIC_OFFER.has(key) && (!own || own.status === 'pending')) {
      return {
        ...emptyState(key),
        status: 'ready',
        notes:
          params.offerLanguage === 'ar'
            ? 'This offer is written in Arabic.'
            : 'This offer is written in Arabic and English; the Arabic text governs.',
        source: 'bid_language',
      };
    }
    return own ?? emptyState(key);
  };

  const items = SAUDI_REQUIREMENTS.map((req) =>
    evaluateItem(req, stateFor(req.key), profile, today, mentions[req.key] ?? [], options)
  );

  const issues: ReadinessIssue[] = [];
  const opening = profile.openingDate && parseIsoDate(profile.openingDate) ? profile.openingDate.slice(0, 10) : null;
  const daysToOpening = opening ? daysBetween(today, opening) : null;

  if (!opening) {
    issues.push({ severity: 'warning', message: 'Set the bid opening date so document validity can be checked.' });
  } else if (daysToOpening !== null && daysToOpening < 0) {
    issues.push({ severity: 'warning', message: `The bid opening date (${formatDualDate(opening)}) has passed. Update it if it moved.` });
  }

  const suggested = suggestRegime(profile.announcementDate);
  if (isGovernment && profile.announcementDate && suggested !== profile.regime) {
    issues.push({
      severity: 'warning',
      message:
        suggested === 'gtpl_1448'
          ? 'The announcement date looks to be after the new 1448H law takes effect. Confirm which law the tender booklet cites.'
          : 'Tenders announced while the 1440H law is in force stay under it. Confirm which law the tender booklet cites.',
    });
  }

  // Guarantees
  const offerValue = parseMoney(profile.offerValueSar);
  const pct = parseMoney(profile.initialGuaranteePct) ?? new Decimal(1);
  const initialRequired = isGovernment && !profile.isLocalSme;
  if (isGovernment && initialRequired && (pct.lt(1) || pct.gt(2))) {
    issues.push({
      severity: 'warning',
      itemKey: 'initial_guarantee',
      message: `The initial guarantee is set to ${pct.toString()}%. The law sets 1% to 2%; use the exact percentage in the tender booklet.`,
    });
  }
  if (isGovernment && !offerValue) {
    issues.push({ severity: 'info', message: 'Enter the offer value to calculate the guarantee amounts.' });
  }
  const initialAmount = initialRequired && offerValue ? money(offerValue.times(pct).div(100)) : null;
  const finalAmount = isGovernment && offerValue ? money(offerValue.times(FINAL_GUARANTEE_PCT).div(100)) : null;
  const threshold = FINAL_EXEMPTION_THRESHOLD[profile.regime];
  const finalMayBeExempt = isGovernment && offerValue ? offerValue.lte(threshold) : null;
  if (profile.isLocalSme && isGovernment) {
    issues.push({
      severity: 'info',
      itemKey: 'initial_guarantee',
      message:
        profile.regime === 'gtpl_1448'
          ? 'Local SMEs are exempt from the initial guarantee. Under the 1448H law an exempt bidder pays 2% of its offer value where a guarantee would have been forfeited (requires authorized review). SMEs are not exempt from the final guarantee.'
          : 'Local SMEs are exempt from the initial guarantee, but not from the final guarantee.',
    });
  }

  // Key dates
  const offerValidityApproximate = profile.regime === 'gtpl_1448';
  // The 90 days come from the government tenders law; company buyers set their own validity.
  const offerValidUntil = opening && isGovernment
    ? profile.regime === 'gtpl_1448'
      ? addWorkingDays(opening, 90)
      : addCalendarDays(opening, 90)
    : null;
  const initialGuaranteeMinExpiry = opening && initialRequired ? addCalendarDays(opening, 90) : null;

  let twoFilesRequired: boolean | null = null;
  if (isGovernment && profile.regime === 'gtpl_1440' && offerValue && offerValue.gte(TWO_FILE_THRESHOLD_SAR)) {
    twoFilesRequired = true;
  }

  if (!isGovernment) {
    issues.push({
      severity: 'info',
      message:
        'Private buyers set their own requirements. The items below are what Saudi buyers commonly ask for; follow the RFP where it differs.',
    });
  }

  for (const item of items) issues.push(...item.issues);

  const counted = items.filter((i) => i.state.status !== 'not_applicable');
  const mandatory = counted.filter((i) => i.applicability === 'mandatory');
  const recommended = counted.filter((i) => i.applicability === 'recommended');
  const passes = (i: EvaluatedItem) => i.state.status === 'ready' && !i.issues.some((x) => x.severity === 'blocker');
  const readyMandatory = mandatory.filter(passes).length;
  const readyRecommended = recommended.filter(passes).length;

  return {
    regime: profile.regime,
    suggestedRegime: suggested,
    sector: profile.sector,
    items,
    issues,
    counts: {
      mandatory: mandatory.length,
      readyMandatory,
      recommended: recommended.length,
      readyRecommended,
      blockers: issues.filter((i) => i.severity === 'blocker').length,
      warnings: issues.filter((i) => i.severity === 'warning').length,
    },
    readinessPct: mandatory.length === 0 ? 100 : Math.round((readyMandatory / mandatory.length) * 100),
    keyDates: {
      openingDate: opening,
      openingDateDisplay: formatDualDate(opening),
      daysToOpening,
      offerValidUntil,
      offerValidUntilDisplay: formatDualDate(offerValidUntil),
      offerValidityApproximate,
      initialGuaranteeMinExpiry,
      initialGuaranteeMinExpiryDisplay: formatDualDate(initialGuaranteeMinExpiry),
    },
    guarantees: {
      initialRequired,
      initialPct: pct.toString(),
      initialAmountSar: initialAmount,
      finalPct: FINAL_GUARANTEE_PCT.toString(),
      finalAmountSar: finalAmount,
      finalExemptionThresholdSar: threshold.toFixed(0),
      finalMayBeExempt,
    },
    twoFilesRequired,
    terms: isGovernment ? STANDARD_TERMS[profile.regime] : [],
    disclaimer: DISCLAIMER,
  };
}

/**
 * Finds where the tender pack mentions each requirement, from the text extracted at intake.
 * Superseded files are skipped. At most three locations are kept per requirement.
 */
export function findTenderMentions(
  files: Array<{ id: string; original_name: string; superseded_by?: string | null; extracted_pages_json?: string | null }>
): Record<string, TenderMention[]> {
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
      for (const req of SAUDI_REQUIREMENTS) {
        const list = (out[req.key] ??= []);
        if (list.length >= 3) continue;
        if (req.tenderKeywords.test(p.text)) {
          list.push({ fileId: f.id, fileName: f.original_name, page: Number(p.page) || 1 });
        }
      }
    }
  }
  for (const key of Object.keys(out)) if (out[key]!.length === 0) delete out[key];
  return out;
}

export { formatHijriNumeric };
