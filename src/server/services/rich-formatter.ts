import { cleanSectionTitle } from '@/lib/gulf-tender/proposal-sections';
import { groupBySection, hasSections, sectionFigures } from '@/lib/commercial/boq-sections';
import {
  CitationRegistry,
  formatLocalCurrency,
  formatLocalDate,
  parseRichBlocks,
  type InlineRun,
  type RichBlock,
} from '@/lib/rich-document';
import type { ProposalDocumentType, TemplateConfig } from '@/lib/types';
import { escapeHtml } from '../security/injection';
import type { ResolvedBrandingPayload } from './branding';
import { templateExplicitlyRequiresPricing } from './template-analyzer';

function renderRunsHtml(runs: InlineRun[]): string {
  return runs
    .map((r) => {
      switch (r.type) {
        case 'bold':
          return `<strong>${escapeHtml(r.text)}</strong>`;
        case 'italic':
          return `<em>${escapeHtml(r.text)}</em>`;
        case 'code':
          return `<code style="background:#f1f5f9;padding:1px 4px;border-radius:3px;font-size:0.9em;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(r.text)}</code>`;
        case 'citation':
          return `<sup style="color:#0369a1;font-weight:700;margin-inline:2px;white-space:nowrap;">${escapeHtml(r.label)}</sup>`;
        case 'needsConfirmation':
          return `<span style="background:#fef3c7;color:#92400e;border:1px solid #fcd34d;padding:1px 6px;border-radius:4px;font-size:0.8em;font-weight:600;display:inline-block;">[Requires Confirmation]</span>`;
        default:
          return escapeHtml(r.text);
      }
    })
    .join('');
}

