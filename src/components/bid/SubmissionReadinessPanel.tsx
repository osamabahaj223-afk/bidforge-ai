'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import type { StandardTerm } from '@/lib/saudi-tender/catalogue';
import { CATEGORY_LABELS, type RequirementCategory } from '@/lib/saudi-tender/catalogue';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import type { ChecklistItemState, EvaluatedItem, ItemStatus, ReadinessIssue, ReadinessResult, SubmissionProfile } from '@/lib/saudi-tender/readiness';
import { Alert } from '../ui/Alert';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { CheckboxField, SelectField, TextAreaField, TextField } from '../ui/FormField';
import { useI18n } from '@/lib/i18n';
import { ArabicTitle } from '@/components/ui/ArabicTitle';
import { isCompanyDocument } from '@/lib/company-documents';

interface ProfileView extends SubmissionProfile {
  notes: string;
  saved: boolean;
  updatedAt: string | null;
}

interface Payload {
  profile: ProfileView;
  readiness: ReadinessResult;
  today: string;
  pricesRedacted?: boolean;
  companyProfile?: { id: string; name: string } | null;
  checkDocumentExpiry?: boolean;
}

/**
 * Says where a checklist item's state comes from. Company documents are saved once in the company
 * profile and used by every tender; the Arabic text item is met when the offer is written in Arabic.
 */
export function ItemSourceBadge({ itemKey, state }: { itemKey: string; state: ChecklistItemState }) {
  const { tr } = useI18n();
  if (state.source === 'company_profile') return <Badge tone="brand">{tr('From company profile')}</Badge>;
  if (state.source === 'bid_language') return <Badge tone="success">{tr('Met by the offer language')}</Badge>;
  if (isCompanyDocument(itemKey) && state.status !== 'not_applicable') return <Badge tone="neutral">{tr('Not in company profile yet')}</Badge>;
  return null;
}

/** Guidance under a company document: where to keep it so it is entered once. */
export function CompanyDocumentHint({ itemKey, state }: { itemKey: string; state: ChecklistItemState }) {
  const { tr } = useI18n();
  if (!isCompanyDocument(itemKey)) return null;
  return (
    <p className="mt-2 text-xs text-slate-600">
      {state.source === 'company_profile'
        ? tr('Saved once in the company profile and used for every tender. Change it in Admin, Company profiles. Here you can only mark it not needed for this tender.')
        : tr('Save this document once in the company profile (Admin, Company profiles) and every tender will use it.')}{' '}
      <a href="/admin" className="underline underline-offset-2 hover:text-slate-900">
        {tr('Open company profiles')}
      </a>
    </p>
  );
}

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

const APPLICABILITY_LABELS: Record<EvaluatedItem['applicability'], string> = {
  mandatory: 'Required',
  recommended: 'Usually requested',
  not_applicable: 'Not usually needed',
};

const CATEGORY_ORDER: RequirementCategory[] = [
  'company_documents',
  'bid_documents',
  'guarantees',
  'local_content',
  'language_and_format',
];

const PROFILE_FLAGS: Array<{ key: keyof SubmissionProfile; label: string; hint: string }> = [
  { key: 'isLocalSme', label: 'We are a local SME', hint: 'Exempt from the initial guarantee in government tenders; price preference may apply.' },
  { key: 'isForeignLicensed', label: 'We operate under a foreign investment licence', hint: 'Adds the MISA licence to the list.' },
  { key: 'requiresClassification', label: 'The tender asks for a contractor classification', hint: 'Adds the classification certificate.' },
  { key: 'isContractingWorks', label: 'This is a contracting (works) tender', hint: 'Adds Saudi Contractors Authority membership.' },
  { key: 'isEngineeringServices', label: 'This includes engineering or consulting services', hint: 'Adds Saudi Council of Engineers registration.' },
  { key: 'localContentRequired', label: 'The tender sets a local content requirement', hint: 'Adds local content target and baseline items.' },
  { key: 'includesSupplyItems', label: 'The offer includes supplied products', hint: 'Adds the national products share item.' },
];

