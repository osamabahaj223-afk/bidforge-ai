/**
 * BidForge AI subscription plans: one place to change names, prices and limits.
 *
 * Prices come from the investor deck (December 2026, slide 16 "Pricing"): proposed prices in SAR,
 * excluding 15% VAT, still to be tested with design partners. Values the deck does not give are
 * marked `example: true` below and are placeholders for the owner to set; every screen that shows
 * them says so.
 *
 * To change a plan, edit this file only. The app, the subscription page, the platform view and the
 * limit checks all read from here. A company's contract can still override its own price and
 * limits from the platform view, without changing the plan for anyone else.
 */

export const PLAN_CODES = ['starter', 'professional', 'enterprise'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const BILLING_CYCLES = ['yearly', 'monthly'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

/** What a plan allows. `null` means no limit. */
export interface PlanLimits {
  /** Active users in the workspace. */
  users: number | null;
  /** New bids created in a calendar month (Riyadh time). */
  bidsPerMonth: number | null;
  /** AI runs started in a calendar month: draft runs, extraction runs, three-agent reviews and bid agent runs. */
  aiRunsPerMonth: number | null;
  /** Uploaded tender files and brand assets, in megabytes. */
  storageMb: number | null;
}

export type LimitKey = keyof PlanLimits;
export const LIMIT_KEYS: LimitKey[] = ['users', 'bidsPerMonth', 'aiRunsPerMonth', 'storageMb'];

/** Product features a plan includes. Only `bid_agent` is enforced by the app today (see docs/billing.md). */
export const FEATURE_KEYS = [
  'saudi_rules',
  'arabic_english_exports',
  'bid_agent',
  'gulf_buyers',
  'knowledge_approvals',
  'sso_audit_exports',
  'private_deployment',
  'dedicated_support',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export interface PlanValue<T> {
  value: T;
  /** True when the value is a placeholder that the deck does not give. */
  example: boolean;
}

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  nameAr: string;
  audience: string;
  /** Yearly price in SAR, excluding VAT, as a decimal string. */
  yearlyPriceSar: string;
  /** Monthly price in SAR when the plan can be paid monthly, else null. */
  monthlyPriceSar: string | null;
  /** Yearly price in USD for the website and the deck. */
  yearlyPriceUsd: string;
  /** "From" price: the real price is set per contract. */
  priceIsFrom: boolean;
  /** Companies choose this plan themselves; when false, the platform owner sets it under a contract. */
  selfServe: boolean;
  limits: { [K in LimitKey]: PlanValue<PlanLimits[K]> };
  features: FeatureKey[];
  /** Order on screen and for upgrade or downgrade. */
  rank: number;
}

const deck = <T,>(value: T): PlanValue<T> => ({ value, example: false });
/** Not in the deck: a placeholder for the owner to set. */
const example = <T,>(value: T): PlanValue<T> => ({ value, example: true });

export const PLANS: Record<PlanCode, PlanDefinition> = {
  starter: {
    code: 'starter',
    name: 'Starter',
    nameAr: 'الأساسية',
    audience: 'Small contractors and SMEs',
    yearlyPriceSar: '18000',
    monthlyPriceSar: '1500',
    yearlyPriceUsd: '4800',
    priceIsFrom: false,
    selfServe: true,
    limits: {
      users: deck(3),
      bidsPerMonth: deck(5),
      aiRunsPerMonth: example(60),
      storageMb: example(5 * 1024),
    },
    features: ['saudi_rules', 'arabic_english_exports'],
    rank: 1,
  },
  professional: {
    code: 'professional',
    name: 'Professional',
    nameAr: 'الاحترافية',
    audience: 'Mid-size IT and engineering firms',
    yearlyPriceSar: '45000',
    monthlyPriceSar: null,
    yearlyPriceUsd: '12000',
    priceIsFrom: false,
    selfServe: true,
    limits: {
      users: deck(10),
      bidsPerMonth: deck(null),
      aiRunsPerMonth: example(600),
      storageMb: example(50 * 1024),
    },
    features: ['saudi_rules', 'arabic_english_exports', 'bid_agent', 'gulf_buyers', 'knowledge_approvals'],
    rank: 2,
  },
  enterprise: {
    code: 'enterprise',
    name: 'Enterprise',
    nameAr: 'المؤسسات',
    audience: 'Large bid teams and groups',
    yearlyPriceSar: '120000',
    monthlyPriceSar: null,
    yearlyPriceUsd: '32000',
    priceIsFrom: true,
    selfServe: false,
    limits: {
      users: deck(null),
      bidsPerMonth: deck(null),
      aiRunsPerMonth: example(null),
      storageMb: example(500 * 1024),
    },
    features: [
      'saudi_rules',
      'arabic_english_exports',
      'bid_agent',
      'gulf_buyers',
      'knowledge_approvals',
      'sso_audit_exports',
      'private_deployment',
      'dedicated_support',
    ],
    rank: 3,
  },
};

export const PLAN_LIST: PlanDefinition[] = PLAN_CODES.map((c) => PLANS[c]);

/** Days of the free pilot a new company gets (deck: "Free pilot, 30 to 60 days"). */
export const DEFAULT_TRIAL_DAYS = 30;
/** Longest trial the platform owner can set in one go (the deck's upper bound). */
export const MAX_TRIAL_DAYS = 60;
/** Founding customer offer from the deck: 40% off the first year for the first 10 customers. */
export const FOUNDING_DISCOUNT_PCT = '40';
export const FOUNDING_CUSTOMER_SLOTS = 10;
/** Days after the renewal date that work can go on while the renewal invoice is open. Example value. */
export const RENEWAL_GRACE_DAYS = 14;
/** Days a manual invoice stays open before it is due. Example value. */
export const INVOICE_DUE_DAYS = 14;
/** Saudi VAT rate on the invoice record. */
export const VAT_RATE_PCT = '15';
/** Share of a limit at which a warning shows. */
export const WARNING_THRESHOLD = 0.8;

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  saudi_rules: 'Saudi rules and pre-submission checklist',
  arabic_english_exports: 'Arabic and English exports',
  bid_agent: 'Six-step AI bid agent',
  gulf_buyers: 'All 7 Gulf buyers',
  knowledge_approvals: 'Knowledge library and approvals',
  sso_audit_exports: 'Single sign-on and audit exports',
  private_deployment: 'Saudi-hosted or private deployment',
  dedicated_support: 'Dedicated support',
};

export const LIMIT_LABELS: Record<LimitKey, string> = {
  users: 'Users',
  bidsPerMonth: 'New bids this month',
  aiRunsPerMonth: 'AI runs this month',
  storageMb: 'File storage',
};

export function isPlanCode(value: unknown): value is PlanCode {
  return typeof value === 'string' && (PLAN_CODES as readonly string[]).includes(value);
}

export function planLimits(plan: PlanDefinition): PlanLimits {
  return {
    users: plan.limits.users.value,
    bidsPerMonth: plan.limits.bidsPerMonth.value,
    aiRunsPerMonth: plan.limits.aiRunsPerMonth.value,
    storageMb: plan.limits.storageMb.value,
  };
}

/** Plain-data copy of the catalogue for the browser (no functions). */
export function publicPlanCatalogue() {
  return PLAN_LIST.map((p) => ({ ...p, limits: { ...p.limits }, features: [...p.features] }));
}
