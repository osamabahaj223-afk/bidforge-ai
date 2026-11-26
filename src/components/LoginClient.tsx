'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Lock, AlertCircle, UserCheck } from 'lucide-react';

const DEMO_ACCOUNTS = [
  { email: 'owner@demo-najd.example', role: 'bid_owner', label: 'Bid Owner (Tenant A — Najd Systems)' },
  { email: 'tech@demo-najd.example', role: 'technical_reviewer', label: 'Technical Reviewer (Tenant A)' },
  { email: 'finance@demo-najd.example', role: 'commercial_reviewer', label: 'Commercial Reviewer (Tenant A)' },
  { email: 'exec@demo-najd.example', role: 'executive_approver', label: 'Executive Approver (Tenant A)' },
  { email: 'admin@demo-najd.example', role: 'admin', label: 'Tenant Admin (Tenant A)' },
  { email: 'auditor@demo-najd.example', role: 'auditor', label: 'Auditor (Tenant A)' },
  { email: 'owner@demo-redsea.example', role: 'bid_owner', label: 'Isolated Tenant B Owner (Red Sea)' },
];

export function LoginClient({
  demoModeEnabled,
  demoPassword,
}: {
  demoModeEnabled: boolean;
  demoPassword: string | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState(demoModeEnabled ? 'owner@demo-najd.example' : '');
  const [password, setPassword] = useState(demoModeEnabled && demoPassword ? demoPassword : '');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submitLogin(loginEmail: string, loginPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed');
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('Network error during login');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main id="main-content" className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6">
      <div className={`w-full mx-auto ${demoModeEnabled ? 'max-w-4xl grid md:grid-cols-2 gap-8 items-start' : 'max-w-md'}`}>
        <section className="bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8">
          <div className="flex items-center gap-2.5 mb-2">
            <ShieldCheck className="w-7 h-7 text-sky-700" aria-hidden="true" />
            <h1 className="text-xl font-bold text-slate-900">BidForge AI</h1>
          </div>
          <p className="text-sm text-slate-600 mb-6">
            Governed B2B Proposal &amp; Tender Workspace — <em>&ldquo;A sourced first draft, ready for your experts to review.&rdquo;</em>
          </p>

          {error && (
            <div role="alert" className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitLogin(email, password);
            }}
            className="space-y-4"
          >
            <div>
              <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1">
                Work Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-sky-600"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-sky-600"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span>{loading ? 'Signing in...' : 'Sign in'}</span>
            </button>
          </form>

          <p className="mt-5 text-[11px] text-slate-500 border-t border-slate-100 pt-4">
            Security notice: Production deployments use PostgreSQL with fail-closed RLS, managed secrets, and require customer legal/security review.
          </p>
        </section>

        {demoModeEnabled && demoPassword && (
          <section className="bg-white border border-amber-200 rounded-xl shadow-sm p-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold mb-3">
              Local Synthetic Demo Mode
            </div>
            <h2 className="text-base font-bold text-slate-900 mb-1">Role &amp; Tenant Isolation Quick Sign-In</h2>
            <p className="text-xs text-slate-600 mb-4">
              Available strictly when <code>ENABLE_DEMO_MODE=true</code> in non-production environments to test multi-stage approvals, separation of duties, and tenant boundaries.
            </p>

            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(demoPassword);
                    submitLogin(acc.email, demoPassword);
                  }}
                  className="w-full text-start px-3 py-2 rounded-lg border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 transition-colors flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-800">{acc.label}</div>
                    <div className="text-[11px] text-slate-500">{acc.email}</div>
                  </div>
                  <UserCheck className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
