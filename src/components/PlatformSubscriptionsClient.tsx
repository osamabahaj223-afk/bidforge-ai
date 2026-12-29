'use client';

import React, { useState } from 'react';
import { Building2, Globe2, Receipt, RefreshCw, Settings2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import {
  BILLING_CYCLES,
  LIMIT_KEYS,
  LIMIT_LABELS,
  MAX_TRIAL_DAYS,
  PLAN_CODES,
  type LimitKey,
  type PlanCode,
  type PlanDefinition,
  type PlanLimits,
} from '@/lib/subscriptions/plans';
import { STORED_STATUSES, type StoredStatus } from '@/lib/subscriptions/state';
import type { CompanySubscriptionRow, InvoiceRow, PlatformSummary, SubscriptionSnapshot } from '@/server/services/subscriptions';
import { Alert } from './ui/Alert';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { Dialog } from './ui/Dialog';
import { CheckboxField, SelectField, TextAreaField, TextField } from './ui/FormField';
import { PageHeader } from './ui/PageHeader';
import { useToast } from './ui/Toast';
import { apiErrorText, formatAmount, formatDate, readJson } from './ui/cx';
import { InvoiceTable } from './subscription/InvoiceTable';
import { STATUS_LABEL, useLimitText } from './subscription/shared';

export interface PlatformPageData {
  companies: CompanySubscriptionRow[];
  summary: PlatformSummary;
  plans: PlanDefinition[];
}

const STORED_LABEL: Record<StoredStatus, string> = {
  trialing: 'Free trial',
  active: 'Active',
  past_due: 'Payment overdue',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

/** ISO instant → "2027-01-31" in Riyadh time, for a date input. */
function toDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** "2027-01-31" → the start of that day in Riyadh. */
function fromDateInput(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00+03:00` : null;
}

interface FormState {
  planCode: PlanCode;
  status: StoredStatus;
  billingCycle: 'yearly' | 'monthly';
  trialEndsAt: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  pendingPlanCode: PlanCode | '';
  discountPct: string;
  priceOverrideSar: string;
  limits: Record<LimitKey, { custom: string; unlimited: boolean }>;
  notes: string;
}

function formFor(snapshot: SubscriptionSnapshot): FormState {
  const r = snapshot.record;
  const limits = Object.fromEntries(
    LIMIT_KEYS.map((k) => {
      const has = r ? Object.prototype.hasOwnProperty.call(r.limitOverrides, k) : false;
      const v = r?.limitOverrides[k];
      return [k, { custom: has && v !== null && v !== undefined ? String(v) : '', unlimited: has && v === null }];
    })
  ) as FormState['limits'];
  return {
    planCode: r?.planCode ?? 'starter',
    status: r?.status ?? 'trialing',
    billingCycle: r?.billingCycle ?? 'yearly',
    trialEndsAt: toDateInput(r?.trialEndsAt),
    currentPeriodStart: toDateInput(r?.currentPeriodStart),
    currentPeriodEnd: toDateInput(r?.currentPeriodEnd),
    cancelAtPeriodEnd: r?.cancelAtPeriodEnd ?? false,
    pendingPlanCode: r?.pendingPlanCode ?? '',
    discountPct: r ? String(Number(r.discountPct)) : '0',
    priceOverrideSar: r?.priceOverrideSar ? String(Number(r.priceOverrideSar)) : '',
    limits,
    notes: r?.notes ?? '',
  };
}

/** The platform owner's view: every company's plan, status, usage and invoices, with full control over each. */
export function PlatformSubscriptionsClient({ initial }: { initial: PlatformPageData }) {
  const { tr, trDynamic, lang, bi, num } = useI18n();
  const toast = useToast();
  const limitText = useLimitText();
  const l = lang === 'ar' ? 'ar' : 'en';
  const [data, setData] = useState<PlatformPageData>(initial);
  const [editing, setEditing] = useState<CompanySubscriptionRow | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [trialDays, setTrialDays] = useState('30');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const planName = (code: string | null | undefined) => {
    const p = data.plans.find((x) => x.code === code);
    return p ? bi(p.name, p.nameAr) : '—';
  };

  async function reload() {
    setBusy('reload');
    try {
      const res = await fetch('/api/platform/subscriptions');
      const d = await readJson(res);
      if (!res.ok) return toast.error(trDynamic(apiErrorText(d, tr('The companies could not be loaded.'))));
      const next = d as unknown as PlatformPageData;
      setData(next);
      if (editing) {
        const row = next.companies.find((c) => c.tenantId === editing.tenantId) ?? null;
        setEditing(row);
      }
    } catch {
      toast.error(tr('The companies could not be loaded.'));
    } finally {
      setBusy(null);
    }
  }

  function open(row: CompanySubscriptionRow) {
    setEditing(row);
    setForm(formFor(row.snapshot));
    setError(null);
    setReference('');
  }

  async function send(method: 'PATCH' | 'POST', body: unknown, busyKey: string, success: string) {
    if (!editing) return;
    setBusy(busyKey);
    setError(null);
    try {
      const res = await fetch(`/api/platform/subscriptions/${encodeURIComponent(editing.tenantId)}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await readJson(res);
      if (!res.ok) {
        setError(trDynamic(apiErrorText(d, tr('The change could not be saved.'))));
        return;
      }
      const snapshot = d.snapshot as SubscriptionSnapshot;
      setForm(formFor(snapshot));
      toast.success(success);
      await reload();
    } catch {
      setError(tr('The change could not be saved: no connection to the server.'));
    } finally {
      setBusy(null);
    }
  }

  function save() {
    if (!form) return;
    const limitOverrides: Partial<PlanLimits> = {};
    for (const k of LIMIT_KEYS) {
      const v = form.limits[k];
      if (v.unlimited) limitOverrides[k] = null;
      else if (v.custom.trim() !== '') limitOverrides[k] = Math.max(0, Math.floor(Number(v.custom)));
    }
    void send(
      'PATCH',
      {
        planCode: form.planCode,
        status: form.status,
        billingCycle: form.billingCycle,
        trialEndsAt: fromDateInput(form.trialEndsAt),
        currentPeriodStart: fromDateInput(form.currentPeriodStart),
        currentPeriodEnd: fromDateInput(form.currentPeriodEnd),
        cancelAtPeriodEnd: form.cancelAtPeriodEnd,
        pendingPlanCode: form.pendingPlanCode || null,
        discountPct: form.discountPct.trim() || '0',
        priceOverrideSar: form.priceOverrideSar.trim() || null,
        limitOverrides,
        notes: form.notes,
      },
      'save',
      tr('Subscription saved.')
    );
  }

  const s = data.summary;
  const figures: Array<{ label: string; value: string }> = [
    { label: tr('Companies'), value: num(s.companies) },
    { label: tr('Paying'), value: num(s.paying) },
    { label: tr('On a free trial'), value: num(s.trialing) },
    { label: tr('Need attention'), value: num(s.needsAttention) },
    { label: tr('Yearly plan value (excl. VAT)'), value: `SAR ${formatAmount(s.contractedYearlySar)}` },
    { label: tr('Open invoices (incl. VAT)'), value: `SAR ${formatAmount(s.openInvoicesSar)}` },
  ];

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Globe2 className="w-6 h-6" aria-hidden="true" />}
        eyebrow={tr('Platform owner')}
        title={tr('All companies')}
        description={tr('Every company on BidForge AI with its plan, dates, usage and invoices. Changes here apply to that company at once.')}
        actions={
          <Button variant="secondary" size="sm" onClick={() => void reload()} loading={busy === 'reload'} icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}>
            {tr('Refresh')}
          </Button>
        }
      />

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-6">
        {figures.map((f) => (
          <Card key={f.label} padded={false} className="p-4">
            <p className="text-xs text-slate-500">{f.label}</p>
            <p className="mt-1 text-lg font-semibold text-slate-950 nums" dir="ltr">
              {f.value}
            </p>
          </Card>
        ))}
      </div>

      <Card className="space-y-4">
        <CardHeader icon={<Building2 className="w-4 h-4" aria-hidden="true" />} title={tr('Companies')} />
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-xs text-slate-500 border-b border-line">
                <th className="px-1 py-2 text-start font-medium">{tr('Company')}</th>
                <th className="px-1 py-2 text-start font-medium">{tr('Plan')}</th>
                <th className="px-1 py-2 text-start font-medium">{tr('Status')}</th>
                <th className="px-1 py-2 text-start font-medium">{tr('Next date')}</th>
                <th className="px-1 py-2 text-start font-medium">{tr('Users')}</th>
                <th className="px-1 py-2 text-start font-medium">{tr('Bids this month')}</th>
                <th className="px-1 py-2 text-end font-medium">{tr('Open invoices')}</th>
                <th className="px-1 py-2" aria-hidden="true" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.companies.map((c) => {
                const snap = c.snapshot;
                const st = STATUS_LABEL[snap.state.status];
                const users = snap.meters.find((m) => m.key === 'users')!;
                const bids = snap.meters.find((m) => m.key === 'bidsPerMonth')!;
                return (
                  <tr key={c.tenantId} className="align-top">
                    <td className="px-1 py-2.5">
                      <span dir="auto" className="block font-medium text-slate-900">
                        {c.name}
                      </span>
                      {c.isDemo && <Badge tone="neutral">{tr('Demo')}</Badge>}
                    </td>
                    <td className="px-1 py-2.5 text-slate-800">
                      {snap.record ? planName(snap.record.planCode) : '—'}
                      {snap.record?.pendingPlanCode && <span className="block text-xs text-slate-500">{tr('→ {0} at renewal', planName(snap.record.pendingPlanCode))}</span>}
                    </td>
                    <td className="px-1 py-2.5">
                      <Badge tone={st.tone} dot>
                        {tr(st.label)}
                      </Badge>
                    </td>
                    <td className="px-1 py-2.5 text-slate-700 whitespace-nowrap">{formatDate(snap.state.keyDate, l)}</td>
                    <td className="px-1 py-2.5 nums text-slate-700">
                      {num(users.used)} / {limitText('users', users.limit)}
                    </td>
                    <td className="px-1 py-2.5 nums text-slate-700">
                      {num(bids.used)} / {limitText('bidsPerMonth', bids.limit)}
                    </td>
                    <td className="px-1 py-2.5 text-end nums text-slate-700" dir="ltr">
                      {Number(snap.openInvoiceTotalSar) > 0 ? `SAR ${formatAmount(snap.openInvoiceTotalSar)}` : '—'}
                    </td>
                    <td className="px-1 py-2.5 text-end">
                      <Button size="sm" variant="secondary" icon={<Settings2 className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => open(c)}>
                        {tr('Manage')}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {editing && form && (
        <Dialog
          open
          size="lg"
          onClose={() => {
            setEditing(null);
            setForm(null);
          }}
          title={editing.name}
          description={tr('Subscription, contract terms and invoices for this company.')}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setEditing(null);
                  setForm(null);
                }}
              >
                {tr('Close')}
              </Button>
              <Button variant="primary" onClick={save} loading={busy === 'save'}>
                {tr('Save subscription')}
              </Button>
            </>
          }
        >
          <div className="space-y-5">
            {error && <Alert tone="danger">{error}</Alert>}
            {!editing.snapshot.record && (
              <Alert tone="info">{tr('This company has no plan yet, so no limits apply. Start a trial or save a plan below.')}</Alert>
            )}

            <div className="flex flex-wrap items-end gap-2">
              <TextField
                label={tr('Trial days')}
                type="number"
                min={1}
                max={MAX_TRIAL_DAYS}
                value={trialDays}
                onChange={(e) => setTrialDays(e.target.value)}
                wrapperClassName="w-28"
              />
              <Button
                variant="secondary"
                loading={busy === 'trial'}
                onClick={() =>
                  void send('POST', { action: 'start_trial', planCode: form.planCode, trialDays: Number(trialDays) }, 'trial', tr('Free trial started.'))
                }
              >
                {tr('Start a free trial of {0}', planName(form.planCode))}
              </Button>
              {editing.snapshot.record && (
                <Button variant="secondary" loading={busy === 'renew'} onClick={() => void send('POST', { action: 'renew' }, 'renew', tr('Renewed, and the renewal invoice issued.'))}>
                  {tr('Renew for the next period')}
                </Button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField label={tr('Plan')} value={form.planCode} onChange={(e) => set('planCode', e.target.value as PlanCode)}>
                {PLAN_CODES.map((c) => (
                  <option key={c} value={c}>
                    {planName(c)}
                  </option>
                ))}
              </SelectField>
              <SelectField label={tr('Status')} value={form.status} onChange={(e) => set('status', e.target.value as StoredStatus)}>
                {STORED_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {tr(STORED_LABEL[st])}
                  </option>
                ))}
              </SelectField>
              <SelectField label={tr('Billing cycle')} value={form.billingCycle} onChange={(e) => set('billingCycle', e.target.value as 'yearly' | 'monthly')}>
                {BILLING_CYCLES.map((c) => (
                  <option key={c} value={c}>
                    {tr(c === 'yearly' ? 'Yearly' : 'Monthly')}
                  </option>
                ))}
              </SelectField>
              <TextField label={tr('Trial ends')} type="date" value={form.trialEndsAt} onChange={(e) => set('trialEndsAt', e.target.value)} />
              <TextField label={tr('Period started')} type="date" value={form.currentPeriodStart} onChange={(e) => set('currentPeriodStart', e.target.value)} />
              <TextField label={tr('Renews on')} type="date" value={form.currentPeriodEnd} onChange={(e) => set('currentPeriodEnd', e.target.value)} />
              <SelectField label={tr('Plan at renewal')} value={form.pendingPlanCode} onChange={(e) => set('pendingPlanCode', e.target.value as PlanCode | '')}>
                <option value="">{tr('Same plan')}</option>
                {PLAN_CODES.map((c) => (
                  <option key={c} value={c}>
                    {planName(c)}
                  </option>
                ))}
              </SelectField>
              <TextField
                label={tr('Discount (%)')}
                inputMode="decimal"
                value={form.discountPct}
                onChange={(e) => set('discountPct', e.target.value)}
                hint={tr('Leave at 0 for the plan’s launch price.')}
              />
              <TextField
                label={tr('Contract price per cycle (SAR)')}
                inputMode="decimal"
                value={form.priceOverrideSar}
                onChange={(e) => set('priceOverrideSar', e.target.value)}
                hint={tr('Leave blank for the plan price.')}
              />
            </div>
            <CheckboxField
              label={tr('Cancel at renewal')}
              checked={form.cancelAtPeriodEnd}
              onChange={(e) => set('cancelAtPeriodEnd', e.target.checked)}
            />

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-slate-900">{tr('Contract limits')}</legend>
              <p className="text-xs text-slate-600">{tr('Leave blank to use the plan’s limit.')}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {LIMIT_KEYS.map((k) => (
                  <div key={k} className="space-y-1.5">
                    <TextField
                      label={`${tr(LIMIT_LABELS[k])}${k === 'storageMb' ? ` (${tr('MB')})` : ''}`}
                      inputMode="numeric"
                      value={form.limits[k].custom}
                      disabled={form.limits[k].unlimited}
                      placeholder={limitText(k, data.plans.find((p) => p.code === form.planCode)!.limits[k].value)}
                      onChange={(e) => set('limits', { ...form.limits, [k]: { ...form.limits[k], custom: e.target.value } })}
                    />
                    <CheckboxField
                      label={tr('No limit')}
                      checked={form.limits[k].unlimited}
                      onChange={(e) => set('limits', { ...form.limits, [k]: { custom: '', unlimited: e.target.checked } })}
                    />
                  </div>
                ))}
              </div>
            </fieldset>

            <TextAreaField label={tr('Notes')} rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} />

            <section className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Receipt className="w-4 h-4" aria-hidden="true" />
                {tr('Invoices')}
              </h3>
              <TextField
                label={tr('Payment reference')}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                hint={tr('Bank transfer reference, saved when you mark an invoice paid.')}
              />
              <InvoiceTable
                invoices={editing.snapshot.invoices}
                actions={(inv: InvoiceRow) => (
                  <div className="flex justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="success"
                      loading={busy === `paid-${inv.id}`}
                      onClick={() => void send('POST', { action: 'mark_paid', invoiceId: inv.id, reference: reference || undefined }, `paid-${inv.id}`, tr('Invoice marked paid.'))}
                    >
                      {tr('Mark paid')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busy === `void-${inv.id}`}
                      onClick={() => void send('POST', { action: 'void', invoiceId: inv.id, reference: reference || undefined }, `void-${inv.id}`, tr('Invoice voided.'))}
                    >
                      {tr('Void')}
                    </Button>
                  </div>
                )}
              />
            </section>
          </div>
        </Dialog>
      )}
    </div>
  );
}
