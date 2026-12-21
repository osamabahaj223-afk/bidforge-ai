import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import {
  loadCompanyDocuments,
  loadCompanyProfileRef,
  saveCompanyDocument,
  setCheckDocumentExpiry,
} from '@/server/services/company-documents';
import { COMPANY_DOCUMENTS, isCompanyDocument } from '@/lib/company-documents';
import { parseIsoDate } from '@/lib/saudi-tender/dates';
import { ITEM_STATUSES } from '@/lib/saudi-tender/readiness';

/**
 * Company documents of one company profile: read them (GET), save one document (PUT) and turn the
 * expiry date check on or off (PATCH). Every tender of the company reads these documents, so they
 * are entered once here instead of in each tender.
 */

const IsoDate = z
  .string()
  .trim()
  .refine((v) => parseIsoDate(v) !== null && /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date in YYYY-MM-DD form')
  .nullable()
  .optional()
  .transform((v) => v ?? null);

const DocumentSchema = z
  .object({
    itemKey: z.string().min(1).max(80).refine(isCompanyDocument, 'Not a company document'),
    status: z.enum(ITEM_STATUSES),
    referenceNo: z.string().trim().max(200).default(''),
    issueDate: IsoDate,
    expiryDate: IsoDate,
    notes: z.string().max(2000).default(''),
  })
  .refine((v) => !v.issueDate || !v.expiryDate || v.issueDate <= v.expiryDate, {
    message: 'The expiry date must be on or after the issue date',
    path: ['expiryDate'],
  });

const SettingsSchema = z.object({ checkDocumentExpiry: z.boolean() });

async function payload(db: Awaited<ReturnType<typeof tenantDb>>, tenantId: string, profileId: string) {
  const profile = await loadCompanyProfileRef(db, tenantId, profileId);
  if (!profile) return null;
  return {
    profile,
    definitions: COMPANY_DOCUMENTS,
    documents: await loadCompanyDocuments(db, tenantId, profileId),
  };
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: profileId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const body = await payload(db, auth.session.tenantId, profileId);
  if (!body) return NextResponse.json({ error: 'Company profile not found' }, { status: 404 });
  return NextResponse.json(body);
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;
  const { id: profileId } = await context.params;
  const parsed = DocumentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid company document', details: parsed.error.flatten() }, { status: 400 });
  }
  const tenantId = auth.session.tenantId;
  const db = await tenantDb(tenantId);
  if (!(await loadCompanyProfileRef(db, tenantId, profileId))) {
    return NextResponse.json({ error: 'Company profile not found' }, { status: 404 });
  }
  await db.transaction(async (tx) => {
    await saveCompanyDocument(tx, { tenantId, profileId, userId: auth.session.userId, item: parsed.data });
    await recordAuditEvent(tx, {
      tenantId,
      actorId: auth.session.userId,
      eventType: 'company.document_updated',
      resourceType: 'company_profile',
      resourceId: profileId,
      metadata: { docKey: parsed.data.itemKey, status: parsed.data.status, expiryDate: parsed.data.expiryDate },
    });
  }, tenantId);
  return NextResponse.json(await payload(db, tenantId, profileId));
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;
  const { id: profileId } = await context.params;
  const parsed = SettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid settings', details: parsed.error.flatten() }, { status: 400 });
  const tenantId = auth.session.tenantId;
  const db = await tenantDb(tenantId);
  if (!(await loadCompanyProfileRef(db, tenantId, profileId))) {
    return NextResponse.json({ error: 'Company profile not found' }, { status: 404 });
  }
  await db.transaction(async (tx) => {
    await setCheckDocumentExpiry(tx, tenantId, profileId, parsed.data.checkDocumentExpiry);
    await recordAuditEvent(tx, {
      tenantId,
      actorId: auth.session.userId,
      eventType: 'company.document_expiry_check_changed',
      resourceType: 'company_profile',
      resourceId: profileId,
      metadata: { checkDocumentExpiry: parsed.data.checkDocumentExpiry },
    });
  }, tenantId);
  return NextResponse.json(await payload(db, tenantId, profileId));
}
