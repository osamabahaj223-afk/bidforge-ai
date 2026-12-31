'use client';

import React, { useMemo, useRef, useState } from 'react';
import { FileUp, Plus, Trash2 } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { CheckboxField, controlClass, SelectField, TextField } from '../ui/FormField';
import { useToast } from '../ui/Toast';
import { apiErrorText, cx, formatAmount, readJson } from '../ui/cx';
import { useI18n } from '@/lib/i18n';
import type { QuoteLineCheck, QuoteWarning, SupplierQuoteDraft } from '@/lib/commercial/supplier-quote';
import {
  priceQuoteLines,
  QuotePricingError,
  suggestEstimateTargets,
  type MarginMode,
  type QuotedEstimateLine,
  type QuotePricingResult,
} from '@/lib/commercial/quote-pricing';
import type { BidWorkspace } from './useBidWorkspace';

const DECIMAL = /^\d+(\.\d{1,4})?$/;
const RATE = /^\d+(\.\d{1,6})?$/;
const CURRENCIES = ['SAR', 'USD', 'EUR', 'AED', 'QAR', 'KWD', 'BHD', 'OMR', 'GBP'];
const NEW_SUPPLIER = '__new__';

interface Row {
  key: string;
  itemCode: string;
  description: string;
  quantity: string;
  unit: string;
  unitCost: string;
  /** This line's own margin, in the same form as the quote-wide one; '' uses the quote-wide margin. */
  margin: string;
  /** Estimate line this quote line prices; '' adds a new line. */
  target: string;
  check: QuoteLineCheck | 'added';
  printedTotal: string;
  source: string;
  /** Heading the line sat under on the quotation; new estimate lines are grouped under it. */
  section: string;
}

interface ReadResponse {
  file: { id: string; name: string };
  draft: SupplierQuoteDraft;
  bidCurrency: string;
  bidVatPct: string;
  suppliers: Array<{ id: string; name: string }>;
  suggestedSupplierId: string | null;
  ocrNote: string | null;
}

/**
 * "Upload supplier quote" on the estimate: reads a supplier's quotation, shows its lines for the
 * person to check and correct, applies their margin and puts the priced lines into the estimate.
 */
export function SupplierQuoteImport({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState<ReadResponse | null>(null);

  async function onFile(file: File) {
    setReading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`/api/bids/${ws.bidId}/quotes/read`, { method: 'POST', body: fd });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(tr(apiErrorText(out, tr('We couldn’t read this quotation. Try the Excel or PDF copy.'))));
        return;
      }
      setRead(out as unknown as ReadResponse);
    } catch {
      toast.error(tr('We couldn’t reach the server. Check your connection and try again.'));
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        accept=".pdf,.xlsx,.csv,.docx,.txt,.png,.jpg,.jpeg,.webp,.tiff"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <Button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={ws.busy || reading}
        loading={reading}
        icon={<FileUp className="w-4 h-4" aria-hidden="true" />}
        title={tr('Reads the prices from a supplier’s quotation (PDF, Excel, Word or a photo). You check the lines and set your margin before anything changes.')}
      >
        {tr('Upload supplier quote')}
      </Button>
      {read && <QuoteReviewDialog key={read.file.id} read={read} ws={ws} onClose={() => setRead(null)} />}
    </>
  );
}

function initialRows(read: ReadResponse, ws: BidWorkspace): Row[] {
  const targets = suggestEstimateTargets(
    read.draft.lines.map((l) => ({ id: l.id, description: l.description })),
    ws.lineItems.map((l) => ({ id: l.id, roleName: l.roleName }))
  );
  return read.draft.lines.map((l) => ({
    key: l.id,
    itemCode: l.itemCode,
    description: l.description,
    quantity: l.quantity,
    unit: l.unit,
    unitCost: l.unitCost,
    margin: '',
    target: targets[l.id] ?? '',
    check: l.check,
    printedTotal: l.printedTotal,
    source: l.source,
    section: l.section ?? '',
  }));
}

