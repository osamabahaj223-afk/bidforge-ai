import Decimal from 'decimal.js';
import type { FormContext, FormPriceLine } from '@/lib/bid-forms/forms';
import { structureOfBid } from '@/lib/proposal-templates/structures';
import { bidBuyer } from '@/lib/bid-sector/sectors';
import type { DatabaseAdapter } from '../db/adapter';
import { getLatestNormalizedBoq } from './boq';
import { buildCommercialModelView } from './commercial-model';
import { loadGulfSettings } from './gulf-envelopes';

/** Which approved knowledge fits which form. A form without a match prints none, so nothing repeats. */
const EVIDENCE_WORDS: Record<string, RegExp> = {
  company_profile: /company|profile|about us|نبذة|ملف الشركة/i,
  project_management: /method|delivery|governance|project management|organi[sz]ation|منهجية|إدارة المشروع/i,
  project_schedule: /schedule|timeline|milestone|جدول زمني/i,
  hse_plan: /\bhse\b|safety|45001|السلامة/i,
  quality_assurance: /quality|9001|الجودة/i,
  team_cvs: /\bcv\b|resume|personnel|team|سيرة ذاتية|الفريق/i,
  saudization_plan: /saudi[sz]ation|nitaqat|local content|السعودة|المحتوى المحلي/i,
  technical_architecture: /architect|security|solution|cloud|technical|infrastructure|البنية|الأمن|الحل/i,
  technical_documents: /architect|security|solution|cloud|technical|infrastructure|البنية|الأمن|الحل/i,
  design_execution_plan: /design|تصميم/i,
  environmental_compliance: /environment|14001|البيئ/i,
};
/** Requirement categories a form answers when no person has placed the requirement in a section. */
const CATEGORY_HOME: Record<string, string[]> = {
  technical_architecture: ['Technical', 'Security'],
  technical_documents: ['Technical', 'Security'],
  project_management: ['Delivery'],
};

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const sum = (values: string[]) => values.reduce((s, v) => s.plus(v || '0'), new Decimal(0));

function parseLines(raw: unknown): FormPriceLine[] {
  const rows = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Array<Record<string, unknown>> | null;
  return (rows ?? []).map((l, i) => ({
    item: String(i + 1),
    description: text(l.roleName),
    quantity: text(l.quantity),
    unit: text(l.unit),
    unitRate: text(l.unitSellRate) || '0',
    // Before discounts, which have their own row under the table.
    total: new Decimal(text(l.quantity) || '0').times(text(l.unitSellRate) || '0').toFixed(2),
  }));
}

