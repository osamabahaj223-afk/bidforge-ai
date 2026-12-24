import type { Metadata } from 'next';
import { AppShell } from '@/components/AppShell';
import { SuppliersClient } from '@/components/SuppliersClient';
import { requirePageSession } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Suppliers' };

export default async function SuppliersPage() {
  const session = await requirePageSession();

  return (
    <AppShell session={session}>
      <SuppliersClient canEdit={session.role === 'admin' || session.role === 'bid_owner' || session.role === 'commercial_reviewer'} />
    </AppShell>
  );
}
