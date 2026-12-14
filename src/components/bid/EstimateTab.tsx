'use client';

import React, { useState } from 'react';
import { Calculator, Plus, Trash2 } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { controlClass, TextAreaField, TextField } from '../ui/FormField';
import { cx, formatAmount, formatDateTime } from '../ui/cx';
import type { EstimateLine, RateRole } from './types';
import type { BidWorkspace } from './useBidWorkspace';
import { NormalizedBoqPanel } from './NormalizedBoqPanel';
import { CommercialScenariosPanel } from './CommercialScenariosPanel';

const DECIMAL = /^\d+(\.\d{1,4})?$/;
const UNITS = ['day', 'hour', 'unit', 'milestone'];

type LineErrors = Partial<Record<'roleName' | 'quantity' | 'unitSellRate' | 'unitCostRate' | 'discountPct', string>>;

function validateLine(l: EstimateLine): LineErrors {
  const errs: LineErrors = {};
  if (!l.roleName.trim()) errs.roleName = 'Enter a role or item name.';
  if (!DECIMAL.test(l.quantity)) errs.quantity = 'Use a number such as 20 or 12.5.';
  if (!DECIMAL.test(l.unitSellRate)) errs.unitSellRate = 'Use a number such as 4800.00.';
  if (!DECIMAL.test(l.unitCostRate)) errs.unitCostRate = 'Use a number such as 2900.00.';
  if (!DECIMAL.test(l.discountPct)) errs.discountPct = 'Use a number from 0 to 100.';
  else if (Number(l.discountPct) > 100) errs.discountPct = 'A discount cannot exceed 100%.';
  return errs;
}

function Cell({
  id,
  label,
  value,
  error,
  onChange,
  disabled,
  className,
  align = 'end',
  inputMode = 'decimal',
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  onChange: (v: string) => void;
  disabled: boolean;
  className?: string;
  align?: 'start' | 'end';
  inputMode?: 'decimal' | 'text';
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-xs font-medium text-slate-600 mb-1 lg:sr-only">
        {label}
      </label>
      <input
        id={id}
        value={value}
        inputMode={inputMode}
        dir={inputMode === 'text' ? 'auto' : undefined}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cx(controlClass, 'h-9 text-[13px]', inputMode === 'decimal' && 'nums', align === 'end' && 'lg:text-end')}
      />
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  currency,
  emphasis = false,
  note,
}: {
  label: string;
  value: string;
  currency?: string;
  emphasis?: boolean;
  note?: React.ReactNode;
}) {
  return (
    <div className="bg-surface px-5 py-4">
      <dt className="text-[13px] text-slate-600">{label}</dt>
      <dd className={cx('mt-1 font-semibold tracking-tight nums', emphasis ? 'text-2xl text-slate-900' : 'text-lg text-slate-800')}>
        {currency && <span className="text-sm font-medium text-slate-500 me-1">{currency}</span>}
        {value}
      </dd>
      {note && <dd className="mt-1 text-xs">{note}</dd>}
    </div>
  );
}

