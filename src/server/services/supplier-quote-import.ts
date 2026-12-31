import Decimal from 'decimal.js';
import { z } from 'zod';
import {
  estimateUnitFor,
  priceQuoteLines,
  QuotePricingError,
  type MarginSetting,
  type QuotePricingResult,
} from '@/lib/commercial/quote-pricing';
import { readSupplierQuote, type SupplierQuoteDraft } from '@/lib/commercial/supplier-quote';
import { normalizeSectionTitle } from '@/lib/commercial/boq-sections';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import type { DocumentParseResult } from './parser';

/** File types a quotation can arrive in. Drawings, slides and archives are not quotations. */
export const QUOTE_FILE_EXTENSIONS = new Set(['.pdf', '.xlsx', '.csv', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.tiff']);

/** Reads what the document parser produced for a quotation. */
export function draftFromParsedQuote(parsed: DocumentParseResult): SupplierQuoteDraft {
  const pages = parsed.pages.map((p) => ({ page: p.page, text: p.requiresManualReview ? '' : p.text }));
  return readSupplierQuote({ pages, tables: parsed.tables ?? [] });
}

/**
 * The VAT rate the bid adds on its selling price, from the tenant's latest tax profile (the same
 * profile the estimate uses). '0' when VAT is switched off or no profile is set up.
 */
export async function bidVatRatePct(db: DatabaseAdapter, tenantId: string): Promise<string> {
  const ruleVer = await db.queryOne<{ tax_profile_json: string }>(
    `SELECT tax_profile_json FROM rule_versions WHERE tenant_id = ? ORDER BY version_number DESC LIMIT 1`,
    [tenantId]
  );
  if (!ruleVer) return '0';
  try {
    const raw = typeof ruleVer.tax_profile_json === 'string' ? JSON.parse(ruleVer.tax_profile_json) : ruleVer.tax_profile_json;
    if (!raw?.vatEnabled) return '0';
    const pct = String(raw.vatRatePct ?? '0');
    return /^\d+(\.\d{1,4})?$/.test(pct) ? pct : '0';
  } catch {
    return '0';
  }
}

/** An existing supplier whose name matches the one read off the quote, if exactly one does. */
export async function matchSupplier(db: DatabaseAdapter, tenantId: string, name: string): Promise<string | null> {
  const wanted = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (wanted.length < 3) return null;
  const rows = await db.query<{ id: string; name: string }>(`SELECT id, name FROM suppliers WHERE tenant_id = ?`, [tenantId]);
  const strip = (s: string) => s.toLowerCase().replace(/[.,]/g, '').replace(/\b(co|company|llc|est|establishment|ltd|limited|trading)\b/g, '').replace(/\s+/g, ' ').trim();
  const w = strip(wanted);
  const hits = rows.filter((r) => {
    const n = strip(r.name);
    return n.length >= 3 && (n === w || n.includes(w) || w.includes(n));
  });
  return hits.length === 1 ? hits[0]!.id : null;
}

const AMOUNT = /^\d+(\.\d{1,4})?$/;
const MarginSchema = z.object({
  mode: z.enum(['markup_pct', 'margin_pct', 'amount']),
  value: z.string().regex(AMOUNT),
});

export const ApplyQuoteSchema = z
  .object({
    quoteFileId: z.string().min(1).max(60).nullable().optional(),
    supplierId: z.string().min(1).max(60).nullable().optional(),
    newSupplierName: z.string().trim().min(2).max(200).nullable().optional(),
    quoteReference: z.string().trim().max(100).default(''),
    currency: z.string().regex(/^[A-Z]{3}$/),
    exchangeRate: z.string().regex(/^\d+(\.\d{1,6})?$/),
    pricesIncludeVat: z.boolean(),
    quoteVatPct: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/).default('15'),
    margin: MarginSchema,
    lines: z
      .array(
        z.object({
          itemCode: z.string().trim().max(60).default(''),
          description: z.string().trim().min(2).max(300),
          quantity: z.string().regex(AMOUNT),
          unit: z.string().trim().max(30).default(''),
          unitCost: z.string().regex(AMOUNT),
          margin: MarginSchema.nullable().optional(),
          /** The estimate line this quote line prices; absent or null for a new estimate line. */
          targetLineId: z.string().min(1).max(120).nullable().optional(),
          /** Heading the line sat under on the quotation (D-047); a label, never a price. */
          section: z
            .string()
            .max(400)
            .optional()
            .transform((v) => normalizeSectionTitle(v)),
        })
      )
      .min(1)
      .max(200),
  })
  .refine((v) => Boolean(v.supplierId) !== Boolean(v.newSupplierName), {
    message: 'Choose a supplier from the list or type a new supplier name',
    path: ['supplierId'],
  });

export type ApplyQuoteInput = z.infer<typeof ApplyQuoteSchema>;

export interface AppliedQuoteLine {
  supplierQuoteId: string;
  targetLineId: string | null;
  itemCode: string;
  description: string;
  quantity: string;
  unit: 'day' | 'hour' | 'unit' | 'milestone';
  unitCostRate: string;
  unitSellRate: string;
  sourceRef: string;
  section: string;
}

export type ApplyQuoteOutcome =
  | { ok: true; supplier: { id: string; name: string; created: boolean }; pricing: QuotePricingResult; lines: AppliedQuoteLine[] }
  | { ok: false; status: number; error: string };

/**
 * Records the reviewed quotation lines as supplier quotes for the bid and returns the estimate
 * lines they price. Every figure is recomputed here; the estimate takes its cost for these lines
 * from the stored quote when it is saved, so a client cannot lower a cost to lift the margin.
 */
export async function applySupplierQuote(args: {
  db: DatabaseAdapter;
  tenantId: string;
  actorId: string;
  bidId: string;
  input: ApplyQuoteInput;
}): Promise<ApplyQuoteOutcome> {
  const { db, tenantId, actorId, bidId, input } = args;
  const bid = await db.queryOne<{ id: string; currency: string }>(`SELECT id, currency FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    tenantId,
  ]);
  if (!bid) return { ok: false, status: 404, error: 'Bid not found' };

  const sameCurrency = input.currency === bid.currency;
  const exchangeRate = sameCurrency ? '1' : input.exchangeRate;
  if (!sameCurrency && new Decimal(exchangeRate).isZero()) {
    return { ok: false, status: 400, error: `Enter how many ${bid.currency} one ${input.currency} is worth.` };
  }

  let quoteFileName = '';
  if (input.quoteFileId) {
    const file = await db.queryOne<{ id: string; original_name: string }>(
      `SELECT id, original_name FROM supplier_quote_files WHERE id = ? AND tenant_id = ? AND bid_id = ?`,
      [input.quoteFileId, tenantId, bidId]
    );
    if (!file) return { ok: false, status: 404, error: 'The uploaded quotation was not found for this bid' };
    quoteFileName = file.original_name;
  }

  let supplier: { id: string; name: string; created: boolean };
  if (input.supplierId) {
    const found = await db.queryOne<{ id: string; name: string }>(`SELECT id, name FROM suppliers WHERE id = ? AND tenant_id = ?`, [
      input.supplierId,
      tenantId,
    ]);
    if (!found) return { ok: false, status: 404, error: 'Supplier not found in this workspace' };
    supplier = { ...found, created: false };
  } else {
    supplier = { id: randomId('sup'), name: input.newSupplierName!.trim(), created: true };
  }

  let pricing: QuotePricingResult;
  try {
    pricing = priceQuoteLines({
      lines: input.lines.map((l, i) => ({ id: String(i), quantity: l.quantity, unitCost: l.unitCost, margin: l.margin ?? null })),
      margin: input.margin as MarginSetting,
      exchangeRate,
      pricesIncludeVat: input.pricesIncludeVat,
      quoteVatPct: input.quoteVatPct,
      bidVatPct: await bidVatRatePct(db, tenantId),
    });
  } catch (err) {
    if (err instanceof QuotePricingError) return { ok: false, status: 400, error: err.message };
    throw err;
  }

  const targets = input.lines.map((l) => l.targetLineId ?? null).filter((t): t is string => Boolean(t));
  if (new Set(targets).size !== targets.length) {
    return { ok: false, status: 400, error: 'Two quote lines point at the same estimate line. Choose one for each.' };
  }

  const now = new Date().toISOString();
  const label = (input.quoteReference || quoteFileName || 'uploaded file').slice(0, 80);
  const lines: AppliedQuoteLine[] = input.lines.map((l, i) => ({
    supplierQuoteId: randomId('sq'),
    targetLineId: l.targetLineId ?? null,
    itemCode: l.itemCode,
    description: l.description,
    quantity: l.quantity,
    unit: estimateUnitFor(l.unit),
    unitCostRate: pricing.lines[i]!.unitCost,
    unitSellRate: pricing.lines[i]!.unitSell,
    sourceRef: `Quotation ${label} · ${supplier.name}`.slice(0, 200),
    section: l.section,
  }));

  await db.transaction(async (tx) => {
    if (supplier.created) {
      await tx.execute(
        `INSERT INTO suppliers (
           id, tenant_id, name, category, cr_number, vat_number, country,
           contact_name, contact_email, rating, approved_vendor, notes, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [supplier.id, tenantId, supplier.name, 'General', '', '', 'KSA', '', '', 3, false, 'Added from an uploaded quotation', now]
      );
    }
    for (const [i, l] of input.lines.entries()) {
      const margin = l.margin ?? input.margin;
      const total = new Decimal(l.quantity).mul(l.unitCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
      await tx.execute(
        `INSERT INTO supplier_quotes (
           id, tenant_id, bid_id, supplier_id, boq_item_id, quote_reference, currency,
           quantity, unit_price, total_price, lead_time_days, validity_date, compliant,
           selected_for_pricing, notes, created_at,
           quote_file_id, description, unit, exchange_rate, prices_include_vat,
           unit_cost_bid, margin_mode, margin_value, unit_sell_bid
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          lines[i]!.supplierQuoteId,
          tenantId,
          bidId,
          supplier.id,
          null,
          input.quoteReference,
          input.currency,
          l.quantity,
          l.unitCost,
          total,
          14,
          null,
          true,
          true,
          l.itemCode ? `Item ${l.itemCode}` : '',
          now,
          input.quoteFileId ?? null,
          l.description,
          l.unit,
          exchangeRate,
          input.pricesIncludeVat,
          lines[i]!.unitCostRate,
          margin.mode,
          margin.value,
          lines[i]!.unitSellRate,
        ]
      );
    }
    if (supplier.created) {
      await recordAuditEvent(tx, {
        tenantId,
        actorId,
        eventType: 'supplier.created',
        resourceType: 'supplier',
        resourceId: supplier.id,
        metadata: { name: supplier.name, category: 'General', source: 'quotation_import' },
      });
    }
    // No figures here: the audit trail is readable by roles that may not see costs.
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'supplier_quote.imported',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: {
        quoteFileId: input.quoteFileId ?? null,
        supplierId: supplier.id,
        lineCount: input.lines.length,
        updatedEstimateLines: targets.length,
        currency: input.currency,
        marginMode: input.margin.mode,
      },
    });
  }, tenantId);

  return { ok: true, supplier, pricing, lines };
}

/**
 * Cost per unit (bid currency, before VAT) of the stored supplier quotes behind estimate lines,
 * for the estimate's server-side cost basis. Only quotes of this bid count.
 */
export async function quoteCostsForEstimate(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  supplierQuoteIds: string[]
): Promise<Map<string, string>> {
  const ids = [...new Set(supplierQuoteIds.filter(Boolean))].slice(0, 200);
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const rows = await db.query<{ id: string; unit_cost_bid: string | null }>(
    `SELECT id, unit_cost_bid FROM supplier_quotes
     WHERE tenant_id = ? AND bid_id = ? AND id IN (${ids.map(() => '?').join(', ')})`,
    [tenantId, bidId, ...ids]
  );
  for (const r of rows) {
    if (r.unit_cost_bid && /^\d+(\.\d{1,4})?$/.test(String(r.unit_cost_bid))) out.set(r.id, String(r.unit_cost_bid));
  }
  return out;
}
