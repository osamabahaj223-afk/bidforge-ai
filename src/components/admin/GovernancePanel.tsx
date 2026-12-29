'use client';

import React, { useState } from 'react';
import { ClipboardList, Download, SlidersHorizontal } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmDialog, Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { CheckboxField, SelectField, TextAreaField, TextField } from '../ui/FormField';
import { useToast } from '../ui/Toast';
import { apiErrorText, formatDate, formatDateTime, humanize, readJson } from '../ui/cx';
import type { AdminSettingsBundle, DsrRow } from './types';
import { OFFLINE_MESSAGE } from './types';
import { useI18n } from '@/lib/i18n';
import { recordDeadline } from '@/lib/privacy/deadlines';

type DsrType = 'dsr_export' | 'dsr_delete' | 'incident';
type DsrAction = 'fulfil' | 'in_progress' | 'rejected' | 'closed';

const OPEN_STATUSES = new Set(['open', 'in_progress', 'blocked_legal_hold']);

const ACTION_LABEL: Record<DsrAction, string> = {
  fulfil: 'Fulfil now',
  in_progress: 'Mark as in progress',
  rejected: 'Reject',
  closed: 'Close',
};

function fulfilHelp(recordType: string): string {
  return recordType === 'dsr_delete'
    ? 'Erases the account named in the request and anonymises its personal details. This cannot be undone.'
    : 'Collects the personal data held for the account named in the request into a file you can download.';
}

const RECORD_LABEL: Record<string, string> = {
  dsr_export: 'Data subject request: export',
  dsr_delete: 'Data subject request: deletion',
  incident: 'Security or privacy incident',
};

function providerLabel(type: string | undefined): string {
  if (!type || type === 'demo_deterministic') return 'Template engine (no model)';
  if (type === 'local_openai_compatible') return 'Local model (stays on this deployment)';
  if (type === 'openai_compatible') return 'External provider';
  return humanize(type);
}

export function SettingsPanel({
  settings,
  onSaved,
}: {
  settings: AdminSettingsBundle;
  onSaved: (next: AdminSettingsBundle) => Promise<void>;
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const provider = settings.providerConfig;
  const retention = settings.retentionPolicy;
  const [marginFloor, setMarginFloor] = useState<string>(settings.approvalPolicy?.margin_floor_pct ?? '22.00');
  const [killSwitch, setKillSwitch] = useState<boolean>(Boolean(provider?.kill_switch));
  const [legalHold, setLegalHold] = useState<boolean>(Boolean(retention?.legal_hold));
  const [floorError, setFloorError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmKill, setConfirmKill] = useState(false);

  const dirty =
    marginFloor !== (settings.approvalPolicy?.margin_floor_pct ?? '22.00') ||
    killSwitch !== Boolean(provider?.kill_switch) ||
    legalHold !== Boolean(retention?.legal_hold);

  async function save() {
    if (!provider || !retention) return;
    if (!/^\d+(\.\d{1,2})?$/.test(marginFloor) || Number(marginFloor) > 100) {
      setFloorError(tr('Enter a percentage from 0 to 100, like 22.00.'));
      return;
    }
    setFloorError(null);
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approvalPolicy: { marginFloorPct: marginFloor, allowException: true },
          providerConfig: {
            providerType: provider.provider_type,
            modelName: provider.model_name,
            dataRegion: provider.data_region,
            endpointUrl: provider.endpoint_url,
            allowExternalInference: Boolean(provider.allow_external_inference),
            trainingOptOut: Boolean(provider.training_opt_out),
            maxTokensPerRun: Number(provider.max_tokens_per_run),
            killSwitch,
          },
          retentionPolicy: {
            sourceDays: Number(retention.source_days),
            derivedDays: Number(retention.derived_days),
            exportDays: Number(retention.export_days),
            legalHold,
          },
        }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), tr('We couldn’t save the settings.')));
        return;
      }
      toast.success(tr('Settings saved and recorded in the audit trail.'));
      const sRes = await fetch('/api/admin/settings');
      if (sRes.ok) await onSaved((await readJson(sRes)) as unknown as AdminSettingsBundle);
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setSaving(false);
      setConfirmKill(false);
    }
  }

  const turningKillOn = killSwitch && !Boolean(provider?.kill_switch);

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<SlidersHorizontal className="w-4 h-4" aria-hidden="true" />}
        title={tr('Drafting, margin and retention')}
        description={tr('Workspace-wide controls. Every change is recorded in the audit trail.')}
      />

      {!provider || !retention ? (
        <Alert tone="warning">{tr('Settings for this workspace have not been initialised. Contact your administrator.')}</Alert>
      ) : (
        <>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-slate-50 border border-line p-4 text-[13px]">
            <div>
              <dt className="text-slate-500">{tr('Drafting engine')}</dt>
              <dd className="font-medium text-slate-900">{providerLabel(provider.provider_type)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">{tr('Sending content to an external model')}</dt>
              <dd className="font-medium text-slate-900">
                {Boolean(provider.allow_external_inference) ? tr('Allowed') : tr('Not allowed')}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">{tr('Processing region (as configured)')}</dt>
              <dd className="font-medium text-slate-900">{provider.data_region}</dd>
            </div>
            <div>
              <dt className="text-slate-500">{tr('Retention (source · derived · exports)')}</dt>
              <dd className="font-medium text-slate-900 nums">
                {retention.source_days} · {retention.derived_days} · {retention.export_days} {tr('days')}
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 md:grid-cols-[14rem_minmax(0,1fr)] gap-x-8 gap-y-5">
            <TextField
              label={tr('Gross margin floor %')}
              inputMode="decimal"
              value={marginFloor}
              error={floorError}
              onChange={(e) => setMarginFloor(e.target.value)}
              inputClassName="nums"
              hint={tr('A commercial policy of this workspace, not a statutory rule.')}
            />
            <div className="space-y-4">
              <CheckboxField
                checked={killSwitch}
                onChange={(e) => setKillSwitch(e.target.checked)}
                label={tr('Pause requirement extraction and drafting')}
                hint={tr('A stop switch for the whole workspace. Existing drafts stay readable and editable by hand.')}
              />
              <CheckboxField
                checked={legalHold}
                onChange={(e) => setLegalHold(e.target.checked)}
                label={tr('Legal hold')}
                hint={tr('While on, deletion requests are refused so records are preserved.')}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            {dirty && <p className="text-[13px] text-amber-800">{tr('You have unsaved changes.')}</p>}
            <Button
              variant="primary"
              loading={saving}
              disabled={!dirty}
              onClick={() => (turningKillOn ? setConfirmKill(true) : void save())}
            >
              {tr('Save settings')}
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmKill}
        title={tr('Pause extraction and drafting?')}
        confirmLabel={tr('Pause and save')}
        tone="danger"
        busy={saving}
        onCancel={() => setConfirmKill(false)}
        onConfirm={() => void save()}
      >
        <p>
          {tr('Nobody in this workspace will be able to extract requirements from uploads or generate drafts until an administrator turns this off again.')}
        </p>
      </ConfirmDialog>
    </Card>
  );
}

