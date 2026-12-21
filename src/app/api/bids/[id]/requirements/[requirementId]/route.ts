import { NextRequest, NextResponse } from 'next/server';
import { UpdateRequirementSchema } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { snapshotAllDocumentsOnSharedChange } from '@/server/services/versioning';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; requirementId: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId, requirementId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = UpdateRequirementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const existing = await db.queryOne<{ id: string; stable_code: string }>(
    `SELECT id, stable_code FROM extracted_requirements WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [requirementId, bidId, auth.session.tenantId]
  );
  if (!existing) {
    return NextResponse.json({ error: 'Requirement not found' }, { status: 404 });
  }

  const now = new Date().toISOString();
  const d = parsed.data;

  if (d.ownerId) {
    const owner = await db.queryOne<{ user_id: string }>(
      `SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.user_id = ? AND m.tenant_id = ? AND u.is_active = TRUE`,
      [d.ownerId, auth.session.tenantId]
    );
    if (!owner) {
      return NextResponse.json({ error: 'Owner must be an active member of this workspace' }, { status: 400 });
    }
  }

  const snapshot = await db.transaction(async (tx) => {
    const sets: string[] = ['updated_at = ?', 'stale = FALSE'];
    const vals: unknown[] = [now];

    if (d.reviewStatus !== undefined) {
      sets.push('review_status = ?');
      vals.push(d.reviewStatus);
    }
    if (d.ownerId !== undefined) {
      sets.push('owner_id = ?');
      vals.push(d.ownerId);
    }
    if (d.responseText !== undefined) {
      sets.push('response_text = ?');
      vals.push(d.responseText);
    }
    if (d.riskLevel !== undefined) {
      sets.push('risk_level = ?');
      vals.push(d.riskLevel);
    }
    if (d.mandatory !== undefined) {
      sets.push('mandatory = ?');
      vals.push(d.mandatory ? 1 : 0);
    }
    if (d.mappedDocumentType !== undefined) {
      sets.push('mapped_document_type = ?');
      vals.push(d.mappedDocumentType);
    }
    if (d.mappedSectionKey !== undefined) {
      sets.push('mapped_section_key = ?');
      vals.push(d.mappedSectionKey);
      sets.push('unmapped_review_required = ?');
      vals.push(d.mappedSectionKey ? 0 : 1);
      if (d.mappedDocumentType === undefined && d.mappedSectionKey) {
        const matchedSec = await tx.queryOne<{ document_type: string }>(
          `SELECT document_type FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND section_key = ? LIMIT 1`,
          [bidId, auth.session.tenantId, d.mappedSectionKey]
        );
        if (matchedSec) {
          sets.push('mapped_document_type = ?');
          vals.push(matchedSec.document_type === 'commercial' ? 'commercial' : 'technical');
        }
      }
    }

    const tracing: Array<[keyof typeof d, string]> = [
      ['requirementType', 'requirement_type'],
      ['responsibleAgent', 'responsible_agent'],
      ['clauseRef', 'clause_ref'],
      ['interpretation', 'interpretation'],
      ['evidenceText', 'evidence_text'],
    ];
    for (const [key, column] of tracing) {
      if (d[key] !== undefined) {
        sets.push(`${column} = ?`);
        const v = d[key];
        vals.push(typeof v === 'string' && v.trim() === '' ? null : v);
      }
    }

    vals.push(requirementId, bidId, auth.session.tenantId);

    await tx.execute(
      `UPDATE extracted_requirements SET ${sets.join(', ')} WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
      vals
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'requirement.updated',
      resourceType: 'extracted_requirement',
      resourceId: requirementId,
      metadata: { bidId, stableCode: existing.stable_code, ...d },
    });

    return snapshotAllDocumentsOnSharedChange({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      actorId: auth.session.userId,
      summaryNote: `Requirement ${existing.stable_code} updated`,
    });
  }, auth.session.tenantId);

  const updated = await db.queryOne(
    `SELECT * FROM extracted_requirements WHERE id = ? AND tenant_id = ?`,
    [requirementId, auth.session.tenantId]
  );

  return NextResponse.json({ requirement: updated, snapshot });
}
