import Decimal from 'decimal.js';
import type { ExtractedObligationItem, NormalizedBoqDraftItem } from '@/lib/boq-parser';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';

export interface BoqItemRecord {
  id: string;
  revisionId: string;
  itemNumber: string;
  section: string;
  subsection: string;
  description: string;
  specification: string;
  unit: string;
  originalQuantity: string;
  revisedQuantity: string;
  unitRate: string;
  totalAmount: string;
  currency: string;
  materialCost: string;
  labourCost: string;
  equipmentCost: string;
  subcontractorCost: string;
  logisticsCost: string;
  overheads: string;
  contingency: string;
  riskAllowance: string;
  profit: string;
  sellingPrice: string;
  assumptions: string;
  exclusions: string;
  sourcePage: number | null;
  sourceSheet: string | null;
  sourceCell: string | null;
  reviewStatus: string;
  sortOrder: number;
}

export interface BoqValidationRecord {
  id: string;
  boqItemId: string | null;
  issueType: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  resolved: boolean;
}

export interface ObligationRecord {
  id: string;
  obligationType: string;
  title: string;
  description: string;
  sourceLocation: string;
  citationQuote: string;
  mandatory: boolean;
  convertedToBoqItemId: string | null;
  reviewStatus: string;
}

function safeDecimal(val: string | number | null | undefined): Decimal {
  try {
    const str = String(val ?? '0').replace(/,/g, '').trim();
    if (!str) return new Decimal(0);
    return new Decimal(str);
  } catch {
    return new Decimal(0);
  }
}

export function computeKsaManpowerBurden(input: {
  basicSalaryMonthly: string;
  housingPct?: string;
  transportMonthly?: string;
  gosiEmployerPct?: string;
  iqamaPermitAnnual?: string;
  medicalAnnual?: string;
  eosbMonthsPerYear?: string;
  months?: string;
}): {
  monthlyGross: string;
  monthlyBurdenedCost: string;
  totalPeriodCost: string;
} {
  const basic = safeDecimal(input.basicSalaryMonthly);
  const housingPct = safeDecimal(input.housingPct ?? '25').div(100);
  const housing = basic.times(housingPct);
  const transport = safeDecimal(input.transportMonthly ?? '0');
  const monthlyGross = basic.plus(housing).plus(transport);

  const gosi = basic.plus(housing).times(safeDecimal(input.gosiEmployerPct ?? '11.75').div(100));
  const iqamaMonthly = safeDecimal(input.iqamaPermitAnnual ?? '0').div(12);
  const medicalMonthly = safeDecimal(input.medicalAnnual ?? '0').div(12);
  const eosbMonthly = monthlyGross.times(safeDecimal(input.eosbMonthsPerYear ?? '0.5')).div(12);

  const monthlyBurdened = monthlyGross
    .plus(gosi)
    .plus(iqamaMonthly)
    .plus(medicalMonthly)
    .plus(eosbMonthly)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const months = safeDecimal(input.months ?? '1');
  const totalPeriod = monthlyBurdened.times(months).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return {
    monthlyGross: monthlyGross.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    monthlyBurdenedCost: monthlyBurdened.toFixed(2),
    totalPeriodCost: totalPeriod.toFixed(2),
  };
}

