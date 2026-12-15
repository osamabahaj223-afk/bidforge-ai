'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, UserPlus, Users } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmDialog, Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { controlClass, SelectField, TextField } from '../ui/FormField';
import { Skeleton } from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { apiErrorText, cx, formatDate, humanize, readJson } from '../ui/cx';
import { OFFLINE_MESSAGE } from './types';
import { useI18n } from '@/lib/i18n';

interface UserRow {
  id: string;
  email: string;
  name: string;
  is_active: number | boolean;
  locked_until: string | null;
  role: string;
  member_since: string;
}

const ROLE_OPTIONS = [
  'admin',
  'bid_owner',
  'contributor',
  'technical_reviewer',
  'commercial_reviewer',
  'executive_approver',
  'auditor',
];

const ROLE_HELP: Record<string, string> = {
  admin: 'Full access, including users and settings',
  bid_owner: 'Creates and runs bids; signs the bid-owner stage',
  contributor: 'Uploads, drafts and edits; cannot approve',
  technical_reviewer: 'Approves the technical stage and knowledge assets',
  commercial_reviewer: 'Owns the estimate; approves the commercial stage',
  executive_approver: 'Final sign-off and margin exceptions',
  auditor: 'Read-only, plus the audit trail',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Confirm =
  | { kind: 'deactivate' | 'reset'; user: UserRow }
  | { kind: 'role'; user: UserRow; role: string }
  | null;

function isLocked(user: UserRow): boolean {
  return Boolean(user.locked_until) && new Date(user.locked_until as string).getTime() > Date.now();
}

/** One-time display of a generated password, with a copy button. */
function TemporaryPassword({
  secret,
  onClose,
}: {
  secret: { email: string; password: string } | null;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [secret]);
  return (
    <Dialog
      open={secret !== null}
      onClose={onClose}
      size="sm"
      title={tr('Temporary password')}
      description={secret ? tr('For {0}. It is shown only this once.', secret.email) : undefined}
      footer={
        <Button variant="primary" onClick={onClose}>
          {tr('I have stored it')}
        </Button>
      }
    >
      {secret && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <label htmlFor="temp-password" className="sr-only">
              {tr('Temporary password')}
            </label>
            <input
              id="temp-password"
              readOnly
              value={secret.password}
              onFocus={(e) => e.currentTarget.select()}
              className={cx(controlClass, 'h-10 font-mono text-[13px]')}
            />
            <Button
              iconOnly
              aria-label={copied ? tr('Copied') : tr('Copy password')}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret.password);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
              icon={
                copied ? (
                  <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )
              }
            />
          </div>
          <p role="status" className="text-xs text-emerald-700 min-h-4">
            {copied ? tr('Copied to the clipboard.') : ''}
          </p>
          <Alert tone="warning">
            {tr('Give it to the person through a secure channel, not email or chat. Closing this dialog discards it; you can always reset the password again.')}
          </Alert>
        </div>
      )}
    </Dialog>
  );
}

