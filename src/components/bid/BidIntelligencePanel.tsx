'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BellRing, BookOpen, FileText, Info, Radar } from 'lucide-react';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import type { BidIntelligence } from '@/lib/bid-agent/pipeline';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/FormField';
import { BUYER_SECTORS, OIL_GAS_BUYERS, OIL_GAS_BUYER_INFO, SECTOR_INFO, type BuyerSector, type OilGasBuyer } from '@/lib/bid-sector/sectors';
import { cx } from '../ui/cx';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from '@/components/ui/ArabicTitle';
import type { DocType, StepKey } from './types';

function targetForAlert(text: string): { step: StepKey; docType?: DocType } {
  const lower = text.toLowerCase();
  if (lower.includes('clarification')) return { step: 'clarifications' };
  return { step: 'overview' };
}

function targetForMissing(text: string): { step: StepKey; docType?: DocType } {
  const lower = text.toLowerCase();
  if (/(margin|estimate|pricing|price|boq|rate|tax|vat)/.test(lower)) return { step: 'estimate' };
  if (/(requirement|unreviewed|stale|unmapped)/.test(lower)) return { step: 'requirements' };
  if (/(commercial)/.test(lower)) return { step: 'commercial', docType: 'commercial' };
  if (/(technical|section|draft|evidence|citation|confirmation)/.test(lower)) return { step: 'technical', docType: 'technical' };
  return { step: 'review' };
}

const DATE_KEYS = new Set(['submissionDeadline', 'clarificationDeadline', 'openingDate']);

function Section({ icon, title, children, footer }: { icon: React.ReactNode; title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-3 first:border-0 first:pt-0">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
        {icon}
        {title}
      </h3>
      <div className="mt-2">{children}</div>
      {footer}
    </section>
  );
}

/**
 * Bid intelligence: the key tender facts saved on the bid, alerts, what the last compliance
 * review found missing, matching company documents and the source of each fact.
 */
