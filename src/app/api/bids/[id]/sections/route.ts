import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { runWithTenantContext } from '@/server/db/tenant-context';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

const AddSectionSchema = z.object({
  documentType: z.enum(['technical', 'commercial']).default('technical'),
  title: z.string().trim().min(2).max(180),
  sectionNumber: z.string().trim().max(20).default(''),
  isOptional: z.boolean().default(true),
  rtlDirection: z.enum(['ltr', 'rtl']).default('ltr'),
});

const PatchSectionMetaSchema = z.object({
  sectionId: z.string().min(1),
  title: z.string().trim().min(2).max(180).optional(),
  sectionNumber: z.string().trim().max(20).optional(),
  isOptional: z.boolean().optional(),
  rtlDirection: z.enum(['ltr', 'rtl']).optional(),
  moveDirection: z.enum(['up', 'down']).optional(),
});

const DeleteSectionSchema = z.object({
  sectionId: z.string().min(1),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = AddSectionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = await ensureDbReady();
  const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const maxRow = await db.queryOne<{ max_order: number | null }>(
    `SELECT MAX(sort_order) AS max_order FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ?`,
    [bidId, auth.session.tenantId, parsed.data.documentType]
  );
  const nextOrder = (maxRow?.max_order ?? 0) + 1;
  const slug =
    parsed.data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'custom';
  const sectionKey = `${slug}_${nextOrder}`;
  const sectionId = randomId('sec');
  const now = new Date().toISOString();

  const snapshot = await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO draft_sections
       (id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sectionId,
        auth.session.tenantId,
        bidId,
        parsed.data.documentType,
        sectionKey,
        parsed.data.title,
        parsed.data.sectionNumber || `${nextOrder}.`,
        nextOrder,
        null,
        1,
        parsed.data.isOptional ? 1 : 0,
        parsed.data.rtlDirection,
        now,
      ]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'section.added',
      resourceType: 'draft_section',
      resourceId: sectionId,
      metadata: { bidId, documentType: parsed.data.documentType, sectionKey, title: parsed.data.title },
    });

    return snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: parsed.data.documentType,
      actorId: auth.session.userId,
      summaryNote: `Added ${parsed.data.documentType} section "${parsed.data.title}"`,
    });
  }, auth.session.tenantId);

  return NextResponse.json({ sectionId, sectionKey, documentType: parsed.data.documentType, snapshot }, { status: 201 });
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = PatchSectionMetaSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const d = parsed.data;
  const db = await ensureDbReady();
  const targetRow = await db.queryOne<{ document_type: 'technical' | 'commercial' }>(
    `SELECT document_type FROM draft_sections WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [d.sectionId, bidId, auth.session.tenantId]
  );
  if (!targetRow) return NextResponse.json({ error: 'Section not found' }, { status: 404 });

  const docType = targetRow.document_type === 'commercial' ? 'commercial' : 'technical';
  const sections = await db.query<{
    id: string;
    title: string;
    section_number: string;
    sort_order: number;
    is_optional: number | boolean;
    rtl_direction: string;
  }>(
    `SELECT id, title, section_number, sort_order, is_optional, rtl_direction
     FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ? ORDER BY sort_order ASC`,
    [bidId, auth.session.tenantId, docType]
  );

  const idx = sections.findIndex((s) => s.id === d.sectionId);
  if (idx === -1) return NextResponse.json({ error: 'Section not found' }, { status: 404 });
  const target = sections[idx]!;
  const now = new Date().toISOString();

  const snapshot = await db.transaction(async (tx) => {
    if (d.moveDirection === 'up' && idx > 0) {
      const prev = sections[idx - 1]!;
      await tx.execute(`UPDATE draft_sections SET sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
        prev.sort_order,
        now,
        target.id,
        auth.session.tenantId,
      ]);
      await tx.execute(`UPDATE draft_sections SET sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
        target.sort_order,
        now,
        prev.id,
        auth.session.tenantId,
      ]);
    } else if (d.moveDirection === 'down' && idx < sections.length - 1) {
      const next = sections[idx + 1]!;
      await tx.execute(`UPDATE draft_sections SET sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
        next.sort_order,
        now,
        target.id,
        auth.session.tenantId,
      ]);
      await tx.execute(`UPDATE draft_sections SET sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
        target.sort_order,
        now,
        next.id,
        auth.session.tenantId,
      ]);
    }

    await tx.execute(
      `UPDATE draft_sections
       SET title = ?, section_number = ?, is_optional = ?, rtl_direction = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        d.title ?? target.title,
        d.sectionNumber ?? target.section_number,
        d.isOptional !== undefined ? (d.isOptional ? 1 : 0) : target.is_optional,
        d.rtlDirection ?? target.rtl_direction,
        now,
        target.id,
        auth.session.tenantId,
      ]
    );

    return snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: docType,
      actorId: auth.session.userId,
      summaryNote: `Updated ${docType} section structure "${d.title ?? target.title}"`,
    });
  }, auth.session.tenantId);

  return NextResponse.json({ ok: true, snapshot });
  });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  return runWithTenantContext(auth.session.tenantId, async () => {
    let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = DeleteSectionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = await ensureDbReady();
  const target = await db.queryOne<{
    id: string;
    document_type: 'technical' | 'commercial';
    title: string;
    is_optional: number | boolean;
  }>(
    `SELECT id, document_type, title, is_optional FROM draft_sections WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [parsed.data.sectionId, bidId, auth.session.tenantId]
  );
  if (!target) return NextResponse.json({ error: 'Section not found' }, { status: 404 });

  const docType = target.document_type === 'commercial' ? 'commercial' : 'technical';
  const countRow = await db.queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ?`,
    [bidId, auth.session.tenantId, docType]
  );
  if (Number(countRow?.cnt ?? 0) <= 1) {
    return NextResponse.json({ error: `Cannot delete the last remaining ${docType} section` }, { status: 400 });
  }

  const snapshot = await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM draft_sections WHERE id = ? AND tenant_id = ?`, [
      target.id,
      auth.session.tenantId,
    ]);
    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'section.removed',
      resourceType: 'draft_section',
      resourceId: target.id,
      metadata: { bidId, documentType: docType, title: target.title },
    });
    return snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: docType,
      actorId: auth.session.userId,
      summaryNote: `Removed ${docType} section "${target.title}"`,
    });
  }, auth.session.tenantId);

  return NextResponse.json({ ok: true, snapshot });
  });
}
