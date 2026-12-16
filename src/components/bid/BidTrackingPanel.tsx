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

const URGENCY: Record<DateUrgency, { tone: Tone; text: (d: number | null) => string }> = {
  overdue: { tone: 'danger', text: (d) => `${Math.abs(d ?? 0)} days ago` },
  today: { tone: 'danger', text: () => 'Today' },
  soon: { tone: 'warning', text: (d) => `In ${d} days` },
  later: { tone: 'neutral', text: (d) => (d === null ? '' : `In ${d} days`) },
  done: { tone: 'success', text: () => 'Done' },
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

function ArabicLabel({ children }: { children: React.ReactNode }) {
  return (
    <span dir="rtl" lang="ar" className="block text-xs text-slate-500">
      {children}
    </span>
  );
}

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
      {rows.length === 0 && <p className="text-sm text-slate-600">No dates yet. Add the dates from the tender announcement.</p>}
      {rows.map((row, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1.2fr_1fr_1.4fr_auto_auto] items-end">
          <SelectField label="What" value={row.kind} onChange={(e) => update(i, { kind: e.target.value as KeyDateKind })}>
            {KEY_DATE_KINDS.map((k) => (
              <option key={k} value={k}>
                {KEY_DATE_LABELS[k].en}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Date"
            type="date"
            required
            value={row.date}
            hint={row.date ? formatDualDate(row.date) ?? undefined : undefined}
            onChange={(e) => update(i, { date: e.target.value })}
          />
          <TextField label="Note" maxLength={200} value={row.label} onChange={(e) => update(i, { label: e.target.value })} />
          <CheckboxField label="Done" checked={row.done} onChange={(e) => update(i, { done: e.target.checked })} />
          <Button type="button" size="sm" variant="ghost" onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}>
            Remove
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
          Add a date
        </Button>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" variant="primary" loading={busy}>
            Save dates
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
    <form onSubmit={(e) => void save(e)} className="grid gap-3 sm:grid-cols-2 rounded-lg bg-slate-50 p-3">
      <SelectField label="Result" value={draft.result} onChange={(e) => setDraft({ ...draft, result: e.target.value as OutcomeResult })}>
        {OUTCOME_RESULTS.map((r) => (
          <option key={r} value={r}>
            {OUTCOME_LABELS[r].en}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Submitted on"
        type="date"
        value={draft.submittedOn ?? ''}
        onChange={(e) => setDraft({ ...draft, submittedOn: e.target.value || null })}
      />
      {decided && (
        <TextField
          label="Award date"
          type="date"
          value={draft.decidedOn ?? ''}
          onChange={(e) => setDraft({ ...draft, decidedOn: e.target.value || null })}
        />
      )}
      {!pricesRedacted && (
        <TextField
          label="Our offer price (SAR, incl. VAT)"
          inputMode="decimal"
          maxLength={30}
          value={draft.ourPriceSar ?? ''}
          onChange={(e) => setDraft({ ...draft, ourPriceSar: e.target.value || null })}
        />
      )}
      {draft.result === 'lost' && (
        <>
          <TextField
            label="Winning bidder"
            maxLength={200}
            value={draft.winningBidder}
            hint="As published in the award notice"
            onChange={(e) => setDraft({ ...draft, winningBidder: e.target.value })}
          />
          {!pricesRedacted && (
            <TextField
              label="Winning price (SAR)"
              inputMode="decimal"
              maxLength={30}
              value={draft.winningPriceSar ?? ''}
              onChange={(e) => setDraft({ ...draft, winningPriceSar: e.target.value || null })}
            />
          )}
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium text-slate-800">Why we lost</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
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
        label="Lessons for the next bid"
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
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="primary" loading={busy}>
          Save result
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
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<'dates' | 'outcome' | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/tracking`);
      if (!res.ok) {
        setLoadError('The key dates and result could not be loaded.');
        return;
      }
      setData((await res.json()) as Payload);
      setLoadError(null);
    } catch {
      setLoadError('The key dates and result could not be loaded.');
    }
  }, [bidId]);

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
        <p className="text-sm text-slate-500">Loading key dates…</p>
      </Card>
    );
  }

  const o = data.outcome;
  const nextOpen = data.keyDates.find((d) => d.urgency !== 'done' && d.urgency !== 'overdue');

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="space-y-4">
        <CardHeader
          icon={<CalendarClock className="w-4 h-4" aria-hidden="true" />}
          title={
            <>
              Key dates
              <ArabicLabel>المواعيد الرئيسية</ArabicLabel>
            </>
          }
          description="Enquiry deadline, site visit, submission, envelope opening and award, from the tender announcement."
          actions={
            canEdit && editing !== 'dates' ? (
              <Button size="sm" variant="secondary" onClick={() => setEditing('dates')}>
                {data.keyDates.length === 0 ? 'Add dates' : 'Edit dates'}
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
              <p className="text-xs text-slate-500">Bid deadline in this workspace: {formatDualDate(data.bidDeadline)}</p>
            )}
            {data.keyDates.length === 0 ? (
              <p className="text-sm text-slate-600">
                No key dates yet. Saudi tenders usually set a last day for enquiries and an envelope opening date; add them so
                they show on the dashboard.
              </p>
            ) : (
              <ol className="divide-y divide-line">
                {data.keyDates.map((d, i) => (
                  <li key={`${d.kind}-${d.date}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0 text-start">
                      <div className="text-sm font-medium text-slate-900">
                        {KEY_DATE_LABELS[d.kind].en}
                        {d.label && <span className="font-normal text-slate-600"> · {d.label}</span>}
                      </div>
                      <div className="text-xs text-slate-500">{formatDualDate(d.date)}</div>
                    </div>
                    <Badge tone={URGENCY[d.urgency].tone} dot>
                      {URGENCY[d.urgency].text(d.daysLeft)}
                    </Badge>
                  </li>
                ))}
              </ol>
            )}
            {nextOpen && (
              <p className="text-xs text-slate-600">
                Next: {KEY_DATE_LABELS[nextOpen.kind].en}, {URGENCY[nextOpen.urgency].text(nextOpen.daysLeft).toLowerCase()}.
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
              Bid result
              <ArabicLabel>نتيجة المنافسة</ArabicLabel>
            </>
          }
          description="Record the award once the buyer decides, so win rate and loss reasons build up across bids."
          actions={
            <>
              <Badge tone={RESULT_TONES[o.result]}>{OUTCOME_LABELS[o.result].en}</Badge>
              {canEdit && editing !== 'outcome' && (
                <Button size="sm" variant="secondary" onClick={() => setEditing('outcome')}>
                  {o.saved ? 'Update result' : 'Record result'}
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
            <dl className="grid gap-2 sm:grid-cols-2 text-start">
              {o.submittedOn && (
                <div>
                  <dt className="text-xs text-slate-500">Submitted on</dt>
                  <dd className="text-sm text-slate-900">{formatDualDate(o.submittedOn)}</dd>
                </div>
              )}
              {o.decidedOn && (
                <div>
                  <dt className="text-xs text-slate-500">Award date</dt>
                  <dd className="text-sm text-slate-900">{formatDualDate(o.decidedOn)}</dd>
                </div>
              )}
              {o.winningBidder && (
                <div>
                  <dt className="text-xs text-slate-500">Winning bidder</dt>
                  <dd className="text-sm text-slate-900" dir="auto">
                    {o.winningBidder}
                  </dd>
                </div>
              )}
              {data.priceGapPct !== null && (
                <div>
                  <dt className="text-xs text-slate-500">Our price compared with the winner</dt>
                  <dd className="text-sm text-slate-900">
                    {Number(data.priceGapPct) > 0 ? `${data.priceGapPct}% higher` : `${data.priceGapPct.replace('-', '')}% lower`}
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
                    {i.message}
                  </li>
                ))}
              </ul>
            )}
            {!o.saved && <p className="text-sm text-slate-600">No result recorded yet.</p>}
          </>
        )}
      </Card>
    </div>
  );
}