function QuoteReviewDialog({ read, ws, onClose }: { read: ReadResponse; ws: BidWorkspace; onClose: () => void }) {
  const { tr } = useI18n();
  const toast = useToast();
  const bidCurrency = read.bidCurrency;
  const [rows, setRows] = useState<Row[]>(() => initialRows(read, ws));
  const [supplierId, setSupplierId] = useState<string>(read.suggestedSupplierId ?? NEW_SUPPLIER);
  const [newSupplierName, setNewSupplierName] = useState(read.draft.supplierName);
  const [quoteReference, setQuoteReference] = useState(read.draft.quoteReference);
  const [currency, setCurrency] = useState(read.draft.currency ?? bidCurrency);
  const [exchangeRate, setExchangeRate] = useState('');
  const [includesVat, setIncludesVat] = useState(read.draft.pricesIncludeVat === true);
  const [quoteVatPct, setQuoteVatPct] = useState(read.draft.vatPct ?? '15');
  const [mode, setMode] = useState<MarginMode>('markup_pct');
  const [marginValue, setMarginValue] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  const sameCurrency = currency === bidCurrency;
  const currencyOptions = useMemo(() => [...new Set([bidCurrency, ...CURRENCIES])], [bidCurrency]);

  const rowErrors = rows.map((r) => ({
    description: r.description.trim().length < 2 ? tr('Enter what the line is.') : undefined,
    quantity: !DECIMAL.test(r.quantity) || Number(r.quantity) <= 0 ? tr('Use a number above 0.') : undefined,
    unitCost: !DECIMAL.test(r.unitCost) ? tr('Use a number such as 1250.00.') : undefined,
    margin: r.margin && !DECIMAL.test(r.margin) ? tr('Use a number, or leave it empty.') : undefined,
  }));
  const marginError = !DECIMAL.test(marginValue)
    ? tr('Enter your margin. Use 0 for none.')
    : mode === 'margin_pct' && Number(marginValue) >= 100
      ? tr('A gross margin must be below 100%.')
      : undefined;
  const rateError = !sameCurrency && (!RATE.test(exchangeRate) || Number(exchangeRate) <= 0) ? tr('Enter the exchange rate.') : undefined;
  const vatError = includesVat && !/^\d{1,2}(\.\d{1,2})?$/.test(quoteVatPct) ? tr('Use a rate such as 15.') : undefined;
  const supplierError = supplierId === NEW_SUPPLIER && newSupplierName.trim().length < 2 ? tr('Enter the supplier’s name.') : undefined;
  const duplicateTarget = (() => {
    const t = rows.map((r) => r.target).filter(Boolean);
    return new Set(t).size !== t.length;
  })();
  const hasErrors =
    rows.length === 0 ||
    rowErrors.some((e) => Object.values(e).some(Boolean)) ||
    Boolean(marginError || rateError || vatError || supplierError) ||
    duplicateTarget;

  // Preview with the same arithmetic the server uses; the server recomputes on apply and on save.
  const preview = ((): { result: QuotePricingResult | null; error: string | null } => {
    if (rows.length === 0 || marginError || rateError || vatError) return { result: null, error: null };
    if (rowErrors.some((e) => e.quantity || e.unitCost || e.margin)) return { result: null, error: null };
    try {
      return {
        result: priceQuoteLines({
          lines: rows.map((r) => ({ id: r.key, quantity: r.quantity, unitCost: r.unitCost, margin: r.margin ? { mode, value: r.margin } : null })),
          margin: { mode, value: marginValue },
          exchangeRate: sameCurrency ? '1' : exchangeRate,
          pricesIncludeVat: includesVat,
          quoteVatPct,
          bidVatPct: read.bidVatPct,
        }),
        error: null,
      };
    } catch (err) {
      return { result: null, error: err instanceof QuotePricingError ? tr(err.message) : tr('Check the figures.') };
    }
  })();
  const priced = new Map((preview.result?.lines ?? []).map((l) => [l.id, l]));

  function update(key: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch, check: patch.unitCost || patch.quantity ? 'added' : r.check } : r)));
  }
  function addRow() {
    setRows((prev) => [
      ...prev,
      { key: `add_${Date.now()}`, itemCode: '', description: '', quantity: '1', unit: '', unitCost: '', margin: '', target: '', check: 'added', printedTotal: '', source: '', section: '' },
    ]);
  }

  async function apply() {
    setShowErrors(true);
    if (hasErrors) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/bids/${ws.bidId}/quotes/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteFileId: read.file.id,
          supplierId: supplierId === NEW_SUPPLIER ? null : supplierId,
          newSupplierName: supplierId === NEW_SUPPLIER ? newSupplierName.trim() : null,
          quoteReference: quoteReference.trim(),
          currency,
          exchangeRate: sameCurrency ? '1' : exchangeRate,
          pricesIncludeVat: includesVat,
          quoteVatPct: includesVat ? quoteVatPct : '15',
          margin: { mode, value: marginValue },
          lines: rows.map((r) => ({
            itemCode: r.itemCode,
            description: r.description.trim(),
            quantity: r.quantity,
            unit: r.unit,
            unitCost: r.unitCost,
            margin: r.margin ? { mode, value: r.margin } : null,
            targetLineId: r.target || null,
            section: r.section,
          })),
        }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(tr(apiErrorText(out, tr('We couldn’t add the quotation. Nothing in the estimate changed.'))));
        return;
      }
      const lines = (out.lines ?? []) as QuotedEstimateLine[];
      onClose();
      await ws.applyQuotedLines(lines);
    } catch {
      toast.error(tr('We couldn’t reach the server. Check your connection and try again.'));
    } finally {
      setSaving(false);
    }
  }

  const warningText: Partial<Record<QuoteWarning, string>> = {
    no_lines_found: tr('No priced lines were found in this file. Add the lines by hand below, or upload the Excel copy of the quotation.'),
    subtotal_mismatch: tr('The lines don’t add up to the subtotal printed on the quotation ({0}). Check for a missed or misread line.', formatAmount(read.draft.printedSubtotal)),
    currency_unknown: tr('The quotation doesn’t name a currency. Check the currency below.'),
    vat_unknown: tr('The quotation doesn’t say whether its prices include VAT. Check the VAT box below.'),
  };
  const warnings = read.draft.warnings.map((w) => warningText[w]).filter((w): w is string => Boolean(w));
  const marginUnit = mode === 'amount' ? bidCurrency : '%';
  const newCount = rows.filter((r) => !r.target).length;
  const updateCount = rows.length - newCount;

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={tr('Check the supplier quote')}
      description={tr('{0}: {1, plural, one {# line read} other {# lines read}}. Correct anything that was misread, set your margin, then add the lines to the estimate.', read.file.name, read.draft.lines.length)}
      footer={
        <>
          {showErrors && hasErrors && (
            <p role="alert" className="me-auto text-[13px] font-medium text-red-700">
              {duplicateTarget ? tr('Two quote lines go to the same estimate line. Choose one for each.') : tr('Fix the highlighted fields first.')}
            </p>
          )}
          <Button onClick={onClose} disabled={saving}>
            {tr('Cancel')}
          </Button>
          <Button variant="primary" onClick={() => void apply()} loading={saving} disabled={saving || ws.busy || rows.length === 0}>
            {tr('Add to the estimate and save')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {(warnings.length > 0 || read.ocrNote) && (
          <Alert tone="warning" title={tr('Check before you add')}>
            <ul className="list-disc ps-5 space-y-1">
              {read.ocrNote && <li>{tr(read.ocrNote)}</li>}
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Alert>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <SelectField label={tr('Supplier')} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value={NEW_SUPPLIER}>{tr('New supplier…')}</option>
            {read.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          {supplierId === NEW_SUPPLIER && (
            <TextField
              label={tr('New supplier name')}
              dir="auto"
              value={newSupplierName}
              maxLength={200}
              error={showErrors ? supplierError : undefined}
              onChange={(e) => setNewSupplierName(e.target.value)}
              hint={tr('Added to your supplier list.')}
            />
          )}
          <TextField label={tr('Quotation reference')} dir="auto" value={quoteReference} maxLength={100} onChange={(e) => setQuoteReference(e.target.value)} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <SelectField label={tr('Quotation currency')} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencyOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
          {!sameCurrency && (
            <TextField
              label={tr('1 {0} = how many {1}?', currency, bidCurrency)}
              inputMode="decimal"
              value={exchangeRate}
              inputClassName="nums"
              error={showErrors ? rateError : undefined}
              onChange={(e) => setExchangeRate(e.target.value.trim())}
              hint={tr('The rate you are pricing at, for example 3.75 for USD to SAR.')}
            />
          )}
          <div className="space-y-2 md:pt-6">
            <CheckboxField
              label={tr('Prices on this quotation include VAT')}
              checked={includesVat}
              onChange={(e) => setIncludesVat(e.target.checked)}
              hint={tr('When ticked, the VAT is taken out so your cost is before VAT.')}
            />
            {includesVat && (
              <TextField
                label={tr('VAT rate on the quotation (%)')}
                inputMode="decimal"
                value={quoteVatPct}
                inputClassName="nums"
                error={showErrors ? vatError : undefined}
                onChange={(e) => setQuoteVatPct(e.target.value.trim())}
              />
            )}
          </div>
        </div>

        <fieldset className="rounded-lg border border-line p-4">
          <legend className="px-1 text-[13px] font-semibold text-slate-900">{tr('Your margin')}</legend>
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_12rem] gap-4 items-start">
            <div className="flex flex-wrap gap-x-5 gap-y-2" role="radiogroup" aria-label={tr('How to add your margin')}>
              {(
                [
                  ['markup_pct', tr('Percentage on cost'), tr('Cost 100 at 20% sells at 120.')],
                  ['margin_pct', tr('Gross margin %'), tr('Cost 100 at 20% sells at 125.')],
                  ['amount', tr('Fixed amount ({0})', bidCurrency), tr('Shared across the lines by their cost.')],
                ] as Array<[MarginMode, string, string]>
              ).map(([m, label, hint]) => (
                <label key={m} className="flex items-start gap-2 text-sm cursor-pointer">
                  <input type="radio" name="margin-mode" className="mt-1 accent-brand-600" checked={mode === m} onChange={() => setMode(m)} />
                  <span>
                    <span className="font-medium text-slate-800">{label}</span>
                    <span className="block text-xs text-slate-500">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <TextField
              label={mode === 'amount' ? tr('Margin amount ({0})', bidCurrency) : tr('Margin (%)')}
              inputMode="decimal"
              value={marginValue}
              inputClassName="nums"
              error={showErrors ? marginError : undefined}
              onChange={(e) => setMarginValue(e.target.value.trim())}
              hint={tr('Applies to every line. Give a line its own margin in the table.')}
            />
          </div>
        </fieldset>

        <div>
          <div
            aria-hidden="true"
            className="hidden lg:grid grid-cols-[minmax(0,2.4fr)_4.5rem_4.5rem_6.5rem_5rem_6.5rem_7rem_minmax(0,1.6fr)_2.25rem] gap-2 px-1 pb-2 text-xs font-medium text-slate-500"
          >
            <span>{tr('Item')}</span>
            <span className="text-end">{tr('Quantity')}</span>
            <span>{tr('Unit')}</span>
            <span className="text-end">{tr('Unit cost ({0})', currency)}</span>
            <span className="text-end">{tr('Line margin ({0})', marginUnit)}</span>
            <span className="text-end">{tr('Sell per unit ({0})', bidCurrency)}</span>
            <span className="text-end">{tr('Line price ({0})', bidCurrency)}</span>
            <span>{tr('Goes to')}</span>
            <span />
          </div>
          <ul className="space-y-3 lg:space-y-2">
            {rows.map((r, idx) => {
              const errs = showErrors ? rowErrors[idx]! : { description: undefined, quantity: undefined, unitCost: undefined, margin: undefined };
              const p = priced.get(r.key);
              const n = idx + 1;
              return (
                <li
                  key={r.key}
                  className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-[minmax(0,2.4fr)_4.5rem_4.5rem_6.5rem_5rem_6.5rem_7rem_minmax(0,1.6fr)_2.25rem] gap-2 items-start rounded-lg border border-line p-3 lg:border-0 lg:p-0 lg:px-1"
                >
                  <RowCell className="col-span-2 sm:col-span-4 lg:col-span-1" id={`q-${r.key}-desc`} label={tr('Line {0}: item', n)} value={r.description} error={errs.description} text onChange={(v) => update(r.key, { description: v })}>
                    {r.section && !r.target && (
                      <p className="mt-1 text-xs text-slate-500" dir="auto">
                        {tr('Section: {0}', r.section)}
                      </p>
                    )}
                    <CheckNote check={r.check} printedTotal={r.printedTotal} source={r.source} />
                  </RowCell>
                  <RowCell id={`q-${r.key}-qty`} label={tr('Line {0}: quantity', n)} value={r.quantity} error={errs.quantity} onChange={(v) => update(r.key, { quantity: v.trim() })} />
                  <RowCell id={`q-${r.key}-unit`} label={tr('Line {0}: unit', n)} value={r.unit} text onChange={(v) => update(r.key, { unit: v })} />
                  <RowCell id={`q-${r.key}-cost`} label={tr('Line {0}: unit cost', n)} value={r.unitCost} error={errs.unitCost} onChange={(v) => update(r.key, { unitCost: v.trim() })} />
                  <RowCell id={`q-${r.key}-margin`} label={tr('Line {0}: own margin', n)} value={r.margin} placeholder={marginValue || '—'} error={errs.margin} onChange={(v) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, margin: v.trim() } : x)))} />
                  <Figure label={tr('Line {0}: sell per unit', n)} value={p ? formatAmount(p.unitSell) : '—'} />
                  <Figure label={tr('Line {0}: line price', n)} value={p ? formatAmount(p.lineSell) : '—'} strong />
                  <div className="col-span-2 sm:col-span-3 lg:col-span-1">
                    <label htmlFor={`q-${r.key}-target`} className="block text-xs font-medium text-slate-600 mb-1 lg:sr-only">
                      {tr('Line {0}: goes to', n)}
                    </label>
                    <select
                      id={`q-${r.key}-target`}
                      value={r.target}
                      onChange={(e) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, target: e.target.value } : x)))}
                      className={cx(controlClass, 'h-9 text-[13px] pe-6')}
                    >
                      <option value="">{tr('New estimate line')}</option>
                      {ws.lineItems.map((l) => (
                        <option key={l.id} value={l.id}>
                          {tr('Price: {0}', l.roleName || l.roleCode)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex justify-end self-end lg:self-start lg:pt-0.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      iconOnly
                      aria-label={tr('Remove line {0}{1}', n, r.description ? `: ${r.description}` : '')}
                      title={tr('Remove line')}
                      onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
                      icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <Button size="sm" variant="ghost" className="mt-2" onClick={addRow} icon={<Plus className="w-4 h-4" aria-hidden="true" />}>
            {tr('Add a line')}
          </Button>
        </div>

        {preview.error && <Alert tone="danger">{preview.error}</Alert>}
        {preview.result && (
          <div className="rounded-lg border border-line overflow-hidden">
            <dl className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-line">
              <Total label={tr('Cost')} currency={bidCurrency} value={preview.result.totalCost} />
              <Total label={tr('Selling price before VAT')} currency={bidCurrency} value={preview.result.totalSell} strong />
              <Total
                label={tr('Profit')}
                currency={bidCurrency}
                value={preview.result.totalProfit}
                note={tr('Gross margin {0}% · markup {1}%', preview.result.marginPct, preview.result.markupPct)}
              />
              <Total label={Number(read.bidVatPct) > 0 ? tr('VAT ({0}%)', read.bidVatPct) : tr('VAT')} currency={bidCurrency} value={preview.result.vatAmount} />
              <Total label={tr('Total with VAT')} currency={bidCurrency} value={preview.result.totalWithVat} strong />
            </dl>
            <p className="px-4 py-2.5 border-t border-line text-xs text-slate-600">
              {updateCount > 0
                ? tr('{0, plural, one {# line updates} other {# lines update}} an existing estimate line: it keeps the tender’s quantity and takes this cost and price. {1, plural, one {# line is} other {# lines are}} added as new.', updateCount, newCount)
                : tr('All lines are added to the estimate as new lines.')}{' '}
              {tr('Costs are before VAT. The estimate adds VAT from your tax profile and recalculates everything when it saves.')}
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function RowCell({
  id,
  label,
  value,
  onChange,
  error,
  text = false,
  placeholder,
  className,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  text?: boolean;
  placeholder?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-xs font-medium text-slate-600 mb-1 lg:sr-only">
        {label}
      </label>
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        inputMode={text ? 'text' : 'decimal'}
        dir={text ? 'auto' : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cx(controlClass, 'h-9 text-[13px]', !text && 'nums lg:text-end')}
      />
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      {children}
    </div>
  );
}

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <span className="block text-xs font-medium text-slate-600 mb-1 lg:sr-only">{label}</span>
      <p className={cx('h-9 flex items-center lg:justify-end text-[13px] nums', strong ? 'font-semibold text-slate-900' : 'text-slate-700')}>{value}</p>
    </div>
  );
}

function Total({ label, value, currency, note, strong = false }: { label: string; value: string; currency: string; note?: string; strong?: boolean }) {
  return (
    <div className="bg-surface px-4 py-3">
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className={cx('mt-0.5 nums', strong ? 'text-lg font-semibold text-slate-900' : 'text-base font-medium text-slate-800')}>
        <span className="text-xs font-medium text-slate-500 me-1">{currency}</span>
        {formatAmount(value)}
      </dd>
      {note && <dd className="mt-0.5 text-xs text-slate-500 nums">{note}</dd>}
    </div>
  );
}

function CheckNote({ check, printedTotal, source }: { check: Row['check']; printedTotal: string; source: string }) {
  const { tr } = useI18n();
  const where = source ? <span className="text-slate-500">{tr('Read from {0}.', source)} </span> : null;
  if (check === 'total_mismatch') {
    return (
      <p className="mt-1 text-xs font-medium text-amber-800">
        {where}
        {tr('Quantity × unit cost doesn’t match the line total on the quotation ({0}). Check it.', formatAmount(printedTotal))}
      </p>
    );
  }
  if (check === 'missing_price') {
    return (
      <p className="mt-1 text-xs font-medium text-amber-800">
        {where}
        {tr('No price was read. Enter the unit cost.')}
      </p>
    );
  }
  if (check === 'quantity_assumed') {
    return (
      <p className="mt-1 text-xs font-medium text-amber-800">
        {where}
        {tr('No quantity was read, so 1 is used.')}
      </p>
    );
  }
  return where ? <p className="mt-1 text-xs">{where}</p> : null;
}
