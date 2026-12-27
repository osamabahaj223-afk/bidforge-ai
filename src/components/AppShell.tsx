'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, Bot, Building2, ChevronDown, FlaskConical, Languages, LogOut, Moon, Settings2, ShieldCheck, Sun } from 'lucide-react';
import { ARABIC_UI_ENABLED, I18nProvider, useI18n } from '@/lib/i18n';
import { ARABIC_REVIEW_STATUS } from '@/lib/i18n/ar-catalogue';
import { DEFAULT_THEME, applyTheme, resolveTheme, type Theme } from '@/lib/theme';
import type { SessionContext } from '@/lib/types';
import { InstallAppMenuItem } from './InstallAppMenuItem';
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
  const { tr } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const { lang, dir, t, toggleLanguage } = useI18n();
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  // The server already rendered the saved theme on <html>; read it back so the toggle matches.
  useEffect(() => {
    setTheme(resolveTheme(document.documentElement.dataset.theme));
  }, []);

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    setTheme(next);
  }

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
        setSignOutError(lang === 'ar' ? 'فشل تسجيل الخروج. حاول مرة أخرى.' : tr('Sign-out failed. Try again.'));
        return;
      }
      router.push('/login');
      router.refresh();
    } catch {
      setSignOutError(
        lang === 'ar'
          ? 'فشل تسجيل الخروج: لا يوجد اتصال بالخادم.'
          : tr('Sign-out failed: no connection to the server.')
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
    { href: '/ai', label: t.nav.ai, icon: Bot },
    { href: '/knowledge', label: t.nav.knowledge, icon: BookOpen },
    { href: '/suppliers', label: t.nav.suppliers, icon: Building2 },
    ...(showAdmin
      ? [{ href: '/admin', label: session.role === 'admin' ? t.nav.admin : t.nav.audit, icon: Settings2 }]
      : []),
    { href: '/account', label: t.nav.security, icon: ShieldCheck },
  ];

  const navItems = [
    { href: '/dashboard', label: t.nav.dashboard },
    { href: '/tenders', label: t.nav.tenders },
  ];
  const chip =
    'inline-flex items-center justify-center h-8 rounded-lg border border-line-strong bg-surface-raised/80 text-xs font-medium text-slate-700 transition-colors hover:border-brand-400 hover:text-slate-900';

  return (
    <ToastProvider>
      <div className="min-h-dvh flex flex-col">
        {session.isDemoTenant && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
            <p className="max-w-[90rem] mx-auto flex items-center justify-center gap-2 text-center">
              <FlaskConical className="w-3.5 h-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                <strong className="font-semibold">{tr('Demo workspace.')}</strong> {tr('Fictional sample data. Nothing here is legal advice or a compliance certification.')}
              </span>
            </p>
          </div>
        )}

        <header className="sticky top-0 z-30 border-b border-line bg-canvas/75 backdrop-blur-xl backdrop-saturate-150">
          <div className="max-w-[90rem] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center min-w-0">
              <Link href="/dashboard" className="flex items-center gap-3 shrink-0 rounded-md">
                <BrandMark />
                {/* The smallest phones (under 360px) show the mark alone so the header buttons fit. */}
                <div className="flex flex-col leading-tight max-[359px]:sr-only">
                  <span className="font-display font-semibold tracking-tight text-base text-slate-900">
                    BidForge <span className="text-brand-700">AI</span>
                  </span>
                  {/* Phones have no room for the subtitle beside the header buttons. */}
                  <span className="hidden sm:inline text-[11px] text-slate-500">{t.nav.brandSubtitle}</span>
                </div>
              </Link>

            </div>

            <div className="flex items-center gap-1.5 sm:gap-3">
              <span className="hidden md:inline-flex items-center gap-2 h-8 px-3 rounded-full text-xs border border-line bg-surface/60 text-slate-600">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                <span>{tr(humanize(session.role))}</span>
              </span>

              {/* On phones only the icon shows, so the AI dashboard is one tap away there too. */}
              <Link
                href="/ai"
                aria-current={pathname === '/ai' ? 'page' : undefined}
                aria-label={t.nav.ai}
                title={t.nav.ai}
                className={cx(chip, 'w-8 sm:w-auto sm:gap-1.5 sm:px-2.5', pathname === '/ai' && 'border-brand-400 text-slate-900')}
              >
                <Bot className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
                <span className="hidden sm:inline">{t.nav.ai}</span>
              </Link>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={dark ? tr('Switch to light theme') : tr('Switch to dark theme')}
                aria-pressed={dark}
                className={cx(chip, 'w-8')}
              >
                {dark ? <Sun className="w-3.5 h-3.5" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5" aria-hidden="true" />}
              </button>

              {ARABIC_UI_ENABLED && (
                <button
                  type="button"
                  onClick={() => void toggleLanguage()}
                  aria-pressed={rtl}
                  title={t.nav.switchLanguage}
                  lang={rtl ? 'en' : 'ar'}
                  className={cx(chip, 'gap-1.5 px-2.5 font-semibold')}
                >
                  <Languages className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
                  {/* The other language's name, on every screen size, so the switch is easy to find. */}
                  <span>{t.nav.switchLanguage}</span>
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className={cx(chip, 'gap-2 px-2.5 text-slate-900')}
                >
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-md accent-fill text-[10px] font-semibold">
                    {initials(session.name)}
                  </span>
                  <span className="hidden sm:inline max-w-[9rem] truncate">{session.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                </button>

                {menuOpen && (
                  <div
                    className="absolute end-0 mt-2 w-60 rounded-xl border border-line-strong bg-surface-raised/95 backdrop-blur-xl shadow-pop py-1.5 z-40 text-slate-900 animate-fade-in"
                    onMouseLeave={() => setMenuOpen(false)}
                  >
                    {navItems.map((n) => (
                      <Link
                        key={n.href}
                        href={n.href}
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-100"
                      >
                        <span>{n.label}</span>
                      </Link>
                    ))}
                    <div className="my-1 border-t border-line" />
                    {utilityItems.map((u) => {
                      const Icon = u.icon;
                      return (
                        <Link
                          key={u.href}
                          href={u.href}
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-100"
                        >
                          <Icon className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          <span>{u.label}</span>
                        </Link>
                      );
                    })}
                    <InstallAppMenuItem onDone={() => setMenuOpen(false)} />
                    <div className="my-1 border-t border-line" />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void handleLogout();
                      }}
                      disabled={signingOut}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-start text-red-700 hover:bg-slate-100"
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
          <div role="alert" className="bg-red-50 border-b border-red-200 px-4 py-2 text-sm text-red-800 text-center">
            {signOutError}
          </div>
        )}

        {rtl && ARABIC_REVIEW_STATUS === 'machine' && (
          <p role="note" className="border-b border-line bg-amber-50 px-4 py-1.5 text-xs text-amber-900 text-center">
            {tr('The Arabic wording on these screens was machine-translated and is waiting for review by a native speaker.')}
          </p>
        )}

        <main id="main-content" className="flex-1 w-full max-w-[90rem] mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-16">
          {children}
        </main>

        <footer className="border-t border-line bg-canvas/60">
          <div className="max-w-[90rem] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              {tr('Drafts, estimates and checks are prepared for human review. Tax, legal and procurement defaults require authorized review before use.')}
            </p>
            <span className="text-xs font-medium text-slate-500">{tr('BidForge AI')}</span>
          </div>
        </footer>
      </div>
    </ToastProvider>
  );
}