export function UsersPanel({
  currentUserId,
  onChanged,
}: {
  currentUserId: string;
  /** Reload the audit trail after a change. */
  onChanged: () => Promise<void>;
}) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('contributor');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const busy = pending !== null;

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/users');
      const out = await readJson(res);
      if (!res.ok) {
        setLoadError(apiErrorText(out, tr('We couldn’t load the users of this workspace.')));
        return;
      }
      setLoadError(null);
      setUsers((out.users as UserRow[] | undefined) ?? []);
    } catch {
      setLoadError(OFFLINE_MESSAGE);
    }
  }, [tr]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) errs.email = 'Enter a valid email address, like name@company.com.';
    if (name.trim().length < 2) errs.name = 'Enter the person’s name.';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setPending('create');
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, name: name.trim(), role }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        setFormError(apiErrorText(out, tr('We couldn’t add the user.')));
        return;
      }
      setShowNew(false);
      setEmail('');
      setName('');
      setRole('contributor');
      if (typeof out.temporaryPassword === 'string') setSecret({ email: cleanEmail, password: out.temporaryPassword });
      await Promise.all([load(), onChanged()]);
    } catch {
      setFormError(OFFLINE_MESSAGE);
    } finally {
      setPending(null);
    }
  }

  async function patchUser(
    user: UserRow,
    patch: { role?: string; isActive?: boolean; resetPassword?: true; unlock?: true },
    okText: string
  ) {
    setPending(`${user.id}`);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, ...patch }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        toast.error(apiErrorText(out, tr('We couldn’t update {0}.', user.name)));
        return;
      }
      if (typeof out.temporaryPassword === 'string') setSecret({ email: user.email, password: out.temporaryPassword });
      else toast.success(okText);
      await Promise.all([load(), onChanged()]);
    } catch {
      toast.error(OFFLINE_MESSAGE);
    } finally {
      setPending(null);
      setConfirm(null);
    }
  }

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<Users className="w-4 h-4" aria-hidden="true" />}
        title={tr('Users and roles')}
        description={tr('Who can sign in to this workspace and what they may do. Changing a role, deactivating an account or resetting a password signs the person out everywhere.')}
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setFormError(null);
              setFieldErrors({});
              setShowNew(true);
            }}
            icon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
          >
            {tr('Add user')}
          </Button>
        }
      />

      {loadError ? (
        <Alert
          tone="danger"
          action={
            <Button size="sm" onClick={() => void load()}>
              {tr('Try again')}
            </Button>
          }
        >
          {loadError}
        </Alert>
      ) : users === null ? (
        <div className="space-y-2" role="status" aria-label={tr('Loading users')}>
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : users.length === 0 ? (
        <EmptyState
          compact
          icon={<Users className="w-5 h-5" aria-hidden="true" />}
          title={tr('No users')}
          description={tr('Add the people who work on bids in this workspace.')}
        />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {users.map((u) => {
            const active = Boolean(u.is_active);
            const locked = isLocked(u);
            const self = u.id === currentUserId;
            return (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-3.5 py-3">
                <div className="min-w-0">
                  <p dir="auto" className={cx('text-sm font-medium', active ? 'text-slate-900' : 'text-slate-500')}>
                    {u.name}
                    {self && <span className="ms-1.5 text-xs font-normal text-slate-500">{tr('(you)')}</span>}
                  </p>
                  <p className="text-xs text-slate-500 break-all">
                    {u.email} {tr('· since')} {formatDate(u.member_since, lang)}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
                    {!active && <Badge>{tr('Deactivated')}</Badge>}
                    {locked && <Badge tone="warning">{tr('Locked after failed sign-ins')}</Badge>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={`role-${u.id}`} className="sr-only">
                    {tr('Role of')} {u.name}
                  </label>
                  <select
                    id={`role-${u.id}`}
                    value={u.role}
                    disabled={busy || !active}
                    title={tr(ROLE_HELP[u.role] ?? '')}
                    onChange={(e) => setConfirm({ kind: 'role', user: u, role: e.target.value })}
                    className={cx(controlClass, 'h-8 !w-48 text-[13px] pe-7')}
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {tr(humanize(r))}
                      </option>
                    ))}
                  </select>
                  {locked && (
                    <Button
                      size="sm"
                      disabled={busy}
                      loading={pending === u.id}
                      onClick={() => patchUser(u, { unlock: true }, `${u.name} can sign in again.`)}
                    >
                      {tr('Unlock')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    disabled={busy || !active}
                    onClick={() => setConfirm({ kind: 'reset', user: u })}
                    icon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
                  >
                    {tr('Reset password')}
                  </Button>
                  {active ? (
                    <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" disabled={busy || self} onClick={() => setConfirm({ kind: 'deactivate', user: u })}>
                      {tr('Deactivate')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy}
                      loading={pending === u.id}
                      onClick={() => patchUser(u, { isActive: true }, `${u.name} is active again.`)}
                    >
                      {tr('Reactivate')}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirm?.kind === 'role'}
        title={tr('Change this person’s role?')}
        confirmLabel={tr('Change role')}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm?.kind === 'role') {
            void patchUser(confirm.user, { role: confirm.role }, tr('{0} is now {1}.', confirm.user.name, tr(humanize(confirm.role)).toLowerCase()));
          }
        }}
      >
        {confirm?.kind === 'role' && (
          <>
            <p>
              <strong dir="auto">{confirm.user.name}</strong> {tr('changes from')} {tr(humanize(confirm.user.role)).toLowerCase()} {tr('to')}{' '}
              <strong>{tr(humanize(confirm.role))}</strong>: {tr(ROLE_HELP[confirm.role] ?? '')}.
            </p>
            <p>{tr('They are signed out and the new role applies when they sign in again.')}</p>
          </>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm?.kind === 'deactivate'}
        title={tr('Deactivate this account?')}
        confirmLabel={tr('Deactivate')}
        tone="danger"
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm?.kind === 'deactivate') {
            void patchUser(confirm.user, { isActive: false }, `${confirm.user.name} can no longer sign in.`);
          }
        }}
      >
        <p>
          <strong dir="auto">{confirm?.kind === 'deactivate' ? confirm.user.name : ''}</strong> {tr('is signed out immediately and cannot sign in until an administrator reactivates the account. Their past approvals and audit entries are kept.')}
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm?.kind === 'reset'}
        title={tr('Reset this password?')}
        confirmLabel={tr('Reset password')}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm?.kind === 'reset') void patchUser(confirm.user, { resetPassword: true }, 'Password reset.');
        }}
      >
        <p>
          {tr('The current password of')} <strong dir="auto">{confirm?.kind === 'reset' ? confirm.user.name : ''}</strong>{' '}
          {tr('stops working and they are signed out. You will be shown a temporary password once, to pass on securely.')}
        </p>
      </ConfirmDialog>

      <Dialog
        open={showNew}
        onClose={() => pending !== 'create' && setShowNew(false)}
        title={tr('Add user')}
        description={tr('A temporary password is generated and shown to you once.')}
        footer={
          <>
            <Button onClick={() => setShowNew(false)} disabled={pending === 'create'}>
              {tr('Cancel')}
            </Button>
            <Button type="submit" form="new-user-form" variant="primary" loading={pending === 'create'}>
              {tr('Add user')}
            </Button>
          </>
        }
      >
        <form id="new-user-form" onSubmit={createUser} noValidate className="space-y-5">
          {formError && <Alert tone="danger">{formError}</Alert>}
          <TextField
            label={tr('Name')}
            required
            dir="auto"
            autoComplete="off"
            value={name}
            error={fieldErrors.name}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label={tr('Work email')}
            type="email"
            required
            autoComplete="off"
            value={email}
            error={fieldErrors.email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={tr('name@company.com')}
          />
          <SelectField label={tr('Role')} value={role} onChange={(e) => setRole(e.target.value)} hint={tr(ROLE_HELP[role] ?? '')}>
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {tr(humanize(r))}
              </option>
            ))}
          </SelectField>
        </form>
      </Dialog>

      <TemporaryPassword secret={secret} onClose={() => setSecret(null)} />
    </Card>
  );
}