export function renderBlocksToHtml(
  blocks: RichBlock[],
  accentColor = '#0f4c81',
  sectionDir: 'ltr' | 'rtl' = 'ltr'
): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'pageBreak':
          return `<div style="border-top:1px dashed #cbd5e1;margin:22px 0;text-align:center;font-size:10px;color:#94a3b8;padding-top:4px;page-break-after:always;break-after:page;">Page Break</div>`;
        case 'heading': {
          const sizes = { 1: '18px', 2: '15px', 3: '13px' };
          const tag = b.level === 1 ? 'h2' : b.level === 2 ? 'h3' : 'h4';
          return `<${tag} dir="auto" style="color:${escapeHtml(accentColor)};font-size:${sizes[b.level]};font-weight:700;margin:18px 0 8px;line-height:1.35;overflow-wrap:anywhere;break-after:avoid;page-break-after:avoid;">${renderRunsHtml(b.runs)}</${tag}>`;
        }
        case 'paragraph':
          return `<p dir="${sectionDir}" style="margin:0 0 12px;line-height:1.7;color:#1e293b;text-align:start;unicode-bidi:plaintext;overflow-wrap:anywhere;word-break:break-word;">${renderRunsHtml(b.runs)}</p>`;
        case 'callout':
          return `<blockquote dir="${sectionDir}" style="margin:12px 0 14px;padding:10px 14px;background:#f8fafc;border-inline-start:3px solid ${escapeHtml(accentColor)};color:#334155;font-size:0.94em;line-height:1.65;text-align:start;unicode-bidi:plaintext;overflow-wrap:anywhere;word-break:break-word;break-inside:avoid;page-break-inside:avoid;">${renderRunsHtml(b.runs)}</blockquote>`;
        case 'list': {
          const tag = b.ordered ? 'ol' : 'ul';
          const listStyle = b.ordered ? 'decimal' : 'disc';
          const itemsHtml = b.items
            .map(
              (item) =>
                `<li dir="${sectionDir}" style="margin-bottom:8px;margin-inline-start:${item.level * 18}px;line-height:1.65;text-align:start;unicode-bidi:plaintext;overflow-wrap:anywhere;word-break:break-word;">${renderRunsHtml(item.runs)}</li>`
            )
            .join('');
          return `<${tag} style="margin:8px 0 14px;padding-inline-start:24px;list-style-type:${listStyle};color:#1e293b;">${itemsHtml}</${tag}>`;
        }
        case 'table': {
          const ths = b.headers
            .map(
              (h) =>
                `<th style="text-align:start;padding:8px 10px;background:${escapeHtml(accentColor)};color:#ffffff;font-size:12px;font-weight:600;border:1px solid #cbd5e1;overflow-wrap:anywhere;word-break:break-word;">${renderRunsHtml(h)}</th>`
            )
            .join('');
          const trs = b.rows
            .map(
              (row, idx) =>
                `<tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};break-inside:avoid;page-break-inside:avoid;">${row
                  .map(
                    (cell) =>
                      `<td dir="auto" style="padding:8px 10px;border:1px solid #cbd5e1;font-size:12px;color:#1e293b;vertical-align:top;line-height:1.55;overflow-wrap:anywhere;word-break:break-word;">${renderRunsHtml(cell)}</td>`
                  )
                  .join('')}</tr>`
            )
            .join('');
          return `<div style="overflow-x:auto;margin:14px 0;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
        }
      }
    })
    .join('');
}

export function renderFullProposalHtml(params: {
  documentType?: ProposalDocumentType;
  title: string;
  customerName: string;
  opportunityCode: string;
  deadline: string;
  currency: string;
  versionNumber: number;
  versionHash: string;
  isDraftWatermark: boolean;
  branding: ResolvedBrandingPayload | null;
  logoDataUri?: string | null;
  templateConfig: TemplateConfig | null;
  /** Language the offer is written in. A bilingual offer shows every heading in English and Arabic. */
  language?: 'en' | 'ar' | 'bilingual';
  sections: Array<{
    title: string;
    /** Arabic heading of the section. */
    titleAr?: string;
    sectionNumber?: string;
    content: string;
    rtlDirection: 'ltr' | 'rtl';
    isOptional?: boolean;
  }>;
  estimate: {
    subtotal: string;
    discountTotal: string;
    taxAmount: string;
    totalPrice: string;
    assumptions: string;
    exclusions: string;
    lineItems?: Array<{
      roleName: string;
      quantity: string;
      unit: string;
      unitSellRate: string;
      netSell: string;
      /** BOQ section heading the line sits under (D-047). */
      section?: string;
    }>;
  } | null;
  sourceLookup: Map<string, string>;
}): string {
  const docType: ProposalDocumentType = params.documentType ?? 'technical';
  const docLabel = docType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal';
  const defaultSubtitle =
    docType === 'commercial'
      ? 'Commercial Proposal — Pricing, Rate Breakdown, Taxes & Payment Terms'
      : 'Technical Proposal — Scope, Architecture, Delivery Plan & Compliance';
  const b = params.branding;
  const tpl = params.templateConfig;
  const accent = b?.brandColor && /^#[0-9a-fA-F]{6}$/.test(b.brandColor) ? b.brandColor : '#0f4c81';
  const dateFmt = tpl?.dateFormat ?? 'DD MMM YYYY';
  const currStyle = tpl?.currencyDisplay ?? 'prefix';
  const langMode = tpl?.languageMode ?? 'bilingual';
  const formattedDeadline = formatLocalDate(params.deadline, dateFmt, langMode === 'ar' ? 'ar' : 'en');
  const includePricingBlock =
    Boolean(params.estimate) && (docType === 'commercial' || templateExplicitlyRequiresPricing(tpl));

  const registry = new CitationRegistry(params.sourceLookup);

  const renderedSections = params.sections
    .map((sec, idx) => {
      const cleanText = registry.normalizeText(sec.content || 'Section content pending human drafting.');
      const blocks = parseRichBlocks(cleanText);
      const bodyHtml = renderBlocksToHtml(blocks, accent, sec.rtlDirection);
      const numLabel = sec.sectionNumber || `${idx + 1}.`;
      const title = cleanSectionTitle(sec.title);
      const headingText = title.startsWith(numLabel) ? title : `${numLabel} ${title}`;
      const titleAr = (sec.titleAr ?? '').trim();
      const arabicHeading =
        params.language === 'bilingual' && sec.rtlDirection !== 'rtl' && titleAr && titleAr !== title
          ? `<span dir="rtl" lang="ar" style="display:block;text-align:right;font-size:15px;margin-top:4px;">${escapeHtml(`${numLabel} ${titleAr}`)}</span>`
          : '';

      return `
<section dir="${sec.rtlDirection}" style="padding:24px 28px;border-bottom:1px solid #e2e8f0;min-width:0;">
  <h2 dir="auto" style="color:${escapeHtml(accent)};font-size:17px;font-weight:700;margin:0 0 14px;border-bottom:2px solid ${escapeHtml(accent)};padding-bottom:8px;line-height:1.4;overflow-wrap:anywhere;break-after:avoid;page-break-after:avoid;">
    ${escapeHtml(headingText)}
    ${sec.isOptional ? '<span style="font-size:11px;font-weight:500;color:#64748b;margin-inline-start:8px;">(Optional)</span>' : ''}
    ${arabicHeading}
  </h2>
  <div style="font-size:13px;min-width:0;">${bodyHtml}</div>
</section>`;
    })
    .join('');

  let commercialHtml = '';
  if (includePricingBlock && params.estimate) {
    const lineItems = params.estimate.lineItems ?? [];
    const lineRow = (li: (typeof lineItems)[number], idx: number) => `
      <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};break-inside:avoid;">
        <td style="padding:8px 10px;border:1px solid #cbd5e1;overflow-wrap:anywhere;">${escapeHtml(li.roleName)}</td>
        <td style="padding:8px 10px;border:1px solid #cbd5e1;">${escapeHtml(li.quantity)} ${escapeHtml(li.unit)}</td>
        <td style="padding:8px 10px;border:1px solid #cbd5e1;">${escapeHtml(formatLocalCurrency(li.unitSellRate, params.currency, currStyle))}</td>
        <td style="padding:8px 10px;border:1px solid #cbd5e1;font-weight:600;">${escapeHtml(formatLocalCurrency(li.netSell, params.currency, currStyle))}</td>
      </tr>`;
    // With section headings (D-047) each section gets a heading row and a total row; the totals are
    // sums of the line amounts the server stored, so they add up to the lines shown above them.
    const lineRows = hasSections(lineItems)
      ? groupBySection(lineItems)
          .map((g) => {
            const title = g.title || 'Other items';
            const total = sectionFigures(g.lines)[0]?.netSell ?? null;
            return `
      <tr style="background:#eef2f7;break-inside:avoid;break-after:avoid;">
        <td colspan="4" dir="auto" style="padding:8px 10px;border:1px solid #cbd5e1;font-weight:700;color:${escapeHtml(accent)};overflow-wrap:anywhere;">${escapeHtml(title)}</td>
      </tr>${g.lines.map((li, k) => lineRow(li, k)).join('')}${
              total !== null
                ? `
      <tr style="background:#f8fafc;break-inside:avoid;">
        <td colspan="3" dir="auto" style="padding:8px 10px;border:1px solid #cbd5e1;font-weight:600;text-align:end;overflow-wrap:anywhere;">Section total: ${escapeHtml(title)}</td>
        <td style="padding:8px 10px;border:1px solid #cbd5e1;font-weight:700;">${escapeHtml(formatLocalCurrency(total, params.currency, currStyle))}</td>
      </tr>`
                : ''
            }`;
          })
          .join('')
      : lineItems.map((li, idx) => lineRow(li, idx)).join('');

    commercialHtml = `
