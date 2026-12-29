'use client';

import React, { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, FileCheck2, FlaskConical, GitBranch, Languages, Stamp } from 'lucide-react';
import { Alert } from './ui/Alert';
import { BrandMark } from './ui/BrandMark';
import { Button } from './ui/Button';
import { TextField } from './ui/FormField';
import { apiErrorText, humanize, readJson } from './ui/cx';
import { ARABIC_UI_ENABLED, useI18n } from '@/lib/i18n';

export interface DemoAccount {
  email: string;
  role: string;
  name: string;
  tenant: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const POINTS = [
  {
    icon: FileCheck2,
    title: 'Every requirement traced',
    body: 'Tender clauses are extracted with their source file and page, then mapped to the proposal section that answers them.',
  },
  {
    icon: GitBranch,
    title: 'Drafts tied to approved evidence',
    body: 'Sections cite your approved knowledge library. Anything without a source is marked for confirmation.',
  },
  {
    icon: Stamp,
    title: 'Nothing leaves without sign-off',
    body: 'Technical and commercial documents are approved separately, and an edit withdraws the approvals it affects.',
  },
];

export function LoginForm({
  demoAccounts = [],
  demoPassword,
}: {
  /** Listed only when the server runs in demo mode. */
  demoAccounts?: DemoAccount[];
  /** Enables one-click persona sign-in when the demo password is known to the server. */
  demoPassword?: string;
}) {
  const { tr, t, toggleLanguage } = useI18n();
  const router = useRouter();
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  async function submitLogin(loginEmail: string, loginPassword: string, pendingKey: string) {
    setError(null);
    setPending(pendingKey);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = (await readJson(res)) as {
        mfaRequired?: boolean;
        challengeToken?: string;
        user?: { mustChangePassword?: boolean; isDemoTenant?: boolean; mfaRequired?: boolean; mfaEnabled?: boolean };
      } | null;
      if (!res.ok) {
        setError(
          res.status === 429
            ? apiErrorText(data, tr('Too many sign-in attempts. Wait a few minutes and try again.'))
            : apiErrorText(data, tr('That email and password don’t match. Check them and try again.'))
        );
        return;
      }
      if (data?.mfaRequired && data.challengeToken) {
        setChallengeToken(data.challengeToken);
        setMfaCode('');
        return;
      }
      if (
        data?.user?.mustChangePassword ||
        (!data?.user?.isDemoTenant && data?.user?.mfaRequired && !data?.user?.mfaEnabled)
      ) {
        router.push('/account');
        router.refresh();
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError(tr('We couldn’t reach the server. Check your connection and try again.'));
    } finally {
      setPending(null);
    }
  }

  async function handleMfaSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeToken) return;
    const trimmed = mfaCode.trim();
    if (!trimmed) {
      setError(tr('Enter your 6-digit authenticator code or a one-time recovery code.'));
      return;
    }
    setError(null);
    setPending('mfa');
    try {
      const res = await fetch('/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken, code: trimmed }),
      });
      const data = (await readJson(res)) as {
        user?: { mustChangePassword?: boolean; isDemoTenant?: boolean; mfaRequired?: boolean; mfaEnabled?: boolean };
      } | null;
      if (!res.ok) {
        setError(apiErrorText(data, tr('Invalid verification code. Try again.')));
        return;
      }
      if (data?.user?.mustChangePassword) {
        router.push('/account');
        router.refresh();
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError(tr('We couldn’t reach the server. Check your connection and try again.'));
    } finally {
      setPending(null);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    const eErr = !trimmed ? 'Enter your work email.' : !EMAIL_PATTERN.test(trimmed) ? 'Enter a valid email address, like name@company.com.' : null;
    const pErr = !password ? 'Enter your password.' : null;
    setEmailError(eErr);
    setPasswordError(pErr);
    if (eErr || pErr) return;
    void submitLogin(trimmed, password, 'form');
  }

