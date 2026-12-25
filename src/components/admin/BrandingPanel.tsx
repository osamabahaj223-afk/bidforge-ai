'use client';

import React, { useRef, useState } from 'react';
import { Building2, FileCheck2, ImageUp, Plus } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Badge, StatusPill } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { CheckboxField, TextField } from '../ui/FormField';
import { useToast } from '../ui/Toast';
import { apiErrorText, readJson } from '../ui/cx';
import type { CompanyProfileRow } from './types';
import { CompanyDocumentsDialog } from './CompanyDocumentsDialog';
import { OFFLINE_MESSAGE } from './types';
import { useI18n } from '@/lib/i18n';

const LOGO_TYPES = ['.png', '.jpg', '.jpeg', '.svg'];

function ProfileCard({
  profile,
  busy,
  onPatch,
  onLogo,
}: {
  profile: CompanyProfileRow;
  busy: boolean;
  onPatch: (patch: { status?: string; showRegistrationId?: boolean; showTaxId?: boolean }, okText: string) => void;
  onLogo: (file: File) => void;
}) {
  const { tr } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [docsOpen, setDocsOpen] = useState(false);
  const showReg = Boolean(profile.show_registration_id);
  const showTax = Boolean(profile.show_tax_id);
  return (
    <li className="rounded-lg border border-line p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3 min-w-0">
          <span
            aria-hidden="true"
            className="mt-0.5 w-9 h-9 rounded-lg shrink-0 ring-1 ring-inset ring-black/10"
            style={{ backgroundColor: profile.brand_color }}
          />
          <div className="min-w-0">
            <p dir="auto" className="text-sm font-semibold text-slate-900">
              {profile.profile_name}
            </p>
            <p dir="auto" className="text-[13px] text-slate-600">
              {profile.legal_name}
              {profile.display_name && profile.display_name !== profile.legal_name ? tr(' · shown as {0}', profile.display_name) : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {Boolean(profile.is_default) && <Badge tone="brand">{tr('Default')}</Badge>}
          <StatusPill status={profile.status} />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <div>
          <dt className="text-slate-500">{tr('Logo')}</dt>
          <dd dir="auto" className="text-slate-800 truncate">
            {profile.logo_name ?? tr('Not uploaded')}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">{tr('Version')}</dt>
          <dd className="text-slate-800 nums">{profile.version_number ?? 1}</dd>
        </div>
      </dl>

      <div className="space-y-2 pt-3 border-t border-line">
        <CheckboxField
          checked={showReg}
          disabled={busy}
          onChange={() =>
            onPatch(
              { showRegistrationId: !showReg },
              showReg ? 'Registration ID hidden on exported documents.' : 'Registration ID will be shown on exported documents.'
            )
          }
          label={tr('Show registration (CR) ID on exported documents')}
        />
        <CheckboxField
          checked={showTax}
          disabled={busy}
          onChange={() =>
            onPatch(
              { showTaxId: !showTax },
              showTax ? 'Tax ID hidden on exported documents.' : 'Tax ID will be shown on exported documents.'
            )
          }
          label={tr('Show tax ID on exported documents')}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept={LOGO_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onLogo(f);
            e.target.value = '';
          }}
        />
        <Button
          size="sm"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          icon={<ImageUp className="w-4 h-4" aria-hidden="true" />}
          aria-label={tr('Upload logo for {0}', profile.profile_name)}
        >
          {profile.logo_name ? tr('Replace logo') : tr('Upload logo')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setDocsOpen(true)}
          icon={<FileCheck2 className="w-4 h-4" aria-hidden="true" />}
          aria-label={tr('Company documents for {0}', profile.profile_name)}
        >
          {tr('Company documents')}
        </Button>
        {profile.status !== 'enabled' && (
          <Button
            size="sm"
            variant="success"
            disabled={busy}
            onClick={() => onPatch({ status: 'enabled' }, `“${profile.profile_name}” is enabled and can be chosen on bids.`)}
          >
            {tr('Enable profile')}
          </Button>
        )}
      </div>
      <CompanyDocumentsDialog profileId={profile.id} open={docsOpen} canEdit onClose={() => setDocsOpen(false)} />
    </li>
  );
}