export function computeBoqItemTotals(input: {
  revisedQuantity: string;
  unitRate: string;
  materialCost?: string;
  labourCost?: string;
  equipmentCost?: string;
  subcontractorCost?: string;
  logisticsCost?: string;
  overheads?: string;
  contingency?: string;
  riskAllowance?: string;
  profit?: string;
}) {
  const qty = safeDecimal(input.revisedQuantity);
  const rate = safeDecimal(input.unitRate);
  const lineTotal = qty.times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const directCost = safeDecimal(input.materialCost)
    .plus(safeDecimal(input.labourCost))
    .plus(safeDecimal(input.equipmentCost))
    .plus(safeDecimal(input.subcontractorCost))
    .plus(safeDecimal(input.logisticsCost));
  const totalCost = directCost
    .plus(safeDecimal(input.overheads))
    .plus(safeDecimal(input.contingency))
    .plus(safeDecimal(input.riskAllowance));
  const sellingPrice = totalCost.gt(0)
    ? totalCost.plus(safeDecimal(input.profit)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : lineTotal;

  return {
    totalAmount: lineTotal.toFixed(2),
    sellingPrice: sellingPrice.toFixed(2),
  };
}

export async function validateBoqRevision(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  revisionId: string
): Promise<BoqValidationRecord[]> {
  const items = await db.query<{
    id: string;
    item_number: string;
    description: string;
    unit: string;
    revised_quantity: string;
    unit_rate: string;
    total_amount: string;
  }>(
    `SELECT id, item_number, description, unit, revised_quantity, unit_rate, total_amount
     FROM boq_items WHERE tenant_id = ? AND bid_id = ? AND revision_id = ?
     ORDER BY sort_order ASC`,
    [tenantId, bidId, revisionId]
  );

  const findings: Array<{
    boqItemId: string | null;
    issueType: string;
    severity: 'info' | 'warning' | 'error';
    message: string;
  }> = [];

  const seenNumbers = new Map<string, string>();
  const seenDescs = new Map<string, string>();

  for (const item of items) {
    const numKey = item.item_number.trim().toLowerCase();
    if (numKey) {
      if (seenNumbers.has(numKey)) {
        findings.push({
          boqItemId: item.id,
          issueType: 'duplicate_item_number',
          severity: 'error',
          message: `Duplicate BOQ item number "${item.item_number}".`,
        });
      } else {
        seenNumbers.set(numKey, item.id);
      }
    }

    const descKey = item.description.trim().toLowerCase();
    if (descKey) {
      if (seenDescs.has(descKey)) {
        findings.push({
          boqItemId: item.id,
          issueType: 'duplicate_description',
          severity: 'warning',
          message: `Duplicate description for item "${item.item_number || item.id}".`,
        });
      } else {
        seenDescs.set(descKey, item.id);
      }
    }

    if (!item.unit.trim()) {
      findings.push({
        boqItemId: item.id,
        issueType: 'missing_unit',
        severity: 'warning',
        message: `Missing unit of measurement for item "${item.item_number || item.description.slice(0, 40)}".`,
      });
    }

    const qty = safeDecimal(item.revised_quantity);
    const rate = safeDecimal(item.unit_rate);
    const total = safeDecimal(item.total_amount);

    if (qty.lte(0)) {
      findings.push({
        boqItemId: item.id,
        issueType: 'missing_quantity',
        severity: 'warning',
        message: `Quantity is zero or missing for "${item.item_number || item.description.slice(0, 40)}".`,
      });
    }
    if (rate.lte(0)) {
      findings.push({
        boqItemId: item.id,
        issueType: 'unpriced_item',
        severity: 'info',
        message: `Unit rate is unpriced (0) for "${item.item_number || item.description.slice(0, 40)}".`,
      });
    }

    const expected = qty.times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (total.gt(0) && expected.minus(total).abs().gt(0.05)) {
      findings.push({
        boqItemId: item.id,
        issueType: 'incorrect_calculation',
        severity: 'error',
        message: `Calculation mismatch on "${item.item_number}": ${qty.toString()} × ${rate.toString()} = ${expected.toFixed(2)}, stored ${total.toFixed(2)}.`,
      });
    }

    if (/provisional\s*sum|prime\s*cost|allowance|مبلغ\s*احتياطي/i.test(item.description)) {
      findings.push({
        boqItemId: item.id,
        issueType: 'provisional_sum',
        severity: 'info',
        message: `Provisional sum / allowance detected on "${item.item_number}". Confirm commercial treatment.`,
      });
    }
  }

  await db.execute(
    `DELETE FROM boq_validations WHERE tenant_id = ? AND bid_id = ? AND revision_id = ?`,
    [tenantId, bidId, revisionId]
  );

  const now = new Date().toISOString();
  const saved: BoqValidationRecord[] = [];
  for (const f of findings) {
    const id = randomId('bval');
    await db.execute(
      `INSERT INTO boq_validations (id, tenant_id, bid_id, revision_id, boq_item_id, issue_type, severity, message, resolved, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, tenantId, bidId, revisionId, f.boqItemId, f.issueType, f.severity, f.message, false, now]
    );
    saved.push({ id, ...f, resolved: false });
  }

  return saved;
}

export async function persistExtractedBoqAndObligations(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  userId: string;
  currency: string;
  boqItems: NormalizedBoqDraftItem[];
  obligations: ExtractedObligationItem[];
}) {
  const { db, tenantId, bidId, userId, currency, boqItems, obligations } = params;
  const now = new Date().toISOString();

  const maxVerRow = await db.queryOne<{ max_ver: number | null }>(
    `SELECT MAX(version_number) AS max_ver FROM boq_revisions WHERE tenant_id = ? AND bid_id = ?`,
    [tenantId, bidId]
  );
  const nextVer = Number(maxVerRow?.max_ver ?? 0) + 1;
  const revisionId = randomId('brev');

  await db.execute(
    `INSERT INTO boq_revisions (id, tenant_id, bid_id, revision_type, version_number, title, currency, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      revisionId,
      tenantId,
      bidId,
      'extracted',
      nextVer,
      `Extracted BOQ v${nextVer}`,
      currency,
      'Extracted from uploaded bid sources',
      userId,
      now,
    ]
  );

  let sortOrder = 1;
  for (const item of boqItems) {
    const itemId = randomId('boqi');
    const qty = item.originalQuantity || '0';
    const rate = item.unitRate || '0';
    const computed = computeBoqItemTotals({ revisedQuantity: qty, unitRate: rate });
    const total = item.totalAmount && safeDecimal(item.totalAmount).gt(0) ? item.totalAmount : computed.totalAmount;

    await db.execute(
      `INSERT INTO boq_items (
         id, tenant_id, bid_id, revision_id, item_number, section, subsection, description, specification,
         unit, original_quantity, revised_quantity, unit_rate, total_amount, currency, selling_price,
         source_page, source_sheet, review_status, sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        itemId,
        tenantId,
        bidId,
        revisionId,
        item.itemNumber,
        item.section,
        '',
        item.description,
        item.specification,
        item.unit,
        qty,
        qty,
        rate,
        total,
        currency,
        computed.sellingPrice,
        item.sourcePage,
        item.sourceSheet,
        'needs_review',
        sortOrder++,
        now,
        now,
      ]
    );
  }

  // Refresh unconverted extracted obligations without deleting obligations already converted to BOQ items
  await db.execute(
    `DELETE FROM obligations_register WHERE tenant_id = ? AND bid_id = ? AND converted_to_boq_item_id IS NULL`,
    [tenantId, bidId]
  );

  for (const ob of obligations) {
    await db.execute(
      `INSERT INTO obligations_register (
         id, tenant_id, bid_id, source_file_id, obligation_type, title, description,
         source_location, citation_quote, mandatory, review_status, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        randomId('obl'),
        tenantId,
        bidId,
        ob.sourceFileId,
        ob.obligationType,
        ob.title,
        ob.description,
        ob.sourceLocation,
        ob.citationQuote,
        Boolean(ob.mandatory),
        'needs_review',
        now,
      ]
    );
  }

  const validations = await validateBoqRevision(db, tenantId, bidId, revisionId);
  return { revisionId, versionNumber: nextVer, itemCount: boqItems.length, obligationCount: obligations.length, validations };
}

export async function getLatestNormalizedBoq(db: DatabaseAdapter, tenantId: string, bidId: string) {
  const revision = await db.queryOne<{
    id: string;
    revision_type: string;
    version_number: number;
    title: string;
    currency: string;
    created_at: string;
  }>(
    `SELECT id, revision_type, version_number, title, currency, created_at
     FROM boq_revisions WHERE tenant_id = ? AND bid_id = ?
     ORDER BY version_number DESC LIMIT 1`,
    [tenantId, bidId]
  );

  const obligationsRows = await db.query<{
    id: string;
    obligation_type: string;
    title: string;
    description: string;
    source_location: string;
    citation_quote: string;
    mandatory: number | boolean;
    converted_to_boq_item_id: string | null;
    review_status: string;
  }>(
    `SELECT id, obligation_type, title, description, source_location, citation_quote, mandatory, converted_to_boq_item_id, review_status
     FROM obligations_register WHERE tenant_id = ? AND bid_id = ?
     ORDER BY created_at ASC`,
    [tenantId, bidId]
  );

  const obligations: ObligationRecord[] = obligationsRows.map((r) => ({
    id: r.id,
    obligationType: r.obligation_type,
    title: r.title,
    description: r.description,
    sourceLocation: r.source_location,
    citationQuote: r.citation_quote,
    mandatory: Boolean(r.mandatory),
    convertedToBoqItemId: r.converted_to_boq_item_id,
    reviewStatus: r.review_status,
  }));

  if (!revision) {
    return { revision: null, items: [] as BoqItemRecord[], validations: [] as BoqValidationRecord[], obligations };
  }

  const [itemRows, valRows] = await Promise.all([
    db.query<Record<string, unknown>>(
      `SELECT * FROM boq_items WHERE tenant_id = ? AND bid_id = ? AND revision_id = ? ORDER BY sort_order ASC`,
      [tenantId, bidId, revision.id]
    ),
    db.query<{
      id: string;
      boq_item_id: string | null;
      issue_type: string;
      severity: 'info' | 'warning' | 'error';
      message: string;
      resolved: number | boolean;
    }>(
      `SELECT id, boq_item_id, issue_type, severity, message, resolved
       FROM boq_validations WHERE tenant_id = ? AND bid_id = ? AND revision_id = ?
       ORDER BY created_at ASC`,
      [tenantId, bidId, revision.id]
    ),
  ]);

  const items: BoqItemRecord[] = itemRows.map((r) => ({
    id: String(r.id),
    revisionId: String(r.revision_id),
    itemNumber: String(r.item_number ?? ''),
    section: String(r.section ?? ''),
    subsection: String(r.subsection ?? ''),
    description: String(r.description ?? ''),
    specification: String(r.specification ?? ''),
    unit: String(r.unit ?? ''),
    originalQuantity: String(r.original_quantity ?? '0'),
    revisedQuantity: String(r.revised_quantity ?? '0'),
    unitRate: String(r.unit_rate ?? '0'),
    totalAmount: String(r.total_amount ?? '0'),
    currency: String(r.currency ?? 'SAR'),
    materialCost: String(r.material_cost ?? '0'),
    labourCost: String(r.labour_cost ?? '0'),
    equipmentCost: String(r.equipment_cost ?? '0'),
    subcontractorCost: String(r.subcontractor_cost ?? '0'),
    logisticsCost: String(r.logistics_cost ?? '0'),
    overheads: String(r.overheads ?? '0'),
    contingency: String(r.contingency ?? '0'),
    riskAllowance: String(r.risk_allowance ?? '0'),
    profit: String(r.profit ?? '0'),
    sellingPrice: String(r.selling_price ?? '0'),
    assumptions: String(r.assumptions ?? ''),
    exclusions: String(r.exclusions ?? ''),
    sourcePage: r.source_page !== null && r.source_page !== undefined ? Number(r.source_page) : null,
    sourceSheet: r.source_sheet ? String(r.source_sheet) : null,
    sourceCell: r.source_cell ? String(r.source_cell) : null,
    reviewStatus: String(r.review_status ?? 'needs_review'),
    sortOrder: Number(r.sort_order ?? 0),
  }));

  const validations: BoqValidationRecord[] = valRows.map((v) => ({
    id: v.id,
    boqItemId: v.boq_item_id,
    issueType: v.issue_type,
    severity: v.severity,
    message: v.message,
    resolved: Boolean(v.resolved),
  }));

  return {
    revision: {
      id: revision.id,
      revisionType: revision.revision_type,
      versionNumber: Number(revision.version_number),
      title: revision.title,
      currency: revision.currency,
      createdAt: revision.created_at,
    },
    items,
    validations,
    obligations,
  };
}
