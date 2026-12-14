'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, Building2, ChevronDown, FlaskConical, Languages, LogOut, Moon, Settings2, ShieldCheck, Sun } from 'lucide-react';
import { ARABIC_UI_ENABLED, I18nProvider, useI18n } from '@/lib/i18n';
import type { SessionContext } from '@/lib/types';
import { BrandMark } from './ui/BrandMark';
import { ToastProvider } from './ui/Toast';
import { cx, humanize } from './ui/cx';

function initials(name: string): string {
  const parts = name
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

export function AppShell({
  session,
  children,
}: {
  session: SessionContext;
  children: React.ReactNode;
}) {
  return (
    <I18nProvider initialLanguage={session.preferredLanguage ?? 'en'}>
      <AppShellInner session={session}>{children}</AppShellInner>
    </I18nProvider>
  );
}

function AppShellInner({
  session,
  children,
}: {
  session: SessionContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang, dir, t, toggleLanguage } = useI18n();
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    const needsSetup =
      Boolean(session.mustChangePassword) ||
      (!session.isDemoTenant && Boolean(session.mfaRequired) && !Boolean(session.mfaEnabled));
    if (needsSetup && pathname !== '/account') {
      router.replace('/account');
    }
  }, [session.mustChangePassword, session.isDemoTenant, session.mfaRequired, session.mfaEnabled, pathname, router]);

  async function handleLogout() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      if (!res.ok) {
        setSignOutError(lang === 'ar' ? 'فشل تسجيل الخروج. حاول مرة أخرى.' : 'Sign-out failed. Try again.');
        return;
      }
      router.push('/login');
      router.refresh();
    } catch {
      setSignOutError(
        lang === 'ar'
          ? 'فشل تسجيل الخروج: لا يوجد اتصال بالخادم.'
          : 'Sign-out failed: no connection to the server.'
      );
    } finally {
      setSigningOut(false);
    }
  }

  const rtl = dir === 'rtl';
  const dark = theme === 'dark';
  const showAdmin =
    session.role === 'admin' || session.role === 'auditor' || session.role === 'executive_approver';
  const utilityItems = [
    { href: '/knowledge', label: t.nav.knowledge, icon: BookOpen },
    { href: '/suppliers', label: t.nav.suppliers, icon: Building2 },
    ...(showAdmin
      ? [{ href: '/admin', label: session.role === 'admin' ? t.nav.admin : t.nav.audit, icon: Settings2 }]
      : []),
    { href: '/account', label: t.nav.security, icon: ShieldCheck },
  ];

  return (
    <ToastProvider>
      <div className={cx('min-h-dvh flex flex-col transition-colors', dark ? 'bg-[#09090B] text-[#FAFAFA]' : 'bg-canvas text-slate-900')}>
        {session.isDemoTenant && (
          <div className={cx('border-b px-4 py-1.5 text-xs', dark ? 'bg-amber-950/40 border-amber-900/60 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-950')}>
            <p className="max-w-7xl mx-auto flex items-center justify-center gap-2 text-center">
              <FlaskConical className="w-3.5 h-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              <span>
                <strong className="font-semibold">Demo workspace.</strong> Fictional sample data. Nothing here is
                legal advice or a compliance certification.
              </span>
            </p>
          </div>
        )}

        <header className={cx('sticky top-0 z-30 backdrop-blur border-b', dark ? 'bg-[#09090B]/95 border-[#27272A]' : 'bg-surface/95 border-line')}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <Link href="/dashboard" className="flex items-center gap-3 shrink-0 rounded-md">
              <BrandMark />
              <div className="flex flex-col leading-tight">
                <span className={cx('font-display font-semibold tracking-tight text-base', dark ? 'text-[#FAFAFA]' : 'text-slate-900')}>
                  BidForge
                </span>
                <span className={cx('text-[11px]', dark ? 'text-[#A1A1AA]' : 'text-slate-500')}>
                  {t.nav.brandSubtitle}
                </span>
              </div>
            </Link>

            <div className="flex items-center gap-2 sm:gap-3">
              <span className={cx('hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border', dark ? 'bg-[#141417] border-[#27272A] text-[#A1A1AA]' : 'bg-slate-100 border-line text-slate-700')}>
                <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" aria-hidden="true" />
                <span>{humanize(session.role)}</span>
              </span>

              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                aria-label="Toggle dark or light theme"
                className={cx('inline-flex items-center justify-center w-8 h-8 rounded-md border text-xs transition-colors', dark ? 'border-[#27272A] bg-[#141417] text-[#A1A1AA] hover:text-[#FAFAFA]' : 'border-line-strong bg-surface text-slate-700 hover:bg-slate-50')}
              >
                {dark ? <Sun className="w-3.5 h-3.5" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5" aria-hidden="true" />}
              </button>

              {ARABIC_UI_ENABLED && (
                <button
                  type="button"
                  onClick={() => void toggleLanguage()}
                  aria-pressed={rtl}
                  className={cx('inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors', dark ? 'border-[#27272A] bg-[#141417] text-[#FAFAFA] hover:border-[#3F3F46]' : 'border-line-strong bg-surface text-slate-700 hover:bg-slate-50')}
                >
                  <Languages className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                  <span>{t.nav.switchLanguage}</span>
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-expanded={menuOpen}
                  className={cx('inline-flex items-center gap-2 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors', dark ? 'border-[#27272A] bg-[#141417] text-[#FAFAFA] hover:border-[#3F3F46]' : 'border-line-strong bg-surface text-slate-700 hover:bg-slate-50')}
                >
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-[#10B981]/20 text-[#10B981] text-[10px] font-semibold">
                    {initials(session.name)}
                  </span>
                  <span className="hidden sm:inline max-w-[9rem] truncate">{session.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#A1A1AA]" aria-hidden="true" />
                </button>

                {menuOpen && (
                  <div
                    className={cx('absolute end-0 mt-2 w-56 rounded-lg border shadow-xl py-1.5 z-40', dark ? 'bg-[#141417] border-[#27272A] text-[#FAFAFA]' : 'bg-surface border-line text-slate-900')}
                    onMouseLeave={() => setMenuOpen(false)}
                  >
                    <Link
                      href="/dashboard"
                      onClick={() => setMenuOpen(false)}
                      className={cx('flex items-center gap-2.5 px-3 py-2 text-xs', dark ? 'hover:bg-[#27272A]/60' : 'hover:bg-slate-100')}
                    >
                      <span>{t.nav.dashboard}</span>
                    </Link>
                    <Link
                      href="/tenders"
                      onClick={() => setMenuOpen(false)}
                      className={cx('flex items-center gap-2.5 px-3 py-2 text-xs', dark ? 'hover:bg-[#27272A]/60' : 'hover:bg-slate-100')}
                    >
                      <span>{t.nav.tenders}</span>
                    </Link>
                    <div className={cx('my-1 border-t', dark ? 'border-[#27272A]' : 'border-line')} />
                    {utilityItems.map((u) => {
                      const Icon = u.icon;
                      return (
                        <Link
                          key={u.href}
                          href={u.href}
                          onClick={() => setMenuOpen(false)}
                          className={cx('flex items-center gap-2.5 px-3 py-2 text-xs', dark ? 'hover:bg-[#27272A]/60' : 'hover:bg-slate-100')}
                        >
                          <Icon className="w-3.5 h-3.5 text-[#A1A1AA]" aria-hidden="true" />
                          <span>{u.label}</span>
                        </Link>
                      );
                    })}
                    <div className={cx('my-1 border-t', dark ? 'border-[#27272A]' : 'border-line')} />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void handleLogout();
                      }}
                      disabled={signingOut}
                      className={cx('w-full flex items-center gap-2.5 px-3 py-2 text-xs text-start', dark ? 'text-red-400 hover:bg-[#27272A]/60' : 'text-red-700 hover:bg-slate-100')}
                    >
                      <LogOut className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" />
                      <span>{signingOut ? t.nav.signingOut : t.nav.signOut}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {signOutError && (
          <div role="alert" className="bg-red-950/60 border-b border-red-900 px-4 py-2 text-sm text-red-200 text-center">
            {signOutError}
          </div>
        )}

        <main id="main-content" className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-12">
          {children}
        </main>

        <footer className={cx('border-t', dark ? 'border-[#27272A] bg-[#09090B]' : 'border-line bg-surface/60')}>
          <p className={cx('max-w-7xl mx-auto px-4 sm:px-6 py-4 text-xs', dark ? 'text-[#A1A1AA]' : 'text-slate-500')}>
            Drafts, estimates and checks are prepared for human review. Tax, legal and procurement defaults require
            authorized review before use.
          </p>
        </footer>
      </div>
    </ToastProvider>
  );
}
