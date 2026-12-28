'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, ShieldCheck } from 'lucide-react';
import type { SessionContext } from '@/lib/types';
import { Alert } from './ui/Alert';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { TextField } from './ui/FormField';
import { apiErrorText, readJson } from './ui/cx';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from './ui/PageHeader';

export function AccountSecurityClient({ session }: { session: SessionContext }) {
  const { tr } = useI18n();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pwPending, setPwPending] = useState(false);

  const [mfaEnabled, setMfaEnabled] = useState(Boolean(session.mfaEnabled));
  const [enrollData, setEnrollData] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaPassword, setMfaPassword] = useState('');
  const [mfaCurrentCode, setMfaCurrentCode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [mfaMsg, setMfaMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [mfaPending, setMfaPending] = useState(false);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 12) {
      setPwMsg({ tone: 'danger', text: 'New password must be at least 12 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ tone: 'danger', text: 'New password and confirmation do not match.' });
      return;
    }
    setPwPending(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        setPwMsg({ tone: 'danger', text: apiErrorText(data, tr('Could not update password.')) });
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg({ tone: 'success', text: 'Password updated. All other sessions have been signed out.' });
      router.refresh();
    } catch {
      setPwMsg({ tone: 'danger', text: 'Connection error while updating password.' });
    } finally {
      setPwPending(false);
    }
  }

  async function handleStartMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaMsg(null);
    setMfaPending(true);
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: mfaPassword, ...(mfaEnabled ? { code: mfaCurrentCode } : {}) }),
      });
      const data = (await readJson(res)) as { secret?: string; otpauthUri?: string } | null;
      if (!res.ok || !data?.secret || !data?.otpauthUri) {
        setMfaMsg({ tone: 'danger', text: apiErrorText(data, tr('Could not start MFA enrollment.')) });
        return;
      }
      setEnrollData({ secret: data.secret, otpauthUri: data.otpauthUri });
      setMfaPassword('');
      setMfaCurrentCode('');
      setRecoveryCodes(null);
    } catch {
      setMfaMsg({ tone: 'danger', text: 'Connection error starting MFA enrollment.' });
    } finally {
      setMfaPending(false);
    }
  }

  async function handleConfirmMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaMsg(null);
    setMfaPending(true);
    try {
      const res = await fetch('/api/auth/mfa/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode }),
      });
      const data = (await readJson(res)) as { recoveryCodes?: string[] } | null;
      if (!res.ok) {
        setMfaMsg({ tone: 'danger', text: apiErrorText(data, tr('Invalid authenticator code.')) });
        return;
      }
      setMfaEnabled(true);
      setEnrollData(null);
      setTotpCode('');
      setRecoveryCodes(data?.recoveryCodes ?? []);
      setMfaMsg({ tone: 'success', text: 'TOTP MFA is now active. Save your recovery codes below.' });
      router.refresh();
    } catch {
      setMfaMsg({ tone: 'danger', text: 'Connection error confirming MFA.' });
    } finally {
      setMfaPending(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        icon={<ShieldCheck className="w-6 h-6" aria-hidden="true" />}
        eyebrow={tr('Account')}
        title={tr('Account security')}
        description={
          <>
            {tr('Manage your password and multi-factor authentication (')}
            {session.email}).
          </>
        }
      />

      {session.mustChangePassword && (
        <Alert tone="warning">
          {tr('You signed in with a temporary password. Change your password below before accessing workspace data.')}
        </Alert>
      )}

      {!session.isDemoTenant && session.mfaRequired && !mfaEnabled && (
        <Alert tone="warning">
          {tr('Your role requires TOTP multi-factor authentication. Enroll an authenticator app below before continuing.')}
        </Alert>
      )}

      <Card className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-brand-700" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-slate-900">{tr('Change password')}</h2>
        </div>

        {pwMsg && <Alert tone={pwMsg.tone}>{pwMsg.text}</Alert>}

        <form onSubmit={handleChangePassword} className="space-y-4 max-w-md">
          <TextField
            id="current-password"
            label={tr('Current password')}
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <TextField
            id="new-password"
            label={tr('New password (minimum 12 characters)')}
            type="password"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <TextField
            id="confirm-password"
            label={tr('Confirm new password')}
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <Button type="submit" loading={pwPending}>
            {tr('Update password')}
          </Button>
        </form>
      </Card>

      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-700" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">{tr('Multi-factor authentication (TOTP)')}</h2>
          </div>
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded ${
              mfaEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
            }`}
          >
            {mfaEnabled ? tr('Enabled') : tr('Not enrolled')}
          </span>
        </div>

        {mfaMsg && <Alert tone={mfaMsg.tone}>{mfaMsg.text}</Alert>}

        {!enrollData && (
          <form onSubmit={handleStartMfa} className="space-y-4 max-w-md">
            <p className="text-sm text-slate-600">
              {mfaEnabled
                ? tr('To replace your authenticator app, confirm it’s you. The current one keeps working until the new one is confirmed.')
                : tr('Confirm your password to set up an authenticator app.')}
            </p>
            <TextField
              id="mfa-password"
              label={tr('Current password')}
              type="password"
              autoComplete="current-password"
              required
              value={mfaPassword}
              onChange={(e) => setMfaPassword(e.target.value)}
            />
            {mfaEnabled && (
              <TextField
                id="mfa-current-code"
                label={tr('Authenticator or recovery code')}
                type="text"
                autoComplete="one-time-code"
                required
                value={mfaCurrentCode}
                onChange={(e) => setMfaCurrentCode(e.target.value)}
              />
            )}
            <Button type="submit" loading={mfaPending}>
              {mfaEnabled ? tr('Re-enroll authenticator app') : tr('Set up authenticator app')}
            </Button>
          </form>
        )}

        {enrollData && (
          <form onSubmit={handleConfirmMfa} className="space-y-4 max-w-md">
            <div className="text-xs space-y-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div>
                <strong>{tr('Secret key:')}</strong> <code className="select-all">{enrollData.secret}</code>
              </div>
              <div className="break-all">
                <strong>{tr('OTPAuth URI:')}</strong> <code className="select-all">{enrollData.otpauthUri}</code>
              </div>
            </div>
            <TextField
              id="confirm-totp"
              label={tr('6-digit authenticator code')}
              type="text"
              autoComplete="one-time-code"
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" loading={mfaPending}>
                {tr('Verify & enable MFA')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEnrollData(null)}>
                {tr('Cancel')}
              </Button>
            </div>
          </form>
        )}

        {recoveryCodes && recoveryCodes.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-2">
            <p className="text-xs font-semibold text-amber-950">
              {tr('One-time recovery codes (shown once — save them now):')}
            </p>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-slate-900">
              {recoveryCodes.map((c) => (
                <div key={c} className="bg-surface border border-amber-200 rounded px-2 py-1">
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
