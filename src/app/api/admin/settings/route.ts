import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { validateOutboundEndpoint } from '@/server/security/ssrf';
import { recordAuditEvent } from '@/server/services/audit';

const UpdateSettingsSchema = z.object({
  providerConfig: z
    .object({
      providerType: z.enum(['demo_deterministic', 'openai_compatible', 'gemini']),
      modelName: z.string().min(1).max(120),
      dataRegion: z.string().min(1).max(120),
      endpointUrl: z.string().nullable().optional(),
      allowExternalInference: z.boolean(),
      trainingOptOut: z.boolean(),
      maxTokensPerRun: z.number().int().min(256).max(32000),
      killSwitch: z.boolean(),
    })
    .optional(),
  approvalPolicy: z
    .object({
      marginFloorPct: z.string().regex(/^\d+(\.\d{1,2})?$/),
      allowException: z.boolean(),
    })
    .optional(),
  retentionPolicy: z
    .object({
      sourceDays: z.number().int().min(1).max(3650),
      derivedDays: z.number().int().min(1).max(3650),
      exportDays: z.number().int().min(1).max(3650),
      legalHold: z.boolean(),
    })
    .optional(),
  approveRuleVersionId: z.string().optional(),
});

export async function GET(request: NextRequest) {
  return withTenantAuth(
    request,
    async (session) => {
      const db = await ensureDbReady();
      const [users, providerConfig, approvalPolicy, retentionPolicy, ruleVersions] = await Promise.all([
        db.query(
          `SELECT u.id, u.email, u.name, u.is_active, m.role
           FROM users u JOIN memberships m ON m.user_id = u.id
           WHERE m.tenant_id = ?`,
          [session.tenantId]
        ),
        db.queryOne(`SELECT * FROM provider_configs WHERE tenant_id = ?`, [session.tenantId]),
        db.queryOne(`SELECT * FROM approval_policies WHERE tenant_id = ?`, [session.tenantId]),
        db.queryOne(`SELECT * FROM retention_policies WHERE tenant_id = ?`, [session.tenantId]),
        db.query(
          `SELECT rv.*, rs.name AS rule_set_name
           FROM rule_versions rv JOIN rule_sets rs ON rs.id = rv.rule_set_id
           WHERE rv.tenant_id = ?`,
          [session.tenantId]
        ),
      ]);

      return NextResponse.json({ users, providerConfig, approvalPolicy, retentionPolicy, ruleVersions });
    },
    'admin:manage'
  );
}

export async function PATCH(request: NextRequest) {
  return withTenantAuth(
    request,
    async (session) => {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
      }

      const parsed = UpdateSettingsSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
      }

      const db = await ensureDbReady();
      const now = new Date().toISOString();
      const d = parsed.data;

      if (d.providerConfig) {
        if (d.providerConfig.endpointUrl) {
          const check = validateOutboundEndpoint(d.providerConfig.endpointUrl);
          if (!check.ok) {
            return NextResponse.json({ error: `Endpoint blocked: ${check.reason}` }, { status: 400 });
          }
        }
        await db.execute(
          `UPDATE provider_configs
           SET provider_type = ?, model_name = ?, data_region = ?, endpoint_url = ?, allow_external_inference = ?, training_opt_out = ?, max_tokens_per_run = ?, kill_switch = ?, updated_at = ?
           WHERE tenant_id = ?`,
          [
            d.providerConfig.providerType,
            d.providerConfig.modelName,
            d.providerConfig.dataRegion,
            d.providerConfig.endpointUrl ?? null,
            d.providerConfig.allowExternalInference ? 1 : 0,
            d.providerConfig.trainingOptOut ? 1 : 0,
            d.providerConfig.maxTokensPerRun,
            d.providerConfig.killSwitch ? 1 : 0,
            now,
            session.tenantId,
          ]
        );
      }

      if (d.approvalPolicy) {
        await db.execute(
          `UPDATE approval_policies SET margin_floor_pct = ?, allow_exception = ?, is_demo_default = 0, updated_at = ? WHERE tenant_id = ?`,
          [d.approvalPolicy.marginFloorPct, d.approvalPolicy.allowException ? 1 : 0, now, session.tenantId]
        );
      }

      if (d.retentionPolicy) {
        await db.execute(
          `UPDATE retention_policies SET source_days = ?, derived_days = ?, export_days = ?, legal_hold = ?, updated_at = ? WHERE tenant_id = ?`,
          [
            d.retentionPolicy.sourceDays,
            d.retentionPolicy.derivedDays,
            d.retentionPolicy.exportDays,
            d.retentionPolicy.legalHold ? 1 : 0,
            now,
            session.tenantId,
          ]
        );
      }

      if (d.approveRuleVersionId) {
        await db.execute(
          `UPDATE rule_versions SET review_status = 'approved', approved_by = ? WHERE id = ? AND tenant_id = ?`,
          [session.userId, d.approveRuleVersionId, session.tenantId]
        );
      }

      await recordAuditEvent(db, {
        tenantId: session.tenantId,
        actorId: session.userId,
        eventType: 'admin.settings_updated',
        resourceType: 'tenant',
        resourceId: session.tenantId,
        metadata: { keysUpdated: Object.keys(d) },
      });

      return NextResponse.json({ ok: true });
    },
    'admin:manage'
  );
}

void runWithTenantContext;
