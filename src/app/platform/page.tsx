import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PlatformSubscriptionsClient, type PlatformPageData } from '@/components/PlatformSubscriptionsClient';
import { publicPlanCatalogue } from '@/lib/subscriptions/plans';
import { requirePageSession } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { isPlatformOwner, listCompanies, platformSummary } from '@/server/services/subscriptions';

export const metadata: Metadata = { title: 'All companies' };
export const dynamic = 'force-dynamic';

export default async function PlatformPage() {
  const session = await requirePageSession();
  if (!isPlatformOwner(session)) redirect('/dashboard');
  const companies = await listCompanies(await ensureDbReady());
  const data: PlatformPageData = { companies, summary: platformSummary(companies), plans: publicPlanCatalogue() };
  return (
    <AppShell session={session}>
      <PlatformSubscriptionsClient initial={JSON.parse(JSON.stringify(data)) as PlatformPageData} />
    </AppShell>
  );
}
