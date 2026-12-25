import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import {
  AdminClient,
  type ApprovalPolicyRow,
  type AuditRow,
  type CompanyProfileRow,
  type DsrRow,
  type ProviderConfigRow,
  type RetentionPolicyRow,
  type TemplateRow,
} from '@/components/AdminClient';
import { auditEventsForRole } from '@/server/auth/price-visibility';
import { requirePageSession, hasPermission } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { verifyAuditChain } from '@/server/services/audit';

export const metadata: Metadata = { title: 'Administration' };

export default async function AdminPage() {
  const session = await requirePageSession();
  if (!hasPermission(session.role, 'audit:read') && !hasPermission(session.role, 'admin:manage')) {
    redirect('/dashboard');
  }

  const db = await tenantDb(session.tenantId);
  const [events, integrity, providerConfig, approvalPolicy, retentionPolicy, dsr, companyProfiles, templates] =
    await Promise.all([
      db.query<AuditRow>(
        `SELECT a.*, u.email AS actor_email
         FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.tenant_id = ? ORDER BY a.created_at DESC LIMIT 200`,
        [session.tenantId]
      ),
      verifyAuditChain(db, session.tenantId),
      db.queryOne<ProviderConfigRow>(`SELECT * FROM provider_configs WHERE tenant_id = ?`, [session.tenantId]),
      db.queryOne<ApprovalPolicyRow>(`SELECT * FROM approval_policies WHERE tenant_id = ?`, [session.tenantId]),
      db.queryOne<RetentionPolicyRow>(`SELECT * FROM retention_policies WHERE tenant_id = ?`, [session.tenantId]),
      db.query<DsrRow>(`SELECT * FROM incidents_dsr WHERE tenant_id = ? ORDER BY created_at DESC`, [session.tenantId]),
      db.query<CompanyProfileRow>(
        `SELECT cp.*, cpv.version_number, cpv.brand_asset_id, ba.original_name AS logo_name
         FROM company_profiles cp
         LEFT JOIN company_profile_versions cpv ON cpv.id = cp.current_version_id AND cpv.tenant_id = cp.tenant_id
         LEFT JOIN brand_assets ba ON ba.id = cpv.brand_asset_id AND ba.tenant_id = cp.tenant_id
         WHERE cp.tenant_id = ? ORDER BY cp.is_default DESC, cp.updated_at DESC`,
        [session.tenantId]
      ),
      db.query<TemplateRow>(
        `SELECT dt.*, tv.version_number, tv.layout_config_json
         FROM document_templates dt
         LEFT JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
         WHERE dt.tenant_id = ? ORDER BY dt.is_default DESC, dt.updated_at DESC`,
        [session.tenantId]
      ),
    ]);

  return (
    <AppShell session={session}>
      <AdminClient
        session={session}
        initialAudit={auditEventsForRole(session.role, events)}
        initialIntegrity={integrity}
        initialSettings={{ providerConfig, approvalPolicy, retentionPolicy }}
        initialDsr={dsr}
        initialProfiles={companyProfiles}
        initialTemplates={templates}
      />
    </AppShell>
  );
}
