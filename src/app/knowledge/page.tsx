import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { KnowledgeClient } from '@/components/KnowledgeClient';
import { getServerSession } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';

export default async function KnowledgePage() {
  const session = await getServerSession();
  if (!session) redirect('/login');

  return runWithTenantContext(session.tenantId, async () => {
    const db = await ensureDbReady();
    const assets = await db.query<{
      id: string;
      title: string;
      category: string;
      tags_json: string;
      lifecycle_status: string;
      confidentiality: string;
      expiry_date: string | null;
      conflict_group: string | null;
      version_number: number;
      content: string;
      source_provenance: string;
    }>(
      `SELECT ka.*, av.version_number, av.content, av.source_provenance
       FROM knowledge_assets ka
       JOIN asset_versions av ON av.id = ka.current_version_id AND av.tenant_id = ka.tenant_id
       WHERE ka.tenant_id = ?
       ORDER BY ka.updated_at DESC`,
      [session.tenantId]
    );

    return (
      <AppShell session={session}>
        <KnowledgeClient session={session} initialAssets={assets} />
      </AppShell>
    );
  });
}
