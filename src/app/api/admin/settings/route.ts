import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { validateOutboundEndpoint } from '@/server/security/ssrf';
import { recordAuditEvent } from '@/server/services/audit';
import { confirmExternalAiNotice, refuseExternalAiIfKsaOnly } from '@/server/services/data-protection';

const UpdateSettingsSchema = z.object({
  providerConfig: z
    .object({
      providerType: z.enum(['demo_deterministic', 'local_openai_compatible', 'openai_compatible']),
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
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  const db = await tenantDb(auth.session.tenantId);
  const [users, providerConfig, approvalPolicy, retentionPolicy, ruleVersions] = await Promise.all([
    db.query(
      `SELECT u.id, u.email, u.name, u.is_active, m.role
       FROM users u JOIN memberships m ON m.user_id = u.id
       WHERE m.tenant_id = ?`,
      [auth.session.tenantId]
    ),
    db.queryOne(`SELECT * FROM provider_configs WHERE tenant_id = ?`, [auth.session.tenantId]),
    db.queryOne(`SELECT * FROM approval_policies WHERE tenant_id = ?`, [auth.session.tenantId]),
    db.queryOne(`SELECT * FROM retention_policies WHERE tenant_id = ?`, [auth.session.tenantId]),
    db.query(
      `SELECT rv.*, rs.name AS rule_set_name
       FROM rule_versions rv JOIN rule_sets rs ON rs.id = rv.rule_set_id
       WHERE rv.tenant_id = ?`,
      [auth.session.tenantId]
    ),
  ]);

  return NextResponse.json({ users, providerConfig, approvalPolicy, retentionPolicy, ruleVersions });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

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

  const db = await tenantDb(auth.session.tenantId);
  const now = new Date().toISOString();
  const d = parsed.data;

  if (d.providerConfig) {
    if (d.providerConfig.endpointUrl) {
      const check = validateOutboundEndpoint(d.providerConfig.endpointUrl);
      if (!check.ok) {
        return NextResponse.json({ error: `Endpoint blocked: ${check.reason}` }, { status: 400 });
      }
    }
    const before = await db.queryOne<{ allow_external_inference: number | boolean }>(
      `SELECT allow_external_inference FROM provider_configs WHERE tenant_id = ?`,
      [auth.session.tenantId]
    );
    const turningExternalOn = d.providerConfig.allowExternalInference && !Boolean(before?.allow_external_inference);
    if (turningExternalOn) {
      const refused = await refuseExternalAiIfKsaOnly(db, auth.session.tenantId);
      if (refused) return NextResponse.json({ error: refused }, { status: 409 });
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
        auth.session.tenantId,
      ]
    );
    if (turningExternalOn) await confirmExternalAiNotice(db, auth.session.tenantId, auth.session.userId);
  }

  if (d.approvalPolicy) {
    await db.execute(
      `UPDATE approval_policies SET margin_floor_pct = ?, allow_exception = ?, is_demo_default = FALSE, updated_at = ? WHERE tenant_id = ?`,
      [d.approvalPolicy.marginFloorPct, d.approvalPolicy.allowException ? 1 : 0, now, auth.session.tenantId]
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
        auth.session.tenantId,
      ]
    );
  }

  if (d.approveRuleVersionId) {
    await db.execute(
      `UPDATE rule_versions SET review_status = 'approved', approved_by = ? WHERE id = ? AND tenant_id = ?`,
      [auth.session.userId, d.approveRuleVersionId, auth.session.tenantId]
    );
  }

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'admin.settings_updated',
    resourceType: 'tenant',
    resourceId: auth.session.tenantId,
    metadata: {
      keysUpdated: Object.keys(d),
      // Record what was set (never secrets): these switches change where tender data may go.
      providerType: d.providerConfig?.providerType ?? null,
      allowExternalInference: d.providerConfig?.allowExternalInference ?? null,
      killSwitch: d.providerConfig?.killSwitch ?? null,
      marginFloorPct: d.approvalPolicy?.marginFloorPct ?? null,
      allowMarginException: d.approvalPolicy?.allowException ?? null,
      legalHold: d.retentionPolicy?.legalHold ?? null,
    },
  });

  return NextResponse.json({ ok: true });
}
