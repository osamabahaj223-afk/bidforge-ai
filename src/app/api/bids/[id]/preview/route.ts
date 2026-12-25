import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import type { ProposalDocumentType } from '@/lib/types';
import { canSeePrices, PRICES_FORBIDDEN } from '@/server/auth/price-visibility';
import { requireApiAuth } from '@/server/auth/session';
import { getConfig } from '@/server/config';
import { tenantDb } from '@/server/db';
import { getOrCaptureBidBrandingSnapshot } from '@/server/services/branding';
import {
  evaluateExportGate,
  loadBidSourceLookup,
  loadBidTemplateConfig,
} from '@/server/services/exporter';
import { offerLanguage } from '@/lib/gulf-tender/proposal-sections';
import { arabicSectionTitle } from '@/lib/section-titles';
import { renderFullProposalHtml } from '@/server/services/rich-formatter';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const docType: ProposalDocumentType =
    request.nextUrl.searchParams.get('documentType') === 'commercial' ? 'commercial' : 'technical';
  const seesPrices = canSeePrices(auth.session.role);
  if (docType === 'commercial' && !seesPrices) {
    return NextResponse.json({ error: PRICES_FORBIDDEN }, { status: 403 });
  }
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{
    id: string;
    title: string;
    customer_name: string;
    opportunity_code: string;
    deadline: string;
    currency: string;
    current_version_id: string | null;
    technical_version_id: string | null;
    commercial_version_id: string | null;
    company_profile_id: string | null;
    template_id: string | null;
    technical_template_id: string | null;
    commercial_template_id: string | null;
    response_language: string | null;
  }>(`SELECT * FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);

  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const activeVerId =
    docType === 'commercial'
      ? bid.commercial_version_id
      : (bid.technical_version_id ?? bid.current_version_id);

  const bidVersion = activeVerId
    ? await db.queryOne<{ id: string; version_number: number; content_hash: string }>(
        `SELECT id, version_number, content_hash FROM bid_versions WHERE id = ? AND tenant_id = ? AND document_type = ?`,
        [activeVerId, auth.session.tenantId, docType]
      )
    : null;

  const activeTplId =
    docType === 'commercial'
      ? (bid.commercial_template_id ?? bid.template_id)
      : (bid.technical_template_id ?? bid.template_id);

  const [gate, brandingSnap, sections, estRow, sourceLookup, templateConfig] = await Promise.all([
    evaluateExportGate({ db, tenantId: auth.session.tenantId, bidId, documentType: docType }),
    bidVersion
      ? getOrCaptureBidBrandingSnapshot({
          db,
          tenantId: auth.session.tenantId,
          bidId,
          bidVersionId: bidVersion.id,
          companyProfileId: bid.company_profile_id,
          freezeNew: false,
        })
      : Promise.resolve(null),
    db.query<{
      section_key: string;
      title: string;
      title_ar: string | null;
      section_number: string;
      is_optional: number | boolean;
      rtl_direction: 'ltr' | 'rtl';
      content: string | null;
    }>(
      `SELECT ds.section_key, ds.title, ds.title_ar, ds.section_number, ds.is_optional, ds.rtl_direction, dv.content
       FROM draft_sections ds
       LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id
       WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.document_type = ?
       ORDER BY ds.sort_order ASC`,
      [auth.session.tenantId, bidId, docType]
    ),
    db.queryOne<{
      subtotal: string;
      discount_total: string;
      tax_amount: string;
      total_price: string;
      assumptions: string;
      exclusions: string;
      line_items_json: string;
    }>(
      `SELECT subtotal, discount_total, tax_amount, total_price, assumptions, exclusions, line_items_json
       FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [auth.session.tenantId, bidId]
    ),
    loadBidSourceLookup(db, auth.session.tenantId, bidId),
    loadBidTemplateConfig(db, auth.session.tenantId, activeTplId),
  ]);

  let logoDataUri: string | null = null;
  if (brandingSnap?.payload.logoStorageKey && brandingSnap.payload.logoMimeType) {
    const cfg = getConfig();
    const fullPath = path.join(cfg.storageRoot, brandingSnap.payload.logoStorageKey);
    if (fs.existsSync(fullPath)) {
      logoDataUri = `data:${brandingSnap.payload.logoMimeType};base64,${fs.readFileSync(fullPath).toString('base64')}`;
    }
  }

  const html = renderFullProposalHtml({
    documentType: docType,
    title: bid.title,
    customerName: bid.customer_name,
    opportunityCode: bid.opportunity_code,
    deadline: bid.deadline,
    currency: bid.currency,
    versionNumber: bidVersion?.version_number ?? 1,
    versionHash: bidVersion?.content_hash ?? 'unversioned',
    isDraftWatermark: !gate.canExportFinal,
    branding: brandingSnap?.payload ?? null,
    logoDataUri,
    templateConfig,
    language: offerLanguage(bid.response_language),
    sections: sections.map((s) => ({
      title: s.title,
      titleAr: arabicSectionTitle(s),
      sectionNumber: s.section_number || '',
      content: s.content ?? '',
      rtlDirection: s.rtl_direction === 'rtl' ? 'rtl' : 'ltr',
      isOptional: Boolean(s.is_optional),
    })),
    // A technical template can ask for a pricing block; it stays out for roles that may not see prices.
    estimate: estRow && seesPrices
      ? {
          subtotal: estRow.subtotal,
          discountTotal: estRow.discount_total,
          taxAmount: estRow.tax_amount,
          totalPrice: estRow.total_price,
          assumptions: estRow.assumptions,
          exclusions: estRow.exclusions,
          lineItems:
            typeof estRow.line_items_json === 'string'
              ? JSON.parse(estRow.line_items_json)
              : estRow.line_items_json,
        }
      : null,
    sourceLookup,
  });

  return NextResponse.json({ documentType: docType, html, canExportFinal: gate.canExportFinal });
}
