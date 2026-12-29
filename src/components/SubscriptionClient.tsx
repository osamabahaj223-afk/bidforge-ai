'use client';

import React, { useState } from 'react';
import { CalendarClock, Check, CreditCard, Gauge, Receipt, Sparkles } from 'lucide-react';
import type { SessionContext } from '@/lib/types';
import { useI18n } from '@/lib/i18n';
import {
  FEATURE_LABELS,
  LAUNCH_PRICING,
  LIMIT_KEYS,
  LIMIT_LABELS,
  type BillingCycle,
  type PlanCode,
  type PlanDefinition,
} from '@/lib/subscriptions/plans';
import { planDirection } from '@/lib/subscriptions/state';
import type { SubscriptionSnapshot } from '@/server/services/subscriptions';
import { Alert } from './ui/Alert';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { ConfirmDialog } from './ui/Dialog';
import { EmptyState } from './ui/EmptyState';
import { PageHeader } from './ui/PageHeader';
import { useToast } from './ui/Toast';
import { apiErrorText, cx, formatAmount, formatDate, readJson } from './ui/cx';
import { InvoiceTable } from './subscription/InvoiceTable';
import { PlanPrice, STATUS_LABEL, UsageMeterRow, useLimitText } from './subscription/shared';

export type SubscriptionPageData = SubscriptionSnapshot & { plans: PlanDefinition[]; platformOwner: boolean };

type PendingAction =
  | { action: 'change_plan' | 'start_subscription'; planCode: PlanCode; billingCycle: BillingCycle; kind: 'trial' | 'start' | 'upgrade' | 'downgrade' | 'cycle' }
  | { action: 'cancel_at_period_end' | 'resume' | 'cancel_pending_change' };

