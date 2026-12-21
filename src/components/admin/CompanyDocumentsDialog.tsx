'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from '../ui/Alert';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { CheckboxField } from '../ui/FormField';
import { ItemEditor } from '../bid/SubmissionReadinessPanel';
import { ArabicTitle } from '@/components/ui/ArabicTitle';
import type { CompanyDocumentDef } from '@/lib/company-documents';
import { COUNTRIES, type CountryCode } from '@/lib/gulf-tender/countries';
import type { ChecklistItemState, ItemStatus } from '@/lib/saudi-tender/readiness';
import { formatDualDate } from '@/lib/saudi-tender/dates';
import { useI18n } from '@/lib/i18n';

interface Payload {
  profile: { id: string; name: string; checkDocumentExpiry: boolean };
  definitions: CompanyDocumentDef[];
  documents: ChecklistItemState[];
}

/** In the company profile a document is either on file, being obtained or renewed, missing, or not relevant. */
const PROFILE_STATUS_LABELS: Record<ItemStatus, string> = {
  ready: 'On file',
  in_progress: 'Being obtained or renewed',
  pending: 'Not on file',
  not_applicable: 'Not relevant to our company',
};

const PROFILE_STATUS_TONES: Record<ItemStatus, Tone> = {
  ready: 'success',
  in_progress: 'warning',
  pending: 'neutral',
  not_applicable: 'neutral',
};

const PROFILE_STATUSES: readonly ItemStatus[] = ['ready', 'in_progress', 'pending', 'not_applicable'];

function emptyState(itemKey: string): ChecklistItemState {
  return { itemKey, status: 'pending', referenceNo: '', issueDate: null, expiryDate: null, notes: '' };
}

