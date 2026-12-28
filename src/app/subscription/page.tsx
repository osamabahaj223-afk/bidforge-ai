import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { SubscriptionClient, type SubscriptionPageData } from '@/components/SubscriptionClient';
import { publicPlanCatalogue } from '@/lib/subscriptions/plans';
import { requirePageSession } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { isPlatformOwner, subscriptionSnapshot } from '@/server/services/subscriptions';

export const metadata: Metadata = { title: 'Subscription' };
export const dynamic = 'force-dynamic';

export default async function SubscriptionPage() {
  const session = await requirePageSession();
  if (session.role !== 'admin') redirect('/dashboard');
  const db = await tenantDb(session.tenantId);
  const snapshot = await subscriptionSnapshot(db, session.tenantId);
  const data: SubscriptionPageData = { ...snapshot, plans: publicPlanCatalogue(), platformOwner: isPlatformOwner(session) };
  return (
    <AppShell session={session}>
      <SubscriptionClient session={session} initial={JSON.parse(JSON.stringify(data)) as SubscriptionPageData} />
    </AppShell>
  );
}
