import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { AccountSecurityClient } from '@/components/AccountSecurityClient';
import { getServerSession } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const session = await getServerSession();
  if (!session) redirect('/login');

  return (
    <AppShell session={session}>
      <AccountSecurityClient session={session} />
    </AppShell>
  );
}