function DocumentRow({
  def,
  state,
  canEdit,
  onSave,
}: {
  def: CompanyDocumentDef;
  state: ChecklistItemState;
  canEdit: boolean;
  onSave: (next: ChecklistItemState) => Promise<string | null>;
}) {
  const { tr, bi, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const panelId = `company-doc-${def.key}`;
  return (
    <li className="border-t border-line first:border-t-0 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-start">
          <div className="text-sm font-medium text-slate-900">{bi(def.titleEn, def.titleAr)}</div>
          <ArabicTitle>{def.titleAr}</ArabicTitle>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge tone={PROFILE_STATUS_TONES[state.status]} dot>
              {tr(PROFILE_STATUS_LABELS[state.status])}
            </Badge>
            {state.referenceNo && <Badge tone="neutral">{state.referenceNo}</Badge>}
            {state.expiryDate && (
              <Badge tone="neutral">
                {tr('Valid to')} {formatDualDate(state.expiryDate, lang)}
              </Badge>
            )}
          </div>
        </div>
        <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
          {open ? tr('Close') : canEdit ? tr('Update') : tr('Details')}
        </Button>
      </div>
      {open && (
        <div id={panelId} className="mt-2 rounded-lg bg-slate-50 p-3">
          <p className="text-[13px] text-slate-700">{def.guidance}</p>
          {def.issuedBy && (
            <p className="mt-1 text-xs text-slate-500">
              {tr('Issued by:')} {def.issuedBy}
            </p>
          )}
          <ItemEditor
            item={{ state, category: 'company_documents' }}
            canEdit={canEdit}
            onSave={onSave}
            statusLabels={PROFILE_STATUS_LABELS}
            statuses={PROFILE_STATUSES}
          />
        </div>
      )}
    </li>
  );
}

/**
 * Company documents of one company profile. They are entered once here and every tender of the
 * company uses them, so the tender checklist no longer asks for them one tender at a time.
 */
export function CompanyDocumentsDialog({
  profileId,
  open,
  canEdit,
  onClose,
}: {
  profileId: string;
  open: boolean;
  canEdit: boolean;
  onClose: () => void;
}) {
  const { tr, bi } = useI18n();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingSetting, setSavingSetting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/company-profiles/${profileId}/documents`);
      if (!res.ok) {
        setError(tr('The company documents could not be loaded.'));
        return;
      }
      setData((await res.json()) as Payload);
      setError(null);
    } catch {
      setError(tr('The company documents could not be loaded.'));
    }
  }, [profileId, tr]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const save = useCallback(
    async (state: ChecklistItemState): Promise<string | null> => {
      const res = await fetch(`/api/admin/company-profiles/${profileId}/documents`, {
        method: 'PUT',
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
        return json?.details?.formErrors?.[0] ?? Object.values(json?.details?.fieldErrors ?? {})[0]?.[0] ?? json?.error ?? 'The document could not be saved.';
      }
      setData((await res.json()) as Payload);
      return null;
    },
    [profileId]
  );

  async function toggleExpiryCheck(on: boolean) {
    setSavingSetting(true);
    try {
      const res = await fetch(`/api/admin/company-profiles/${profileId}/documents`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkDocumentExpiry: on }),
      });
      if (res.ok) setData((await res.json()) as Payload);
      else setError(tr('The setting could not be saved.'));
    } finally {
      setSavingSetting(false);
    }
  }

  const groups = useMemo(() => {
    const defs = data?.definitions ?? [];
    const saudi = defs.filter((d) => d.countries.includes('SA'));
    const others = (Object.keys(COUNTRIES) as CountryCode[])
      .filter((c) => c !== 'SA')
      .map((c) => ({ code: c, defs: defs.filter((d) => d.countries.includes(c) && !d.countries.includes('SA')) }))
      .filter((g) => g.defs.length > 0);
    return { saudi, others };
  }, [data]);

  const byKey = useMemo(() => new Map((data?.documents ?? []).map((d) => [d.itemKey, d])), [data]);
  const onFile = (data?.documents ?? []).filter((d) => d.status === 'ready').length;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={tr('Company documents')}
      description={tr('Enter each document once. Every tender of this company uses them, so tenders no longer ask for them one by one.')}
      size="lg"
      footer={<Button onClick={onClose}>{tr('Close')}</Button>}
    >
      {error && <Alert tone="danger">{error}</Alert>}
      {!data ? (
        <p className="text-sm text-slate-500">{tr('Loading company documents…')}</p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-700">
              {data.profile.name} · {tr('{0} on file', String(onFile))}
            </p>
          </div>
          <div className="rounded-lg border border-line p-3">
            <CheckboxField
              checked={data.profile.checkDocumentExpiry}
              disabled={!canEdit || savingSetting}
              onChange={(e) => void toggleExpiryCheck(e.target.checked)}
              label={tr('Check expiry dates against the bid opening date')}
              hint={tr('Off for now: expiry dates are optional and no expiry warnings are shown. Turn it on when you want BidForge to warn you before a document runs out.')}
            />
          </div>

          <section aria-labelledby="company-docs-sa">
            <h3 id="company-docs-sa" className="text-sm font-semibold text-slate-900 text-start">
              {bi('Saudi Arabia', 'المملكة العربية السعودية')}
              <ArabicTitle>المملكة العربية السعودية</ArabicTitle>
            </h3>
            <ul className="mt-1">
              {groups.saudi.map((def) => (
                <DocumentRow key={def.key} def={def} state={byKey.get(def.key) ?? emptyState(def.key)} canEdit={canEdit} onSave={save} />
              ))}
            </ul>
          </section>

          {groups.others.length > 0 && (
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium text-slate-900">{tr('Other Gulf countries')}</summary>
              {groups.others.map((g) => (
                <section key={g.code} className="mt-3" aria-labelledby={`company-docs-${g.code}`}>
                  <h4 id={`company-docs-${g.code}`} className="text-[13px] font-semibold text-slate-800 text-start">
                    {bi(COUNTRIES[g.code].nameEn, COUNTRIES[g.code].nameAr)}
                  </h4>
                  <ul className="mt-1">
                    {g.defs.map((def) => (
                      <DocumentRow key={def.key} def={def} state={byKey.get(def.key) ?? emptyState(def.key)} canEdit={canEdit} onSave={save} />
                    ))}
                  </ul>
                </section>
              ))}
            </details>
          )}
        </div>
      )}
    </Dialog>
  );
}