export function EstimateTab({ ws }: { ws: BidWorkspace }) {
  const { bid, data } = ws;
  const estimate = data.estimate ?? null;
  const readOnly = !ws.can.estimate;
  const disabled = ws.busy || readOnly;
  const [showErrors, setShowErrors] = useState(false);
  const floor = estimate?.margin_floor_pct ?? data.approvalPolicy?.margin_floor_pct ?? null;
  const commGate = ws.gate('commercial');

  const lineErrors = ws.lineItems.map(validateLine);
  const discountError = !DECIMAL.test(ws.overallDiscountPct)
    ? 'Use a number from 0 to 100.'
    : Number(ws.overallDiscountPct) > 100
      ? 'A discount cannot exceed 100%.'
      : undefined;
  const hasErrors = lineErrors.some((e) => Object.keys(e).length > 0) || Boolean(discountError);

  function update(idx: number, patch: Partial<EstimateLine>) {
    ws.setLineItems(ws.lineItems.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function addLine() {
    const role: RateRole | undefined = ws.rateRoles[ws.lineItems.length % Math.max(1, ws.rateRoles.length)];
    ws.setLineItems([
      ...ws.lineItems,
      {
        id: `line_${Date.now()}`,
        roleCode: role?.roleCode ?? 'CUSTOM',
        roleName: role?.roleName ?? '',
        quantity: '10',
        unit: role?.unit || 'day',
        unitSellRate: role?.unitSellRate ?? '0.00',
        unitCostRate: role?.unitCostRate ?? '0.00',
        discountPct: '0',
        sourceRef: '',
      },
    ]);
  }

  function applyRole(idx: number, roleCode: string) {
    const role = ws.rateRoles.find((r) => r.roleCode === roleCode);
    if (!role) return;
    update(idx, {
      roleCode: role.roleCode,
      roleName: role.roleName,
      unit: role.unit || 'day',
      unitSellRate: role.unitSellRate,
      unitCostRate: role.unitCostRate,
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (hasErrors) return;
    void ws.saveEstimate();
  }

  return (
    <div className="space-y-6">
      <NormalizedBoqPanel bidId={bid.id} currency={bid.currency} disabled={readOnly} />
      <CommercialScenariosPanel bidId={bid.id} currency={bid.currency} disabled={readOnly} />
      <form onSubmit={submit} noValidate>
        <Card className="space-y-5">
          <CardHeader
            icon={<Calculator className="w-4 h-4" aria-hidden="true" />}
            title={`Estimate (${bid.currency})`}
            description="Enter quantities and rates. Totals, tax and margin are calculated on the server with exact decimal arithmetic when you save. For roles on the approved rate card, the server uses the rate card’s cost."
            actions={
              !readOnly && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    onClick={() => void ws.loadBoqFromDocuments()}
                    disabled={ws.busy}
                    loading={ws.pending === 'boq'}
                  >
                    Load BOQ from docs
                  </Button>
                  <Button onClick={addLine} disabled={ws.busy} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
                    Add line
                  </Button>
                </div>
              )
            }
          />

          {readOnly && (
            <Alert tone="info">
              Your role can view the estimate. A bid owner, commercial reviewer or administrator can change it.
            </Alert>
          )}

          {ws.lineItems.length === 0 ? (
            <EmptyState
              compact
              icon={<Calculator className="w-5 h-5" aria-hidden="true" />}
              title="No line items"
              description="Add at least one role or deliverable to price this bid."
              action={
                !readOnly ? (
                  <Button variant="primary" onClick={addLine} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
                    Add the first line
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div>
              {/* Column headings (large screens); each input also carries its own label. */}
              <div
                aria-hidden="true"
                className="hidden lg:grid grid-cols-[minmax(0,2.2fr)_5rem_6rem_7.5rem_7.5rem_5rem_minmax(0,1.6fr)_2.25rem] gap-2 px-1 pb-2 text-xs font-medium text-slate-500"
              >
                <span>Role or item</span>
                <span className="text-end">Quantity</span>
                <span>Unit</span>
                <span className="text-end">Sell rate</span>
                <span className="text-end">Cost rate</span>
                <span className="text-end">Discount %</span>
                <span>Scope reference</span>
                <span />
              </div>
              <ul className="space-y-3 lg:space-y-2">
                {ws.lineItems.map((item, idx) => {
                  const errs = showErrors ? (lineErrors[idx] ?? {}) : {};
                  const n = idx + 1;
                  return (
                    <li
                      key={item.id}
                      className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-[minmax(0,2.2fr)_5rem_6rem_7.5rem_7.5rem_5rem_minmax(0,1.6fr)_2.25rem] gap-2 items-start rounded-lg border border-line p-3 lg:border-0 lg:p-0 lg:px-1"
                    >
                      <div className="col-span-2 sm:col-span-4 lg:col-span-1 space-y-1.5">
                        <Cell
                          id={`li-${item.id}-name`}
                          label={`Line ${n}: role or item`}
                          value={item.roleName}
                          error={errs.roleName}
                          onChange={(v) => update(idx, { roleName: v })}
                          disabled={disabled}
                          align="start"
                          inputMode="text"
                        />
                        {ws.rateRoles.length > 0 && !readOnly && (
                          <>
                            <label htmlFor={`li-${item.id}-role`} className="sr-only">
                              Line {n}: fill from rate card
                            </label>
                            <select
                              id={`li-${item.id}-role`}
                              value=""
                              disabled={disabled}
                              onChange={(e) => applyRole(idx, e.target.value)}
                              className="block w-auto max-w-full bg-transparent text-xs text-brand-700 underline underline-offset-2 hover:text-brand-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 rounded"
                            >
                              <option value="">Fill from rate card…</option>
                              {ws.rateRoles.map((r) => (
                                <option key={r.roleCode} value={r.roleCode}>
                                  {r.roleName} ({formatAmount(r.unitSellRate)} per {r.unit || 'day'})
                                </option>
                              ))}
                            </select>
                          </>
                        )}
                      </div>
                      <Cell
                        id={`li-${item.id}-qty`}
                        label={`Line ${n}: quantity`}
                        value={item.quantity}
                        error={errs.quantity}
                        onChange={(v) => update(idx, { quantity: v })}
                        disabled={disabled}
                      />
                      <div>
                        <label htmlFor={`li-${item.id}-unit`} className="block text-xs font-medium text-slate-600 mb-1 lg:sr-only">
                          Line {n}: unit
                        </label>
                        <select
                          id={`li-${item.id}-unit`}
                          value={UNITS.includes(item.unit) ? item.unit : 'day'}
                          disabled={disabled}
                          onChange={(e) => update(idx, { unit: e.target.value })}
                          className={cx(controlClass, 'h-9 text-[13px] pe-6')}
                        >
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Cell
                        id={`li-${item.id}-sell`}
                        label={`Line ${n}: sell rate`}
                        value={item.unitSellRate}
                        error={errs.unitSellRate}
                        onChange={(v) => update(idx, { unitSellRate: v })}
                        disabled={disabled}
                      />
                      <div>
                        <Cell
                          id={`li-${item.id}-cost`}
                          label={`Line ${n}: cost rate`}
                          value={item.unitCostRate}
                          error={errs.unitCostRate}
                          onChange={(v) => update(idx, { unitCostRate: v, costSource: undefined })}
                          disabled={disabled}
                        />
                        {item.costSource === 'rate_card' && (
                          <p className="mt-1 text-xs text-slate-500 lg:text-end">From rate card</p>
                        )}
                        {item.costSource === 'manual' && (
                          <p className="mt-1 text-xs font-medium text-amber-800 lg:text-end">
                            Manual cost: needs executive exception
                          </p>
                        )}
                      </div>
                      <Cell
                        id={`li-${item.id}-disc`}
                        label={`Line ${n}: discount %`}
                        value={item.discountPct}
                        error={errs.discountPct}
                        onChange={(v) => update(idx, { discountPct: v })}
                        disabled={disabled}
                      />
                      <Cell
                        id={`li-${item.id}-ref`}
                        className="col-span-2 sm:col-span-3 lg:col-span-1"
                        label={`Line ${n}: scope reference`}
                        value={item.sourceRef}
                        onChange={(v) => update(idx, { sourceRef: v })}
                        disabled={disabled}
                        align="start"
                        inputMode="text"
                      />
                      <div className="flex justify-end lg:pt-0.5 self-end lg:self-start">
                        {!readOnly && (
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            aria-label={`Remove line ${n}${item.roleName ? `: ${item.roleName}` : ''}`}
                            title="Remove line"
                            disabled={ws.busy || ws.lineItems.length === 1}
                            onClick={() => ws.setLineItems(ws.lineItems.filter((_, i) => i !== idx))}
                            icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="grid md:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1fr)] gap-4 pt-5 border-t border-line">
            <TextField
              label="Overall discount %"
              inputMode="decimal"
              value={ws.overallDiscountPct}
              disabled={disabled}
              error={showErrors ? discountError : undefined}
              onChange={(e) => ws.setOverallDiscountPct(e.target.value)}
              inputClassName="nums"
              hint="Applied after line discounts."
            />
            <TextAreaField
              label="Assumptions"
              rows={3}
              dir="auto"
              maxLength={5000}
              value={ws.assumptions}
              disabled={disabled}
              onChange={(e) => ws.setAssumptions(e.target.value)}
              placeholder="What the price depends on, e.g. client provides staging access within 5 business days"
            />
            <TextAreaField
              label="Exclusions"
              rows={3}
              dir="auto"
              maxLength={5000}
              value={ws.exclusions}
              disabled={disabled}
              onChange={(e) => ws.setExclusions(e.target.value)}
              placeholder="What the price does not cover, e.g. third-party licences, hardware, travel"
            />
          </div>

          {!readOnly && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {showErrors && hasErrors && (
                <p role="alert" className="text-[13px] font-medium text-red-700">
                  Fix the highlighted fields, then calculate again.
                </p>
              )}
              {ws.estimateDirty && estimate && !hasErrors && (
                <p className="text-[13px] text-amber-800">The figures below are from the last saved calculation.</p>
              )}
              <Button
                type="submit"
                variant="primary"
                loading={ws.pending === 'estimate'}
                disabled={ws.busy || ws.lineItems.length === 0}
              >
                Calculate and save
              </Button>
            </div>
          )}
        </Card>
      </form>

      {estimate ? (
        <section aria-labelledby="estimate-result" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="estimate-result" className="text-base font-semibold tracking-tight text-slate-900">
              Calculated result
            </h2>
            <p className="text-xs text-slate-500 nums">Last calculated {formatDateTime(estimate.updated_at)}</p>
          </div>

          {Boolean(estimate.below_floor) && (
            <Alert
              tone={commGate.hasSignedMarginException ? 'warning' : 'danger'}
              title={
                commGate.hasSignedMarginException
                  ? 'Below the margin floor, with a signed exception'
                  : 'Gross margin is below the floor'
              }
            >
              {commGate.hasSignedMarginException
                ? `The margin of ${estimate.gross_margin_pct}% is under the ${estimate.margin_floor_pct}% floor. An authorized approver has signed an exception for this version.`
                : `The margin of ${estimate.gross_margin_pct}% is under the ${estimate.margin_floor_pct}% floor. Final export of the commercial proposal stays blocked until the estimate changes or an executive approver signs a margin exception.`}
            </Alert>
          )}

          <Card padded={false} className="overflow-hidden">
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line">
              <Figure label="Subtotal" currency={bid.currency} value={formatAmount(estimate.subtotal)} />
              <Figure label="Discounts" currency={bid.currency} value={formatAmount(estimate.discount_total)} />
              <Figure label="Net amount (before tax)" currency={bid.currency} value={formatAmount(estimate.taxable_amount)} />
              <Figure
                label="VAT / tax (configured profile)"
                currency={bid.currency}
                value={formatAmount(estimate.tax_amount)}
                note={
                  Boolean(estimate.requires_confirmation) ? (
                    <Badge tone="warning">Requires Authorized Review</Badge>
                  ) : undefined
                }
              />
              <Figure
                label="Total price, tax included"
                currency={bid.currency}
                value={formatAmount(estimate.total_price)}
                emphasis
              />
              <Figure label="Delivery cost" currency={bid.currency} value={formatAmount(estimate.delivery_cost)} />
              <Figure
                label="Gross margin"
                value={`${estimate.gross_margin_pct}%`}
                emphasis
                note={
                  <span className={Boolean(estimate.below_floor) ? 'text-red-700 font-medium' : 'text-emerald-700'}>
                    {Boolean(estimate.below_floor) ? 'Below' : 'Meets'} the {estimate.margin_floor_pct}% floor
                  </span>
                }
              />
              <Figure label="Markup on cost" value={`${estimate.markup_pct}%`} />
            </dl>
            {ws.withholdingTaxAmount && ws.withholdingTaxAmount !== '0.00' && (
              <p className="px-5 py-3 border-t border-line text-[13px] text-slate-600 nums">
                Withholding tax (for information, not included in the total): {bid.currency}{' '}
                {formatAmount(ws.withholdingTaxAmount)}
              </p>
            )}
          </Card>
          <p className="text-xs text-slate-500 max-w-[80ch]">
            The tax profile and the margin floor{floor ? ` (${floor}%)` : ''} are tenant configuration, not statutory
            rules. Tax treatment requires authorized review by finance before a commercial proposal is issued.
          </p>
        </section>
      ) : (
        <Card>
          <EmptyState
            compact
            icon={<Calculator className="w-5 h-5" aria-hidden="true" />}
            title="No estimate calculated yet"
            description="Totals, tax and margin appear here after you calculate and save. The commercial proposal is drafted from these figures."
          />
        </Card>
      )}
    </div>
  );
}
