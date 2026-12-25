'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FileLock2, Scale } from 'lucide-react';
import { COUNTRIES, COUNTRY_CODES, type CountryCode, type Envelope } from '@/lib/gulf-tender/countries';
import type { EnvelopeDocumentView, EnvelopeResult, GulfTenderSettings } from '@/lib/gulf-tender/envelopes';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import type { ChecklistItemState, ItemStatus, ReadinessIssue } from '@/lib/saudi-tender/readiness';
import { Alert } from '../ui/Alert';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { SelectField, TextField } from '../ui/FormField';
import { CompanyDocumentHint, ItemEditor, ItemSourceBadge, SubmissionReadinessPanel } from './SubmissionReadinessPanel';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from '@/components/ui/ArabicTitle';

interface Payload {
  country: CountryCode;
  settings: GulfTenderSettings;
  result: EnvelopeResult;
  pricesRedacted: boolean;
  today: string;
}

const ENVELOPE_TITLES: Record<Envelope, { en: string; ar: string; description: string }> = {
  technical: {
    en: 'Technical envelope',
    ar: 'المظروف الفني',
    description: 'Qualification documents and the technical proposal. No prices may appear here.',
  },
  commercial: {
    en: 'Commercial envelope',
    ar: 'المظروف المالي',
    description: 'Bid letter, priced schedule, bid bond and commercial terms.',
  },
};

const STATUS_LABELS: Record<ItemStatus, string> = {
  pending: 'Not started',
  in_progress: 'In progress',
  ready: 'Ready',
  not_applicable: 'Not applicable',
};

const STATUS_TONES: Record<ItemStatus, Tone> = {
  pending: 'neutral',
  in_progress: 'warning',
  ready: 'success',
  not_applicable: 'neutral',
};

const REQUIRED_LABELS: Record<EnvelopeDocumentView['required'], string> = {
  mandatory: 'Required',
  recommended: 'Usually requested',
  not_applicable: 'Not usually needed',
};

function severityTone(s: ReadinessIssue['severity']): 'danger' | 'warning' | 'info' {
  return s === 'blocker' ? 'danger' : s === 'warning' ? 'warning' : 'info';
}


function formatAmount(value: string | null, currency: string): string {
  if (!value) return '—';
  const [whole, frac] = value.split('.');
  return `${currency} ${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? `.${frac}` : ''}`;
}

async function errorFrom(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => null)) as {
    error?: string;
    details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] };
  } | null;
  return json?.details?.formErrors?.[0] ?? Object.values(json?.details?.fieldErrors ?? {})[0]?.[0] ?? json?.error ?? fallback;
}

