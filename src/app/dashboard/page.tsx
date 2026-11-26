import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { DashboardClient, type BidRow } from '@/components/DashboardClient';
import { getServerSession } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';

export default async function DashboardPage() {
  const session = await getServerSession();
  if (!session) {
    redirect('/login');
  }

  return runWithTenantContext(session.tenantId, async () => {
    const db = await ensureDbReady();
    const [bids, profiles, templates] = await Promise.all([
      db.query<BidRow>(
        `SELECT b.*, u.name AS owner_name,
           (SELECT COUNT(*) FROM extracted_requirements r WHERE r.bid_id = b.id AND r.tenant_id = b.tenant_id) AS req_count,
           (SELECT COUNT(*) FROM extracted_requirements r WHERE r.bid_id = b.id AND r.tenant_id = b.tenant_id AND r.mandatory = 1 AND r.review_status = 'unreviewed') AS unreviewed_mandatory_count
         FROM bids b
         LEFT JOIN users u ON u.id = b.owner_id
         WHERE b.tenant_id = ?
         ORDER BY b.updated_at DESC`,
        [session.tenantId]
      ),
      db.query<{ id: string; profile_name: string; display_name: string }>(
        `SELECT id, profile_name, display_name FROM company_profiles WHERE tenant_id = ? AND status = 'enabled' ORDER BY is_default DESC`,
        [session.tenantId]
      ),
      db.query<{ id: string; name: string; industry: string; language_mode: string; document_scope: string }>(
        `SELECT id, name, industry, language_mode, document_scope FROM document_templates WHERE tenant_id = ? AND status = 'approved' ORDER BY is_default DESC`,
        [session.tenantId]
      ),
    ]);

    return (
      <AppShell session={session}>
        <DashboardClient
          session={session}
          initialBids={bids}
          companyProfiles={profiles}
          templates={templates}
        />
      </AppShell>
    );
  });
}
