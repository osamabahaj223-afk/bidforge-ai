'use client';

import React, { useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, ListPlus, Plus, Trash2, WandSparkles, X } from 'lucide-react';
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
import { SupplierQuoteImport } from './SupplierQuoteImport';
import { useI18n } from '@/lib/i18n';
import { useToast } from '../ui/Toast';
import { FieldSuggestion, SuggestionFootnote } from './FieldSuggestion';
import {
  addLineToSection,
  addSection,
  groupBySection,
  hasSections,
  moveLineToSection,
  moveSection,
  nextSectionTitle,
  normalizeSectionTitle,
  removeSectionHeading,
  renameSection,
  sectionFigures,
} from '@/lib/commercial/boq-sections';

type TermsField = 'assumptions' | 'exclusions';
interface TermsSuggestion {
  field: TermsField;
  suggestion: string;
  missing: string[];
  sources: Array<{ label: string }>;
  generator: 'model' | 'rules';
}

/**
 * "Suggest with AI" for Assumptions and Exclusions: the conditions the tender itself states, each with its
 * requirement code. The text only goes into the form; "Calculate and save" stores it.
 */
function useTermsSuggestions(bidId: string) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [working, setWorking] = useState<TermsField | 'both' | null>(null);
  const [byField, setByField] = useState<Partial<Record<TermsField, TermsSuggestion>>>({});
  async function ask(fields: TermsField[], key: TermsField | 'both') {
    setWorking(key);
    try {
      const res = await fetch(`/api/bids/${bidId}/estimates/suggest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields, lang }),
      });
      if (!res.ok) {
        toast.error(
          res.status === 429
            ? tr('Too many suggestions in a short time. Wait a minute, then try again.')
            : tr('We couldn’t get a suggestion just now. You can still type the details yourself.')
        );
        return;
      }
      const out = (await res.json()) as { suggestions: TermsSuggestion[] };
      setByField((prev) => {
        const next = { ...prev };
        for (const s of out.suggestions) next[s.field] = s;
        return next;
      });
    } catch {
      toast.error(tr('We couldn’t get a suggestion just now. You can still type the details yourself.'));
    } finally {
      setWorking(null);
    }
  }
  const dismiss = (f: TermsField) =>
    setByField((prev) => {
      const next = { ...prev };
      delete next[f];
      return next;
    });
  return { working, byField, ask, dismiss };
}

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

/**
 * A section heading row in the BOQ lines (D-047): a title, the section's subtotal from the last
 * calculation, and buttons to add a line to it, move it, or remove the heading (its lines stay).
 * The title is saved on every line of the section when the field loses focus or Enter is pressed.
 */
function SectionHeadingRow({
  sectionNumber,
  title,
  lineCount,
  isFirst,
  isLast,
  subtotal,
  stale,
  currency,
  disabled,
  readOnly,
  onRename,
  onRemove,
  onMove,
  onAddLine,
}: {
  sectionNumber: number;
  title: string;
  lineCount: number;
  isFirst: boolean;
  isLast: boolean;
  subtotal: string | null;
  stale: boolean;
  currency: string;
  disabled: boolean;
  readOnly: boolean;
  onRename: (title: string) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
  onAddLine: () => void;
}) {
  const { tr } = useI18n();
  const [draft, setDraft] = useState(title);
  const id = `boq-section-${sectionNumber}`;
  const label = title || tr('Lines without a section');

  function commit() {
    const next = normalizeSectionTitle(draft);
    if (!next) {
      setDraft(title);
      return;
    }
    setDraft(next);
    if (next !== title) onRename(next);
  }

  return (
    <li
      aria-label={tr('Section {0}: {1}', sectionNumber, label)}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line border-s-4 border-s-brand-500 bg-surface-sunken px-3 py-2 lg:mx-1 mt-2 first:mt-0"
    >
      <div className="min-w-0 flex-1 basis-56">
        <label htmlFor={id} className="sr-only">
          {tr('Section {0} heading', sectionNumber)}
        </label>
        {readOnly ? (
          <p id={id} dir="auto" className="text-sm font-semibold text-slate-900 truncate">
            {label}
          </p>
        ) : (
          <input
            id={id}
            value={draft}
            dir="auto"
            maxLength={120}
            disabled={disabled}
            placeholder={tr('Lines without a section: type a heading')}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                setDraft(title);
              }
            }}
            className={cx(controlClass, 'h-9 text-sm font-semibold')}
          />
        )}
      </div>
      <p className="text-xs text-slate-600 nums whitespace-nowrap">
        {tr('{0, plural, one {# line} other {# lines}}', lineCount)}
        {subtotal !== null && !stale && (
          <>
            {' · '}
            {tr('Subtotal')} <span className="font-semibold text-slate-900">{currency} {formatAmount(subtotal)}</span>
          </>
        )}
        {stale && <> · {tr('Subtotal shows after you calculate and save')}</>}
      </p>
      {!readOnly && (
        <div className="flex items-center gap-1 ms-auto">
          <Button size="sm" variant="ghost" disabled={disabled} onClick={onAddLine} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
            {tr('Add line here')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label={tr('Move section up: {0}', label)}
            title={tr('Move section up')}
            disabled={disabled || isFirst}
            onClick={() => onMove(-1)}
            icon={<ChevronUp className="w-4 h-4" aria-hidden="true" />}
          />
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label={tr('Move section down: {0}', label)}
            title={tr('Move section down')}
            disabled={disabled || isLast}
            onClick={() => onMove(1)}
            icon={<ChevronDown className="w-4 h-4" aria-hidden="true" />}
          />
          {title && (
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label={tr('Remove heading {0} (its lines stay)', label)}
              title={tr('Remove heading (its lines stay)')}
              disabled={disabled}
              onClick={onRemove}
              icon={<X className="w-4 h-4" aria-hidden="true" />}
            />
          )}
        </div>
      )}
    </li>
  );
}

export function EstimateTab({ ws }: { ws: BidWorkspace }) {
  const { tr, lang } = useI18n();
  const { bid, data } = ws;
  const estimate = data.estimate ?? null;
  const readOnly = !ws.can.estimate;
  const disabled = ws.busy || readOnly;
  const [showErrors, setShowErrors] = useState(false);
  const floor = estimate?.margin_floor_pct ?? data.approvalPolicy?.margin_floor_pct ?? null;
  const commGate = ws.gate('commercial');
  const terms = useTermsSuggestions(ws.bidId);
  const canSuggestTerms = !readOnly;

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

  const sectioned = hasSections(ws.lineItems);
  const groups = groupBySection(ws.lineItems);
  // Section subtotals come from the amounts the server stored at the last save, never from the
  // figures being typed (AGENTS.md section 3.3); while there are unsaved changes they are hidden.
  const figures = estimate && !ws.estimateDirty ? sectionFigures(ws.lineItems) : null;

  function newLine(): EstimateLine {
    const role: RateRole | undefined = ws.rateRoles[ws.lineItems.length % Math.max(1, ws.rateRoles.length)];
    return {
      id: `line_${Date.now()}`,
      roleCode: role?.roleCode ?? 'CUSTOM',
      roleName: role?.roleName ?? '',
      quantity: '10',
      unit: role?.unit || 'day',
      unitSellRate: role?.unitSellRate ?? '0.00',
      unitCostRate: role?.unitCostRate ?? '0.00',
      discountPct: '0',
      sourceRef: '',
    };
  }

  /** "Add section": a new heading at the end with one new line under it. */
  function addSectionRow() {
    ws.setLineItems(addSection(ws.lineItems, nextSectionTitle(ws.lineItems, tr('New section')), newLine()));
  }

  function addLine() {
    // The new line goes at the end, so it joins the last section when there is one.
    const last = ws.lineItems[ws.lineItems.length - 1];
    const section = normalizeSectionTitle(last?.section);
    ws.setLineItems([...ws.lineItems, { ...newLine(), ...(section ? { section } : {}) }]);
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

  if (!ws.can.seePrices) {
    return (
      <div className="space-y-6">
        <Alert tone="info">{tr('Your role can’t view prices, costs or margins on this bid.')}</Alert>
        <NormalizedBoqPanel bidId={bid.id} currency={bid.currency} disabled showPrices={false} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <NormalizedBoqPanel bidId={bid.id} currency={bid.currency} disabled={readOnly} />
      <CommercialScenariosPanel bidId={bid.id} currency={bid.currency} disabled={readOnly} />
      <form onSubmit={submit} noValidate>
        <Card className="space-y-5">
          <CardHeader
            icon={<Calculator className="w-4 h-4" aria-hidden="true" />}
            title={tr('Estimate ({0})', bid.currency)}
            description={tr('Enter quantities and rates, or upload a supplier’s quotation to fill costs and prices with your margin. Totals, tax and margin are calculated on the server with exact decimal arithmetic when you save. For roles on the approved rate card, the server uses the rate card’s cost; for lines from a supplier quotation, the quoted cost.')}
            actions={
              !readOnly && (
                <div className="flex flex-wrap items-center gap-2">
                  <SupplierQuoteImport ws={ws} />
                  <Button
                    type="button"
                    onClick={() => void ws.loadBoqFromDocuments()}
                    disabled={ws.busy}
                    loading={ws.pending === 'boq'}
                  >
                    {tr('Load BOQ from docs')}
                  </Button>
                  <Button onClick={addLine} disabled={ws.busy} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
                    {tr('Add line')}
                  </Button>
                  <Button
                    onClick={addSectionRow}
                    disabled={ws.busy}
                    icon={<ListPlus className="w-4 h-4" aria-hidden="true" />}
                    title={tr('Adds a heading row to group the lines under it, with its own subtotal')}
                  >
                    {tr('Add section')}
                  </Button>
                </div>
              )
            }
          />

          {readOnly && (
            <Alert tone="info">
              {tr('Your role can view the estimate. A bid owner, commercial reviewer or administrator can change it.')}
            </Alert>
          )}

          {ws.lineItems.length === 0 ? (
            <EmptyState
              compact
              icon={<Calculator className="w-5 h-5" aria-hidden="true" />}
              title={tr('No line items')}
              description={tr('Add at least one role or deliverable to price this bid.')}
              action={
                !readOnly ? (
                  <Button variant="primary" onClick={addLine} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
                    {tr('Add the first line')}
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
                <span>{tr('Role or item')}</span>
                <span className="text-end">{tr('Quantity')}</span>
                <span>{tr('Unit')}</span>
                <span className="text-end">{tr('Sell rate')}</span>
                <span className="text-end">{tr('Cost rate')}</span>
                <span className="text-end">{tr('Discount %')}</span>
                <span>{tr('Scope reference')}</span>
                <span />
              </div>
              <ul className="space-y-3 lg:space-y-2">
                {groups.map((g, gi) => (
                  <React.Fragment key={`group-${g.lines[0]!.id}`}>
                    {sectioned && (
                      <SectionHeadingRow
                        key={`heading-${g.lines[0]!.id}-${g.title}`}
                        sectionNumber={gi + 1}
                        title={g.title}
                        lineCount={g.lines.length}
                        isFirst={gi === 0}
                        isLast={gi === groups.length - 1}
                        subtotal={figures?.[gi]?.grossSell ?? null}
                        stale={Boolean(estimate) && ws.estimateDirty}
                        currency={bid.currency}
                        disabled={disabled}
                        readOnly={readOnly}
                        onRename={(t) => ws.setLineItems(renameSection(ws.lineItems, g.start, t))}
                        onRemove={() => ws.setLineItems(removeSectionHeading(ws.lineItems, g.start))}
                        onMove={(d) => ws.setLineItems(moveSection(ws.lineItems, g.start, d))}
                        onAddLine={() => ws.setLineItems(addLineToSection(ws.lineItems, g.start, newLine()))}
                      />
                    )}
                    {g.lines.map((item, k) => {
                      const idx = g.start + k;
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
                              label={tr('Line {0}: role or item', n)}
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
                                  {tr('Line')} {n}{tr(': fill from rate card')}
                                </label>
                                <select
                                  id={`li-${item.id}-role`}
                                  value=""
                                  disabled={disabled}
                                  onChange={(e) => applyRole(idx, e.target.value)}
                                  className="block w-auto max-w-full bg-transparent text-xs text-brand-700 underline underline-offset-2 hover:text-brand-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 rounded"
                                >
                                  <option value="">{tr('Fill from rate card…')}</option>
                                  {ws.rateRoles.map((r) => (
                                    <option key={r.roleCode} value={r.roleCode}>
                                      {r.roleName} ({formatAmount(r.unitSellRate)} {tr('per')} {r.unit || tr('day')})
                                    </option>
                                  ))}
                                </select>
                              </>
                            )}
                            {sectioned && !readOnly && groups.length > 1 && (
                              <>
                                <label htmlFor={`li-${item.id}-section`} className="sr-only">
                                  {tr('Line {0}: move to section', n)}
                                </label>
                                <select
                                  id={`li-${item.id}-section`}
                                  value=""
                                  disabled={disabled}
                                  onChange={(e) => {
                                    if (e.target.value !== '') ws.setLineItems(moveLineToSection(ws.lineItems, idx, Number(e.target.value)));
                                  }}
                                  className="block w-auto max-w-full bg-transparent text-xs text-brand-700 underline underline-offset-2 hover:text-brand-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 rounded"
                                >
                                  <option value="">{tr('Move to section…')}</option>
                                  {groups
                                    .filter((g) => !(idx >= g.start && idx < g.end))
                                    .map((g) => (
                                      <option key={g.start} value={g.start}>
                                        {g.title || tr('Lines without a section')}
                                      </option>
                                    ))}
                                </select>
                              </>
                            )}
                          </div>
                          <Cell
                            id={`li-${item.id}-qty`}
                            label={tr('Line {0}: quantity', n)}
                            value={item.quantity}
                            error={errs.quantity}
                            onChange={(v) => update(idx, { quantity: v })}
                            disabled={disabled}
                          />
                          <div>
                            <label htmlFor={`li-${item.id}-unit`} className="block text-xs font-medium text-slate-600 mb-1 lg:sr-only">
                              {tr('Line')} {n}{tr(': unit')}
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
                            label={tr('Line {0}: sell rate', n)}
                            value={item.unitSellRate}
                            error={errs.unitSellRate}
                            onChange={(v) => update(idx, { unitSellRate: v })}
                            disabled={disabled}
                          />
                          <div>
                            <Cell
                              id={`li-${item.id}-cost`}
                              label={tr('Line {0}: cost rate', n)}
                              value={item.unitCostRate}
                              error={errs.unitCostRate}
                              onChange={(v) => update(idx, { unitCostRate: v, costSource: undefined, supplierQuoteId: null })}
                              disabled={disabled}
                            />
                            {(item.costSource === 'supplier_quote' || (item.supplierQuoteId && !item.costSource)) && (
                              <p className="mt-1 text-xs text-slate-500 lg:text-end">{tr('From supplier quote')}</p>
                            )}
                            {item.costSource === 'rate_card' && (
                              <p className="mt-1 text-xs text-slate-500 lg:text-end">{tr('From rate card')}</p>
                            )}
                            {item.costSource === 'manual' && (
                              <p className="mt-1 text-xs font-medium text-amber-800 lg:text-end">
                                {tr('Manual cost: needs executive exception')}
                              </p>
                            )}
                          </div>
                          <Cell
                            id={`li-${item.id}-disc`}
                            label={tr('Line {0}: discount %', n)}
                            value={item.discountPct}
                            error={errs.discountPct}
                            onChange={(v) => update(idx, { discountPct: v })}
                            disabled={disabled}
                          />
                          <Cell
                            id={`li-${item.id}-ref`}
                            className="col-span-2 sm:col-span-3 lg:col-span-1"
                            label={tr('Line {0}: scope reference', n)}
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
                                aria-label={tr('Remove line {0}{1}', n, item.roleName ? `: ${item.roleName}` : '')}
                                title={tr('Remove line')}
                                disabled={ws.busy || ws.lineItems.length === 1}
                                onClick={() => ws.setLineItems(ws.lineItems.filter((_, i) => i !== idx))}
                                icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                              />
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </React.Fragment>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1fr)] gap-4 pt-5 border-t border-line">
            <TextField
              label={tr('Overall discount %')}
              inputMode="decimal"
              value={ws.overallDiscountPct}
              disabled={disabled}
              error={showErrors ? discountError : undefined}
              onChange={(e) => ws.setOverallDiscountPct(e.target.value)}
              inputClassName="nums"
              hint={tr('Applied after line discounts.')}
            />
            {(
              [
                {
                  field: 'assumptions' as const,
                  label: tr('Assumptions'),
                  value: ws.assumptions,
                  set: ws.setAssumptions,
                  placeholder: tr('What the price depends on, e.g. client provides staging access within 5 business days'),
                },
                {
                  field: 'exclusions' as const,
                  label: tr('Exclusions'),
                  value: ws.exclusions,
                  set: ws.setExclusions,
                  placeholder: tr('What the price does not cover, e.g. third-party licences, hardware, travel'),
                },
              ]
            ).map((f) => {
              const s = terms.byField[f.field];
              const has = f.value.trim().length > 0;
              return (
                <div key={f.field} className="min-w-0">
                  <TextAreaField
                    label={f.label}
                    rows={3}
                    dir="auto"
                    maxLength={5000}
                    value={f.value}
                    disabled={disabled}
                    onChange={(e) => f.set(e.target.value)}
                    placeholder={f.placeholder}
                  />
                  {canSuggestTerms && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mt-1"
                      disabled={ws.busy || terms.working !== null}
                      loading={terms.working === f.field}
                      onClick={() => void terms.ask([f.field], f.field)}
                      icon={<WandSparkles className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />}
                      title={tr('Lists the conditions the tender states, each with its requirement code. Nothing is saved until you calculate and save.')}
                    >
                      {tr('Suggest with AI')}
                    </Button>
                  )}
                  {s && s.suggestion.trim() && (
                    <FieldSuggestion
                      text={s.suggestion}
                      generator={s.generator}
                      useLabel={has ? tr('Add to the field') : tr('Put in the field')}
                      busy={disabled}
                      onUse={() => {
                        f.set(has ? `${f.value.trimEnd()}\n${s.suggestion}` : s.suggestion);
                        terms.dismiss(f.field);
                      }}
                      onDismiss={() => terms.dismiss(f.field)}
                    />
                  )}
                  {s && <SuggestionFootnote className="mt-1.5" missing={s.missing} sources={s.sources} />}
                </div>
              );
            })}
          </div>
          {canSuggestTerms && !ws.assumptions.trim() && !ws.exclusions.trim() && (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="ghost"
                disabled={ws.busy || terms.working !== null}
                loading={terms.working === 'both'}
                onClick={() => void terms.ask(['assumptions', 'exclusions'], 'both')}
                icon={<WandSparkles className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />}
              >
                {tr('Suggest for both')}
              </Button>
            </div>
          )}

          {!readOnly && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {showErrors && hasErrors && (
                <p role="alert" className="text-[13px] font-medium text-red-700">
                  {tr('Fix the highlighted fields, then calculate again.')}
                </p>
              )}
              {ws.estimateDirty && estimate && !hasErrors && (
                <p className="text-[13px] text-amber-800">{tr('The figures below are from the last saved calculation.')}</p>
              )}
              <Button
                type="submit"
                variant="primary"
                loading={ws.pending === 'estimate'}
                disabled={ws.busy || ws.lineItems.length === 0}
              >
                {tr('Calculate and save')}
              </Button>
            </div>
          )}
        </Card>
      </form>

      {estimate ? (
        <section aria-labelledby="estimate-result" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="estimate-result" className="text-base font-semibold tracking-tight text-slate-900">
              {tr('Calculated result')}
            </h2>
            <p className="text-xs text-slate-500 nums">{tr('Last calculated')} {formatDateTime(estimate.updated_at, lang)}</p>
          </div>

          {Boolean(estimate.below_floor) && (
            <Alert
              tone={commGate.hasSignedMarginException ? 'warning' : 'danger'}
              title={
                commGate.hasSignedMarginException
                  ? tr('Below the margin floor, with a signed exception')
                  : tr('Gross margin is below the floor')
              }
            >
              {commGate.hasSignedMarginException
                ? tr('The margin of {0}% is under the {1}% floor. An authorized approver has signed an exception for this version.', estimate.gross_margin_pct, estimate.margin_floor_pct)
                : tr('The margin of {0}% is under the {1}% floor. Final export of the commercial proposal stays blocked until the estimate changes or an executive approver signs a margin exception.', estimate.gross_margin_pct, estimate.margin_floor_pct)}
            </Alert>
          )}

          <Card padded={false} className="overflow-hidden">
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line">
              <Figure label={tr('Subtotal')} currency={bid.currency} value={formatAmount(estimate.subtotal)} />
              <Figure label={tr('Discounts')} currency={bid.currency} value={formatAmount(estimate.discount_total)} />
              <Figure label={tr('Net amount (before tax)')} currency={bid.currency} value={formatAmount(estimate.taxable_amount)} />
              <Figure
                label={tr('VAT / tax (configured profile)')}
                currency={bid.currency}
                value={formatAmount(estimate.tax_amount)}
                note={
                  Boolean(estimate.requires_confirmation) ? (
                    <Badge tone="warning">{tr('Requires Authorized Review')}</Badge>
                  ) : undefined
                }
              />
              <Figure
                label={tr('Total price, tax included')}
                currency={bid.currency}
                value={formatAmount(estimate.total_price)}
                emphasis
              />
              <Figure label={tr('Delivery cost')} currency={bid.currency} value={formatAmount(estimate.delivery_cost)} />
              <Figure
                label={tr('Gross margin')}
                value={`${estimate.gross_margin_pct}%`}
                emphasis
                note={
                  <span className={Boolean(estimate.below_floor) ? 'text-red-700 font-medium' : 'text-emerald-700'}>
                    {Boolean(estimate.below_floor) ? tr('Below') : tr('Meets')} {tr('the')} {estimate.margin_floor_pct}{tr('% floor')}
                  </span>
                }
              />
              <Figure label={tr('Markup on cost')} value={`${estimate.markup_pct}%`} />
            </dl>
            {ws.withholdingTaxAmount && ws.withholdingTaxAmount !== '0.00' && (
              <p className="px-5 py-3 border-t border-line text-[13px] text-slate-600 nums">
                {tr('Withholding tax (for information, not included in the total):')} {bid.currency}{' '}
                {formatAmount(ws.withholdingTaxAmount)}
              </p>
            )}
          </Card>
          <p className="text-xs text-slate-500 max-w-[80ch]">
            {tr('The tax profile and the margin floor')}{floor ? ` (${floor}%)` : ''} {tr('are tenant configuration, not statutory rules. Tax treatment requires authorized review by finance before a commercial proposal is issued.')}
          </p>
        </section>
      ) : (
        <Card>
          <EmptyState
            compact
            icon={<Calculator className="w-5 h-5" aria-hidden="true" />}
            title={tr('No estimate calculated yet')}
            description={tr('Totals, tax and margin appear here after you calculate and save. The commercial proposal is drafted from these figures.')}
          />
        </Card>
      )}
    </div>
  );
}
