'use client';

import React from 'react';
import type { Tone } from '../ui/Badge';
import { cx, formatAmount } from '../ui/cx';
import { useI18n } from '@/lib/i18n';
import { LAUNCH_PRICING, LIMIT_LABELS, type LimitKey, type PlanDefinition } from '@/lib/subscriptions/plans';
import type { EffectiveStatus, MeterLevel, UsageMeter } from '@/lib/subscriptions/state';

export const STATUS_LABEL: Record<EffectiveStatus, { label: string; tone: Tone }> = {
  not_configured: { label: 'No plan set', tone: 'neutral' },
  trialing: { label: 'Free trial', tone: 'brand' },
  trial_ended: { label: 'Trial ended', tone: 'danger' },
  active: { label: 'Active', tone: 'success' },
  ending: { label: 'Ends at renewal', tone: 'warning' },
  renewal_due: { label: 'Renewal due', tone: 'warning' },
  past_due: { label: 'Payment overdue', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  expired: { label: 'Expired', tone: 'danger' },
};

const LEVEL_BAR: Record<MeterLevel, string> = {
  ok: 'bg-brand-500',
  warning: 'bg-amber-500',
  at_limit: 'bg-red-500',
  over_limit: 'bg-red-600',
};

/** "5 GB", "600" or "No limit" for a plan limit. */
export function useLimitText() {
  const { tr, num } = useI18n();
  return (key: LimitKey, value: number | null): string => {
    if (value === null) return tr('No limit');
    if (key === 'storageMb') return value >= 1024 ? tr('{0} GB', num(Math.round((value / 1024) * 10) / 10)) : tr('{0} MB', num(value));
    return num(value);
  };
}

export function UsageMeterRow({ meter }: { meter: UsageMeter }) {
  const { tr, num } = useI18n();
  const limitText = useLimitText();
  const used = meter.key === 'storageMb' ? limitText('storageMb', Math.round(meter.used * 10) / 10) : num(meter.used);
  const width = meter.share === null ? 0 : Math.min(100, Math.round(meter.share * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-medium text-slate-800">{tr(LIMIT_LABELS[meter.key])}</span>
        <span className="nums text-slate-600">
          {meter.limit === null ? tr('{0} used, no limit', used) : tr('{0} of {1}', used, limitText(meter.key, meter.limit))}
        </span>
      </div>
      <div
        className="mt-1.5 h-2 rounded-full bg-slate-200/80 overflow-hidden"
        role="meter"
        aria-label={tr(LIMIT_LABELS[meter.key])}
        aria-valuemin={0}
        aria-valuemax={meter.limit ?? 0}
        aria-valuenow={meter.used}
      >
        <div className={cx('h-full rounded-full transition-all', LEVEL_BAR[meter.level])} style={{ width: `${meter.limit === null ? 0 : Math.max(width, meter.used > 0 ? 3 : 0)}%` }} />
      </div>
      {meter.level === 'warning' && <p className="mt-1 text-xs text-amber-700">{tr('Nearly at the plan’s limit.')}</p>}
      {(meter.level === 'at_limit' || meter.level === 'over_limit') && (
        <p className="mt-1 text-xs text-red-700">{tr('The plan’s limit is reached. Upgrade to add more.')}</p>
      )}
    </div>
  );
}

/** SAR price line for a plan card: "SAR 18,000 a year". */
export function PlanPrice({ plan, cycle = 'yearly' }: { plan: PlanDefinition; cycle?: 'yearly' | 'monthly' }) {
  const { tr } = useI18n();
  const monthly = cycle === 'monthly' && plan.monthlyPriceSar;
  const amount = formatAmount(monthly ? plan.monthlyPriceSar : plan.yearlyPriceSar);
  const standard = monthly ? plan.standardMonthlyPriceSar : plan.standardYearlyPriceSar;
  const showStandard = LAUNCH_PRICING && standard && standard !== (monthly ? plan.monthlyPriceSar : plan.yearlyPriceSar);
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-1.5">
        {plan.priceIsFrom && <span className="text-xs text-slate-500">{tr('From')}</span>}
        <span className="text-2xl font-semibold text-slate-950 nums" dir="ltr">
          SAR {amount}
        </span>
        <span className="text-xs text-slate-500">{monthly ? tr('a month') : tr('a year')}</span>
      </p>
      {showStandard && (
        <p className="mt-0.5 text-xs text-slate-500">
          {tr('Launch price')} ·{' '}
          <span className="line-through nums" dir="ltr">
            SAR {formatAmount(standard)}
          </span>
        </p>
      )}
    </div>
  );
}