export function PrivacyRegisterPanel({
  records,
  onChanged,
}: {
  records: DsrRow[];
  onChanged: (next: DsrRow[]) => Promise<void>;
}) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [type, setType] = useState<DsrType>('dsr_export');
  const [subject, setSubject] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState<DsrRow | null>(null);
  const [action, setAction] = useState<DsrAction>('in_progress');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exportFile, setExportFile] = useState<{ url: string; name: string } | null>(null);
  const [detectedAt, setDetectedAt] = useState('');
  const [authorityNotified, setAuthorityNotified] = useState(false);
  const [subjectsNotified, setSubjectsNotified] = useState(false);

  function openUpdate(record: DsrRow) {
    setTarget(record);
    setAction(record.record_type === 'incident' ? 'closed' : 'in_progress');
    setNote('');
    setNoteError(null);
    setActionError(null);
    setAuthorityNotified(Boolean(record.authority_notified_at));
    setSubjectsNotified(Boolean(record.subjects_notified_at));
  }

  async function reload() {
    const dRes = await fetch('/api/admin/dsr');
    if (dRes.ok) {
      const d = await readJson(dRes);
      await onChanged((d.records as DsrRow[] | undefined) ?? []);
    }
  }

  async function submitUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    if (note.trim().length < 3) {
      setNoteError(tr('Add a short note on what was done or decided (at least 3 characters).'));
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const res = await fetch('/api/admin/dsr', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: target.id,
          action,
          resolutionNote: note.trim(),
          ...(target.record_type === 'incident' ? { authorityNotified, subjectsNotified } : {}),
        }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        setActionError(apiErrorText(out, tr('We couldn’t update the record.')));
        return;
      }
      if (out.export) {
        if (exportFile) URL.revokeObjectURL(exportFile.url);
        const blob = new Blob([JSON.stringify(out.export, null, 2)], { type: 'application/json' });
        setExportFile({ url: URL.createObjectURL(blob), name: `data-export-${target.id}.json` });
      }
      toast.success(tr('Record updated: {0}.', tr(humanize(String(out.status ?? action))).toLowerCase()));
      setTarget(null);
      await reload();
    } catch {
      setActionError(OFFLINE_MESSAGE);
    } finally {
      setSaving(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (subject.trim().length < 3) {
      setError(type === 'incident' ? tr('Enter an incident reference.') : tr('Enter the email or reference of the person making the request.'));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch('/api/admin/dsr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordType: type,
          subjectRef: subject.trim(),
          notes: 'Logged via Admin Console',
          ...(type === 'incident' && detectedAt ? { detectedAt: new Date(detectedAt).toISOString() } : {}),
        }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), tr('We couldn’t log the record.')));
        return;
      }
      const created = await readJson(res);
      setSubject('');
      setDetectedAt('');
      toast.success(
        created.status === 'blocked_legal_hold'
          ? tr('Record logged. It is blocked while the legal hold is active.')
          : tr('Record logged. Fulfil it or record progress from the list below.')
      );
      await reload();
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<ClipboardList className="w-4 h-4" aria-hidden="true" />}
        title={tr('Privacy requests and incidents')}
        description={tr('A register of data subject requests and incidents. Logging a record only tracks it. Fulfilling an export or deletion request acts on the workspace account named in the request; personal data inside uploaded documents is handled by removing those files.')}
      />

      <form onSubmit={submit} noValidate className="grid grid-cols-1 sm:grid-cols-[16rem_minmax(0,1fr)_auto] gap-3 items-start">
        <SelectField label={tr('Record type')} value={type} onChange={(e) => setType(e.target.value as DsrType)}>
          <option value="dsr_export">{tr(RECORD_LABEL.dsr_export)}</option>
          <option value="dsr_delete">{tr(RECORD_LABEL.dsr_delete)}</option>
          <option value="incident">{tr(RECORD_LABEL.incident)}</option>
        </SelectField>
        <TextField
          label={type === 'incident' ? tr('Incident reference') : tr('Person’s email or reference')}
          required
          value={subject}
          error={error}
          onChange={(e) => {
            setSubject(e.target.value);
            if (error) setError(null);
          }}
        />
        <Button type="submit" variant="primary" loading={saving} className="sm:mt-[1.6875rem]">
          {tr('Log record')}
        </Button>
        {type === 'incident' && (
          <TextField
            label={tr('When the company became aware of it')}
            type="datetime-local"
            value={detectedAt}
            onChange={(e) => setDetectedAt(e.target.value)}
            hint={tr('Leave empty if it is now. A personal data breach is reported to SDAIA within 72 hours of this time.')}
            wrapperClassName="sm:col-span-2"
          />
        )}
      </form>

      <p className="text-xs text-slate-500">
        {tr('Requests are tracked against a reply date 30 days after they are logged (the rules allow one extension of 30 days). Incidents are tracked against the 72-hour notice to SDAIA. Check both periods with counsel.')}
      </p>

      {records.length === 0 ? (
        <EmptyState
          compact
          icon={<ClipboardList className="w-5 h-5" aria-hidden="true" />}
          title={tr('No requests or incidents logged')}
          description={tr('Records you log appear here with their status.')}
        />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {records.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-slate-900">{tr(RECORD_LABEL[d.record_type] ?? humanize(d.record_type))}</p>
                <p dir="auto" className="text-xs text-slate-500 break-all">
                  {d.subject_ref}
                  {d.created_at ? ` · ${formatDate(d.created_at, lang)}` : ''}
                  {d.raised_by_subject ? ` · ${tr('asked by the person on their account page')}` : ''}
                </p>
                <DeadlineLine record={d} />
              </div>
              <div className="flex items-center gap-2">
                <StatusPill status={d.status} />
                {OPEN_STATUSES.has(d.status) && (
                  <Button size="sm" onClick={() => openUpdate(d)}>
                    {tr('Update')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {exportFile && (
        <Alert
          tone="success"
          title={tr('The data export is ready')}
          action={
            <a
              href={exportFile.url}
              download={exportFile.name}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-control border border-line-strong bg-surface text-[13px] font-semibold text-slate-800 shadow-card hover:bg-slate-50"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              {tr('Download JSON')}
            </a>
          }
        >
          {tr('It contains personal data. Deliver it to the person through a secure channel. The file is kept only in this browser tab.')}
        </Alert>
      )}

      <Dialog
        open={target !== null}
        onClose={() => !saving && setTarget(null)}
        title={tr('Update record')}
        description={target ? `${tr(RECORD_LABEL[target.record_type] ?? humanize(target.record_type))} · ${target.subject_ref}` : undefined}
        footer={
          <>
            <Button onClick={() => setTarget(null)} disabled={saving}>
              {tr('Cancel')}
            </Button>
            <Button
              type="submit"
              form="dsr-update-form"
              variant={action === 'fulfil' && target?.record_type === 'dsr_delete' ? 'danger' : 'primary'}
              loading={saving}
            >
              {action === 'fulfil' && target?.record_type === 'dsr_delete' ? tr('Erase account') : tr(ACTION_LABEL[action])}
            </Button>
          </>
        }
      >
        {target && (
          <form id="dsr-update-form" onSubmit={submitUpdate} noValidate className="space-y-5">
            {actionError && <Alert tone="danger">{actionError}</Alert>}
            <SelectField
              label={tr('Action')}
              value={action}
              onChange={(e) => setAction(e.target.value as DsrAction)}
              hint={action === 'fulfil' ? fulfilHelp(target.record_type) : undefined}
            >
              {target.record_type !== 'incident' && target.status !== 'blocked_legal_hold' && (
                <option value="fulfil">
                  {target.record_type === 'dsr_delete' ? tr('Fulfil: erase the account') : tr('Fulfil: export the data')}
                </option>
              )}
              <option value="in_progress">{tr(ACTION_LABEL.in_progress)}</option>
              <option value="rejected">{tr(ACTION_LABEL.rejected)}</option>
              <option value="closed">{tr(ACTION_LABEL.closed)}</option>
            </SelectField>
            {target.record_type === 'incident' && (
              <div className="space-y-3">
                <CheckboxField
                  checked={authorityNotified}
                  disabled={Boolean(target.authority_notified_at)}
                  onChange={(e) => setAuthorityNotified(e.target.checked)}
                  label={tr('SDAIA has been told about this breach')}
                  hint={
                    target.authority_notified_at
                      ? tr('Recorded on {0}.', formatDateTime(target.authority_notified_at, lang))
                      : tr('Tick once the report has gone to SDAIA. The time is recorded.')
                  }
                />
                <CheckboxField
                  checked={subjectsNotified}
                  disabled={Boolean(target.subjects_notified_at)}
                  onChange={(e) => setSubjectsNotified(e.target.checked)}
                  label={tr('The people affected have been told')}
                  hint={
                    target.subjects_notified_at
                      ? tr('Recorded on {0}.', formatDateTime(target.subjects_notified_at, lang))
                      : tr('Needed when the breach could harm them. The time is recorded.')
                  }
                />
              </div>
            )}
            {action === 'fulfil' && target.record_type === 'dsr_delete' && (
              <Alert tone="danger" title={tr('This permanently erases the account')}>
                {tr('The person will no longer be able to sign in and their personal details are removed. Audit entries are kept without their identity.')}
              </Alert>
            )}
            <TextAreaField
              label={tr('Note')}
              required
              rows={3}
              dir="auto"
              maxLength={2000}
              value={note}
              error={noteError}
              onChange={(e) => {
                setNote(e.target.value);
                if (noteError) setNoteError(null);
              }}
              hint={tr('Recorded with the request and in the audit trail.')}
            />
          </form>
        )}
      </Dialog>
    </Card>
  );
}

/** The reply date of a request, or the time by which SDAIA is told about an incident. */
function DeadlineLine({ record }: { record: DsrRow }) {
  const { tr, lang } = useI18n();
  const d = recordDeadline(record);
  if (!d) return null;
  const when = d.kind === 'authority_notice' ? formatDateTime(d.dueAt, lang) : formatDate(d.dueAt, lang);
  if (d.kind === 'authority_notice') {
    if (record.authority_notified_at) {
      return <p className="text-xs text-emerald-700">{tr('SDAIA told on {0}', formatDateTime(record.authority_notified_at, lang))}</p>;
    }
    if (d.done) return null;
    return (
      <p className={d.overdue ? 'text-xs font-medium text-red-700' : 'text-xs text-amber-800'}>
        {d.overdue ? tr('The 72-hour notice to SDAIA was due on {0}', when) : tr('Tell SDAIA by {0} if personal data is affected', when)}
      </p>
    );
  }
  if (d.done) return null;
  return (
    <p className={d.overdue ? 'text-xs font-medium text-red-700' : 'text-xs text-slate-500'}>
      {d.overdue ? tr('Reply was due on {0}', when) : tr('Reply due by {0}', when)}
    </p>
  );
}
