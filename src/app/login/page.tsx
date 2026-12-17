import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { LoginForm, type DemoAccount } from '@/components/LoginForm';
import { I18nProvider } from '@/lib/i18n';
import { LANGUAGE_COOKIE, resolveLanguage } from '@/lib/i18n/language';
import { getServerSession } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { DEMO_PASSWORD } from '@/server/db/seed';

export const metadata: Metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

// Synthetic personas created by the demo seed (src/server/db/seed.ts). Fictional people and tenants.
const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: 'admin@demo-najd.example', role: 'admin', name: 'Khalid Al-Saud', tenant: 'Najd Systems & Advisory (demo)' },
  { email: 'owner@demo-najd.example', role: 'bid_owner', name: 'Tariq Al-Mansoor (Bidder)', tenant: 'Najd Systems & Advisory (demo)' },
  { email: 'tech@demo-najd.example', role: 'technical_reviewer', name: 'Noura Al-Harbi (Tech Reviewer)', tenant: 'Najd Systems & Advisory (demo)' },
  { email: 'finance@demo-najd.example', role: 'commercial_reviewer', name: 'Faisal Al-Qahtani (Commercial Reviewer)', tenant: 'Najd Systems & Advisory (demo)' },
  { email: 'exec@demo-najd.example', role: 'executive_approver', name: 'Salma Al-Dosari (Executive Approver)', tenant: 'Najd Systems & Advisory (demo)' },
];

export default async function LoginPage() {
  const session = await getServerSession();
  if (session) redirect('/dashboard');

  // Demo personas are only ever listed when the server itself runs in demo mode.
  // One-click sign-in is offered only for the built-in synthetic password; when an operator sets
  // DEMO_USER_PASSWORD, that value is never sent to the browser.
  const cfg = getConfig();
  const demoMode = cfg.enableDemoMode;
  const demoPassword = demoMode && !cfg.demoUserPassword ? DEMO_PASSWORD : undefined;

  const lang = resolveLanguage((await cookies()).get(LANGUAGE_COOKIE)?.value);

  // Before sign-in the language choice lives only in the bf_lang cookie (no account to save it on).
  return (
    <I18nProvider initialLanguage={lang} persist={false}>
      <LoginForm demoAccounts={demoMode ? DEMO_ACCOUNTS : []} demoPassword={demoPassword} />
    </I18nProvider>
  );
}
