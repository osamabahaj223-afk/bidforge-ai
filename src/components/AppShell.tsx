'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpen,
  Bot,
  Building2,
  ChevronDown,
  CreditCard,
  FlaskConical,
  FolderKanban,
  Globe2,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Settings2,
  ShieldCheck,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ARABIC_UI_ENABLED, I18nProvider, useI18n } from '@/lib/i18n';
import { ARABIC_REVIEW_STATUS } from '@/lib/i18n/ar-catalogue';
import { applyNavMode } from '@/lib/nav';
import { DEFAULT_THEME, applyTheme, resolveTheme, type Theme } from '@/lib/theme';
import type { SessionContext } from '@/lib/types';
import { InstallAppMenuItem } from './InstallAppMenuItem';
import { SubscriptionBanner } from './SubscriptionBanner';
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

function displayName(name: string): string {
  return name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
}

interface NavItem {
  href: string;
  label: string;
  /** Shorter name for the phone tab bar. */
  short?: string;
  icon: LucideIcon;
  /** Other paths that belong to this item, e.g. a bid page belongs to Tenders. */
  also?: string[];
}

interface NavGroup {
  key: string;
  label: string;
  items: NavItem[];
}

function isActive(pathname: string, item: NavItem): boolean {
  return [item.href, ...(item.also ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * The frame around every signed-in screen: a side rail with the main navigation on large screens
 * (it folds down to icons), a top bar with the theme, language and account controls, and on phones
 * a tab bar along the bottom with a drawer for the rest of the menu.
 */
export function AppShell({
  session,
  children,
  compactNav = false,
}: {
  session: SessionContext;
  children: React.ReactNode;
  /** Start with the side rail folded to icons, for pages that need the width (the bid workspace). */
  compactNav?: boolean;
}) {
  return (
    <I18nProvider initialLanguage={session.preferredLanguage ?? 'en'}>
      <AppShellInner session={session} compactNav={compactNav}>
        {children}
      </AppShellInner>
    </I18nProvider>
  );
}

function AppShellInner({
  session,
  children,
  compactNav,
}: {
  session: SessionContext;
  children: React.ReactNode;
  compactNav: boolean;
}) {
  const { tr, lang, dir, t, toggleLanguage } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  // A compact page folds the rail for itself only; elsewhere the saved choice (a cookie on <html>) rules.
  const [collapsedOverride, setCollapsedOverride] = useState<boolean | undefined>(compactNav ? true : undefined);
  const [savedCollapsed, setSavedCollapsed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // The server already rendered the saved theme and rail width on <html>; read them back so the toggles match.
  useEffect(() => {
    setTheme(resolveTheme(document.documentElement.dataset.theme));
    setSavedCollapsed(document.documentElement.dataset.nav === 'collapsed');
  }, []);

  // Close the drawer and the account menu when the page changes.
  useEffect(() => {
    setDrawerOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  // Escape closes the drawer or the menu; a click outside closes the menu.
  useEffect(() => {
    if (!menuOpen && !drawerOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setDrawerOpen(false);
      }
    }
    function onPointer(e: MouseEvent) {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [menuOpen, drawerOpen]);

  // The page behind the open drawer does not scroll.
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    setTheme(next);
  }

  const collapsed = collapsedOverride ?? savedCollapsed;
  function toggleRail() {
    if (compactNav) {
      setCollapsedOverride(!collapsed);
      return;
    }
    applyNavMode(collapsed ? 'expanded' : 'collapsed');
    setSavedCollapsed(!collapsed);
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

  const groups: NavGroup[] = [
    {
      key: 'work',
      label: tr('Work'),
      items: [
        { href: '/dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
        { href: '/tenders', label: t.nav.tenders, short: tr('Tenders'), icon: FolderKanban, also: ['/bids'] },
        { href: '/ai', label: t.nav.ai, short: tr('AI agents'), icon: Bot },
      ],
    },
    {
      key: 'library',
      label: tr('Library'),
      items: [
        { href: '/knowledge', label: t.nav.knowledge, short: tr('Knowledge'), icon: BookOpen },
        { href: '/suppliers', label: t.nav.suppliers, icon: Building2 },
        { href: '/compliance', label: t.nav.compliance, icon: Scale },
      ],
    },
    {
      key: 'workspace',
      label: tr('Workspace'),
      items: [
        ...(showAdmin
          ? [{ href: '/admin', label: session.role === 'admin' ? t.nav.admin : t.nav.audit, icon: Settings2 }]
          : []),
        ...(session.role === 'admin' ? [{ href: '/subscription', label: tr('Subscription'), icon: CreditCard }] : []),
        ...(session.isPlatformOwner ? [{ href: '/platform', label: tr('All companies'), icon: Globe2 }] : []),
        { href: '/account', label: t.nav.security, icon: ShieldCheck },
      ],
    },
  ];
  const allItems = groups.flatMap((g) => g.items);
  const current = allItems.find((i) => isActive(pathname, i));
  // Four destinations on the phone tab bar; the fifth tab opens the drawer with the rest.
  const tabItems = allItems.filter((i) => ['/dashboard', '/tenders', '/ai', '/knowledge'].includes(i.href));

  const iconBtn =
    'inline-flex items-center justify-center h-9 rounded-control border border-line bg-surface/70 text-slate-700 transition-colors hover:border-brand-400 hover:text-slate-950';
  const folded = (rail: boolean) => rail && collapsed;

  function navLinks(rail: boolean, onNavigate?: () => void) {
    return (
      <div className="space-y-5">
        {groups.map((g) => (
          <div key={g.key}>
            <p className={cx('px-3 pb-1.5 text-[11px] font-medium text-slate-500', rail && 'nav-label')}>{g.label}</p>
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      aria-label={folded(rail) ? item.label : undefined}
                      title={folded(rail) ? item.label : undefined}
                      className={cx(
                        'group relative flex items-center gap-3 h-10 px-3 rounded-control text-[13.5px] font-medium transition-colors',
                        rail && 'nav-center',
                        active
                          ? 'bg-brand-50 text-slate-950 ring-1 ring-inset ring-brand-200'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      )}
                    >
                      {active && <span aria-hidden="true" className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-brand-500" />}
                      <Icon
                        className={cx('w-[18px] h-[18px] shrink-0', active ? 'text-brand-700' : 'text-slate-500 group-hover:text-slate-700')}
                        aria-hidden="true"
                      />
                      <span className={cx('truncate', rail && 'nav-label')}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    );
  }

  function brand(rail: boolean) {
    return (
      <Link href="/dashboard" className="flex items-center gap-3 min-w-0 rounded-md" aria-label={folded(rail) ? tr('BidForge AI') : undefined}>
        <BrandMark className="w-9 h-9" />
        <span className={cx('flex flex-col leading-tight min-w-0', rail && 'nav-label')}>
          <span className="font-display font-semibold tracking-tight text-[15px] text-slate-950">
            BidForge <span className="text-brand-700">AI</span>
          </span>
          <span className="text-[11px] text-slate-500 truncate">{t.nav.brandSubtitle}</span>
        </span>
      </Link>
    );
  }

  function workspaceCard(rail: boolean) {
    return (
      <div className={cx('rounded-card border border-line bg-surface-sunken p-3', rail && 'nav-label')}>
        <p className="text-[11px] text-slate-500">{tr('Workspace')}</p>
        <p dir="auto" className="mt-0.5 text-[13px] font-semibold text-slate-900 line-clamp-2">
          {session.tenantName}
        </p>
        <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-slate-600">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
          {tr(humanize(session.role))}
        </p>
      </div>
    );
  }

  return (
    <ToastProvider>
      <div className="app-shell app-ambient min-h-dvh lg:flex" data-collapsed={collapsedOverride === undefined ? undefined : String(collapsedOverride)}>
        {/* ---- Side rail (large screens) ---- */}
        {/* The outer column stretches to the page's full height; the rail inside stays in view. */}
        <div className="app-sidebar hidden lg:block shrink-0 border-e border-line bg-surface/85">
        <aside className="sticky top-0 z-40 h-dvh flex flex-col">
          <div className="nav-center flex items-center h-16 px-4 border-b border-line">{brand(true)}</div>
          <nav aria-label={tr('Main navigation')} className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
            {workspaceCard(true)}
            {navLinks(true)}
          </nav>
          <div className="border-t border-line p-3">
            <button
              type="button"
              onClick={toggleRail}
              aria-expanded={!collapsed}
              aria-label={collapsed ? tr('Expand the menu') : undefined}
              title={collapsed ? tr('Expand the menu') : undefined}
              className="nav-center w-full flex items-center gap-3 h-9 px-3 rounded-control text-[13px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              {collapsed ? (
                <PanelLeftOpen className="w-[18px] h-[18px] shrink-0 rtl:-scale-x-100" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-[18px] h-[18px] shrink-0 rtl:-scale-x-100" aria-hidden="true" />
              )}
              <span className="nav-label">{tr('Collapse the menu')}</span>
            </button>
          </div>
        </aside>
        </div>

        <div className="app-main-col min-w-0 flex-1 min-h-dvh flex flex-col">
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

          {/* ---- Top bar ---- */}
          <header className="glass sticky top-0 z-30 border-b border-line">
            <div className="max-w-[90rem] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={tr('Open the menu')}
                  aria-expanded={drawerOpen}
                  className={cx(iconBtn, 'w-9 shrink-0 lg:hidden')}
                >
                  <Menu className="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
                {/* Phones under 360px show the menu button alone so the controls fit. */}
                <div className="lg:hidden min-w-0 max-[359px]:hidden">
                  <Link href="/dashboard" className="flex items-center gap-2 min-w-0 rounded-md">
                    <BrandMark className="w-7 h-7" />
                    <span className="font-display font-semibold tracking-tight text-[15px] text-slate-950 max-sm:sr-only">
                      BidForge <span className="text-brand-700">AI</span>
                    </span>
                  </Link>
                </div>
                {current && (
                  <p className="hidden lg:flex items-center gap-2 min-w-0 text-[13px] text-slate-500">
                    <span dir="auto" className="truncate max-w-[20rem]">
                      {session.tenantName}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      /
                    </span>
                    <span className="font-medium text-slate-900 truncate">{current.label}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={dark ? tr('Switch to light theme') : tr('Switch to dark theme')}
                  aria-pressed={dark}
                  className={cx(iconBtn, 'w-9')}
                >
                  {dark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
                </button>

                {ARABIC_UI_ENABLED && (
                  <button
                    type="button"
                    onClick={() => void toggleLanguage()}
                    aria-pressed={rtl}
                    title={t.nav.switchLanguage}
                    lang={rtl ? 'en' : 'ar'}
                    className={cx(iconBtn, 'gap-1.5 px-2.5 text-xs font-semibold')}
                  >
                    <Languages className="w-4 h-4 text-brand-700" aria-hidden="true" />
                    {/* The other language's name, on every screen size, so the switch is easy to find. */}
                    <span>{t.nav.switchLanguage}</span>
                  </button>
                )}

                <div className="relative" ref={menuRef}>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-expanded={menuOpen}
                    aria-haspopup="menu"
                    aria-label={tr('Account menu')}
                    className={cx(iconBtn, 'gap-2 ps-1 pe-2 text-slate-900')}
                  >
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg accent-fill text-[11px] font-semibold">
                      {initials(session.name)}
                    </span>
                    <span className="hidden md:inline max-w-[9rem] truncate text-xs font-medium">{displayName(session.name)}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  </button>

                  {menuOpen && (
                    <div className="absolute end-0 mt-2 w-64 rounded-card border border-line-strong bg-surface-raised/95 backdrop-blur-xl shadow-pop py-1.5 z-50 text-slate-900 animate-fade-in">
                      <div className="px-3 pt-1.5 pb-2.5 border-b border-line">
                        <p className="text-[13px] font-semibold truncate">{displayName(session.name)}</p>
                        <p className="text-xs text-slate-500 truncate">{session.email}</p>
                        <p className="mt-1 text-[11px] text-slate-600">{tr(humanize(session.role))}</p>
                      </div>
                      <Link
                        href="/account"
                        onClick={() => setMenuOpen(false)}
                        className="mt-1 flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-100"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                        <span>{t.nav.security}</span>
                      </Link>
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

          <main id="main-content" className="flex-1 w-full max-w-[90rem] mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-10 lg:pb-16">
            <SubscriptionBanner pathname={pathname} />
            {children}
          </main>

          {/* On phones the footer also leaves room for the tab bar fixed along the bottom. */}
          <footer className="border-t border-line max-lg:pb-[calc(4rem+env(safe-area-inset-bottom))]">
            <div className="max-w-[90rem] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                {tr('Drafts, estimates and checks are prepared for human review. Tax, legal and procurement defaults require authorized review before use.')}
              </p>
              <span className="text-xs font-medium text-slate-500">{tr('BidForge AI')}</span>
            </div>
          </footer>
        </div>

        {/* ---- Phone tab bar ---- */}
        <nav data-tabbar aria-label={tr('Quick navigation')} className="glass lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-line tabbar-safe">
          <ul className="grid grid-cols-5 h-16">
            {tabItems.map((item) => {
              const active = isActive(pathname, item);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'h-full flex flex-col items-center justify-center gap-1 px-1 text-[10.5px] font-medium leading-tight text-center',
                      active ? 'text-brand-700' : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    <span
                      className={cx(
                        'inline-flex items-center justify-center w-11 h-7 rounded-full transition-colors',
                        active && 'bg-brand-100 ring-1 ring-inset ring-brand-200'
                      )}
                    >
                      <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                    </span>
                    <span className="line-clamp-1 max-w-full">{item.short ?? item.label}</span>
                  </Link>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-expanded={drawerOpen}
                className="w-full h-full flex flex-col items-center justify-center gap-1 text-[10.5px] font-medium text-slate-500 hover:text-slate-800"
              >
                <span className="inline-flex items-center justify-center w-11 h-7 rounded-full">
                  <Menu className="w-[18px] h-[18px]" aria-hidden="true" />
                </span>
                <span>{tr('More')}</span>
              </button>
            </li>
          </ul>
        </nav>

        {/* ---- Phone and tablet drawer ---- */}
        {drawerOpen && (
          <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={tr('Main navigation')}>
            <button
              type="button"
              aria-label={tr('Close the menu')}
              onClick={() => setDrawerOpen(false)}
              className="absolute inset-0 bg-black/55 backdrop-blur-sm animate-fade-in"
            />
            <div className="absolute inset-y-0 start-0 w-[19rem] max-w-[86vw] flex flex-col bg-surface border-e border-line shadow-pop animate-fade-in">
              <div className="flex items-center justify-between gap-2 h-16 px-4 border-b border-line">
                {brand(false)}
                <button type="button" autoFocus onClick={() => setDrawerOpen(false)} aria-label={tr('Close the menu')} className={cx(iconBtn, 'w-9 shrink-0')}>
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
                {workspaceCard(false)}
                {navLinks(false, () => setDrawerOpen(false))}
              </div>
              <div className="border-t border-line p-3 tabbar-safe">
                <InstallAppMenuItem onDone={() => setDrawerOpen(false)} />
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    void handleLogout();
                  }}
                  disabled={signingOut}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-control text-xs text-start text-red-700 hover:bg-slate-100"
                >
                  <LogOut className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" />
                  <span>{signingOut ? t.nav.signingOut : t.nav.signOut}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ToastProvider>
  );
}
