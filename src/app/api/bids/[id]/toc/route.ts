import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';
import {
  analyzeTenderForToc,
  generateTenderToc,
  importClientToc,
  loadTenderAnalysis,
  mapRequirementsToToc,
  saveTocAsTemplate,
} from '@/server/services/toc-generator';
import {
  COMMERCIAL_MASTER_LIBRARY,
  TECHNICAL_MASTER_LIBRARY,
} from '@/lib/proposal-templates/master-library';
import { listIndustryPacks } from '@/lib/proposal-templates/industry-packs';
import type { ProposalDocumentType } from '@/lib/types';

const PostTocSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('analyze'),
    industryPackKey: z.string().min(2).max(60).optional(),
  }),
  z.object({
    action: z.literal('generate'),
    documentType: z.enum(['technical', 'commercial', 'both']).default('both'),
    industryPackKey: z.string().min(2).max(60).optional(),
    preserveExisting: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('import_client_toc'),
    documentType: z.enum(['technical', 'commercial']),
    rawTocText: z.string().min(2).max(20_000),
    sourceDocName: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal('save_template'),
    documentType: z.enum(['technical', 'commercial']),
    templateName: z.string().trim().min(2).max(160),
    industry: z.string().max(120).optional(),
    clientSegment: z.string().max(120).optional(),
  }),
  z.object({
    action: z.literal('map_requirements'),
  }),
]);