/** A company admin's view of the plan: status and dates, usage against limits, plan changes and billing history. */
export function SubscriptionClient({ session, initial }: { session: SessionContext; initial: SubscriptionPageData }) {
  const { tr, trDynamic, lang, bi } = useI18n();
  const toast = useToast();
  const limitText = useLimitText();
  const l = lang === 'ar' ? 'ar' : 'en';
  const [data, setData] = useState<SubscriptionPageData>(initial);
  const [cycle, setCycle] = useState<BillingCycle>(initial.record?.billingCycle ?? 'yearly');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);

  const { record, state } = data;
  const current = record ? data.plans.find((p) => p.code === record.planCode) ?? null : null;
  const status = STATUS_LABEL[state.status];
  const inTrial = state.status === 'trialing';
  const needsStart = state.status === 'trial_ended' || state.status === 'expired' || (state.status === 'cancelled' && record?.status !== 'cancelled');
  const paid = state.status === 'active' || state.status === 'ending' || state.status === 'renewal_due' || state.status === 'past_due';

  async function run(action: PendingAction) {
    setBusy(true);
    try {
      const body = 'planCode' in action ? { action: action.action, planCode: action.planCode, billingCycle: action.billingCycle } : { action: action.action };
      const res = await fetch('/api/subscription', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await readJson(res);
      if (!res.ok) {
        toast.error(trDynamic(apiErrorText(d, tr('The plan could not be changed.'))));
        return;
      }
      setData({ ...(d as unknown as SubscriptionPageData), platformOwner: data.platformOwner });
      const inv = d.invoice as { invoice_number?: string; total_sar?: string } | null;
      const done = successText(action);
      toast.success(
        inv?.invoice_number ? `${done} ${tr('Invoice {0} for SAR {1} is in the billing history.', inv.invoice_number, formatAmount(inv.total_sar))}` : done
      );
    } catch {
      toast.error(tr('The plan could not be changed: no connection to the server.'));
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  function successText(p: PendingAction): string {
    if (!('planCode' in p)) {
      if (p.action === 'cancel_at_period_end') return tr('The subscription will end at renewal.');
      if (p.action === 'resume') return tr('The subscription will renew as usual.');
      return tr('The plan change at renewal was withdrawn.');
    }
    const plan = data.plans.find((x) => x.code === p.planCode)!;
    const name = bi(plan.name, plan.nameAr);
    if (p.kind === 'trial') return tr('The trial now uses the {0} plan.', name);
    if (p.kind === 'start') return tr('The {0} plan is active.', name);
    if (p.kind === 'downgrade') return tr('The {0} plan starts at renewal.', name);
    return tr('The {0} plan applies now.', name);
  }

  function planAction(plan: PlanDefinition): { label: string; action: PendingAction | null; variant: 'primary' | 'secondary' } {
    const cyc: BillingCycle = cycle === 'monthly' && plan.monthlyPriceSar ? 'monthly' : 'yearly';
    if (!record) return { label: tr('Set by the platform owner'), action: null, variant: 'secondary' };
    const isCurrent = plan.code === record.planCode;
    if (!plan.selfServe && !isCurrent) return { label: tr('Contact us'), action: null, variant: 'secondary' };
    if (inTrial) {
      if (isCurrent) return { label: tr('Start paid plan now'), action: { action: 'start_subscription', planCode: plan.code, billingCycle: cyc, kind: 'start' }, variant: 'primary' };
      return { label: tr('Use in trial'), action: { action: 'change_plan', planCode: plan.code, billingCycle: cyc, kind: 'trial' }, variant: 'secondary' };
    }
    if (needsStart) return { label: tr('Choose this plan'), action: { action: 'start_subscription', planCode: plan.code, billingCycle: cyc, kind: 'start' }, variant: 'primary' };
    if (!paid) return { label: tr('Not available'), action: null, variant: 'secondary' };
    const dir = planDirection(record.planCode, plan.code);
    if (dir === 'same') {
      if (cyc !== record.billingCycle) return { label: tr('Switch to {0} billing', tr(cyc === 'monthly' ? 'monthly' : 'yearly')), action: { action: 'change_plan', planCode: plan.code, billingCycle: cyc, kind: 'cycle' }, variant: 'secondary' };
      return { label: tr('Current plan'), action: null, variant: 'secondary' };
    }
    if (record.pendingPlanCode === plan.code) return { label: tr('Starts at renewal'), action: null, variant: 'secondary' };
    if (dir === 'upgrade') return { label: tr('Upgrade now'), action: { action: 'change_plan', planCode: plan.code, billingCycle: cyc, kind: 'upgrade' }, variant: 'primary' };
    return { label: tr('Downgrade at renewal'), action: { action: 'change_plan', planCode: plan.code, billingCycle: cyc, kind: 'downgrade' }, variant: 'secondary' };
  }

  function confirmText(p: PendingAction): { title: string; body: string; label: string } {
    if (!('planCode' in p)) {
      if (p.action === 'cancel_at_period_end')
        return {
          title: tr('Cancel at renewal?'),
          body: tr('The plan keeps working until {0}. After that, bids stay readable but new work is paused.', formatDate(record?.currentPeriodEnd, l)),
          label: tr('Cancel at renewal'),
        };
      if (p.action === 'resume') return { title: tr('Keep the subscription?'), body: tr('The plan renews on {0} as usual.', formatDate(record?.currentPeriodEnd, l)), label: tr('Keep subscription') };
      return { title: tr('Keep the current plan?'), body: tr('The plan change planned for renewal is withdrawn.'), label: tr('Keep current plan') };
    }
    const plan = data.plans.find((x) => x.code === p.planCode)!;
    const name = bi(plan.name, plan.nameAr);
    switch (p.kind) {
      case 'trial':
        return { title: tr('Try the {0} plan?', name), body: tr('The trial goes on with this plan’s limits. Nothing is charged.'), label: tr('Use in trial') };
      case 'start':
        return {
          title: tr('Start the {0} plan?', name),
          body: tr('A new {0} period starts today and an invoice for it is added to the billing history, payable by bank transfer within 14 days.', tr(p.billingCycle === 'monthly' ? 'monthly' : 'yearly')),
          label: tr('Start plan'),
        };
      case 'upgrade':
      case 'cycle':
        return {
          title: tr('Change to the {0} plan now?', name),
          body: tr('The new limits apply at once. An invoice for the difference over the rest of the period is added to the billing history.'),
          label: tr('Change plan'),
        };
      default:
        return {
          title: tr('Move to the {0} plan at renewal?', name),
          body: tr('The current plan stays until {0}; the {1} plan and its limits start then.', formatDate(record?.currentPeriodEnd, l), name),
          label: tr('Move at renewal'),
        };
    }
  }

  const exampleNote = data.platformOwner && data.plans.some((p) => LIMIT_KEYS.some((k) => p.limits[k].example));

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<CreditCard className="w-6 h-6" aria-hidden="true" />}
        eyebrow={session.tenantName}
        title={tr('Subscription')}
        description={tr('Your plan, what it allows, how much of it this company uses, and the billing history.')}
      />

      {data.billing.testMode && (
        <Alert tone="info" title={tr('Test mode: no payment is taken in the app')}>
          {tr('Invoices are recorded here and paid by bank transfer as agreed with BidForge AI. They are billing records, not ZATCA e-invoices.')}
        </Alert>
      )}

      {!record ? (
        <EmptyState
          icon={<CreditCard className="w-6 h-6" aria-hidden="true" />}
          title={tr('No plan is set for this company yet')}
          description={tr('Until the platform owner sets one, no limits apply. The plans below show what is available.')}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Card className="space-y-4">
            <CardHeader
              icon={<CalendarClock className="w-4 h-4" aria-hidden="true" />}
              title={tr('Current plan')}
              actions={<Badge tone={status.tone} dot>{tr(status.label)}</Badge>}
            />
            <div>
              <p className="text-2xl font-semibold text-slate-950">{current ? bi(current.name, current.nameAr) : record.planCode}</p>
              <p className="text-sm text-slate-600">
                {tr(record.billingCycle === 'monthly' ? 'Paid monthly' : 'Paid yearly')}
                {Number(record.discountPct) > 0 && <> · {tr('{0}% off', Number(record.discountPct))}</>}
                {record.priceOverrideSar && (
                  <>
                    {' '}
                    · <span dir="ltr">SAR {formatAmount(record.priceOverrideSar)}</span> {tr('contract price')}
                  </>
                )}
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              {inTrial || state.status === 'trial_ended' ? (
                <div>
                  <dt className="text-slate-500">{tr('Trial ends')}</dt>
                  <dd className="font-medium text-slate-900">{formatDate(record.trialEndsAt, l)}</dd>
                </div>
              ) : (
                <>
                  <div>
                    <dt className="text-slate-500">{tr('Period started')}</dt>
                    <dd className="font-medium text-slate-900">{formatDate(record.currentPeriodStart, l)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{state.status === 'ending' || state.status === 'cancelled' ? tr('Ends on') : tr('Renews on')}</dt>
                    <dd className="font-medium text-slate-900">{formatDate(record.currentPeriodEnd, l)}</dd>
                  </div>
                </>
              )}
              {state.daysLeft !== null && state.daysLeft > 0 && (
                <div>
                  <dt className="text-slate-500">{tr('Days left')}</dt>
                  <dd className="font-medium text-slate-900 nums">{state.daysLeft}</dd>
                </div>
              )}
              {Number(data.openInvoiceTotalSar) > 0 && (
                <div>
                  <dt className="text-slate-500">{tr('Open invoices')}</dt>
                  <dd className="font-medium text-slate-900 nums" dir="ltr">
                    SAR {formatAmount(data.openInvoiceTotalSar)}
                  </dd>
                </div>
              )}
            </dl>
            {!state.canCreateWork && (
              <Alert tone="danger">{tr('New bids, AI runs, uploads and users are paused. Everything already here stays readable and can be exported.')}</Alert>
            )}
            {record.pendingPlanCode && (
              <Alert
                tone="info"
                action={
                  <Button size="sm" variant="secondary" onClick={() => setPending({ action: 'cancel_pending_change' })}>
                    {tr('Keep current plan')}
                  </Button>
                }
              >
                {tr('Moves to the {0} plan at renewal on {1}.', bi(data.plans.find((p) => p.code === record.pendingPlanCode)?.name ?? '', data.plans.find((p) => p.code === record.pendingPlanCode)?.nameAr), formatDate(record.currentPeriodEnd, l))}
              </Alert>
            )}
            {paid && (
              <div className="pt-1">
                {state.status === 'ending' ? (
                  <Button variant="secondary" size="sm" onClick={() => setPending({ action: 'resume' })}>
                    {tr('Keep subscription')}
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => setPending({ action: 'cancel_at_period_end' })}>
                    {tr('Cancel at renewal')}
                  </Button>
                )}
              </div>
            )}
          </Card>

          <Card className="space-y-4">
            <CardHeader
              icon={<Gauge className="w-4 h-4" aria-hidden="true" />}
              title={tr('Usage')}
              description={tr('Monthly counts start again on the 1st of each month, Riyadh time.')}
            />
            <div className="space-y-4">
              {data.meters.map((m) => (
                <UsageMeterRow key={m.key} meter={m} />
              ))}
            </div>
          </Card>
        </div>
      )}

      <section aria-labelledby="plans-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="plans-heading" className="text-lg font-semibold text-slate-950">
              {tr('Plans')}
            </h2>
            <p className="text-sm text-slate-600">{tr('Prices in Saudi riyals, excluding 15% VAT.')}</p>
          </div>
          <div role="radiogroup" aria-label={tr('Billing cycle')} className="inline-flex rounded-control border border-line bg-surface p-0.5">
            {(['yearly', 'monthly'] as BillingCycle[]).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={cycle === c}
                onClick={() => setCycle(c)}
                className={cx('h-8 px-3 rounded-[calc(var(--radius-control)-2px)] text-[13px] font-medium', cycle === c ? 'bg-brand-50 text-slate-950 ring-1 ring-inset ring-brand-200' : 'text-slate-600 hover:text-slate-900')}
              >
                {tr(c === 'yearly' ? 'Yearly' : 'Monthly')}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {data.plans.map((plan) => {
            const act = planAction(plan);
            const isCurrent = record?.planCode === plan.code;
            return (
              <Card key={plan.code} className={cx('flex flex-col gap-4', isCurrent && 'ring-2 ring-brand-400')}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-950">{bi(plan.name, plan.nameAr)}</h3>
                    <p className="text-xs text-slate-600">{tr(plan.audience)}</p>
                  </div>
                  {isCurrent && <Badge tone="brand">{tr('Your plan')}</Badge>}
                </div>
                <div>
                  <PlanPrice plan={plan} cycle={cycle} />
                  {cycle === 'monthly' && !plan.monthlyPriceSar && <p className="text-xs text-slate-500">{tr('Paid yearly only')}</p>}
                </div>
                <ul className="space-y-1.5 text-[13px] text-slate-700">
                  {LIMIT_KEYS.map((k) => (
                    <li key={k} className="flex items-center justify-between gap-2">
                      <span>{tr(LIMIT_LABELS[k])}</span>
                      <span className="font-medium text-slate-900 nums">
                        {limitText(k, plan.limits[k].value)}
                        {exampleNote && plan.limits[k].example && <sup className="ms-0.5 text-amber-700">*</sup>}
                      </span>
                    </li>
                  ))}
                </ul>
                <ul className="space-y-1.5 text-[13px] text-slate-700 border-t border-line pt-3">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                      <span>{tr(FEATURE_LABELS[f])}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-1">
                  <Button
                    className="w-full"
                    variant={act.variant}
                    disabled={!act.action || busy}
                    onClick={() => act.action && setPending(act.action)}
                  >
                    {act.label}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
        <p className="flex items-start gap-2 text-[13px] text-slate-600">
          <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
          {LAUNCH_PRICING
            ? tr('Launch prices: about half the standard price for companies that subscribe now, held for their first year. A free pilot of 30 to 60 days is available; ask BidForge AI.')
            : tr('A free pilot of 30 to 60 days is available; ask BidForge AI.')}
        </p>
        {exampleNote && (
          <p className="text-xs text-amber-800">{tr('* Example value: not in the investor deck. Set the real limit in src/lib/subscriptions/plans.ts before launch.')}</p>
        )}
      </section>

      <Card className="space-y-4">
        <CardHeader icon={<Receipt className="w-4 h-4" aria-hidden="true" />} title={tr('Billing history')} description={data.billing.instructions ? trDynamic(data.billing.instructions) : undefined} />
        <InvoiceTable invoices={data.invoices} />
      </Card>

      {pending && (
        <ConfirmDialog
          open
          onCancel={() => setPending(null)}
          onConfirm={() => void run(pending)}
          busy={busy}
          title={confirmText(pending).title}
          confirmLabel={confirmText(pending).label}
          cancelLabel={tr('Go back')}
          tone={pending.action === 'cancel_at_period_end' ? 'danger' : 'primary'}
        >
          <p className="text-sm text-slate-700">{confirmText(pending).body}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