export function BrandingPanel({
  profiles,
  onChanged,
}: {
  profiles: CompanyProfileRow[];
  /** Reload profiles and the audit trail after a change. */
  onChanged: () => Promise<void>;
}) {
  const { tr } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pName, setPName] = useState('');
  const [pLegal, setPLegal] = useState('');
  const [pDisplay, setPDisplay] = useState('');
  const [pRegId, setPRegId] = useState('');
  const [pTaxId, setPTaxId] = useState('');
  const [pColor, setPColor] = useState('#263e68');
  const [pShowReg, setPShowReg] = useState(false);
  const [pShowTax, setPShowTax] = useState(false);

  async function createProfile(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    if (pName.trim().length < 2) errs.name = 'Enter a label for this profile.';
    if (pLegal.trim().length < 2) errs.legal = 'Enter the legal entity name.';
    if (pDisplay.trim().length < 2) errs.display = 'Enter the name shown on documents.';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/company-profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileName: pName,
          legalName: pLegal,
          displayName: pDisplay,
          registrationId: pRegId,
          taxId: pTaxId,
          brandColor: pColor,
          showRegistrationId: pShowReg,
          showTaxId: pShowTax,
          status: 'draft',
        }),
      });
      if (!res.ok) {
        setFormError(apiErrorText(await readJson(res), tr('We couldn’t create the profile.')));
        return;
      }
      setShowNew(false);
      setPName('');
      setPLegal('');
      setPDisplay('');
      setPRegId('');
      setPTaxId('');
      toast.success(tr('Profile created as a draft. Upload a logo, then enable it.'));
      await onChanged();
    } catch {
      setFormError(OFFLINE_MESSAGE);
    } finally {
      setSaving(false);
    }
  }

  async function patchProfile(
    id: string,
    patch: { status?: string; showRegistrationId?: boolean; showTaxId?: boolean },
    okText: string
  ) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/company-profiles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...patch }),
      });
      if (!res.ok) {
        toast.error(apiErrorText(await readJson(res), tr('We couldn’t update the profile.')));
        return;
      }
      toast.success(okText);
      await onChanged();
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(profile: CompanyProfileRow, file: File) {
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!LOGO_TYPES.includes(ext)) {
      toast.error(tr('“{0}” is not a supported logo type. Use PNG, JPG or SVG.', file.name));
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const res = await fetch(`/api/admin/company-profiles/${profile.id}/logo`, { method: 'POST', body: fd });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(tr('Logo rejected. {0}', apiErrorText(out, tr('The file did not pass validation.'))));
        return;
      }
      toast.success(tr('Logo saved for “{0}” (profile version {1}).', profile.profile_name, String(out.versionNumber ?? '')));
      await onChanged();
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<Building2 className="w-4 h-4" aria-hidden="true" />}
        title={tr('Company profiles')}
        description={tr('Name, logo and colour used on proposal covers and headers, and the company documents every tender uses. Registration and tax IDs stay off documents unless you turn them on. Editing a profile never changes a bid that is already approved.')}
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setFormError(null);
              setFieldErrors({});
              setShowNew(true);
            }}
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
          >
            {tr('New profile')}
          </Button>
        }
      />

      {profiles.length === 0 ? (
        <EmptyState
          compact
          icon={<Building2 className="w-5 h-5" aria-hidden="true" />}
          title={tr('No company profiles')}
          description={tr('Create a profile so exported proposals carry your company name and logo.')}
        />
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => (
            <ProfileCard
              key={p.id}
              profile={p}
              busy={busy}
              onPatch={(patch, okText) => patchProfile(p.id, patch, okText)}
              onLogo={(file) => uploadLogo(p, file)}
            />
          ))}
        </ul>
      )}

      <Dialog
        open={showNew}
        onClose={() => !saving && setShowNew(false)}
        title={tr('New company profile')}
        description={tr('Profiles start as drafts. Enable one to make it selectable on bids.')}
        size="lg"
        footer={
          <>
            <Button onClick={() => setShowNew(false)} disabled={saving}>
              {tr('Cancel')}
            </Button>
            <Button type="submit" form="new-profile-form" variant="primary" loading={saving}>
              {tr('Create draft profile')}
            </Button>
          </>
        }
      >
        <form id="new-profile-form" onSubmit={createProfile} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
          {formError && (
            <Alert tone="danger" className="sm:col-span-2">
              {formError}
            </Alert>
          )}
          <TextField
            wrapperClassName="sm:col-span-2"
            label={tr('Profile label')}
            required
            dir="auto"
            value={pName}
            error={fieldErrors.name}
            onChange={(e) => setPName(e.target.value)}
            placeholder={tr('KSA consulting brand')}
            hint={tr('Only shown inside BidForge, to tell profiles apart.')}
          />
          <TextField
            label={tr('Legal entity name')}
            required
            dir="auto"
            value={pLegal}
            error={fieldErrors.legal}
            onChange={(e) => setPLegal(e.target.value)}
          />
          <TextField
            label={tr('Name shown on documents')}
            required
            dir="auto"
            value={pDisplay}
            error={fieldErrors.display}
            onChange={(e) => setPDisplay(e.target.value)}
          />
          <TextField
            label={tr('Registration (CR) ID')}
            value={pRegId}
            maxLength={80}
            onChange={(e) => setPRegId(e.target.value)}
          />
          <TextField label={tr('Tax ID')} value={pTaxId} maxLength={80} onChange={(e) => setPTaxId(e.target.value)} />
          <div>
            <label htmlFor="profile-color" className="block text-[13px] font-medium text-slate-800 mb-1.5">
              {tr('Brand colour')}
            </label>
            <div className="flex items-center gap-3">
              <input
                id="profile-color"
                type="color"
                value={pColor}
                onChange={(e) => setPColor(e.target.value)}
                className="h-10 w-14 rounded-control border border-line-strong bg-surface p-1"
              />
              <span className="font-mono text-xs text-slate-600">{pColor}</span>
            </div>
          </div>
          <div className="space-y-2 self-end">
            <CheckboxField
              checked={pShowReg}
              onChange={(e) => setPShowReg(e.target.checked)}
              label={tr('Show registration ID on exports')}
            />
            <CheckboxField
              checked={pShowTax}
              onChange={(e) => setPShowTax(e.target.checked)}
              label={tr('Show tax ID on exports')}
            />
          </div>
        </form>
      </Dialog>
    </Card>
  );
}