function useEnvelopes(bidId: string) {
  const { tr } = useI18n();
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/envelopes`);
      if (!res.ok) {
        setLoadError(tr('The envelope checklist could not be loaded.'));
        return;
      }
      setData((await res.json()) as Payload);
      setLoadError(null);
    } catch {
      setLoadError(tr('The envelope checklist could not be loaded.'));
    }
  }, [bidId, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveItem = useCallback(
    async (state: ChecklistItemState): Promise<string | null> => {
      try {
        const res = await fetch(`/api/bids/${bidId}/envelopes`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemKey: state.itemKey,
            status: state.status,
            referenceNo: state.referenceNo,
            issueDate: state.issueDate,
            expiryDate: state.expiryDate,
            notes: state.notes,
          }),
        });
        if (!res.ok) return errorFrom(res, 'The document could not be saved.');
        setData((await res.json()) as Payload);
        return null;
      } catch {
        return 'The document could not be saved. Check your connection and try again.';
      }
    },
    [bidId]
  );

  const saveSettings = useCallback(
    async (country: CountryCode, settings: GulfTenderSettings): Promise<string | null> => {
      try {
        const res = await fetch(`/api/bids/${bidId}/envelopes`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ country, ...settings }),
        });
        if (!res.ok) return errorFrom(res, 'The tender details could not be saved.');
        setData((await res.json()) as Payload);
        return null;
      } catch {
        return 'The tender details could not be saved. Check your connection and try again.';
      }
    },
    [bidId]
  );

  return { data, loadError, saveItem, saveSettings, reload: load };
}

function DocumentRow({
  doc,
  canEdit,
  onSave,
}: {
  doc: EnvelopeDocumentView;
  canEdit: boolean;
  onSave: (next: ChecklistItemState) => Promise<string | null>;
}) {
  const { tr, bi, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const blocker = doc.issues.find((i) => i.severity === 'blocker');
  const warning = doc.issues.find((i) => i.severity === 'warning');
  const panelId = `envelope-doc-${doc.key.replace(/[^a-z0-9_-]/gi, '-')}`;
  return (
    <li id={`envelope-doc-row-${doc.key}`} className="border-t border-line first:border-t-0 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-start">
          <div className="text-sm font-medium text-slate-900">{bi(doc.titleEn, doc.titleAr)}</div>
          <ArabicTitle>{doc.titleAr}</ArabicTitle>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge tone={doc.required === 'mandatory' ? 'brand' : 'neutral'}>{tr(REQUIRED_LABELS[doc.required])}</Badge>
            <Badge tone={STATUS_TONES[doc.state.status]} dot>
              {tr(STATUS_LABELS[doc.state.status])}
            </Badge>
            <ItemSourceBadge itemKey={doc.key} state={doc.state} />
            {doc.state.expiryDate && <Badge tone="neutral">{tr('Valid to')} {formatDualDate(doc.state.expiryDate, lang)}</Badge>}
            {doc.mentionedInTender.length > 0 && (
              <Badge tone="brand">
                {tr('In tender:')} {doc.mentionedInTender[0]!.fileName} {tr('p.')}{doc.mentionedInTender[0]!.page}
              </Badge>
            )}
          </div>
          {(blocker ?? warning) && (
            <p className={`mt-1.5 text-xs font-medium ${blocker ? 'text-red-700' : 'text-amber-700'}`}>{tr((blocker ?? warning)!.message)}</p>
          )}
        </div>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={open}
          aria-controls={panelId}
          data-doc-toggle={doc.key}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? tr('Close') : canEdit ? tr('Update') : tr('Details')}
        </Button>
      </div>
      {open && (
        <div id={panelId} className="mt-2 rounded-lg bg-slate-50 p-3">
          <p className="text-[13px] text-slate-700">{doc.guidance}</p>
          {doc.sources.length > 0 && (
            <ul className="mt-1 text-xs text-slate-500 list-disc ps-5">
              {doc.sources.map((s) => (
                <li key={s.citation}>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-slate-800">
                      {s.citation}
                    </a>
                  ) : (
                    s.citation
                  )}{' '}
                  · {s.publisher}
                </li>
              ))}
            </ul>
          )}
          <CompanyDocumentHint itemKey={doc.key} state={doc.state} />
          <ItemEditor item={doc} canEdit={canEdit} onSave={onSave} />
        </div>
      )}
    </li>
  );
}

function SettingsForm({
  data,
  canEdit,
  onSave,
  onDone,
}: {
  data: Payload;
  canEdit: boolean;
  onSave: (country: CountryCode, settings: GulfTenderSettings) => Promise<string | null>;
  onDone: () => void;
}) {
  const { tr, lang } = useI18n();
  const [country, setCountry] = useState<CountryCode>(data.country);
  const [draft, setDraft] = useState<GulfTenderSettings>(data.settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profile = COUNTRIES[country];
  const isSaudi = country === 'SA';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await onSave(country, draft);
    setBusy(false);
    if (err) setError(err);
    else onDone();
  }

  const text = (key: keyof GulfTenderSettings, label: string, hint?: string, priced = false) => (
    <TextField
      label={label}
      inputMode="decimal"
      value={(draft[key] as string | null) ?? ''}
      disabled={!canEdit || (priced && data.pricesRedacted)}
      hint={priced && data.pricesRedacted ? tr('Only roles that price or approve commercially see this.') : hint}
      onChange={(e) => setDraft({ ...draft, [key]: e.target.value || null })}
    />
  );

  return (
    <form onSubmit={submit} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <SelectField
        label={tr('Country of the tender')}
        value={country}
        disabled={!canEdit}
        hint={country === data.country ? `${tr(data.result.country.portal)} · ${tr(data.result.country.lawEn)}` : `${profile.portal} · ${profile.lawEn}`}
        onChange={(e) => setCountry(e.target.value as CountryCode)}
      >
        {COUNTRY_CODES.map((c) => (
          <option key={c} value={c}>
            {COUNTRIES[c].nameEn} ({COUNTRIES[c].currency})
          </option>
        ))}
      </SelectField>
      {isSaudi ? (
        <p className="text-[13px] text-slate-600 text-start sm:col-span-1 self-center">
          {tr('Saudi tender details (law, dates, offer value, guarantee rate) are kept in the Saudi submission readiness checklist in the Review step.')}
        </p>
      ) : (
        <>
          <TextField
            label={tr('Opening date')}
            type="date"
            value={draft.openingDate ?? ''}
            disabled={!canEdit}
            hint={formatDualDate(draft.openingDate, lang) ?? undefined}
            onChange={(e) => setDraft({ ...draft, openingDate: e.target.value || null })}
          />
          <SelectField
            label={tr('Does the tender ask for separate technical and commercial envelopes?')}
            value={draft.tenderRequiresTwoEnvelopes === null ? '' : draft.tenderRequiresTwoEnvelopes ? 'yes' : 'no'}
            disabled={!canEdit}
            onChange={(e) =>
              setDraft({ ...draft, tenderRequiresTwoEnvelopes: e.target.value === '' ? null : e.target.value === 'yes' })
            }
          >
            <option value="">{tr('Not checked yet')}</option>
            <option value="yes">{tr('Yes, two envelopes')}</option>
            <option value="no">{tr('No, one envelope')}</option>
          </SelectField>
          <TextField
            label={tr('Offer validity (days from opening)')}
            inputMode="numeric"
            value={draft.offerValidityDays === null ? '' : String(draft.offerValidityDays)}
            disabled={!canEdit}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10);
              setDraft({ ...draft, offerValidityDays: Number.isFinite(n) ? n : null });
            }}
          />
          {text('offerValue', `Offer value (${profile.currency})`, 'Leave empty to use the estimate total.', true)}
          {text('estimatedValue', `Buyer's estimated value (${profile.currency})`, 'Needed where the bid bond is a share of it.', true)}
          {text('bidBondPct', 'Bid bond rate in the tender (%)')}
          {text('bidBondAmount', `Bid bond amount issued (${profile.currency})`, undefined, true)}
          <TextField
            label={tr('Bid bond valid until')}
            type="date"
            value={draft.bidBondValidUntil ?? ''}
            disabled={!canEdit}
            hint={formatDualDate(draft.bidBondValidUntil, lang) ?? undefined}
            onChange={(e) => setDraft({ ...draft, bidBondValidUntil: e.target.value || null })}
          />
        </>
      )}
      {error && (
        <p role="alert" className="sm:col-span-2 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      {canEdit && (
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" variant="primary" size="sm" loading={busy}>
            {tr('Save tender details')}
          </Button>
        </div>
      )}
    </form>
  );
}

