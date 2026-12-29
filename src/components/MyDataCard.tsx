'use client';

import React, { useState } from 'react';
import { Download, UserRoundCog } from 'lucide-react';
import { Alert } from './ui/Alert';
import { Button } from './ui/Button';
import { Card, CardHeader } from './ui/Card';
import { ConfirmDialog } from './ui/Dialog';
import { TextField } from './ui/FormField';
import { useToast } from './ui/Toast';
import { apiErrorText, formatDate, readJson } from './ui/cx';
import { OFFLINE_MESSAGE as OFFLINE } from './admin/types';
import { useI18n } from '@/lib/i18n';
import type { SessionContext } from '@/lib/types';


/** My account: the person's own data rights (a copy, correcting the name, asking for deletion). */
export function MyDataCard({ session }: { session: SessionContext }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [name, setName] = useState(session.name);
  const [savedName, setSavedName] = useState(session.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'export' | 'name' | 'erase' | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [erasure, setErasure] = useState<{ status: string; dueAt?: string } | null>(null);

  async function download() {
    setBusy('export');
    try {
      const res = await fetch('/api/account/my-data');
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t collect your data.')));
        return;
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-bidforge-data.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(tr(OFFLINE));
    } finally {
      setBusy(null);
    }
  }

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setNameError(tr('Enter your name (2 to 120 characters).'));
      return;
    }
    setNameError(null);
    setBusy('name');
    try {
      const res = await fetch('/api/account/my-data', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        setNameError(apiErrorText(out, tr('We couldn’t save your name.')));
        return;
      }
      setSavedName(name.trim());
      toast.success(tr('Your name is updated.'));
    } catch {
      toast.error(tr(OFFLINE));
    } finally {
      setBusy(null);
    }
  }

  async function requestErasure() {
    setBusy('erase');
    try {
      const res = await fetch('/api/account/my-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t send the request.')));
        return;
      }
      setErasure({ status: String(out.status ?? 'open'), dueAt: typeof out.dueAt === 'string' ? out.dueAt : undefined });
    } catch {
      toast.error(tr(OFFLINE));
    } finally {
      setBusy(null);
      setConfirmErase(false);
    }
  }

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<UserRoundCog className="w-4 h-4" aria-hidden="true" />}
        title={tr('Your data')}
        description={tr('See what BidForge holds about your account, correct your name, or ask for your account to be deleted.')}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button loading={busy === 'export'} onClick={() => void download()} icon={<Download className="w-4 h-4" aria-hidden="true" />}>
          {tr('Download my data')}
        </Button>
        <a href="/privacy" className="text-sm font-medium text-brand-700 underline underline-offset-2">
          {tr('How BidForge handles personal data')}
        </a>
      </div>

      <form onSubmit={saveName} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] items-start">
        <TextField label={tr('Your name')} value={name} maxLength={120} error={nameError} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" loading={busy === 'name'} disabled={name.trim() === savedName} className="sm:mt-[1.6875rem]">
          {tr('Save name')}
        </Button>
      </form>

      <div className="space-y-2">
        {erasure ? (
          <Alert tone={erasure.status === 'blocked_legal_hold' ? 'warning' : 'success'}>
            {erasure.status === 'blocked_legal_hold'
              ? tr('Your request is logged. Your company has a legal hold on its records, so deletion waits until it ends.')
              : erasure.status === 'already_requested'
                ? tr('You have already asked for deletion. Your company’s admin will handle it.')
                : tr('Your request is logged for your company’s admin. The reply date is {0}.', formatDate(erasure.dueAt, lang))}
          </Alert>
        ) : (
          <Button variant="danger" onClick={() => setConfirmErase(true)}>
            {tr('Ask to delete my account')}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirmErase}
        title={tr('Ask to delete your account?')}
        confirmLabel={tr('Send the request')}
        tone="danger"
        busy={busy === 'erase'}
        onCancel={() => setConfirmErase(false)}
        onConfirm={() => void requestErasure()}
      >
        <p>
          {tr('Your company’s admin receives the request. Once they carry it out you can no longer sign in, and your name and email are removed. Records of your work stay, without your identity.')}
        </p>
      </ConfirmDialog>
    </Card>
  );
}