function money(value: string | null, hidden = false): string {
  if (hidden) return 'hidden for your role';
  if (!value) return '—';
  const [whole, frac] = value.split('.');
  return `SAR ${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? `.${frac}` : ''}`;
}

function severityTone(s: ReadinessIssue['severity']): 'danger' | 'warning' | 'info' {
  return s === 'blocker' ? 'danger' : s === 'warning' ? 'warning' : 'info';
}


export function ItemEditor({
  item,
  canEdit,
  onSave,
  statusLabels = STATUS_LABELS,
  statuses,
}: {
  item: Pick<EvaluatedItem, 'state'> & { category?: string; checkExpiry?: boolean; key?: string };
  canEdit: boolean;
  onSave: (next: EvaluatedItem['state']) => Promise<string | null>;
  /** Labels for the status list; the company profile says "On file" where a bid says "Ready". */
  statusLabels?: Record<ItemStatus, string>;
  /** Statuses offered, in order. All of them when left out. */
  statuses?: readonly ItemStatus[];
}) {
  const { tr, lang } = useI18n();
  const fromProfile = item.state.source === 'company_profile';
  const showDates =
    !fromProfile &&
    (item.category ? item.category === 'company_documents' : Boolean(item.checkExpiry && item.key !== 'gulf.bid_bond'));
  // A company document taken from the profile can only be switched off for this tender here.
  const offered: readonly ItemStatus[] = fromProfile ? [item.state.status, 'not_applicable'] : (statuses ?? (Object.keys(STATUS_LABELS) as ItemStatus[]));
  const [draft, setDraft] = useState(item.state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setDraft(item.state), [item.state]);

  const dirty =
    draft.status !== item.state.status ||
    draft.referenceNo !== item.state.referenceNo ||
    (draft.issueDate ?? '') !== (item.state.issueDate ?? '') ||
    (draft.expiryDate ?? '') !== (item.state.expiryDate ?? '') ||
    draft.notes !== item.state.notes;

  async function save() {
    setBusy(true);
    setError(null);
    // "Use the company profile" clears the bid's own status so the profile applies again.
    const next = fromProfile && draft.status !== 'not_applicable' ? { ...item.state, status: 'pending' as const } : draft;
    const err = await onSave(next);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <SelectField
        label={tr('Status')}
        value={draft.status}
        disabled={!canEdit}
        onChange={(e) => setDraft({ ...draft, status: e.target.value as ItemStatus })}
      >
        {[...new Set(offered)].map((s) => (
          <option key={s} value={s}>
            {fromProfile && s !== 'not_applicable' ? tr('Use the company profile') : fromProfile ? tr('Not needed for this tender') : tr(statusLabels[s])}
          </option>
        ))}
      </SelectField>
      <TextField
        label={tr('Reference or certificate number')}
        value={draft.referenceNo}
        maxLength={200}
        disabled={!canEdit || fromProfile}
        onChange={(e) => setDraft({ ...draft, referenceNo: e.target.value })}
      />
      {showDates && (
        <>
          <TextField
            label={tr('Issue date (optional)')}
            type="date"
            value={draft.issueDate ?? ''}
            disabled={!canEdit}
            hint={draft.issueDate ? formatDualDate(draft.issueDate, lang) : undefined}
            onChange={(e) => setDraft({ ...draft, issueDate: e.target.value || null })}
          />
          <TextField
            label={tr('Expiry date (optional)')}
            type="date"
            value={draft.expiryDate ?? ''}
            disabled={!canEdit}
            hint={draft.expiryDate ? formatDualDate(draft.expiryDate, lang) : undefined}
            onChange={(e) => setDraft({ ...draft, expiryDate: e.target.value || null })}
          />
        </>
      )}
      <TextAreaField
        label={tr('Notes')}
        wrapperClassName="sm:col-span-2"
        rows={2}
        maxLength={2000}
        value={draft.notes}
        disabled={!canEdit || fromProfile}
        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
      />
      {error && (
        <p role="alert" className="sm:col-span-2 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      {canEdit && (
        <div className="sm:col-span-2 flex justify-end">
          <Button size="sm" variant="primary" loading={busy} disabled={!dirty} onClick={() => void save()}>
            {tr('Save item')}
          </Button>
        </div>
      )}
    </div>
  );
}