function RulesList({ result }: { result: EnvelopeResult }) {
  const { tr } = useI18n();
  if (result.rules.length === 0) return null;
  return (
    <details className="rounded-lg border border-line p-3">
      <summary className="cursor-pointer text-sm font-medium text-slate-900">
        {tr('Rules read for')} {result.country.nameEn} ({result.rules.length})
      </summary>
      <dl className="mt-3 space-y-3">
        {result.rules.map((r, idx) => (
          <div key={`${r.label}-${idx}`}>
            <dt className="text-[13px] font-medium text-slate-900">{tr(r.label)}</dt>
            <dd className="text-[13px] text-slate-700">
              {r.value}
              <span className="block text-xs text-slate-500">
                {r.source.url ? (
                  <a href={r.source.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    {r.source.citation}
                  </a>
                ) : (
                  r.source.citation
                )}{' '}
                · {r.source.publisher}
                {r.verification === 'requires_authorized_review' && tr(' · Requires authorized review')}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** The checklist of one envelope, shown above the drafting area of the technical or commercial step. */
export function EnvelopePanel({ bidId, envelope, canEdit }: { bidId: string; envelope: Envelope; canEdit: boolean }) {
  const { tr, bi, lang } = useI18n();
  const { data, loadError, saveItem, saveSettings, reload } = useEnvelopes(bidId);
  const [showSettings, setShowSettings] = useState(false);

  if (loadError) {
    return (
      <Card>
        <Alert tone="danger">
          {loadError}{' '}
          <button type="button" className="underline underline-offset-2" onClick={() => void reload()}>
            {tr('Try again')}
          </button>
        </Alert>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card>
        <p className="text-sm text-slate-500">{tr('Loading the envelope checklist…')}</p>
      </Card>
    );
  }

  const r = data.result;
  const view = r[envelope];
  const title = ENVELOPE_TITLES[envelope];
  const generalIssues = view.issues.filter((i) => !i.itemKey || !view.documents.some((d) => d.key === i.itemKey && d.issues.includes(i)));
  const sharedIssues = envelope === 'commercial' ? r.issues : r.issues.filter((i) => i.itemKey !== 'gulf.bid_bond');

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<FileLock2 className="w-4 h-4" aria-hidden="true" />}
        title={
          <>
            {bi(title.en, title.ar)}
            <ArabicTitle>{title.ar}</ArabicTitle>
          </>
        }
        description={tr(title.description)}
        actions={
          <>
            <Badge tone={view.counts.blockers > 0 ? 'danger' : view.readinessPct === 100 ? 'success' : 'warning'}>
              {view.counts.readyMandatory} {tr('of')} {view.counts.mandatory} {tr('required documents ready')}
            </Badge>
            {view.counts.blockers > 0 && (
              <>
                <Badge tone="danger">{view.counts.blockers} {tr('to fix')}</Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const first = view.documents.find((d) => d.issues.some((iss) => iss.severity === 'blocker'));
                    if (!first) return;
                    const row = document.getElementById(`envelope-doc-row-${first.key}`);
                    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    const btn = row?.querySelector<HTMLButtonElement>(`[data-doc-toggle="${first.key}"]`);
                    if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
                  }}
                >
                  {tr('Fix next →')}
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="rounded-lg border border-line p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-slate-700 text-start">
            <span className="font-medium text-slate-900">{bi(r.country.nameEn, r.country.nameAr)}</span>
            {lang !== 'ar' && (
              <span dir="rtl" lang="ar" className="ms-1 text-slate-500">
                ({r.country.nameAr})
              </span>
            )}{' '}
            · {tr(r.country.portal)} · {tr(r.envelopeModeText)}
            {r.separateEnvelopes === true && <span className="block text-xs text-slate-500">{tr('Separate envelopes apply to this bid.')}</span>}
          </div>
          <Button size="sm" variant="secondary" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>
            {showSettings ? tr('Close tender details') : canEdit ? tr('Country and tender details') : tr('Tender details')}
          </Button>
        </div>
        {showSettings && (
          <SettingsForm data={data} canEdit={canEdit} onSave={saveSettings} onDone={() => setShowSettings(false)} />
        )}
      </div>

      {envelope === 'commercial' && (r.bidBond.pct || r.bidBond.mustRunUntil) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-start">
          <div className="rounded-lg border border-line p-3">
            <div className="text-xs text-slate-500">{tr('Bid bond')}</div>
            <div className="text-sm font-medium text-slate-900">
              {data.pricesRedacted ? tr('Hidden for your role') : formatAmount(r.bidBond.requiredAmount, r.country.currency)}
            </div>
            {r.bidBond.pct && (
              <div className="text-xs text-slate-500">
                {r.bidBond.pct}{tr('% of the')} {r.bidBond.base === 'estimated_value' ? tr('estimated value') : tr('offer value')}
              </div>
            )}
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="text-xs text-slate-500">{tr('Bond must run until at least')}</div>
            <div className="text-sm font-medium text-slate-900">{r.bidBond.mustRunUntilDisplay ?? '—'}</div>
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="text-xs text-slate-500">{tr('Offer valid until')}</div>
            <div className="text-sm font-medium text-slate-900">{formatDualDate(r.offerValidUntil, lang) ?? '—'}</div>
          </div>
        </div>
      )}

      {[...sharedIssues, ...generalIssues].map((issue, idx) => (
        <Alert key={idx} tone={severityTone(issue.severity)}>
          {tr(issue.message)}
        </Alert>
      ))}

      <ul>
        {view.documents.map((doc) => (
          <DocumentRow key={doc.key} doc={doc} canEdit={canEdit} onSave={saveItem} />
        ))}
      </ul>

      <RulesList result={r} />
      <Alert tone="info">{tr(r.disclaimer)}</Alert>
    </Card>
  );
}

/**
 * Both envelopes at a glance for the Review step. For a Saudi tender the full Saudi checklist
 * follows, since it holds the law, dates and guarantee details.
 */
export function EnvelopeOverview({ bidId, canEdit }: { bidId: string; canEdit: boolean }) {
  const { tr, bi } = useI18n();
  const { data, loadError, reload } = useEnvelopes(bidId);
  if (loadError) {
    return (
      <Card>
        <Alert tone="danger">
          {loadError}{' '}
          <button type="button" className="underline underline-offset-2" onClick={() => void reload()}>
            {tr('Try again')}
          </button>
        </Alert>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card>
        <p className="text-sm text-slate-500">{tr('Loading the envelope checklist…')}</p>
      </Card>
    );
  }
  const r = data.result;
  return (
    <div className="space-y-6">
      <Card className="space-y-3">
        <CardHeader
          icon={<Scale className="w-4 h-4" aria-hidden="true" />}
          title={
            <>
              {tr('Envelopes for {0}', bi(r.country.nameEn, r.country.nameAr))}
              <ArabicTitle>المظاريف: {r.country.nameAr}</ArabicTitle>
            </>
          }
          description={`${tr(r.country.portal)}. ${tr(r.envelopeModeText)}`}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-start">
          {(['technical', 'commercial'] as const).map((env) => {
            const v = r[env];
            return (
              <div key={env} className="rounded-lg border border-line p-3">
                <div className="text-sm font-medium text-slate-900">
                  {bi(ENVELOPE_TITLES[env].en, ENVELOPE_TITLES[env].ar)}
                  <ArabicTitle>{ENVELOPE_TITLES[env].ar}</ArabicTitle>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone={v.counts.blockers > 0 ? 'danger' : v.readinessPct === 100 ? 'success' : 'warning'}>
                    {v.counts.readyMandatory} {tr('of')} {v.counts.mandatory} {tr('required ready')}
                  </Badge>
                  {v.counts.blockers > 0 && (
                    <>
                      <Badge tone="danger">{v.counts.blockers} {tr('to fix')}</Badge>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const targetKey = v.issues.find((i) => i.severity === 'blocker')?.itemKey;
                          const row = targetKey ? document.getElementById(`submission-item-row-${targetKey}`) : null;
                          if (row) {
                            row.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            const btn = row.querySelector<HTMLButtonElement>(`[data-item-toggle="${targetKey}"]`);
                            if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
                          }
                        }}
                      >
                        {tr('Go to unfinished →')}
                      </Button>
                    </>
                  )}
                  {v.counts.warnings > 0 && <Badge tone="warning">{v.counts.warnings} {tr('to check')}</Badge>}
                </div>
                {v.issues.find((i) => i.severity === 'blocker') && (
                  <p className="mt-1.5 text-xs font-medium text-red-700">{tr(v.issues.find((i) => i.severity === 'blocker')!.message)}</p>
                )}
              </div>
            );
          })}
        </div>
        {r.country.code !== 'SA' &&
          r.issues.map((issue, idx) => (
            <Alert key={idx} tone={severityTone(issue.severity)}>
              {tr(issue.message)}
            </Alert>
          ))}
      </Card>
      {r.country.code === 'SA' && <SubmissionReadinessPanel bidId={bidId} canEdit={canEdit} />}
    </div>
  );
}
