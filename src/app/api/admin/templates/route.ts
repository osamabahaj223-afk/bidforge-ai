import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { DocumentTemplateInputSchema } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

const PatchTemplateSchema = DocumentTemplateInputSchema.partial().extend({
  id: z.string().min(1),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  return runWithTenantContext(auth.session.tenantId, async () => {
    const db = await ensureDbReady();
    const isAdmin = auth.session.role === 'admin';
    const templates = await db.query(
      `SELECT dt.*, tv.version_number, tv.layout_config_json
       FROM document_templates dt
       LEFT JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
       WHERE dt.tenant_id = ? ${isAdmin ? '' : "AND dt.status = 'approved'"}
       ORDER BY dt.is_default DESC, dt.updated_at DESC`,
      [auth.session.tenantId]
    );

    return NextResponse.json({ templates });
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  return runWithTenantContext(auth.session.tenantId, async () => {
    let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = DocumentTemplateInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const db = await ensureDbReady();
  const templateId = randomId('tpl');
  const versionId = randomId('tplv');
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (d.isDefault) {
      await tx.execute(`UPDATE document_templates SET is_default = 0 WHERE tenant_id = ?`, [
        auth.session.tenantId,
      ]);
    }

    await tx.execute(
      `INSERT INTO document_templates
       (id, tenant_id, name, client_segment, industry, proposal_type, document_scope, language_mode, status, is_default, current_version_id, source_docx_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        templateId,
        auth.session.tenantId,
        d.name,
        d.clientSegment,
        d.industry,
        d.proposalType,
        d.documentScope,
        d.languageMode,
        d.status,
        d.isDefault ? 1 : 0,
        versionId,
        d.sourceDocxName ?? null,
        now,
        now,
      ]
    );

    await tx.execute(
      `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [versionId, auth.session.tenantId, templateId, 1, JSON.stringify(d.layoutConfig), now]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'template.created',
      resourceType: 'document_template',
      resourceId: templateId,
      metadata: { name: d.name, status: d.status, industry: d.industry },
    });
  }, auth.session.tenantId);

  const created = await db.queryOne(
    `SELECT dt.*, tv.version_number, tv.layout_config_json
     FROM document_templates dt
     JOIN template_versions tv ON tv.id = dt.current_version_id
     WHERE dt.id = ? AND dt.tenant_id = ?`,
    [templateId, auth.session.tenantId]
  );

  return NextResponse.json({ template: created }, { status: 201 });
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  return runWithTenantContext(auth.session.tenantId, async () => {
    let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = PatchTemplateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const db = await ensureDbReady();
  const existing = await db.queryOne<{
    id: string;
    name: string;
    client_segment: string;
    industry: string;
    proposal_type: string;
    document_scope: string;
    language_mode: string;
    status: string;
    is_default: number | boolean;
    current_version_id: string | null;
  }>(`SELECT * FROM document_templates WHERE id = ? AND tenant_id = ?`, [d.id, auth.session.tenantId]);

  if (!existing) {
    return NextResponse.json({ error: 'Template not found' }, { status: 404 });
  }

  const curVer = existing.current_version_id
    ? await db.queryOne<{ version_number: number; layout_config_json: string }>(
        `SELECT version_number, layout_config_json FROM template_versions WHERE id = ? AND tenant_id = ?`,
        [existing.current_version_id, auth.session.tenantId]
      )
    : null;

  const nextVersionNum = (curVer?.version_number ?? 0) + 1;
  const newVerId = randomId('tplv');
  const now = new Date().toISOString();
  const nextLayout =
    d.layoutConfig !== undefined
      ? JSON.stringify(d.layoutConfig)
      : typeof curVer?.layout_config_json === 'string'
        ? curVer.layout_config_json
        : JSON.stringify(curVer?.layout_config_json ?? {});

  await db.transaction(async (tx) => {
    if (d.isDefault) {
      await tx.execute(`UPDATE document_templates SET is_default = 0 WHERE tenant_id = ?`, [
        auth.session.tenantId,
      ]);
    }

    await tx.execute(
      `INSERT INTO template_versions (id, tenant_id, template_id, version_number, layout_config_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [newVerId, auth.session.tenantId, d.id, nextVersionNum, nextLayout, now]
    );

    await tx.execute(
      `UPDATE document_templates
       SET name = ?, client_segment = ?, industry = ?, proposal_type = ?, document_scope = ?, language_mode = ?, status = ?, is_default = ?, current_version_id = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        d.name ?? existing.name,
        d.clientSegment ?? existing.client_segment,
        d.industry ?? existing.industry,
        d.proposalType ?? existing.proposal_type,
        d.documentScope ?? existing.document_scope ?? 'both',
        d.languageMode ?? existing.language_mode,
        d.status ?? existing.status,
        d.isDefault !== undefined ? (d.isDefault ? 1 : 0) : existing.is_default,
        newVerId,
        now,
        d.id,
        auth.session.tenantId,
      ]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'template.updated',
      resourceType: 'document_template',
      resourceId: d.id,
      metadata: { versionNumber: nextVersionNum, status: d.status ?? existing.status },
    });

    const affectedBids = await tx.query<{
      id: string;
      technical_template_id: string | null;
      commercial_template_id: string | null;
      template_id: string | null;
    }>(
      `SELECT id, technical_template_id, commercial_template_id, template_id
       FROM bids WHERE tenant_id = ? AND (technical_template_id = ? OR commercial_template_id = ? OR template_id = ?)`,
      [auth.session.tenantId, d.id, d.id, d.id]
    );

    for (const b of affectedBids) {
      if (b.technical_template_id === d.id || (!b.technical_template_id && b.template_id === d.id)) {
        await snapshotBidAndInvalidateApprovals({
          db: tx,
          tenantId: auth.session.tenantId,
          bidId: b.id,
          documentType: 'technical',
          actorId: auth.session.userId,
          summaryNote: `Referenced technical template "${d.name ?? existing.name}" updated to v${nextVersionNum}`,
        });
      }
      if (b.commercial_template_id === d.id) {
        await snapshotBidAndInvalidateApprovals({
          db: tx,
          tenantId: auth.session.tenantId,
          bidId: b.id,
          documentType: 'commercial',
          actorId: auth.session.userId,
          summaryNote: `Referenced commercial template "${d.name ?? existing.name}" updated to v${nextVersionNum}`,
        });
      }
    }
  }, auth.session.tenantId);

  const updated = await db.queryOne(
    `SELECT dt.*, tv.version_number, tv.layout_config_json
     FROM document_templates dt
     JOIN template_versions tv ON tv.id = dt.current_version_id
     WHERE dt.id = ? AND dt.tenant_id = ?`,
    [d.id, auth.session.tenantId]
  );

  return NextResponse.json({ template: updated });
  });
}
