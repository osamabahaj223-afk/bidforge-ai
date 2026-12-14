import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { SuppliersClient } from '@/components/SuppliersClient';
import { getServerSession } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Suppliers' };

export default async function SuppliersPage() {
  const session = await getServerSession();
  if (!session) redirect('/login');

  return (
    <AppShell session={session}>
      <SuppliersClient canEdit={session.role === 'admin' || session.role === 'bid_owner' || session.role === 'commercial_reviewer'} />
    </AppShell>
  );
}
