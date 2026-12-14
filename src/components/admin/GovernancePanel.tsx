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
import { apiErrorText, formatDate, humanize, readJson } from '../ui/cx';
import type { AdminSettingsBundle, DsrRow } from './types';
import { OFFLINE_MESSAGE } from './types';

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
      setFloorError('Enter a percentage from 0 to 100, like 22.00.');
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
        toast.error(apiErrorText(await readJson(res), 'We couldn’t save the settings.'));
        return;
      }
      toast.success('Settings saved and recorded in the audit trail.');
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
        title="Drafting, margin and retention"
        description="Workspace-wide controls. Every change is recorded in the audit trail."
      />

      {!provider || !retention ? (
        <Alert tone="warning">Settings for this workspace have not been initialised. Contact your administrator.</Alert>
      ) : (
        <>
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-slate-50 border border-line p-4 text-[13px]">
            <div>
              <dt className="text-slate-500">Drafting engine</dt>
              <dd className="font-medium text-slate-900">{providerLabel(provider.provider_type)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Sending content to an external model</dt>
              <dd className="font-medium text-slate-900">
                {Boolean(provider.allow_external_inference) ? 'Allowed' : 'Not allowed'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Processing region (as configured)</dt>
              <dd className="font-medium text-slate-900">{provider.data_region}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Retention (source · derived · exports)</dt>
              <dd className="font-medium text-slate-900 nums">
                {retention.source_days} · {retention.derived_days} · {retention.export_days} days
              </dd>
            </div>
          </dl>

          <div className="grid md:grid-cols-[14rem_minmax(0,1fr)] gap-x-8 gap-y-5">
            <TextField
              label="Gross margin floor %"
              inputMode="decimal"
              value={marginFloor}
              error={floorError}
              onChange={(e) => setMarginFloor(e.target.value)}
              inputClassName="nums"
              hint="A commercial policy of this workspace, not a statutory rule."
            />
            <div className="space-y-4">
              <CheckboxField
                checked={killSwitch}
                onChange={(e) => setKillSwitch(e.target.checked)}
                label="Pause requirement extraction and drafting"
                hint="A stop switch for the whole workspace. Existing drafts stay readable and editable by hand."
              />
              <CheckboxField
                checked={legalHold}
                onChange={(e) => setLegalHold(e.target.checked)}
                label="Legal hold"
                hint="While on, deletion requests are refused so records are preserved."
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            {dirty && <p className="text-[13px] text-amber-800">You have unsaved changes.</p>}
            <Button
              variant="primary"
              loading={saving}
              disabled={!dirty}
              onClick={() => (turningKillOn ? setConfirmKill(true) : void save())}
            >
              Save settings
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmKill}
        title="Pause extraction and drafting?"
        confirmLabel="Pause and save"
        tone="danger"
        busy={saving}
        onCancel={() => setConfirmKill(false)}
        onConfirm={() => void save()}
      >
        <p>
          Nobody in this workspace will be able to extract requirements from uploads or generate drafts until an
          administrator turns this off again.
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

  function openUpdate(record: DsrRow) {
    setTarget(record);
    setAction(record.record_type === 'incident' ? 'closed' : 'in_progress');
    setNote('');
    setNoteError(null);
    setActionError(null);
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
      setNoteError('Add a short note on what was done or decided (at least 3 characters).');
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const res = await fetch('/api/admin/dsr', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: target.id, action, resolutionNote: note.trim() }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        setActionError(apiErrorText(out, 'We couldn’t update the record.'));
        return;
      }
      if (out.export) {
        if (exportFile) URL.revokeObjectURL(exportFile.url);
        const blob = new Blob([JSON.stringify(out.export, null, 2)], { type: 'application/json' });
        setExportFile({ url: URL.createObjectURL(blob), name: `data-export-${target.id}.json` });
      }
      toast.success(`Record updated: ${humanize(String(out.status ?? action)).toLowerCase()}.`);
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
      setError(type === 'incident' ? 'Enter an incident reference.' : 'Enter the email or reference of the person making the request.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch('/api/admin/dsr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recordType: type, subjectRef: subject.trim(), notes: 'Logged via Admin Console' }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), 'We couldn’t log the record.'));
        return;
      }
      const created = await readJson(res);
      setSubject('');
      toast.success(
        created.status === 'blocked_legal_hold'
          ? 'Record logged. It is blocked while the legal hold is active.'
          : 'Record logged. Fulfil it or record progress from the list below.'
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
        title="Privacy requests and incidents"
        description="A register of data subject requests and incidents. Logging a record only tracks it. Fulfilling an export or deletion request acts on the workspace account named in the request; personal data inside uploaded documents is handled by removing those files."
      />

      <form onSubmit={submit} noValidate className="grid sm:grid-cols-[16rem_minmax(0,1fr)_auto] gap-3 items-start">
        <SelectField label="Record type" value={type} onChange={(e) => setType(e.target.value as DsrType)}>
          <option value="dsr_export">{RECORD_LABEL.dsr_export}</option>
          <option value="dsr_delete">{RECORD_LABEL.dsr_delete}</option>
          <option value="incident">{RECORD_LABEL.incident}</option>
        </SelectField>
        <TextField
          label={type === 'incident' ? 'Incident reference' : 'Person’s email or reference'}
          required
          value={subject}
          error={error}
          onChange={(e) => {
            setSubject(e.target.value);
            if (error) setError(null);
          }}
        />
        <Button type="submit" variant="primary" loading={saving} className="sm:mt-[1.6875rem]">
          Log record
        </Button>
      </form>

      {records.length === 0 ? (
        <EmptyState
          compact
          icon={<ClipboardList className="w-5 h-5" aria-hidden="true" />}
          title="No requests or incidents logged"
          description="Records you log appear here with their status."
        />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {records.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-slate-900">{RECORD_LABEL[d.record_type] ?? humanize(d.record_type)}</p>
                <p dir="auto" className="text-xs text-slate-500 break-all">
                  {d.subject_ref}
                  {d.created_at ? ` · ${formatDate(d.created_at)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusPill status={d.status} />
                {OPEN_STATUSES.has(d.status) && (
                  <Button size="sm" onClick={() => openUpdate(d)}>
                    Update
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
          title="The data export is ready"
          action={
            <a
              href={exportFile.url}
              download={exportFile.name}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-control border border-line-strong bg-surface text-[13px] font-semibold text-slate-800 shadow-card hover:bg-slate-50"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Download JSON
            </a>
          }
        >
          It contains personal data. Deliver it to the person through a secure channel. The file is kept only in this
          browser tab.
        </Alert>
      )}

      <Dialog
        open={target !== null}
        onClose={() => !saving && setTarget(null)}
        title="Update record"
        description={target ? `${RECORD_LABEL[target.record_type] ?? humanize(target.record_type)} · ${target.subject_ref}` : undefined}
        footer={
          <>
            <Button onClick={() => setTarget(null)} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="dsr-update-form"
              variant={action === 'fulfil' && target?.record_type === 'dsr_delete' ? 'danger' : 'primary'}
              loading={saving}
            >
              {action === 'fulfil' && target?.record_type === 'dsr_delete' ? 'Erase account' : ACTION_LABEL[action]}
            </Button>
          </>
        }
      >
        {target && (
          <form id="dsr-update-form" onSubmit={submitUpdate} noValidate className="space-y-5">
            {actionError && <Alert tone="danger">{actionError}</Alert>}
            <SelectField
              label="Action"
              value={action}
              onChange={(e) => setAction(e.target.value as DsrAction)}
              hint={action === 'fulfil' ? fulfilHelp(target.record_type) : undefined}
            >
              {target.record_type !== 'incident' && target.status !== 'blocked_legal_hold' && (
                <option value="fulfil">
                  {target.record_type === 'dsr_delete' ? 'Fulfil: erase the account' : 'Fulfil: export the data'}
                </option>
              )}
              <option value="in_progress">{ACTION_LABEL.in_progress}</option>
              <option value="rejected">{ACTION_LABEL.rejected}</option>
              <option value="closed">{ACTION_LABEL.closed}</option>
            </SelectField>
            {action === 'fulfil' && target.record_type === 'dsr_delete' && (
              <Alert tone="danger" title="This permanently erases the account">
                The person will no longer be able to sign in and their personal details are removed. Audit entries
                are kept without their identity.
              </Alert>
            )}
            <TextAreaField
              label="Note"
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
              hint="Recorded with the request and in the audit trail."
            />
          </form>
        )}
      </Dialog>
    </Card>
  );
}
