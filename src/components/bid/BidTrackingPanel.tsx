'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Trophy } from 'lucide-react';
import {
  KEY_DATE_KINDS,
  KEY_DATE_LABELS,
  LOSS_REASON_LABELS,
  LOSS_REASONS,
  OUTCOME_LABELS,
  OUTCOME_RESULTS,
  type BidOutcome,
  type DatedItem,
  type DateUrgency,
  type KeyDate,
  type KeyDateKind,
  type LossReason,
  type OutcomeIssue,
  type OutcomeResult,
} from '@/lib/bid-tracking';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import { Alert } from '../ui/Alert';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { CheckboxField, SelectField, TextAreaField, TextField } from '../ui/FormField';
import { useI18n, type TrFunction } from '@/lib/i18n';
import { ArabicTitle } from '@/components/ui/ArabicTitle';

interface Payload {
  today: string;
  bidDeadline: string | null;
  keyDates: DatedItem[];
  outcome: BidOutcome & { saved: boolean; updatedAt: string | null };
  priceGapPct: string | null;
  issues: OutcomeIssue[];
  closed: boolean;
  pricesRedacted: boolean;
}

const URGENCY: Record<DateUrgency, { tone: Tone; text: (d: number | null, tr: TrFunction) => string }> = {
  overdue: { tone: 'danger', text: (d, tr) => tr('{0, plural, one {# day ago} other {# days ago}}', Math.abs(d ?? 0)) },
  today: { tone: 'danger', text: (_d, tr) => tr('Today') },
  soon: { tone: 'warning', text: (d, tr) => tr('{0, plural, one {In # day} other {In # days}}', d ?? 0) },
  later: { tone: 'neutral', text: (d, tr) => (d === null ? '' : tr('{0, plural, one {In # day} other {In # days}}', d)) },
  done: { tone: 'success', text: (_d, tr) => tr('Done') },
};

const RESULT_TONES: Record<OutcomeResult, Tone> = {
  in_progress: 'neutral',
  submitted: 'brand',
  won: 'success',
  lost: 'danger',
  cancelled: 'neutral',
  withdrawn: 'neutral',
  no_bid: 'neutral',
};


function errorFrom(json: unknown, fallback: string): string {
  const j = json as { error?: string; details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] } } | null;
  return j?.details?.formErrors?.[0] ?? Object.values(j?.details?.fieldErrors ?? {})[0]?.[0] ?? j?.error ?? fallback;
}

function KeyDatesEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: KeyDate[];
  onSave: (dates: KeyDate[]) => Promise<string | null>;
  onCancel: () => void;
}) {
  const { tr, bi, lang } = useI18n();
  const [rows, setRows] = useState<KeyDate[]>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(i: number, patch: Partial<KeyDate>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await onSave(rows.filter((r) => r.date));
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-3 rounded-lg bg-slate-50 p-3">
      {rows.length === 0 && <p className="text-sm text-slate-600">{tr('No dates yet. Add the dates from the tender announcement.')}</p>}
      {rows.map((row, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1.2fr_1fr_1.4fr_auto_auto] items-end">
          <SelectField label={tr('What')} value={row.kind} onChange={(e) => update(i, { kind: e.target.value as KeyDateKind })}>
            {KEY_DATE_KINDS.map((k) => (
              <option key={k} value={k}>
                {bi(KEY_DATE_LABELS[k].en, KEY_DATE_LABELS[k].ar)}
              </option>
            ))}
          </SelectField>
          <TextField
            label={tr('Date')}
            type="date"
            required
            value={row.date}
            hint={row.date ? formatDualDate(row.date, lang) ?? undefined : undefined}
            onChange={(e) => update(i, { date: e.target.value })}
          />
          <TextField label={tr('Note')} maxLength={200} value={row.label} onChange={(e) => update(i, { label: e.target.value })} />
          <CheckboxField label={tr('Done')} checked={row.done} onChange={(e) => update(i, { done: e.target.checked })} />
          <Button type="button" size="sm" variant="ghost" onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}>
            {tr('Remove')}
          </Button>
        </div>
      ))}
      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={rows.length >= 20}
          onClick={() => setRows((prev) => [...prev, { kind: 'enquiry_deadline', date: '', label: '', done: false }])}
        >
          {tr('Add a date')}
        </Button>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {tr('Cancel')}
          </Button>
          <Button type="submit" size="sm" variant="primary" loading={busy}>
            {tr('Save dates')}
          </Button>
        </div>
      </div>
    </form>
  );
}