const PatchTocSchema = z.discriminatedUnion('operation', [
  z.object({
    operation: z.literal('add'),
    documentType: z.enum(['technical', 'commercial']),
    title: z.string().trim().min(2).max(180),
    sectionNumber: z.string().trim().max(20).default(''),
    classification: z.enum(['mandatory', 'optional', 'conditional']).default('optional'),
    isLocked: z.boolean().default(false),
    description: z.string().max(500).default(''),
    evidenceRequired: z.string().max(300).default(''),
    masterKey: z.string().max(80).optional(),
  }),
  z.object({
    operation: z.literal('update'),
    sectionId: z.string().min(1),
    title: z.string().trim().min(2).max(180).optional(),
    sectionNumber: z.string().trim().max(20).optional(),
    classification: z.enum(['mandatory', 'optional', 'conditional']).optional(),
    isLocked: z.boolean().optional(),
    ownerUserId: z.string().nullable().optional(),
    description: z.string().max(500).optional(),
    evidenceRequired: z.string().max(300).optional(),
    moveDirection: z.enum(['up', 'down']).optional(),
  }),
  z.object({
    operation: z.literal('remove'),
    sectionId: z.string().min(1),
  }),
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string }>(
    `SELECT id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const [analysis, sections, requirements, members] = await Promise.all([
    loadTenderAnalysis(db, auth.session.tenantId, bidId),
    db.query<Record<string, unknown>>(
      `SELECT id, document_type, section_key, title, section_number, sort_order, is_optional,
              rtl_direction, description, classification, is_locked, owner_user_id,
              evidence_required, requirement_source, source_doc_name, source_ref, generation_status,
              current_version_id
       FROM draft_sections
       WHERE tenant_id = ? AND bid_id = ?
       ORDER BY document_type ASC, sort_order ASC`,
      [auth.session.tenantId, bidId]
    ),
    db.query<Record<string, unknown>>(
      `SELECT r.id, r.stable_code, r.text, r.category, r.mandatory, r.review_status,
              r.mapped_document_type, r.mapped_section_key, r.suggested_section_title,
              r.unmapped_review_required, r.owner_id, r.source_file_id,
              r.location_page, r.location_section, sf.original_name AS source_file_name
       FROM extracted_requirements r
       LEFT JOIN source_files sf ON sf.id = r.source_file_id AND sf.tenant_id = r.tenant_id
       WHERE r.tenant_id = ? AND r.bid_id = ?
       ORDER BY r.stable_code ASC`,
      [auth.session.tenantId, bidId]
    ),
    db.query<Record<string, unknown>>(
      `SELECT u.id, u.name, u.email, m.role
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.tenant_id = ?
       ORDER BY u.name ASC`,
      [auth.session.tenantId]
    ),
  ]);

  return NextResponse.json({
    analysis,
    technicalSections: sections.filter((s) => s.document_type === 'technical'),
    commercialSections: sections.filter((s) => s.document_type === 'commercial'),
    requirements,
    members,
    industryPacks: listIndustryPacks(),
    masterLibrary: {
      technicalCount: TECHNICAL_MASTER_LIBRARY.length,
      commercialCount: COMMERCIAL_MASTER_LIBRARY.length,
      technical: TECHNICAL_MASTER_LIBRARY,
      commercial: COMMERCIAL_MASTER_LIBRARY,
    },
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = PostTocSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(
    `SELECT id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const payload = parsed.data;
  if (payload.action === 'analyze') {
    const analysis = await analyzeTenderForToc(db, auth.session.tenantId, bidId, payload.industryPackKey);
    return NextResponse.json({ analysis });
  }

  if (payload.action === 'generate') {
    const analysis = await generateTenderToc({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      actorId: auth.session.userId,
      documentType: payload.documentType,
      industryPackKey: payload.industryPackKey,
      preserveExisting: payload.preserveExisting,
    });
    return NextResponse.json({ ok: true, analysis }, { status: 201 });
  }

  if (payload.action === 'import_client_toc') {
    const entries = await importClientToc({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      actorId: auth.session.userId,
      documentType: payload.documentType,
      rawTocText: payload.rawTocText,
      sourceDocName: payload.sourceDocName,
    });
    return NextResponse.json({ ok: true, count: entries.length }, { status: 201 });
  }

  if (payload.action === 'map_requirements') {
    const mapped = await mapRequirementsToToc({
      db,
      tenantId: auth.session.tenantId,
      bidId,
      actorId: auth.session.userId,
    });
    return NextResponse.json({ ok: true, ...mapped });
  }

  const saved = await saveTocAsTemplate({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    actorId: auth.session.userId,
    documentType: payload.documentType,
    templateName: payload.templateName,
    industry: payload.industry,
    clientSegment: payload.clientSegment,
  });
  return NextResponse.json({ ok: true, ...saved }, { status: 201 });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = PatchTocSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = await tenantDb(auth.session.tenantId);
  const payload = parsed.data;

  if (payload.operation === 'add') {
    const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
    if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

    const maxRow = await db.queryOne<{ max_order: number | null }>(
      `SELECT MAX(sort_order) AS max_order FROM draft_sections WHERE bid_id = ? AND tenant_id = ? AND document_type = ?`,
      [bidId, auth.session.tenantId, payload.documentType]
    );
    const nextOrder = (maxRow?.max_order ?? 0) + 1;
    const slug =
      payload.masterKey ||
      `${payload.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'sec'}_${nextOrder}`;
    const sectionId = randomId('sec');
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      await tx.execute(
        `INSERT INTO draft_sections (
           id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order,
           current_version_id, is_controlled, is_optional, rtl_direction,
           description, classification, is_locked, owner_user_id, evidence_required,
           requirement_source, generation_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, 'ltr', ?, ?, ?, ?, ?, 'user_added', 'not_started', ?)`,
        [
          sectionId,
          auth.session.tenantId,
          bidId,
          payload.documentType,
          slug,
          payload.title,
          payload.sectionNumber || `${nextOrder}.`,
          nextOrder,
          payload.classification === 'optional',
          payload.description,
          payload.classification,
          payload.isLocked,
          auth.session.userId,
          payload.evidenceRequired,
          now,
        ]
      );
      await snapshotBidAndInvalidateApprovals({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        documentType: payload.documentType,
        actorId: auth.session.userId,
        summaryNote: `Added TOC section "${payload.title}"`,
      });
    }, auth.session.tenantId);

    return NextResponse.json({ sectionId, sectionKey: slug }, { status: 201 });
  }

  const target = await db.queryOne<{
    id: string;
    document_type: ProposalDocumentType;
    sort_order: number;
    title: string;
    section_number: string;
    classification: string;
    is_locked: number | boolean;
    is_optional: number | boolean;
    owner_user_id: string | null;
    description: string;
    evidence_required: string;
  }>(
    `SELECT id, document_type, sort_order, title, section_number, classification, is_locked, is_optional, owner_user_id, description, evidence_required
     FROM draft_sections WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [payload.sectionId, bidId, auth.session.tenantId]
  );
  if (!target) return NextResponse.json({ error: 'Section not found' }, { status: 404 });

  if (payload.operation === 'remove') {
    if (Boolean(target.is_locked)) {
      return NextResponse.json(
        { error: 'Mandatory locked TOC section cannot be removed. Unlock it first if authorized.' },
        { status: 409 }
      );
    }
    await db.transaction(async (tx) => {
      await tx.execute(`DELETE FROM draft_sections WHERE id = ? AND tenant_id = ?`, [target.id, auth.session.tenantId]);
      await recordAuditEvent(tx, {
        tenantId: auth.session.tenantId,
        actorId: auth.session.userId,
        eventType: 'toc.section_removed',
        resourceType: 'draft_section',
        resourceId: target.id,
        metadata: { bidId, title: target.title },
      });
      await snapshotBidAndInvalidateApprovals({
        db: tx,
        tenantId: auth.session.tenantId,
        bidId,
        documentType: target.document_type,
        actorId: auth.session.userId,
        summaryNote: `Removed TOC section "${target.title}"`,
      });
    }, auth.session.tenantId);

    return NextResponse.json({ ok: true });
  }

  // update operation
  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    if (payload.moveDirection) {
      const siblings = await tx.query<{ id: string; sort_order: number }>(
        `SELECT id, sort_order FROM draft_sections
         WHERE tenant_id = ? AND bid_id = ? AND document_type = ? ORDER BY sort_order ASC`,
        [auth.session.tenantId, bidId, target.document_type]
      );
      const idx = siblings.findIndex((s) => s.id === target.id);
      const swapIdx = payload.moveDirection === 'up' ? idx - 1 : idx + 1;
      const neighbor = siblings[swapIdx];
      if (idx >= 0 && swapIdx >= 0 && swapIdx < siblings.length && neighbor) {
        await tx.execute(`UPDATE draft_sections SET sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
          neighbor.sort_order,
          now,
          target.id,
          auth.session.tenantId,
        ]);
        await tx.execute(`UPDATE draft_sections SET sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [
          target.sort_order,
          now,
          neighbor.id,
          auth.session.tenantId,
        ]);
      }
    }

    const nextClassification = payload.classification ?? target.classification;
    const nextLocked = payload.isLocked !== undefined ? payload.isLocked : Boolean(target.is_locked);
    const nextOptional = payload.classification ? payload.classification === 'optional' : Boolean(target.is_optional);

    await tx.execute(
      `UPDATE draft_sections
       SET title = ?, section_number = ?, classification = ?, is_locked = ?, is_optional = ?,
           owner_user_id = ?, description = ?, evidence_required = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        payload.title ?? target.title,
        payload.sectionNumber ?? target.section_number,
        nextClassification,
        nextLocked,
        nextOptional,
        payload.ownerUserId !== undefined ? payload.ownerUserId : target.owner_user_id,
        payload.description ?? target.description,
        payload.evidenceRequired ?? target.evidence_required,
        now,
        target.id,
        auth.session.tenantId,
      ]
    );

    await snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: target.document_type,
      actorId: auth.session.userId,
      summaryNote: `Updated TOC entry "${payload.title ?? target.title}"`,
    });
  }, auth.session.tenantId);

  return NextResponse.json({ ok: true });
}