export async function loadFormContext(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  bid: { title: string; customer_name: string; opportunity_code: string; deadline: string; currency: string; reference_number?: string | null; contract_duration?: string | null; company_profile_id?: string | null };
  documentType: 'technical' | 'commercial';
  sectionKey: string;
  lang: 'en' | 'ar';
  /** False for the technical document: no figure is even loaded. */
  includePrices: boolean;
  requirements: Array<{ stable_code: string; text: string; category: string; source_file_id: string; location_page: number; location_section: string; response_text: string; mapped_section_key: string | null; mapped_document_type: string | null }>;
  knowledge: Array<{ assetId: string; title: string; content: string; conflictWarning?: string }>;
}): Promise<FormContext> {
  const { db, tenantId, bidId, bid, documentType, sectionKey, includePrices } = params;

  const sectionRows = await db.query<{ section_key: string }>(`SELECT section_key FROM draft_sections WHERE tenant_id = ? AND bid_id = ?`, [tenantId, bidId]);
  const sectionKeys = sectionRows.map((r) => r.section_key);
  const buyerRow = await db.queryOne<{ buyer_sector: string | null; oil_gas_buyer: string | null }>(
    `SELECT buyer_sector, oil_gas_buyer FROM bids WHERE tenant_id = ? AND id = ?`,
    [tenantId, bidId]
  );
  const structure = structureOfBid(bid.customer_name, sectionKeys, buyerRow ? bidBuyer({ ...buyerRow, customer_name: bid.customer_name }) : null);

  type Company = { id: string; legal_name: string; address: string | null; registration_id: string | null; tax_id: string | null; contact_email: string | null; contact_phone: string | null };
  const companySql = `SELECT id, legal_name, address, registration_id, tax_id, contact_email, contact_phone FROM company_profiles WHERE tenant_id = ?`;
  const company =
    (bid.company_profile_id ? await db.queryOne<Company>(`${companySql} AND id = ?`, [tenantId, bid.company_profile_id]) : null) ??
    (await db.queryOne<Company>(`${companySql} AND is_default = ? LIMIT 1`, [tenantId, true]));
  const docRows = company
    ? await db.query<{ doc_key: string; reference_no: string; expiry_date: string | null }>(
        `SELECT doc_key, reference_no, expiry_date FROM company_documents WHERE tenant_id = ? AND company_profile_id = ?`,
        [tenantId, company.id]
      )
    : [];
  const { settings } = await loadGulfSettings(db, tenantId, { id: bidId, deadline: bid.deadline });
  const model = await buildCommercialModelView(db, tenantId, bidId);
  const parties = await db.query<{ name: string; responsibilities: string; roles_json: unknown }>(
    `SELECT name, responsibilities, roles_json FROM bid_parties WHERE tenant_id = ? AND bid_id = ? ORDER BY sort_order`,
    [tenantId, bidId]
  );

  let lines: FormPriceLine[] = [];
  let totals: FormContext['totals'] = null;
  let assumptions = '';
  let exclusions = '';
  let boqMismatch = false;
  if (includePrices) {
    const est = await db.queryOne<{ subtotal: string; discount_total: string; tax_amount: string; total_price: string; assumptions: string; exclusions: string; line_items_json: unknown }>(
      `SELECT subtotal, discount_total, tax_amount, total_price, assumptions, exclusions, line_items_json
       FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [tenantId, bidId]
    );
    if (est) {
      totals = { subtotal: est.subtotal, discount: est.discount_total, tax: est.tax_amount, total: est.total_price };
      assumptions = est.assumptions ?? '';
      exclusions = est.exclusions ?? '';
      lines = parseLines(est.line_items_json);
      // The tender's own BOQ rows (numbers, sections, wording) are used when they carry the same money.
      const { items } = await getLatestNormalizedBoq(db, tenantId, bidId);
      if (items.length > 0) {
        if (sum(items.map((i) => i.totalAmount)).toFixed(2) === new Decimal(est.subtotal).toFixed(2)) {
          lines = items.map((i, n) => ({
            item: i.itemNumber || String(n + 1),
            description: i.description,
            quantity: new Decimal(i.revisedQuantity || '0').gt(0) ? i.revisedQuantity : i.originalQuantity,
            unit: i.unit,
            unitRate: i.unitRate,
            total: i.totalAmount,
            group: i.section,
          }));
        } else {
          boqMismatch = true;
        }
      }
    }
  }

  const isCommercialReq = (r: { category: string; mapped_document_type: string | null }) => r.category === 'Commercial' || r.mapped_document_type === 'commercial';
  const requirements = params.requirements
    .filter((r) => {
      if (documentType === 'technical' && isCommercialReq(r) && !includePrices) return false;
      if (r.mapped_section_key === sectionKey) return true;
      const placed = r.mapped_section_key && sectionKeys.includes(r.mapped_section_key);
      return !placed && (CATEGORY_HOME[sectionKey] ?? []).includes(r.category);
    })
    .map((r) => ({ code: r.stable_code, text: r.text, source: `[Source: ${r.source_file_id}, p.${r.location_page}, ${r.location_section}]`, response: r.response_text ?? '' }));

  const words = EVIDENCE_WORDS[sectionKey];
  const evidence = words
    ? params.knowledge
        .filter((k) => words.test(k.title))
        .slice(0, 3)
        .map((k) => `**${k.title}** [${k.assetId}]: ${k.content}${k.conflictWarning ? ` *(${k.conflictWarning})*` : ''}`)
    : [];

  return {
    structure,
    documentType,
    lang: params.lang,
    bid: {
      title: bid.title,
      customerName: bid.customer_name,
      reference: bid.reference_number || bid.opportunity_code,
      deadline: bid.deadline,
      duration: bid.contract_duration ?? '',
      currency: bid.currency || 'SAR',
    },
    company: company
      ? {
          legalName: company.legal_name,
          address: company.address ?? '',
          registrationId: company.registration_id ?? '',
          taxId: company.tax_id ?? '',
          email: company.contact_email ?? '',
          phone: company.contact_phone ?? '',
        }
      : null,
    documents: Object.fromEntries(docRows.map((d) => [d.doc_key, { reference: d.reference_no ?? '', expiry: text(d.expiry_date).slice(0, 10) }])),
    offerValidityDays: settings.offerValidityDays,
    bond: includePrices
      ? { pct: settings.bidBondPct ?? '', amount: settings.bidBondAmount ?? '', validUntil: settings.bidBondValidUntil ?? '' }
      : { pct: '', amount: '', validUntil: '' },
    lines,
    boqMismatch,
    totals,
    assumptions,
    exclusions,
    // Titles and headcount are shared with the technical forms; rates only when prices are allowed.
    manpower: model.manpower.lines.map((l) => ({ title: l.title, headcount: l.headcount, months: l.months, monthlyRate: includePrices ? l.monthlySellRate : '' })),
    payments: (model.schedule?.milestones ?? []).map((m) => ({ label: m.label, pct: includePrices ? m.pct : '', amount: includePrices ? m.gross : '0', trigger: m.trigger })),
    paymentTerms: {
      advancePct: includePrices ? model.model.paymentTerms.advancePct : null,
      retentionPct: includePrices ? model.model.paymentTerms.retentionPct : null,
      paymentDays: includePrices ? model.model.paymentTerms.paymentDays : null,
    },
    subcontractors: parties
      .filter((p) => /subcontract|supplier|vendor/i.test(typeof p.roles_json === 'string' ? p.roles_json : JSON.stringify(p.roles_json ?? '')))
      .map((p) => ({ name: p.name, scope: p.responsibilities ?? '' })),
    requirements,
    evidence,
  };
}
