import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { ComplianceStandardsClient } from '@/components/ComplianceStandardsClient';
import { getServerSession } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Compliance & Standards' };

export default async function CompliancePage() {
  const session = await getServerSession();
  if (!session) redirect('/login');

  return (
    <AppShell session={session}>
      <ComplianceStandardsClient isAdmin={session.role === 'admin'} />
    </AppShell>
  );
}