function OutcomeEditor({
  initial,
  pricesRedacted,
  onSave,
  onCancel,
}: {
  initial: BidOutcome;
  pricesRedacted: boolean;
  onSave: (outcome: BidOutcome) => Promise<string | null>;
  onCancel: () => void;
}) {
  const { tr } = useI18n();
  const [draft, setDraft] = useState<BidOutcome>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decided = draft.result === 'won' || draft.result === 'lost';

  function toggleReason(r: LossReason, on: boolean) {
    setDraft((d) => ({ ...d, lossReasons: on ? [...d.lossReasons, r] : d.lossReasons.filter((x) => x !== r) }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await onSave(draft);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={(e) => void save(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-lg bg-slate-50 p-3">
      <SelectField label={tr('Result')} value={draft.result} onChange={(e) => setDraft({ ...draft, result: e.target.value as OutcomeResult })}>
        {OUTCOME_RESULTS.map((r) => (
          <option key={r} value={r}>
            {OUTCOME_LABELS[r].en}
          </option>
        ))}
      </SelectField>
      <TextField
        label={tr('Submitted on')}
        type="date"
        value={draft.submittedOn ?? ''}
        onChange={(e) => setDraft({ ...draft, submittedOn: e.target.value || null })}
      />
      {decided && (
        <TextField
          label={tr('Award date')}
          type="date"
          value={draft.decidedOn ?? ''}
          onChange={(e) => setDraft({ ...draft, decidedOn: e.target.value || null })}
        />
      )}
      {!pricesRedacted && (
        <TextField
          label={tr('Our offer price (SAR, incl. VAT)')}
          inputMode="decimal"
          maxLength={30}
          value={draft.ourPriceSar ?? ''}
          onChange={(e) => setDraft({ ...draft, ourPriceSar: e.target.value || null })}
        />
      )}
      {draft.result === 'lost' && (
        <>
          <TextField
            label={tr('Winning bidder')}
            maxLength={200}
            value={draft.winningBidder}
            hint={tr('As published in the award notice')}
            onChange={(e) => setDraft({ ...draft, winningBidder: e.target.value })}
          />
          {!pricesRedacted && (
            <TextField
              label={tr('Winning price (SAR)')}
              inputMode="decimal"
              maxLength={30}
              value={draft.winningPriceSar ?? ''}
              onChange={(e) => setDraft({ ...draft, winningPriceSar: e.target.value || null })}
            />
          )}
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium text-slate-800">{tr('Why we lost')}</legend>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {LOSS_REASONS.map((r) => (
                <CheckboxField
                  key={r}
                  label={LOSS_REASON_LABELS[r].en}
                  checked={draft.lossReasons.includes(r)}
                  onChange={(e) => toggleReason(r, e.target.checked)}
                />
              ))}
            </div>
          </fieldset>
        </>
      )}
      <TextAreaField
        label={tr('Lessons for the next bid')}
        wrapperClassName="sm:col-span-2"
        rows={3}
        maxLength={4000}
        value={draft.lessons}
        onChange={(e) => setDraft({ ...draft, lessons: e.target.value })}
      />
      {error && (
        <p role="alert" className="sm:col-span-2 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      <div className="sm:col-span-2 flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {tr('Cancel')}
        </Button>
        <Button type="submit" size="sm" variant="primary" loading={busy}>
          {tr('Save result')}
        </Button>
      </div>
    </form>
  );
}

/**
 * Key dates of the tender and the bid's result. Shown on the overview step, so the team sees the
 * enquiry deadline and site visit early and records the award once the buyer decides.
 */
export function BidTrackingPanel({ bidId, canEdit }: { bidId: string; canEdit: boolean }) {
  const { tr, bi, lang } = useI18n();
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<'dates' | 'outcome' | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/tracking`);
      if (!res.ok) {
        setLoadError(tr('The key dates and result could not be loaded.'));
        return;
      }
      setData((await res.json()) as Payload);
      setLoadError(null);
    } catch {
      setLoadError(tr('The key dates and result could not be loaded.'));
    }
  }, [bidId, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(method: 'PUT' | 'PATCH', body: unknown, fallback: string): Promise<string | null> {
    const res = await fetch(`/api/bids/${bidId}/tracking`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) return errorFrom(json, fallback);
    setData(json as Payload);
    setEditing(null);
    return null;
  }

  if (loadError) {
    return (
      <Card>
        <Alert tone="danger">{loadError}</Alert>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card>
        <p className="text-sm text-slate-500">{tr('Loading key dates…')}</p>
      </Card>
    );
  }

  const o = data.outcome;
  const nextOpen = data.keyDates.find((d) => d.urgency !== 'done' && d.urgency !== 'overdue');

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Card className="space-y-4">
        <CardHeader
          icon={<CalendarClock className="w-4 h-4" aria-hidden="true" />}
          title={
            <>
              {tr('Key dates')}
              <ArabicTitle className="block text-xs text-slate-500">المواعيد الرئيسية</ArabicTitle>
            </>
          }
          description={tr('Enquiry deadline, site visit, submission, envelope opening and award, from the tender announcement.')}
          actions={
            canEdit && editing !== 'dates' ? (
              <Button size="sm" variant="secondary" onClick={() => setEditing('dates')}>
                {data.keyDates.length === 0 ? tr('Add dates') : tr('Edit dates')}
              </Button>
            ) : undefined
          }
        />
        {editing === 'dates' ? (
          <KeyDatesEditor
            initial={data.keyDates.map(({ kind, date, label, done }) => ({ kind, date, label, done }))}
            onCancel={() => setEditing(null)}
            onSave={(dates) => send('PUT', { dates }, 'The dates could not be saved.')}
          />
        ) : (
          <>
            {data.bidDeadline && (
              <p className="text-xs text-slate-500">{tr('Bid deadline in this workspace:')} {formatDualDate(data.bidDeadline, lang)}</p>
            )}
            {data.keyDates.length === 0 ? (
              <p className="text-sm text-slate-600">
                {tr('No key dates yet. Saudi tenders usually set a last day for enquiries and an envelope opening date; add them so they show on the dashboard.')}
              </p>
            ) : (
              <ol className="divide-y divide-line">
                {data.keyDates.map((d, i) => (
                  <li key={`${d.kind}-${d.date}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0 text-start">
                      <div className="text-sm font-medium text-slate-900">
                        {bi(KEY_DATE_LABELS[d.kind].en, KEY_DATE_LABELS[d.kind].ar)}
                        {d.label && <span className="font-normal text-slate-600"> · {d.label}</span>}
                      </div>
                      <div className="text-xs text-slate-500">{formatDualDate(d.date, lang)}</div>
                    </div>
                    <Badge tone={URGENCY[d.urgency].tone} dot>
                      {URGENCY[d.urgency].text(d.daysLeft, tr)}
                    </Badge>
                  </li>
                ))}
              </ol>
            )}
            {nextOpen && (
              <p className="text-xs text-slate-600">
                {tr('Next: {0}, {1}.', bi(KEY_DATE_LABELS[nextOpen.kind].en, KEY_DATE_LABELS[nextOpen.kind].ar), URGENCY[nextOpen.urgency].text(nextOpen.daysLeft, tr).toLowerCase())}
              </p>
            )}
          </>
        )}
      </Card>

      <Card className="space-y-4">
        <CardHeader
          icon={<Trophy className="w-4 h-4" aria-hidden="true" />}
          title={
            <>
              {tr('Bid result')}
              <ArabicTitle className="block text-xs text-slate-500">نتيجة المنافسة</ArabicTitle>
            </>
          }
          description={tr('Record the award once the buyer decides, so win rate and loss reasons build up across bids.')}
          actions={
            <>
              <Badge tone={RESULT_TONES[o.result]}>{OUTCOME_LABELS[o.result].en}</Badge>
              {canEdit && editing !== 'outcome' && (
                <Button size="sm" variant="secondary" onClick={() => setEditing('outcome')}>
                  {o.saved ? tr('Update result') : tr('Record result')}
                </Button>
              )}
            </>
          }
        />
        {editing === 'outcome' ? (
          <OutcomeEditor
            initial={o}
            pricesRedacted={data.pricesRedacted}
            onCancel={() => setEditing(null)}
            onSave={(outcome) => send('PATCH', outcome, 'The result could not be saved.')}
          />
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-start">
              {o.submittedOn && (
                <div>
                  <dt className="text-xs text-slate-500">{tr('Submitted on')}</dt>
                  <dd className="text-sm text-slate-900">{formatDualDate(o.submittedOn, lang)}</dd>
                </div>
              )}
              {o.decidedOn && (
                <div>
                  <dt className="text-xs text-slate-500">{tr('Award date')}</dt>
                  <dd className="text-sm text-slate-900">{formatDualDate(o.decidedOn, lang)}</dd>
                </div>
              )}
              {o.winningBidder && (
                <div>
                  <dt className="text-xs text-slate-500">{tr('Winning bidder')}</dt>
                  <dd className="text-sm text-slate-900" dir="auto">
                    {o.winningBidder}
                  </dd>
                </div>
              )}
              {data.priceGapPct !== null && (
                <div>
                  <dt className="text-xs text-slate-500">{tr('Our price compared with the winner')}</dt>
                  <dd className="text-sm text-slate-900">
                    {Number(data.priceGapPct) > 0 ? tr('{0}% higher', data.priceGapPct) : tr('{0}% lower', data.priceGapPct.replace('-', ''))}
                  </dd>
                </div>
              )}
            </dl>
            {o.lossReasons.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {o.lossReasons.map((r) => (
                  <Badge key={r} tone="danger">
                    {LOSS_REASON_LABELS[r].en}
                  </Badge>
                ))}
              </div>
            )}
            {o.lessons && <p className="whitespace-pre-wrap text-[13px] text-slate-700">{o.lessons}</p>}
            {data.issues.length > 0 && (
              <ul className="space-y-1">
                {data.issues.map((i) => (
                  <li key={`${i.field}-${i.message}`} className="text-xs font-medium text-amber-700">
                    {tr(i.message)}
                  </li>
                ))}
              </ul>
            )}
            {!o.saved && <p className="text-sm text-slate-600">{tr('No result recorded yet.')}</p>}
          </>
        )}
      </Card>
    </div>
  );
}