<section dir="ltr" style="padding:24px 28px;border-bottom:1px solid #e2e8f0;min-width:0;">
  <h2 style="color:${escapeHtml(accent)};font-size:17px;font-weight:700;margin:0 0 14px;border-bottom:2px solid ${escapeHtml(accent)};padding-bottom:8px;break-after:avoid;">
    Commercial Pricing Schedule
  </h2>
  ${
    lineRows
      ? `<div style="overflow-x:auto;margin-bottom:14px;"><table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead>
            <tr style="background:${escapeHtml(accent)};color:#ffffff;">
              <th style="padding:8px 10px;text-align:start;border:1px solid #cbd5e1;">Role / Deliverable</th>
              <th style="padding:8px 10px;text-align:start;border:1px solid #cbd5e1;">Effort</th>
              <th style="padding:8px 10px;text-align:start;border:1px solid #cbd5e1;">Unit Rate</th>
              <th style="padding:8px 10px;text-align:start;border:1px solid #cbd5e1;">Net Sell</th>
            </tr>
          </thead>
          <tbody>${lineRows}</tbody>
        </table></div>`
      : ''
  }
  <table style="width:100%;max-width:440px;border-collapse:collapse;font-size:12px;margin-bottom:14px;">
    <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;">Subtotal</td><td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:end;">${escapeHtml(formatLocalCurrency(params.estimate.subtotal, params.currency, currStyle))}</td></tr>
    <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;">Discounts</td><td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:end;">${escapeHtml(formatLocalCurrency(params.estimate.discountTotal, params.currency, currStyle))}</td></tr>
    <tr><td style="padding:7px 10px;border:1px solid #cbd5e1;">Configured Tax / VAT (Subject to Finance Confirmation)</td><td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:end;">${escapeHtml(formatLocalCurrency(params.estimate.taxAmount, params.currency, currStyle))}</td></tr>
    <tr style="background:#f1f5f9;font-weight:700;"><td style="padding:8px 10px;border:1px solid #cbd5e1;">Total Proposed Price</td><td style="padding:8px 10px;border:1px solid #cbd5e1;text-align:end;color:${escapeHtml(accent)};">${escapeHtml(formatLocalCurrency(params.estimate.totalPrice, params.currency, currStyle))}</td></tr>
  </table>
  <p style="font-size:12px;color:#334155;margin:6px 0;line-height:1.6;overflow-wrap:anywhere;"><strong>Assumptions:</strong> ${escapeHtml(params.estimate.assumptions || 'None specified')}</p>
  <p style="font-size:12px;color:#334155;margin:6px 0;line-height:1.6;overflow-wrap:anywhere;"><strong>Exclusions:</strong> ${escapeHtml(params.estimate.exclusions || 'None specified')}</p>
