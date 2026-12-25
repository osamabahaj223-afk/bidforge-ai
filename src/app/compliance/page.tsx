import type { Metadata } from 'next';
import { AppShell } from '@/components/AppShell';
import { ComplianceStandardsClient } from '@/components/ComplianceStandardsClient';
import { requirePageSession } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Compliance & Standards' };

export default async function CompliancePage() {
  const session = await requirePageSession();

  return (
    <AppShell session={session}>
      <ComplianceStandardsClient isAdmin={session.role === 'admin'} />
    </AppShell>
  );
}
