import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';

const DEFAULT_INDUSTRY_PACKS = [
  {
    packKey: 'it_si',
    name: 'IT Services & Systems Integration',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    contractModels: ['lump_sum_turnkey', 'unit_rate', 'service_contract'],
    checklistItems: ['Architecture & Security Baseline', 'SLA & Support Tier', 'Data Residency Review'],
  },
  {
    packKey: 'epc_construction',
    name: 'EPC & Construction Contracting',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    contractModels: ['epc', 'epcm', 'lump_sum_turnkey', 'remeasurement'],
    checklistItems: ['BOQ & Drawings Cross-Check', 'HSE & QA/QC Plan', 'Performance Bond & DLP'],
  },
  {
    packKey: 'consulting',
    name: 'Professional Services & Advisory',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    contractModels: ['unit_rate', 'lump_sum_turnkey', 'framework'],
    checklistItems: ['Key Personnel CVs', 'Methodology & Deliverables', 'Conflict of Interest Check'],
  },
  {
    packKey: 'facilities_om',
    name: 'Facilities Management & O&M',
    defaultCurrency: 'SAR',
    defaultTaxPct: '15',
    contractModels: ['service_contract', 'unit_rate', 'framework'],
    checklistItems: ['Mobilization Plan', 'Manpower & Iqama Costing', 'Spare Parts & KPIs'],
  },
];

const UpsertPackSchema = z.object({
  packKey: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(160),
  defaultCurrency: z.string().min(3).max(8).default('SAR'),
  defaultTaxPct: z.string().regex(/^\d+(\.\d{1,2})?$/).default('15'),
  contractModels: z.array(z.string()).default(['lump_sum_turnkey']),
  checklistItems: z.array(z.string()).default([]),
  active: z.boolean().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const db = await tenantDb(auth.session.tenantId);
  const custom = await db.query<Record<string, unknown>>(
    `SELECT * FROM industry_pack_configs WHERE tenant_id = ? ORDER BY name ASC`,
    [auth.session.tenantId]
  );

  return NextResponse.json({
    packs: custom.length > 0 ? custom : DEFAULT_INDUSTRY_PACKS,
    source: custom.length > 0 ? 'tenant_configured' : 'default_templates',
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = UpsertPackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid industry pack config', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM industry_pack_configs WHERE tenant_id = ? AND pack_key = ?`,
    [auth.session.tenantId, parsed.data.packKey]
  );

  const id = existing?.id ?? randomId('ipk');
  if (existing) {
    await db.execute(
      `UPDATE industry_pack_configs
       SET name = ?, default_currency = ?, default_tax_pct = ?, contract_models_json = ?, checklist_items_json = ?, active = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        parsed.data.name,
        parsed.data.defaultCurrency,
        parsed.data.defaultTaxPct,
        JSON.stringify(parsed.data.contractModels),
        JSON.stringify(parsed.data.checklistItems),
        parsed.data.active ? 1 : 0,
        id,
        auth.session.tenantId,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO industry_pack_configs (
         id, tenant_id, pack_key, name, default_currency, default_tax_pct,
         contract_models_json, checklist_items_json, active, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        auth.session.tenantId,
        parsed.data.packKey,
        parsed.data.name,
        parsed.data.defaultCurrency,
        parsed.data.defaultTaxPct,
        JSON.stringify(parsed.data.contractModels),
        JSON.stringify(parsed.data.checklistItems),
        parsed.data.active ? 1 : 0,
        new Date().toISOString(),
      ]
    );
  }

  const pack = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM industry_pack_configs WHERE id = ? AND tenant_id = ?`,
    [id, auth.session.tenantId]
  );
  return NextResponse.json({ pack });
}
