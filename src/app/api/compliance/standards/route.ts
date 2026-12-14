import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const DEFAULT_STANDARDS = [
  {
    standardCode: 'KSA-PDPL',
    title: 'Saudi Personal Data Protection Law (SDAIA)',
    jurisdiction: 'KSA',
    applicabilityStatus: 'requires_authorized_review',
    evidenceNotes: 'Advisory framework only — requires Saudi legal/privacy review per tender & hosting region.',
  },
  {
    standardCode: 'NCA-ECC-2-2024',
    title: 'NCA Essential Cybersecurity Controls (ECC 2-2024)',
    jurisdiction: 'KSA',
    applicabilityStatus: 'requires_authorized_review',
    evidenceNotes: 'Applicability depends on entity classification and sector; never auto-attested.',
  },
  {
    standardCode: 'KSA-GTPL',
    title: 'Government Tenders & Procurement Law (GTPL)',
    jurisdiction: 'KSA',
    applicabilityStatus: 'requires_authorized_review',
    evidenceNotes: 'Two-envelope separation & local content rules vary by tender.',
  },
  {
    standardCode: 'ISO-27001-2022',
    title: 'ISO/IEC 27001:2022 Information Security Management',
    jurisdiction: 'International',
    applicabilityStatus: 'requires_authorized_review',
    evidenceNotes: 'Engineering baseline only; organizational certification requires accredited audit.',
  },
];

const UpsertStandardSchema = z.object({
  standardCode: z.string().trim().min(2).max(60),
  title: z.string().trim().min(2).max(200),
  jurisdiction: z.string().trim().min(2).max(60).default('KSA'),
  applicabilityStatus: z
    .enum(['applicable', 'conditional', 'not_applicable', 'requires_authorized_review'])
    .default('requires_authorized_review'),
  ownerRole: z.string().max(60).default('admin'),
  evidenceNotes: z.string().max(2000).default(''),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const db = await tenantDb(auth.session.tenantId);
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM compliance_standards_registry WHERE tenant_id = ? ORDER BY jurisdiction ASC, standard_code ASC`,
    [auth.session.tenantId]
  );

  return NextResponse.json({
    standards: rows.length > 0 ? rows : DEFAULT_STANDARDS,
    source: rows.length > 0 ? 'tenant_registry' : 'advisory_defaults',
    disclaimer: 'Standards applicability records are governance tracking aids only and do not constitute legal advice or regulatory certification.',
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = UpsertStandardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid standard entry', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM compliance_standards_registry WHERE tenant_id = ? AND standard_code = ?`,
    [auth.session.tenantId, parsed.data.standardCode]
  );
  const now = new Date().toISOString();
  const id = existing?.id ?? randomId('std');

  if (existing) {
    await db.execute(
      `UPDATE compliance_standards_registry
       SET title = ?, jurisdiction = ?, applicability_status = ?, owner_role = ?, evidence_notes = ?, last_reviewed_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        parsed.data.title,
        parsed.data.jurisdiction,
        parsed.data.applicabilityStatus,
        parsed.data.ownerRole,
        parsed.data.evidenceNotes,
        now,
        id,
        auth.session.tenantId,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO compliance_standards_registry (
         id, tenant_id, standard_code, title, jurisdiction, applicability_status,
         owner_role, evidence_notes, last_reviewed_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        auth.session.tenantId,
        parsed.data.standardCode,
        parsed.data.title,
        parsed.data.jurisdiction,
        parsed.data.applicabilityStatus,
        parsed.data.ownerRole,
        parsed.data.evidenceNotes,
        now,
        now,
      ]
    );
  }

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'compliance.standard_updated',
    resourceType: 'compliance_standard',
    resourceId: id,
    metadata: { standardCode: parsed.data.standardCode, status: parsed.data.applicabilityStatus },
  });

  const standard = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM compliance_standards_registry WHERE id = ? AND tenant_id = ?`,
    [id, auth.session.tenantId]
  );
  return NextResponse.json({ standard });
}