  function handlePersona(acc: DemoAccount) {
    setEmail(acc.email);
    setEmailError(null);
    setPasswordError(null);
    if (demoPassword) {
      setPassword(demoPassword);
      void submitLogin(acc.email, demoPassword, acc.email);
    } else {
      setPassword('');
      passwordRef.current?.focus();
    }
  }

  const busy = pending !== null;
  const tenants = Array.from(new Set(demoAccounts.map((a) => a.tenant)));

  return (
    <main id="main-content" className="min-h-dvh grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Product statement: always shown in the night theme. */}
      <section
        data-theme="dark"
        className="relative hidden lg:flex flex-col justify-between bg-canvas text-slate-900 px-12 xl:px-16 py-12 overflow-hidden border-e border-line"
      >
        {/* Soft light behind the statement. Decorative. */}
        <span aria-hidden="true" className="pointer-events-none absolute -top-40 -start-40 w-[36rem] h-[36rem] rounded-full bg-brand-400/10 blur-3xl" />
        {/* Watermark: the brand's eight-point star, drawn large and faint at the panel's corner. */}
        <svg
          aria-hidden="true"
          viewBox="0 0 200 200"
          className="pointer-events-none absolute -bottom-40 -end-44 w-[34rem] h-[34rem] text-brand-500 opacity-[0.05]"
        >
          <g fill="none" stroke="currentColor" strokeWidth="1.2">
            <rect x="40" y="40" width="120" height="120" rx="6" />
            <rect x="40" y="40" width="120" height="120" rx="6" transform="rotate(45 100 100)" />
            <rect x="58" y="58" width="84" height="84" rx="4" />
            <rect x="58" y="58" width="84" height="84" rx="4" transform="rotate(45 100 100)" />
            <circle cx="100" cy="100" r="24" />
          </g>
        </svg>
        <div className="relative flex items-center gap-3">
          <BrandMark className="w-9 h-9" />
          <span className="font-display text-lg font-semibold tracking-tight">
            {tr('BidForge')} <span className="text-brand-700">{tr('AI')}</span>
          </span>
        </div>

        <div className="relative max-w-lg">
          <p className="text-sm font-medium text-brand-700">{tr('For bid teams in Saudi Arabia and the Gulf')}</p>
          <h1 className="mt-4 text-[2.6rem] leading-[1.1] font-semibold text-slate-950">
            {tr('A sourced first draft, ready for your experts to review.')}
          </h1>
          <p className="mt-5 text-base text-slate-600 leading-relaxed">
            {tr('Tender documents and approved company knowledge go in. A technical and a commercial proposal come out, each claim linked to its source and each release signed off by a named reviewer.')}
          </p>
          <ul className="mt-10 divide-y divide-line border-y border-line">
            {POINTS.map((p) => {
              const Icon = p.icon;
              return (
                <li key={p.title} className="flex gap-4 py-5">
                  <span className="mt-0.5 shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-lg bg-brand-100 text-brand-700 ring-1 ring-inset ring-brand-300">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{tr(p.title)}</p>
                    <p className="mt-1 text-sm text-slate-600 leading-relaxed">{tr(p.body)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative text-xs text-slate-500 max-w-md">
          {tr('BidForge prepares drafts. People decide: no bid is submitted, priced or exported without the required human approvals.')}
        </p>
      </section>

      {/* Sign-in */}
      <section className="app-ambient flex flex-col justify-center px-5 sm:px-10 py-10 lg:py-12">
        <div className="w-full max-w-md mx-auto sm:rounded-card sm:border sm:border-line sm:bg-surface sm:surface-grad sm:shadow-raised sm:p-8">
          <div className="flex items-center gap-2.5 lg:hidden mb-8">
            <BrandMark className="w-8 h-8" />
            <span className="font-display text-lg font-semibold tracking-tight text-slate-900">
              {tr('BidForge')} <span className="text-brand-700">{tr('AI')}</span>
            </span>
          </div>

          {ARABIC_UI_ENABLED && (
            <div className="flex justify-end mb-6">
              <button
                type="button"
                onClick={() => void toggleLanguage()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-control border border-line-strong bg-surface-raised text-xs font-medium text-slate-800 transition-colors hover:border-brand-400 hover:text-slate-900"
              >
                <Languages className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
                <span>{t.nav.switchLanguage}</span>
              </button>
            </div>
          )}

          <h2 className="text-3xl font-semibold text-slate-950">{tr('Sign in to your workspace')}</h2>
          <p className="mt-2 text-sm text-slate-600">{tr('Use the work email your administrator registered.')}</p>

          {error && (
            <Alert tone="danger" className="mt-6">
              {error}
            </Alert>
          )}

          {challengeToken ? (
            <form onSubmit={handleMfaSubmit} noValidate className="mt-6 space-y-4">
              <TextField
                id="mfa-code"
                label={tr('Authenticator or recovery code')}
                type="text"
                name="mfaCode"
                autoComplete="one-time-code"
                placeholder={tr('123456 or ABCDE-FGHIJ')}
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
              />
              <div className="flex items-center gap-3">
                <Button type="submit" loading={pending === 'mfa'} className="flex-1">
                  {tr('Verify & sign in')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setChallengeToken(null);
                    setMfaCode('');
                    setError(null);
                  }}
                >
                  {tr('Back')}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <TextField
              id="email"
              label={tr('Work email')}
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              placeholder={tr('name@company.com')}
              required
              value={email}
              error={emailError}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError(null);
              }}
            />
            <TextField
              id="password"
              ref={passwordRef}
              label={tr('Password')}
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              error={passwordError}
              onChange={(e) => {
                setPassword(e.target.value);
                if (passwordError) setPasswordError(null);
              }}
            />
            <Button
              type="submit"
              variant="primary"
              className="w-full"
              loading={pending === 'form'}
              disabled={busy}
            >
              {pending === 'form' ? tr('Signing in') : tr('Sign in')}
              {pending !== 'form' && <ArrowRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />}
            </Button>
          </form>
          )}

          <p className="mt-6 text-xs text-slate-500">
            {tr('By signing in you use BidForge under your company’s agreement.')}{' '}
            <a href="/privacy" className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-800">
              {tr('How BidForge handles personal data')}
            </a>
          </p>

          {demoAccounts.length > 0 && (
            <div className="mt-10 rounded-card border border-line bg-slate-50 p-4 sm:p-5">
              <div className="flex items-center gap-2 text-slate-900">
                <FlaskConical className="w-4 h-4 text-brand-600" aria-hidden="true" />
                <h3 className="text-sm font-semibold">{tr('Demo personas')}</h3>
              </div>
              <p className="mt-1.5 text-[13px] text-slate-600">
                {demoPassword
                  ? tr('This server runs in demo mode with fictional data. Pick a persona to sign in and see what each role can and cannot do.')
                  : tr('This server runs in demo mode with fictional data. Pick a persona to fill in its email, then enter the demo password your administrator set.')}
              </p>
              <div className="mt-4 space-y-4">
                {tenants.map((tenant) => (
                  <div key={tenant}>
                    <p className="text-xs font-medium text-slate-500 mb-1.5">{tenant}</p>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {demoAccounts
                        .filter((a) => a.tenant === tenant)
                        .map((acc) => (
                          <li key={acc.email}>
                            <button
                              type="button"
                              disabled={busy}
                              aria-busy={pending === acc.email || undefined}
                              onClick={() => handlePersona(acc)}
                              className="w-full text-start rounded-lg border border-line bg-surface px-3 py-2 transition-[border-color,transform] duration-150 hover:border-brand-400 active:translate-y-px disabled:opacity-60"
                            >
                              <span className="block text-[13px] font-semibold text-slate-900">
                                {tr(humanize(acc.role))}
                              </span>
                              <span className="block text-xs text-slate-500 truncate">
                                {pending === acc.email ? tr('Signing in…') : acc.name}
                              </span>
                            </button>
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="mt-8 text-xs text-slate-500">
            {tr('Trouble signing in? Ask your workspace administrator to check your account and role.')}
          </p>
        </div>
      </section>
    </main>
  );
}
