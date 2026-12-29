'use client';

import React, { useEffect, useState } from 'react';
import { Download, MapPin } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { SelectField, TextField } from '../ui/FormField';
import { useToast } from '../ui/Toast';
import { apiErrorText, formatDate, readJson } from '../ui/cx';
import { OFFLINE_MESSAGE } from './types';
import { useI18n } from '@/lib/i18n';

type DataLocation = 'consent_required' | 'ksa_only';

interface PrivacySettingsView {
  dataLocation: DataLocation;
  controllerName: string;
  privacyContactEmail: string;
  dpoName: string;
  dpoEmail: string;
  externalAi: { noticeVersion: string | null; confirmedBy: string | null; confirmedAt: string | null; current: boolean };
}

interface PrivacyResponse {
  settings: PrivacySettingsView;
  notice: { version: string; points: string[] };
}

/**
 * Data location, privacy contact and the external AI notice for the workspace (Administration, Privacy).
 * The screen says what each choice does; the legal decisions behind them stay with the company and counsel.
 */
export function PrivacyControlsPanel() {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<PrivacyResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Omit<PrivacySettingsView, 'externalAi'> | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/privacy');
        const out = await readJson(res);
        if (!alive) return;
        if (!res.ok) {
          setLoadError(apiErrorText(out, tr('We couldn’t load the privacy settings.')));
          return;
        }
        const next = out as unknown as PrivacyResponse;
        setData(next);
        const st = next.settings;
        setForm({
          dataLocation: st.dataLocation,
          controllerName: st.controllerName,
          privacyContactEmail: st.privacyContactEmail,
          dpoName: st.dpoName,
          dpoEmail: st.dpoEmail,
        });
      } catch {
        if (alive) setLoadError(OFFLINE_MESSAGE);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tr]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/privacy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t save the privacy settings.')));
        return;
      }
      setData(out as unknown as PrivacyResponse);
      toast.success(tr('Privacy settings saved and recorded in the audit trail.'));
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setSaving(false);
    }
  }

  async function downloadRecord() {
    setDownloading(true);
    try {
      const res = await fetch('/api/admin/privacy/records');
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t build the record of processing.')));
        return;
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'record-of-processing-draft.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setDownloading(false);
    }
  }

  const ai = data?.settings.externalAi;

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<MapPin className="w-4 h-4" aria-hidden="true" />}
        title={tr('Personal data and data location')}
        description={tr('Where this workspace’s data may be processed, and who people contact about their personal data. These settings support your company’s duties under the Saudi Personal Data Protection Law; they do not make the company compliant on their own.')}
      />

      {loadError && <Alert tone="danger">{loadError}</Alert>}

      {form && data && (
        <form onSubmit={save} noValidate className="space-y-5">
          <SelectField
            label={tr('Data location')}
            value={form.dataLocation}
            onChange={(e) => setForm({ ...form, dataLocation: e.target.value as DataLocation })}
            hint={
              form.dataLocation === 'ksa_only'
                ? tr('No text is sent to AI providers outside Saudi Arabia. Agents use the built-in rules or a model on your own server.')
                : tr('External AI providers are used only after an admin ticks the box on the AI dashboard, under the notice below.')
            }
          >
            <option value="consent_required">{tr('Ask before sending data outside Saudi Arabia')}</option>
            <option value="ksa_only">{tr('Saudi Arabia only')}</option>
          </SelectField>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField
              label={tr('Company name for the privacy notice')}
              value={form.controllerName}
              maxLength={200}
              onChange={(e) => setForm({ ...form, controllerName: e.target.value })}
            />
            <TextField
              label={tr('Privacy contact email')}
              type="email"
              value={form.privacyContactEmail}
              maxLength={200}
              onChange={(e) => setForm({ ...form, privacyContactEmail: e.target.value })}
            />
            <TextField
              label={tr('Data protection officer')}
              hint={tr('Required in some cases, for example when core activities involve sensitive data. Leave empty if your counsel says none is needed.')}
              value={form.dpoName}
              maxLength={200}
              onChange={(e) => setForm({ ...form, dpoName: e.target.value })}
            />
            <TextField
              label={tr('Data protection officer email')}
              type="email"
              value={form.dpoEmail}
              maxLength={200}
              onChange={(e) => setForm({ ...form, dpoEmail: e.target.value })}
            />
          </div>

          <div className="rounded-lg border border-line bg-slate-50 p-4 space-y-2">
            <p className="text-sm font-semibold text-slate-900">{tr('Notice shown before external AI is allowed')}</p>
            <ul className="list-disc space-y-1 ps-5 text-[13px] text-slate-700">
              {data.notice.points.map((p) => (
                <li key={p}>{tr(p)}</li>
              ))}
            </ul>
            <p className="text-[13px] text-slate-600">
              {ai?.current && ai.confirmedAt
                ? tr('An admin confirmed this notice on {0}.', formatDate(ai.confirmedAt, lang))
                : tr('Nobody has confirmed this notice yet, so external AI is not used.')}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button type="button" loading={downloading} onClick={() => void downloadRecord()} icon={<Download className="w-4 h-4" aria-hidden="true" />}>
              {tr('Download record of processing (draft)')}
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              {tr('Save privacy settings')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