</section>`;
  }

  const allCitations = registry.getEntries();
  const referencesHtml =
    allCitations.length > 0
      ? `
<section dir="ltr" style="padding:22px 28px;background:#f8fafc;border-bottom:1px solid #e2e8f0;min-width:0;">
  <h2 style="color:${escapeHtml(accent)};font-size:15px;font-weight:700;margin:0 0 10px;break-after:avoid;">Source References &amp; Traceability Notes</h2>
  <ol style="margin:0;padding-inline-start:22px;font-size:12px;color:#334155;line-height:1.65;">
    ${allCitations
      .map((c) => `<li style="margin-bottom:4px;overflow-wrap:anywhere;word-break:break-word;"><strong>[${c.number}]</strong> ${escapeHtml(c.detail)}</li>`)
      .join('')}
  </ol>
</section>`
      : '';

  return `
<article style="font-family:${escapeHtml(tpl?.fontFamily ?? 'system-ui, "Noto Sans Arabic", Tahoma, sans-serif')};background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;color:#0f172a;">
  <header style="background:${escapeHtml(accent)};color:#ffffff;padding:12px 24px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
    <span style="font-size:12px;font-weight:600;overflow-wrap:anywhere;">${escapeHtml(docLabel)} · ${escapeHtml(b?.headerText ?? params.title)}</span>
    ${
      params.isDraftWatermark
        ? '<span style="font-size:11px;background:#dc2626;color:#ffffff;padding:2px 8px;border-radius:999px;font-weight:700;white-space:nowrap;">DRAFT — NOT APPROVED FOR SUBMISSION</span>'
        : '<span style="font-size:11px;background:rgba(255,255,255,0.2);padding:2px 8px;border-radius:999px;white-space:nowrap;">APPROVED SNAPSHOT</span>'
    }
  </header>

  <section style="padding:32px 28px;border-bottom:3px solid ${escapeHtml(accent)};background:linear-gradient(180deg,#ffffff 0%,#f8fafc 100%);min-width:0;">
    ${params.logoDataUri ? `<img src="${params.logoDataUri}" alt="Company logo" style="max-height:56px;margin-bottom:14px;" />` : ''}
    ${b ? `<div style="font-size:12px;font-weight:700;color:${escapeHtml(accent)};text-transform:uppercase;letter-spacing:0.05em;overflow-wrap:anywhere;">${escapeHtml(b.displayName)} (${escapeHtml(b.legalName)})</div>` : ''}
    <div style="display:inline-block;margin-top:8px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;background:${docType === 'commercial' ? '#fef3c7' : '#e0f2fe'};color:${docType === 'commercial' ? '#92400e' : '#075985'};">${escapeHtml(docLabel.toUpperCase())}</div>
    <h1 style="font-size:24px;font-weight:800;margin:8px 0 6px;color:#0f172a;line-height:1.3;overflow-wrap:anywhere;">${escapeHtml(params.title)} — ${escapeHtml(docLabel)}</h1>
    <div style="font-size:14px;color:#475569;margin-bottom:18px;overflow-wrap:anywhere;">${escapeHtml(defaultSubtitle)}</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;font-size:12px;color:#334155;border-top:1px solid #e2e8f0;padding-top:14px;">
      <div style="min-width:0;overflow-wrap:anywhere;"><strong>Document:</strong> ${escapeHtml(docLabel)}</div>
      <div style="min-width:0;overflow-wrap:anywhere;"><strong>Prepared For:</strong> ${escapeHtml(params.customerName)}</div>
      <div style="min-width:0;overflow-wrap:anywhere;"><strong>Opportunity Code:</strong> ${escapeHtml(params.opportunityCode)}</div>
      <div style="min-width:0;overflow-wrap:anywhere;"><strong>Submission Deadline:</strong> ${escapeHtml(formattedDeadline)}</div>
      <div style="min-width:0;overflow-wrap:anywhere;"><strong>Document Snapshot:</strong> v${params.versionNumber} (${escapeHtml(params.versionHash.slice(0, 12))})</div>
      ${b?.address ? `<div style="min-width:0;overflow-wrap:anywhere;"><strong>Address:</strong> ${escapeHtml(b.address)}</div>` : ''}
      ${b?.contactEmail || b?.contactPhone ? `<div style="min-width:0;overflow-wrap:anywhere;"><strong>Contact:</strong> ${escapeHtml([b.contactEmail, b.contactPhone].filter(Boolean).join(' · '))}</div>` : ''}
      ${b?.registrationId ? `<div style="min-width:0;overflow-wrap:anywhere;"><strong>Registration ID:</strong> ${escapeHtml(b.registrationId)}</div>` : ''}
      ${b?.taxId ? `<div style="min-width:0;overflow-wrap:anywhere;"><strong>Tax ID:</strong> ${escapeHtml(b.taxId)}</div>` : ''}
    </div>
  </section>

  ${renderedSections}
  ${commercialHtml}
  ${referencesHtml}

  <footer style="background:#f1f5f9;border-top:1px solid #e2e8f0;padding:12px 24px;font-size:11px;color:#64748b;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;">
    <span style="overflow-wrap:anywhere;">${escapeHtml(docLabel)} · ${escapeHtml(b?.footerText ?? 'Confidential Proposal')}</span>
    <span style="overflow-wrap:anywhere;">${escapeHtml(tpl?.pageSize ?? 'A4')} · ${escapeHtml(b?.legalName ?? '')}</span>
  </footer>
</article>`.trim();
}
