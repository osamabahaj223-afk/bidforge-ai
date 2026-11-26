'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldCheck, FileText, BookOpen, Settings, LogOut, Languages, AlertTriangle } from 'lucide-react';
import type { SessionContext } from '@/lib/types';

export function AppShell({
  session,
  children,
}: {
  session: SessionContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [dir, setDir] = useState<'ltr' | 'rtl'>('ltr');

  useEffect(() => {
    document.documentElement.dir = dir;
    document.documentElement.lang = dir === 'rtl' ? 'ar' : 'en';
  }, [dir]);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const navItems = [
    { href: '/dashboard', label: dir === 'rtl' ? 'لوحة العروض' : 'Bid Pipeline', icon: FileText },
    { href: '/knowledge', label: dir === 'rtl' ? 'مكتبة المعرفة' : 'Knowledge Library', icon: BookOpen },
    ...(session.role === 'admin' || session.role === 'auditor' || session.role === 'executive_approver'
      ? [{ href: '/admin', label: dir === 'rtl' ? 'الإدارة والتدقيق' : 'Admin & Audit', icon: Settings }]
      : []),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {session.isDemoTenant && (
        <div
          role="status"
          className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-xs text-amber-950 flex items-center justify-center gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            <strong>SYNTHETIC DEMO WORKSPACE:</strong> Seeded with fictional KSA sample data & deterministic demo fallback. Not legal advice or compliance certification.
          </span>
        </div>
      )}

      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link href="/dashboard" className="flex items-center gap-2 font-semibold text-slate-900">
              <ShieldCheck className="w-5 h-5 text-sky-700" aria-hidden="true" />
              <span>BidForge AI</span>
            </Link>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-3 py-1.5 rounded-md text-sm font-medium flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-sky-50 text-sky-800 border border-sky-200'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDir((prev) => (prev === 'ltr' ? 'rtl' : 'ltr'))}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5"
              aria-label="Toggle LTR English and RTL Arabic layout direction"
            >
              <Languages className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dir === 'ltr' ? 'LTR (EN)' : 'RTL (AR)'}</span>
            </button>

            <div className="hidden sm:flex flex-col text-end">
              <span className="text-xs font-semibold text-slate-800">{session.name}</span>
              <span className="text-[11px] text-slate-500">
                {session.role} · {session.tenantName}
              </span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-red-700 hover:border-red-200 hover:bg-red-50"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {children}
      </main>
    </div>
  );
}