function ItemRow({
  item,
  canEdit,
  onSave,
}: {
  item: EvaluatedItem;
  canEdit: boolean;
  onSave: (next: EvaluatedItem['state']) => Promise<string | null>;
}) {
  const { tr, bi, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const blocker = item.issues.find((i) => i.severity === 'blocker');
  const warning = item.issues.find((i) => i.severity === 'warning');
  const panelId = `submission-item-${item.key}`;

  return (
    <li id={`submission-item-row-${item.key}`} className="border-t border-line first:border-t-0 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-start">
          <div className="text-sm font-medium text-slate-900">{bi(item.titleEn, item.titleAr)}</div>
          <ArabicTitle>{item.titleAr}</ArabicTitle>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge tone={item.applicability === 'mandatory' ? 'brand' : 'neutral'}>
              {item.optional ? tr('Optional') : tr(APPLICABILITY_LABELS[item.applicability])}
            </Badge>
            <Badge tone={STATUS_TONES[item.state.status]} dot>
              {tr(STATUS_LABELS[item.state.status])}
            </Badge>
            <ItemSourceBadge itemKey={item.key} state={item.state} />
            {item.effectiveExpiry && <Badge tone="neutral">{tr('Valid to')} {formatDualDate(item.effectiveExpiry, lang)}</Badge>}
            {item.mentionedInTender.length > 0 && (
              <Badge tone="brand">
                {tr('In tender:')} {item.mentionedInTender[0]!.fileName} {tr('p.')}{item.mentionedInTender[0]!.page}
              </Badge>
            )}
          </div>
          {(blocker ?? warning) && (
            <p className={`mt-1.5 text-xs font-medium ${blocker ? 'text-red-700' : 'text-amber-700'}`}>{tr((blocker ?? warning)!.message)}</p>
          )}
        </div>
        <Button
          size="sm"
          variant={blocker ?? warning ? 'secondary' : 'ghost'}
          aria-expanded={open}
          aria-controls={panelId}
          data-item-toggle={item.key}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? tr('Close') : !canEdit ? tr('Details') : blocker || warning ? tr('Resolve') : tr('Update')}
        </Button>
      </div>
      {open && (
        <div id={panelId} className="mt-2 rounded-lg bg-slate-50 p-3">
          <p className="text-[13px] text-slate-700">{item.guidance}</p>
          {item.issuedBy && <p className="mt-1 text-xs text-slate-500">{tr('Issued by:')} {item.issuedBy}</p>}
          <ul className="mt-1 text-xs text-slate-500 list-disc ps-5">
            {item.sources.map((s) => (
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
          <CompanyDocumentHint itemKey={item.key} state={item.state} />
          <ItemEditor item={item} canEdit={canEdit} onSave={onSave} />
        </div>
      )}
    </li>
  );
}

function TermsTable({ terms }: { terms: readonly StandardTerm[] }) {
  const { tr, bi } = useI18n();
  if (terms.length === 0) return null;
  return (
    <details className="rounded-lg border border-line p-3">
      <summary className="cursor-pointer text-sm font-medium text-slate-900">{tr('Standard terms under this law (')}{terms.length})</summary>
      <dl className="mt-3 space-y-3">
        {terms.map((t) => (
          <div key={t.key}>
            <dt className="text-[13px] font-medium text-slate-900">
              {bi(t.labelEn, t.labelAr)}
              <ArabicTitle>{t.labelAr}</ArabicTitle>
            </dt>
            <dd className="text-[13px] text-slate-700">
              {t.value}
              <span className="block text-xs text-slate-500">
                {t.source.url ? (
                  <a href={t.source.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    {t.source.citation}
                  </a>
                ) : (
                  t.source.citation
                )}
                {t.verification === 'requires_authorized_review' && tr(' · Requires authorized review')}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function SubmissionReadinessPanel({ bidId, canEdit }: { bidId: string; canEdit: boolean }) {
  const { tr, bi, lang } = useI18n();
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profileDraft, setProfileDraft] = useState<ProfileView | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [showProfile, setShowProfile] = useState(false);

  const apply = useCallback((json: Payload) => {
    setData(json);
    setProfileDraft(json.profile);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/submission-readiness`);
      if (!res.ok) {
        setLoadError(tr('The submission checklist could not be loaded.'));
        return;
      }
      apply((await res.json()) as Payload);
      setLoadError(null);
    } catch {
      setLoadError(tr('The submission checklist could not be loaded.'));
    }
  }, [bidId, apply, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveItem = useCallback(
    async (state: EvaluatedItem['state']): Promise<string | null> => {
      const res = await fetch(`/api/bids/${bidId}/submission-readiness`, {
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
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string; details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] } } | null;
        const first = json?.details?.formErrors?.[0] ?? Object.values(json?.details?.fieldErrors ?? {})[0]?.[0];
        return first ?? json?.error ?? 'The item could not be saved.';
      }
      apply((await res.json()) as Payload);
      return null;
    },
    [bidId, apply]
  );

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profileDraft) return;
    setProfileBusy(true);
    setProfileError(null);
    try {
      const { saved: _saved, updatedAt: _updatedAt, ...body } = profileDraft;
      void _saved;
      void _updatedAt;
      const res = await fetch(`/api/bids/${bidId}/submission-readiness`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setProfileError(tr('Check the tender details: one of the values is not valid.'));
        return;
      }
      apply((await res.json()) as Payload);
      setShowProfile(false);
    } finally {
      setProfileBusy(false);
    }
  }

  const grouped = useMemo(() => {
    const items = data?.readiness.items ?? [];
    return CATEGORY_ORDER.map((cat) => ({
      cat,
      items: items
        .filter((i) => i.category === cat)
        .sort((a, b) => {
          const rank = { mandatory: 0, recommended: 1, not_applicable: 2 } as const;
          return rank[a.applicability] - rank[b.applicability];
        }),
    })).filter((g) => g.items.length > 0);
  }, [data]);

  if (loadError) {
    return (
      <Card>
        <Alert tone="danger">{loadError}</Alert>
      </Card>
    );
  }
  if (!data || !profileDraft) {
    return (
      <Card>
        <p className="text-sm text-slate-500">{tr('Loading the submission checklist…')}</p>
      </Card>
    );
  }

  const r = data.readiness;
  const hidden = data.pricesRedacted === true;
  const generalIssues = r.issues.filter((i) => !i.itemKey);
  const blockers = r.counts.blockers;

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<ClipboardCheck className="w-4 h-4" aria-hidden="true" />}
        title={
          <>
            {tr('Saudi submission readiness')}
            <ArabicTitle>جاهزية تقديم العرض</ArabicTitle>
          </>
        }
        description={tr('Company documents, guarantees and bid files that Saudi buyers ask for, checked against the bid opening date.')}
        actions={
          <>
            <Badge tone={blockers > 0 ? 'danger' : r.readinessPct === 100 ? 'success' : 'warning'}>
              {r.counts.readyMandatory} {tr('of')} {r.counts.mandatory} {tr('required items ready')}
            </Badge>
            {blockers > 0 && (
              <>
                <Badge tone="danger">{blockers} {tr('to fix')}</Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const first =
                      r.items.find((i) => i.issues.some((iss) => iss.severity === 'blocker')) ??
                      r.items.find((i) => i.applicability === 'mandatory' && i.state.status !== 'ready');
                    if (!first) return;
                    const row = document.getElementById(`submission-item-row-${first.key}`);
                    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    const btn = row?.querySelector<HTMLButtonElement>(`[data-item-toggle="${first.key}"]`);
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-start">
        <div className="rounded-lg border border-line p-3">
          <div className="text-xs text-slate-500">{tr('Bid opening')}</div>
          <div className="text-sm font-medium text-slate-900">{r.keyDates.openingDateDisplay ?? tr('Not set')}</div>
          {r.keyDates.daysToOpening !== null && r.keyDates.daysToOpening >= 0 && (
            <div className="text-xs text-slate-500">{r.keyDates.daysToOpening} {tr('days from today')}</div>
          )}
        </div>
        <div className="rounded-lg border border-line p-3">
          <div className="text-xs text-slate-500">{tr('Offer must stay valid until')}</div>
          <div className="text-sm font-medium text-slate-900">{r.keyDates.offerValidUntilDisplay ?? '—'}</div>
          {r.keyDates.offerValidityApproximate && (
            <div className="text-xs text-slate-500">{tr('Counts Friday and Saturday as weekend only; add official holidays.')}</div>
          )}
        </div>
        <div className="rounded-lg border border-line p-3">
          <div className="text-xs text-slate-500">{tr('Guarantees')}{r.sector === 'private' ? tr(' (if the RFP asks)') : ''}</div>
          <div className="text-sm text-slate-900">
            {tr('Initial:')} {r.guarantees.initialRequired ? `${money(r.guarantees.initialAmountSar, hidden)} (${r.guarantees.initialPct}%)` : tr('not required')}
          </div>
          <div className="text-sm text-slate-900">
            {tr('Final:')} {r.sector === 'private' ? '—' : `${money(r.guarantees.finalAmountSar, hidden)} (${r.guarantees.finalPct}%)`}
          </div>
          {r.keyDates.initialGuaranteeMinExpiryDisplay && (
            <div className="text-xs text-slate-500">{tr('Initial guarantee valid to at least')} {r.keyDates.initialGuaranteeMinExpiryDisplay}</div>
          )}
          {r.twoFilesRequired && <div className="text-xs text-slate-500">{tr('Separate technical and financial files required.')}</div>}
        </div>
      </div>

      <p className="text-xs text-slate-600 text-start">
        {data.companyProfile
          ? tr('Company documents come from the company profile “{0}”, saved once for every tender.', data.companyProfile.name)
          : tr('Add a company profile in Admin to save company documents once for every tender.')}{' '}
        {data.checkDocumentExpiry === false && tr('Expiry dates are optional for now, so no expiry warnings are shown.')}
      </p>

      {generalIssues.map((issue, idx) => (
        <Alert key={idx} tone={severityTone(issue.severity)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{tr(issue.message)}</span>
            {canEdit && (
              <Button
                size="sm"
                variant="link"
                className="shrink-0"
                onClick={() => {
                  setShowProfile(true);
                  document.getElementById('submission-profile-box')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
              >
                {tr('Resolve →')}
              </Button>
            )}
          </div>
        </Alert>
      ))}

      <div id="submission-profile-box" className="rounded-lg border border-line p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-slate-700 text-start">
            {r.sector === 'government' ? tr('Government tender') : tr('Private sector tender')} ·{' '}
            {r.regime === 'gtpl_1440' ? tr('Tenders law 1440H (M/128)') : tr('Tenders law 1448H (M/76)')}
            {!data.profile.saved && <span className="text-slate-500"> {tr('· defaults, not saved yet')}</span>}
          </div>
          <Button size="sm" variant="secondary" aria-expanded={showProfile} onClick={() => setShowProfile((v) => !v)}>
            {showProfile ? tr('Close tender details') : canEdit ? tr('Edit tender details') : tr('Tender details')}
          </Button>
        </div>
        {showProfile && (
          <form onSubmit={saveProfile} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField
              label={tr('Buyer')}
              value={profileDraft.sector}
              disabled={!canEdit}
              onChange={(e) => setProfileDraft({ ...profileDraft, sector: e.target.value as ProfileView['sector'] })}
            >
              <option value="government">{tr('Government entity (Etimad)')}</option>
              <option value="private">{tr('Saudi Aramco or private company')}</option>
            </SelectField>
            <SelectField
              label={tr('Law the tender booklet cites')}
              value={profileDraft.regime}
              disabled={!canEdit}
              hint={r.suggestedRegime !== profileDraft.regime ? tr('The announcement date suggests the other law; check the booklet.') : undefined}
              onChange={(e) => setProfileDraft({ ...profileDraft, regime: e.target.value as ProfileView['regime'] })}
            >
              <option value="gtpl_1440">{tr('Government Tenders and Procurement Law 1440H (M/128)')}</option>
              <option value="gtpl_1448">{tr('Government Tenders and Procurement Law 1448H (M/76)')}</option>
            </SelectField>
            <TextField
              label={tr('Announcement date')}
              type="date"
              value={profileDraft.announcementDate ?? ''}
              disabled={!canEdit}
              hint={formatDualDate(profileDraft.announcementDate, lang) ?? undefined}
              onChange={(e) => setProfileDraft({ ...profileDraft, announcementDate: e.target.value || null })}
            />
            <TextField
              label={tr('Bid opening date')}
              type="date"
              value={profileDraft.openingDate ?? ''}
              disabled={!canEdit}
              hint={formatDualDate(profileDraft.openingDate, lang) ?? undefined}
              onChange={(e) => setProfileDraft({ ...profileDraft, openingDate: e.target.value || null })}
            />
            <TextField
              label={tr('Offer value including VAT (SAR)')}
              inputMode="decimal"
              value={profileDraft.offerValueSar ?? ''}
              disabled={!canEdit || hidden}
              hint={hidden ? tr('Hidden for your role. Someone who can see prices enters it.') : undefined}
              onChange={(e) => setProfileDraft({ ...profileDraft, offerValueSar: e.target.value || null })}
            />
            <TextField
              label={tr('Initial guarantee (%)')}
              inputMode="decimal"
              value={profileDraft.initialGuaranteePct}
              disabled={!canEdit}
              hint={tr('Use the percentage in the tender booklet (1% to 2%).')}
              onChange={(e) => setProfileDraft({ ...profileDraft, initialGuaranteePct: e.target.value })}
            />
            <fieldset className="sm:col-span-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <legend className="text-[13px] font-medium text-slate-800 mb-1.5">{tr('What applies to this tender')}</legend>
              {PROFILE_FLAGS.map((f) => (
                <CheckboxField
                  key={f.key}
                  label={tr(f.label)}
                  hint={tr(f.hint)}
                  checked={Boolean(profileDraft[f.key])}
                  disabled={!canEdit}
                  onChange={(e) => setProfileDraft({ ...profileDraft, [f.key]: e.target.checked })}
                />
              ))}
            </fieldset>
            <TextAreaField
              label={tr('Notes')}
              wrapperClassName="sm:col-span-2"
              rows={2}
              maxLength={4000}
              value={profileDraft.notes}
              disabled={!canEdit}
              onChange={(e) => setProfileDraft({ ...profileDraft, notes: e.target.value })}
            />
            {profileError && (
              <p role="alert" className="sm:col-span-2 text-xs font-medium text-red-700">
                {profileError}
              </p>
            )}
            {canEdit && (
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" variant="primary" size="sm" loading={profileBusy}>
                  {tr('Save tender details')}
                </Button>
              </div>
            )}
          </form>
        )}
      </div>

      {grouped.map((g) => (
        <section key={g.cat} aria-labelledby={`submission-cat-${g.cat}`}>
          <h3 id={`submission-cat-${g.cat}`} className="text-sm font-semibold text-slate-900 text-start">
            {bi(CATEGORY_LABELS[g.cat].en, CATEGORY_LABELS[g.cat].ar)}
            <ArabicTitle>{CATEGORY_LABELS[g.cat].ar}</ArabicTitle>
          </h3>
          <ul className="mt-1">
            {g.items.map((item) => (
              <ItemRow key={item.key} item={item} canEdit={canEdit} onSave={saveItem} />
            ))}
          </ul>
        </section>
      ))}

      <TermsTable terms={r.terms} />

      <Alert tone="info">{tr(r.disclaimer)}</Alert>
    </Card>
  );
}