export function BidIntelligencePanel({
  bidId,
  refreshKey,
  onResolve,
}: {
  bidId: string;
  refreshKey: string;
  onResolve?: (step: StepKey, docType?: DocType) => void;
}) {
  const { tr, lang } = useI18n();
  const [data, setData] = useState<BidIntelligence | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/intelligence`);
      if (!res.ok) {
        setError(tr('Bid intelligence could not be loaded.'));
        return;
      }
      setData(((await res.json()) as { intelligence: BidIntelligence }).intelligence);
      setError(null);
    } catch {
      setError(tr('Bid intelligence could not be loaded.'));
    }
  }, [bidId, tr]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <aside aria-labelledby="bid-intel-title" className="edge-lit rounded-card border border-line bg-surface p-4 shadow-card space-y-4">
      <h2 id="bid-intel-title" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Radar className="w-4 h-4 text-brand-700" aria-hidden="true" />
        {tr('Bid intelligence')}
        <ArabicTitle className="text-xs font-normal text-slate-500">ذكاء العطاء</ArabicTitle>
      </h2>
      {error && <p className="text-xs text-red-700">{error}</p>}
      {!data && !error && <p className="text-xs text-slate-500">{tr('Loading…')}</p>}
      {data && (
        <>
          <Section icon={<Info className="w-3.5 h-3.5" aria-hidden="true" />} title={tr('Key tender info')}>
            <dl className="space-y-1.5 text-[13px]">
              {data.keyInfo.map((k) => (
                <div key={k.key} className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 shrink-0">{tr(k.label)}</dt>
                  <dd dir="auto" className={cx('text-end nums', k.value ? 'text-slate-900' : 'text-slate-400')}>
                    {k.value ? (DATE_KEYS.has(k.key) ? formatDualDate(k.value, lang) ?? k.value : k.value) : tr('Not set')}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section icon={<BellRing className="w-3.5 h-3.5" aria-hidden="true" />} title={tr('Alerts & deadlines')}>
            {data.alerts.length === 0 ? (
              <p className="text-[13px] text-emerald-700">{tr('Nothing urgent.')}</p>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {data.alerts.map((a, i) => {
                  const target = targetForAlert(a.text);
                  return (
                    <li
                      key={i}
                      className={cx(
                        'flex items-start justify-between gap-2',
                        a.tone === 'danger' ? 'text-red-700' : a.tone === 'warning' ? 'text-amber-800' : 'text-slate-600'
                      )}
                    >
                      <span className="flex items-start gap-1.5 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{tr(a.text)}</span>
                      </span>
                      {onResolve && (
                        <button
                          type="button"
                          onClick={() => onResolve(target.step, target.docType)}
                          className="shrink-0 -my-1.5 inline-flex min-h-8 items-center rounded px-1.5 text-xs font-medium text-brand-700 hover:underline whitespace-nowrap"
                        >
                          {tr('Resolve →')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section icon={<AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />} title={tr('Missing items')}>
            {data.missing === null ? (
              <p className="text-[13px] text-slate-500">{tr('Filled in once the Compliance Reviewer runs.')}</p>
            ) : data.missing.length === 0 ? (
              <p className="text-[13px] text-emerald-700">{tr('The last review found nothing missing.')}</p>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {data.missing.slice(0, 8).map((m, i) => {
                  const target = targetForMissing(m.text);
                  return (
                    <li
                      key={i}
                      className={cx(
                        'flex items-start justify-between gap-2',
                        m.severity === 'blocker' ? 'text-red-700' : 'text-amber-800'
                      )}
                    >
                      <span className="min-w-0">{tr(m.text)}</span>
                      {onResolve && (
                        <button
                          type="button"
                          onClick={() => onResolve(target.step, target.docType)}
                          className="shrink-0 -my-1.5 inline-flex min-h-8 items-center rounded px-1.5 text-xs font-medium text-brand-700 hover:underline whitespace-nowrap"
                        >
                          {tr('Resolve →')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section icon={<BookOpen className="w-3.5 h-3.5" aria-hidden="true" />} title={tr('Company knowledge matches')}>
            {data.knowledge.length === 0 ? (
              <p className="text-[13px] text-slate-500">{tr('No matching documents in your Company Documents library yet.')}</p>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {data.knowledge.map((k) => (
                  <li key={k.assetId}>
                    <span dir="auto" className="text-slate-900">
                      {k.title}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {k.category} {tr('· matches')} {k.matchedTerms.slice(0, 3).join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            icon={<FileText className="w-3.5 h-3.5" aria-hidden="true" />}
            title={tr('Latest source references')}
            footer={
              <p className="mt-3 text-xs text-slate-500 nums">
                {tr('{0, plural, one {# match} other {# matches}}', data.matchCount)}
              </p>
            }
          >
            {data.references.length === 0 ? (
              <p className="text-[13px] text-slate-500">{tr('Shown once the Tender Analyst has read the tender.')}</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {data.references.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-1.5 text-slate-600">
                    <span dir="auto" className="text-slate-800">
                      {r.fileName}
                    </span>
                    <span>{tr('· page')} {r.page}</span>
                    <span>· {r.field}</span>
                    <Badge tone={r.confidence === 'high' ? 'success' : r.confidence === 'medium' ? 'warning' : 'neutral'}>{r.confidence}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </aside>
  );
}

/** Reference number, client department, tender fee and contract duration, editable by bid owners. */
export function BidDetailsCard({
  bidId,
  initial,
  canEdit,
  onSaved,
}: {
  bidId: string;
  initial: {
    referenceNumber: string;
    clientDepartment: string;
    tenderFee: string;
    contractDuration: string;
    currency: string;
    deadline: string;
    buyerSector: BuyerSector;
    oilGasBuyer: OilGasBuyer | null;
  };
  canEdit: boolean;
  onSaved: () => Promise<unknown>;
}) {
  const { tr, lang } = useI18n();
  const [form, setForm] = useState(initial);
  // The deadline is a Riyadh date; its time of day is kept when only the date changes.
  const riyadh = new Date(Date.parse(initial.deadline) + 3 * 3_600_000);
  const savedDay = Number.isNaN(riyadh.getTime()) ? '' : riyadh.toISOString().slice(0, 10);
  const savedTime = savedDay ? riyadh.toISOString().slice(11, 19) : '14:00:00';
  const [day, setDay] = useState(savedDay);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const fee = form.tenderFee.trim();
    if (fee && !/^\d{1,12}(?:\.\d{1,2})?$/.test(fee)) {
      setMessage({ tone: 'error', text: 'Enter the tender fee as a number, like 500 or 1500.00.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/bids/${bidId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceNumber: form.referenceNumber,
          clientDepartment: form.clientDepartment,
          tenderFee: fee || null,
          contractDuration: form.contractDuration,
          ...(day && day !== savedDay ? { deadline: `${day}T${savedTime}+03:00` } : {}),
          ...(form.buyerSector !== initial.buyerSector || form.oilGasBuyer !== initial.oilGasBuyer
            ? { buyerSector: form.buyerSector, oilGasBuyer: form.buyerSector === 'oil_gas' ? (form.oilGasBuyer ?? 'other') : null }
            : {}),
        }),
      });
      if (!res.ok) {
        setMessage({ tone: 'error', text: 'The details could not be saved. Check the values and try again.' });
        return;
      }
      setMessage({ tone: 'ok', text: 'Saved.' });
      await onSaved();
    } catch {
      setMessage({ tone: 'error', text: 'We couldn’t reach the server. Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="edge-lit rounded-card border border-line bg-surface p-5 shadow-card space-y-4" aria-labelledby="bid-details-title">
      <div>
        <h2 id="bid-details-title" className="text-base font-semibold text-slate-900">
          {tr('Tender details')}
        </h2>
        <p className="mt-1 text-sm text-slate-600">{tr('The Tender Analyst can fill these in from the tender documents. You can also type them.')}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          type="date"
          label={tr('Submission deadline')}
          hint={tr('Change it when the buyer extends the tender. Approvals given before are withdrawn.')}
          value={day}
          required
          disabled={!canEdit}
          onChange={(e) => setDay(e.target.value)}
        />
        <SelectField
          label={tr('Buyer type')}
          value={form.buyerSector}
          disabled={!canEdit}
          hint={tr('Changes the checks, the suggested sections and what the AI writer is told. Written sections stay as they are.')}
          onChange={(e) => {
            const next = e.target.value as BuyerSector;
            setForm({ ...form, buyerSector: next, oilGasBuyer: next === 'oil_gas' ? (form.oilGasBuyer ?? 'saudi_aramco') : null });
          }}
        >
          {BUYER_SECTORS.map((s) => (
            <option key={s} value={s}>
              {lang === 'ar' ? SECTOR_INFO[s].titleAr : SECTOR_INFO[s].titleEn}
            </option>
          ))}
        </SelectField>
        {form.buyerSector === 'oil_gas' && (
          <SelectField
            label={tr('Oil and gas buyer')}
            value={form.oilGasBuyer ?? 'other'}
            disabled={!canEdit}
            onChange={(e) => setForm({ ...form, oilGasBuyer: e.target.value as OilGasBuyer })}
          >
            {OIL_GAS_BUYERS.map((b) => (
              <option key={b} value={b}>
                {lang === 'ar' ? OIL_GAS_BUYER_INFO[b].nameAr : OIL_GAS_BUYER_INFO[b].nameEn}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label={tr('Reference number (internal)')}
          value={form.referenceNumber}
          maxLength={80}
          disabled={!canEdit}
          onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
        />
        <TextField
          label={tr('Client or department')}
          value={form.clientDepartment}
          maxLength={200}
          disabled={!canEdit}
          onChange={(e) => setForm({ ...form, clientDepartment: e.target.value })}
        />
        <TextField
          label={tr('Tender fee ({0})', form.currency)}
          inputMode="decimal"
          value={form.tenderFee}
          maxLength={15}
          disabled={!canEdit}
          onChange={(e) => setForm({ ...form, tenderFee: e.target.value })}
        />
        <TextField
          label={tr('Contract duration')}
          placeholder={tr('For example, 24 months')}
          value={form.contractDuration}
          maxLength={80}
          disabled={!canEdit}
          onChange={(e) => setForm({ ...form, contractDuration: e.target.value })}
        />
      </div>
      {canEdit && (
        <div className="flex items-center justify-end gap-3">
          {message && (
            <span role="status" className={cx('text-[13px]', message.tone === 'ok' ? 'text-emerald-700' : 'text-red-700')}>
              {tr(message.text)}
            </span>
          )}
          <Button type="submit" size="sm" variant="primary" loading={busy}>
            {tr('Save details')}
          </Button>
        </div>
      )}
    </form>
  );
}
