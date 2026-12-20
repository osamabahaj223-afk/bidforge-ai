import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { AiDashboardClient, type AiDashboardBid } from '@/components/AiDashboardClient';
import { getServerSession, hasPermission } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { getAiGateStatus, getAiKeyStatus } from '@/server/services/ai-credentials';

export const metadata: Metadata = { title: 'AI dashboard' };
export const dynamic = 'force-dynamic';

export default async function AiDashboardPage() {
  const session = await getServerSession();
  if (!session) redirect('/login');

  const db = await tenantDb(session.tenantId);
  const isAdmin = hasPermission(session.role, 'admin:manage');
  const [bids, key, gate] = await Promise.all([
    db.query<AiDashboardBid>(`SELECT id, title, customer_name FROM bids WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 200`, [session.tenantId]),
    getAiKeyStatus(db, session.tenantId, { isAdmin }),
    getAiGateStatus(db, session.tenantId),
  ]);

  return (
    <AppShell session={session}>
      <AiDashboardClient
        bids={bids}
        isAdmin={isAdmin}
        canRun={hasPermission(session.role, 'bid:write')}
        initialKey={key}
        initialGate={gate}
      />
    </AppShell>
  );
}
