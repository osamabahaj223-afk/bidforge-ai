import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import PDFDocument from 'pdfkit';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  ImageRun,
  Header,
  Footer,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
  AlignmentType,
  PageBreak,
  PageNumber,
  TableOfContents,
  convertInchesToTwip,
} from 'docx';
import {
  CitationRegistry,
  formatLocalCurrency,
  formatLocalDate,
  parseRichBlocks,
  type InlineRun,
} from '@/lib/rich-document';
import type { ProposalDocumentType, TemplateConfig } from '@/lib/types';
import type { DatabaseAdapter } from '../db/adapter';
import { getConfig } from '../config';
import { randomId, sha256Hex } from '../security/crypto';
import { containsArabic, tokenizeRtlLogicalRuns } from './arabic-shaper';
import { recordAuditEvent } from './audit';
import { getOrCaptureBidBrandingSnapshot, type ResolvedBrandingPayload } from './branding';
import { runComplianceEvaluation } from './compliance';
import { computeBidContentHash } from './versioning';
import { arabicSectionTitle } from '@/lib/section-titles';
import { cleanSectionTitle, offerLanguage, type OfferLanguage } from '@/lib/gulf-tender/proposal-sections';
import { countedApprovals } from '@/lib/approvals';
import { stripEstimateFigures } from '@/lib/estimate-figures';
import { inspectCommercialConfidentiality, inspectTechnicalPriceLeakage } from './leakage-guard';
import { templateExplicitlyRequiresPricing } from './template-analyzer';
import { agentReviewState, openCriticalTopics } from './collaboration';
import { fillCollabText } from '@/lib/collaboration/triggers';
import { buildCommercialModelView } from './commercial-model';
import { stripDraftNotes } from '@/lib/bid-forms/draft-notes';
import { amountInWords } from '@/lib/bid-forms/amount-words';
import { money, totalsWrittenIn } from '@/lib/bid-forms/forms';
import { exportLabels } from './export-labels';
import { hasSections, sectionFigures } from '@/lib/commercial/boq-sections';

export interface ExportGateEvaluation {
  documentType: ProposalDocumentType;
  canExportFinal: boolean;
  reasons: string[];
  requiredStages: string[];
  approvedStages: string[];
  missingStages: string[];
  belowFloor: boolean;
  hasSignedMarginException: boolean;
  currentBidVersionId: string | null;
  currentVersionHash: string | null;
}

export async function evaluateExportGate(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  documentType?: ProposalDocumentType;
}): Promise<ExportGateEvaluation> {
  const { db, tenantId, bidId, documentType = 'technical' } = params;
  const docLabel = documentType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal';

  const bid = await db.queryOne<{
    current_version_id: string | null;
    technical_version_id: string | null;
    commercial_version_id: string | null;
    bid_type: string;
  }>(
    `SELECT current_version_id, technical_version_id, commercial_version_id, bid_type FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );

  const activeVerId =
    documentType === 'commercial'
      ? bid?.commercial_version_id
      : (bid?.technical_version_id ?? bid?.current_version_id);

  if (!bid || !activeVerId) {
    return {
      documentType,
      canExportFinal: false,
      reasons: [`No immutable ${docLabel} snapshot exists yet.`],
      requiredStages: [],
      approvedStages: [],
      missingStages: [],
      belowFloor: false,
      hasSignedMarginException: false,
      currentBidVersionId: null,
      currentVersionHash: null,
    };
  }

  const version = await db.queryOne<{ id: string; content_hash: string }>(
    `SELECT id, content_hash FROM bid_versions WHERE id = ? AND tenant_id = ? AND document_type = ?`,
    [activeVerId, tenantId, documentType]
  );
  if (!version) {
    return {
      documentType,
      canExportFinal: false,
      reasons: [`Current ${docLabel} version record not found.`],
      requiredStages: [],
      approvedStages: [],
      missingStages: [],
      belowFloor: false,
      hasSignedMarginException: false,
      currentBidVersionId: null,
      currentVersionHash: null,
    };
  }

  // Never trust the stored snapshot hash on its own: recompute it from the live content that
  // the export would actually render. If anything changed since the snapshot (a remapped
  // requirement, a new template version, a re-processed file), the approvals bound to the old
  // hash no longer count.
  const liveHash = await computeBidContentHash(db, tenantId, bidId, documentType);
  const contentDrifted = liveHash !== version.content_hash;

  const policy = await db.queryOne<{
    required_stages_json: string;
    allow_exception: number | boolean;
    exception_approver_role: string;
  }>(
    `SELECT required_stages_json, allow_exception, exception_approver_role
     FROM approval_policies WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
    [tenantId]
  );

  const requiredStages: string[] = policy
    ? typeof policy.required_stages_json === 'string'
      ? JSON.parse(policy.required_stages_json)
      : policy.required_stages_json
    : ['bid_owner', 'technical_reviewer', 'commercial_reviewer', 'executive_approver'];

  // The latest decision at each stage counts, so a later rejection or change request withdraws an
  // earlier approval of the same version. At the same instant, the one that is not an approval wins.
  const decisions = await db.query<{
    stage: string;
    decision: string;
    reviewer_id: string;
    is_exception_approval: number | boolean;
  }>(
    `SELECT stage, decision, reviewer_id, is_exception_approval
     FROM approvals
     WHERE tenant_id = ? AND bid_id = ? AND document_type = ? AND bid_version_id = ? AND version_hash = ?
     ORDER BY decided_at DESC, CASE WHEN decision = 'approved' THEN 1 ELSE 0 END ASC`,
    [tenantId, bidId, documentType, version.id, liveHash]
  );
  // Each stage also needs a different person, whatever was recorded.
  const approvals = countedApprovals(decisions);

  const approvedSet = new Set(approvals.map((a) => a.stage));
  const missingStages = requiredStages.filter((s) => !approvedSet.has(s));
  const hasSignedMarginException = approvals.some(
    (a) => Boolean(a.is_exception_approval) && a.stage === (policy?.exception_approver_role ?? 'executive_approver')
  );

  const compliance = await runComplianceEvaluation({ db, tenantId, bidId, documentType, persist: false });
  const estimate =
    documentType === 'commercial'
      ? await db.queryOne<{ below_floor: number | boolean; total_price: string }>(
          `SELECT below_floor, total_price FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
          [tenantId, bidId]
        )
      : null;
  const belowFloor = Boolean(estimate?.below_floor);

  const reasons: string[] = [];
  if (contentDrifted) {
    reasons.push(
      `${docLabel} content changed after the last approved snapshot. Review the current version and approve it again.`
    );
  }
  if (missingStages.length > 0) {
    reasons.push(`${docLabel} missing required approvals for current version: ${missingStages.join(', ')}`);
  }

  for (const finding of compliance.findings) {
    if (finding.severity !== 'blocker') continue;
    if (finding.category === 'Margin Guardrail' && hasSignedMarginException && Boolean(policy?.allow_exception)) {
      continue;
    }
    reasons.push(`Blocker [${finding.category}]: ${finding.title}`);
  }

  if (
    documentType === 'commercial' &&
    belowFloor &&
    (!Boolean(policy?.allow_exception) || !hasSignedMarginException)
  ) {
    reasons.push('Commercial estimate is below configured margin floor and lacks a signed executive exception approval.');
  }

  // The offer letter and price schedule carry the total as text. After a price change they must be written
  // again, or the document would show two different totals.
  if (documentType === 'commercial') {
    const written = await db.query<{ title: string; content: string | null }>(
      `SELECT ds.title, dv.content FROM draft_sections ds
       JOIN draft_versions dv ON dv.id = ds.current_version_id
       WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.document_type = 'commercial'`,
      [tenantId, bidId]
    );
    for (const sec of written) {
      if (totalsWrittenIn(sec.content ?? '').some((total) => !estimate || Number(total) !== Number(estimate.total_price))) {
        reasons.push(`"${cleanSectionTitle(sec.title)}" shows a different total from the saved estimate. Write the section again.`);
      }
    }
  }

  // The agents' critical topics must be settled (agreed, decided or accepted as a deviation) before a
  // final document goes out: instructions section 5, "collaborate before document completion".
  // The owner requires the agents' review before any final export (2026-12-21): a review must exist
  // and must have seen this document's content as it is now.
  const reviewState = await agentReviewState(db, tenantId, bidId, documentType, liveHash);
  if (reviewState === 'never') {
    reasons.push(`The agents have not reviewed the ${docLabel} yet. Run the review in the agent collaboration workspace.`);
  } else if (reviewState === 'outdated') {
    reasons.push(`The ${docLabel} changed after the agents' last review. Run the review again in the agent collaboration workspace.`);
  }
  for (const topic of await openCriticalTopics(db, tenantId, bidId)) {
    reasons.push(`Open critical agent topic: ${fillCollabText(topic.titleKey, topic.titleArgs)}. Settle it in the agent collaboration workspace.`);
  }

  // Two-Envelope Tender Protection: inspect Technical Proposal sections for price leakage
  if (documentType === 'technical') {
    const techSections = await db.query<{ title: string; content: string | null }>(
      `SELECT ds.title, dv.content
       FROM draft_sections ds
       LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id
       WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.document_type = 'technical'`,
      [tenantId, bidId]
    );
    const combinedTechText = techSections.map((s) => `${s.title}\n${s.content ?? ''}`).join('\n');
    const leakage = inspectTechnicalPriceLeakage(combinedTechText, {
      headers: techSections.map((s) => s.title),
    });
    if (leakage.hasLeakage) {
      reasons.push(
        `Two-Envelope Price Leakage detected in Technical Proposal (${leakage.findings.length} finding(s): ${leakage.findings[0]?.excerpt ?? 'pricing token'}). Remove commercial figures before final Technical export.`
      );
    }
  }

  return {
    documentType,
    canExportFinal: reasons.length === 0,
    reasons,
    requiredStages,
    approvedStages: Array.from(approvedSet),
    missingStages,
    belowFloor,
    hasSignedMarginException,
    currentBidVersionId: version.id,
    currentVersionHash: version.content_hash,
  };
}

function loadRasterLogoBytes(branding: ResolvedBrandingPayload | null): {
  bytes: Buffer;
  type: 'png' | 'jpg';
} | null {
  if (!branding?.logoStorageKey || !branding.logoMimeType) return null;
  if (branding.logoMimeType !== 'image/png' && branding.logoMimeType !== 'image/jpeg') {
    return null;
  }
  const cfg = getConfig();
  const fullPath = path.join(cfg.storageRoot, branding.logoStorageKey);
  if (!fs.existsSync(fullPath)) return null;
  return {
    bytes: fs.readFileSync(fullPath),
    type: branding.logoMimeType === 'image/png' ? 'png' : 'jpg',
  };
}

/**
 * Font used for any text containing Arabic. It must cover BOTH Arabic and Latin glyphs, because
 * mixed runs ("Riyadh — الرياض", IDs, dates) are drawn with a single font. The repository bundles
 * DejaVu Sans (assets/fonts, permissive licence) so output is identical on every OS and inside the
 * container image; ARABIC_FONT_PATH / ARABIC_FONT_BOLD_PATH override it.
 */
function resolveOptionalArabicFontPath(weight: 'regular' | 'bold' = 'regular'): string | null {
  const bundledDir = path.resolve(process.cwd(), 'assets', 'fonts');
  const candidates =
    weight === 'bold'
      ? [process.env.ARABIC_FONT_BOLD_PATH, path.join(bundledDir, 'DejaVuSans-Bold.ttf')]
      : [process.env.ARABIC_FONT_PATH, path.join(bundledDir, 'DejaVuSans.ttf')];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

const confirmationLabel = (rtl: boolean) => (rtl ? '[يتطلب تأكيدًا]' : '[Requires Confirmation]');

function runsToPlainString(runs: InlineRun[], rtl = false): string {
  return runs
    .map((r) => (r.type === 'needsConfirmation' ? confirmationLabel(rtl) : r.type === 'citation' ? r.label : r.text))
    .join('');
}

/**
 * Inserts soft break spaces inside excessively long unspaced tokens (e.g. URLs/hashes)
 * so neither PDFKit nor table cells ever overflow horizontally.
 */
function breakLongTokens(text: string, maxTokenLen = 42): string {
  return text.replace(new RegExp(`\\S{${maxTokenLen},}`, 'g'), (token) => {
    const chunks: string[] = [];
    for (let i = 0; i < token.length; i += maxTokenLen) {
      chunks.push(token.slice(i, i + maxTokenLen));
    }
    return chunks.join(' ');
  });
}

/**
 * Word-wraps a string cleanly against PDFKit's active font width metrics.
 */
function wrapTextToLines(doc: PDFKit.PDFDocument, text: string, maxWidth: number): string[] {
  const words = breakLongTokens(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (doc.widthOfString(candidate) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const TOC_TITLE_AR = 'فهرس المحتويات';

/**
 * The Arabic heading shown under the English one in a bilingual offer, numbered the same way.
 * Null when the offer is not bilingual, the section has no Arabic heading, or its title is
 * already the Arabic heading.
 */
function bilingualArabicHeading(
  language: OfferLanguage,
  sec: { title: string; titleAr?: string; rtlDirection: 'ltr' | 'rtl' },
  numLabel: string
): string | null {
  if (language !== 'bilingual' || sec.rtlDirection === 'rtl') return null;
  const ar = (sec.titleAr ?? '').trim();
  if (!ar || ar === sec.title.trim()) return null;
  return `${numLabel} ${ar}`;
}

interface ExportRenderPayload {
  documentType: ProposalDocumentType;
  title: string;
  customerName: string;
  opportunityCode: string;
  deadline: string;
  currency: string;
  versionNumber: number;
  versionHash: string;
  watermark: string | null;
  branding: ResolvedBrandingPayload | null;
  templateConfig: TemplateConfig | null;
  sourceLookup: Map<string, string>;
  /** Language the offer is written in. A bilingual offer shows every heading in English and Arabic. */
  language?: OfferLanguage;
  /** Confidentiality marking of the bid, shown in the header and the document control table. */
  classification?: string;
  /** Earlier snapshots of this document, newest first, for the revision history. */
  revisions?: Array<{ version: number; date: string; note: string; hash: string }>;
  /** Client-facing manpower rates and payment schedule (commercial document only; no cost figures). */
  commercialModel?: {
    manpower: Array<{ title: string; headcount: number; months: string; monthlyRate: string; total: string }>;
    manpowerTotal: string | null;
    schedule: Array<{ label: string; pct: string; amount: string; trigger: string }>;
    advancePct: string | null;
    retentionPct: string | null;
    paymentDays: number | null;
  } | null;
  sections: Array<{
    key: string;
    title: string;
    /** Arabic heading of the section. */
    titleAr?: string;
    sectionNumber: string;
    content: string;
    rtlDirection: 'ltr' | 'rtl';
    isOptional: boolean;
  }>;
  estimate: {
    subtotal: string;
    discountTotal: string;
    taxAmount: string;
    totalPrice: string;
    grossMarginPct: string;
    assumptions: string;
    exclusions: string;
    lineItems?: Array<{
      roleName: string;
      quantity: string;
      unit: string;
      unitSellRate: string;
      netSell: string;
      grossSell?: string;
      /** BOQ section heading the line sits under (D-047). */
      section?: string;
    }>;
  } | null;
}

/**
 * One row per BOQ section for the pricing summary (D-047): the section's amount before discounts,
 * so the rows add up to the subtotal printed under them. Empty when the lines have no headings or
 * any line lacks its stored amount (an estimate saved before the amounts were kept).
 */
function sectionSubtotalRows(lineItems: Array<{ grossSell?: string; netSell?: string; section?: string }> | undefined) {
  const lines = Array.isArray(lineItems) ? lineItems : [];
  if (!hasSections(lines)) return [];
  const figures = sectionFigures(lines);
  if (figures.some((f) => f.grossSell === null)) return [];
  return figures.map((f) => ({ title: f.title, amount: f.grossSell! }));
}

/** What still has to be printed after the sections, so that nothing appears twice. */
function closingPages(params: ExportRenderPayload) {
  const est =
    params.documentType === 'commercial' || templateExplicitlyRequiresPricing(params.templateConfig) ? params.estimate : null;
  // A section counts only if it shows today's figures; an older one does not hide what changed since.
  const shown = (...parts: string[]) => {
    const wanted = parts.map((p) => p.trim()).filter(Boolean);
    return params.sections.some((s) => wanted.every((w) => s.content.includes(w)));
  };
  const totalShown = Boolean(est) && params.sections.some((s) => totalsWrittenIn(s.content).some((t) => Number(t) === Number(est!.totalPrice)));
  const hasTerms = Boolean(est && (est.assumptions || est.exclusions));
  const terms = est && (hasTerms ? !shown(est.assumptions, est.exclusions) : !totalShown) ? { assumptions: est.assumptions, exclusions: est.exclusions } : null;
  const cm = params.documentType === 'commercial' ? params.commercialModel : null;
  return {
    prices: totalShown ? null : est,
    terms,
    manpower: cm && cm.manpower.length > 0 ? cm : null,
    schedule: cm && cm.schedule.length > 0 && !shown(...cm.schedule.flatMap((m) => [m.label, money(m.amount)])) ? cm : null,
  };
}

function measurePdfRunsHeight(
  doc: PDFKit.PDFDocument,
  runs: InlineRun[],
  options: { fontSize: number; width: number; isRtl: boolean; arabicFontRegistered: boolean }
): number {
  const fullText = breakLongTokens(runsToPlainString(runs, options.isRtl));
  const useAr = (options.isRtl || containsArabic(fullText)) && options.arabicFontRegistered;
  doc.font(useAr ? 'ArabicFont' : 'Helvetica').fontSize(options.fontSize);
  const lines = wrapTextToLines(doc, fullText, options.width);
  const lineH = doc.currentLineHeight(true) + 3;
  return Math.max(lineH, lines.length * lineH);
}

/**
 * Draws a single Arabic/RTL logical line token-by-token from right to left at exact measured X positions.
 * Each Arabic word is shaped individually by PDFKit/fontkit (preserving native OpenType forms like الـ without
 * fontkit's multi-word BiDi/space-collapsing bugs) while keeping English phrases, dates, and [1] intact.
 */
function renderRtlTokenLine(
  doc: PDFKit.PDFDocument,
  rawLine: string,
  options: {
    x: number;
    width: number;
    y: number;
    align: 'left' | 'right';
    fontName: string;
    fontSize: number;
    color: string;
  }
) {
  const tokens = tokenizeRtlLogicalRuns(rawLine);
  doc.font(options.fontName).fontSize(options.fontSize).fillColor(options.color);
  const spaceW = Math.max(doc.widthOfString(' '), options.fontSize * 0.28);

  const measured = tokens.map((tok) => {
    const w = tok.type === 'space' ? spaceW : doc.widthOfString(tok.text);
    return { ...tok, w };
  });
  const totalW = measured.reduce((acc, m) => acc + m.w, 0);

  // Start cursor at visual right edge of the line and walk leftward
  let cursorX =
    options.align === 'right'
      ? options.x + options.width
      : options.x + Math.min(options.width, totalW);

  for (const m of measured) {
    cursorX -= m.w;
    if (m.type === 'space') continue;
    const drawX = Math.max(options.x, cursorX);
    doc.text(m.text, drawX, options.y, {
      lineBreak: false,
    });
  }
}

/**
 * Draws one block of plain text that may contain Arabic (company, customer and bid names on the
 * cover). Arabic-containing lines go through the same token-by-token RTL renderer as body text;
 * everything else uses the standard Latin faces.
 */
function drawPlainTextBlock(
  doc: PDFKit.PDFDocument,
  text: string,
  options: {
    x: number;
    width: number;
    bold: boolean;
    fontSize: number;
    color: string;
    arabicFontRegistered: boolean;
    lineGap?: number;
    /** Alignment of Arabic lines; Arabic headings in a bilingual offer sit on the right. */
    align?: 'left' | 'right';
  }
) {
  const safe = breakLongTokens(text);
  if (options.arabicFontRegistered && containsArabic(safe)) {
    const fontName = options.bold ? 'ArabicFontBold' : 'ArabicFont';
    doc.font(fontName).fontSize(options.fontSize).fillColor(options.color);
    const lines = wrapTextToLines(doc, safe, options.width);
    const lineH = doc.currentLineHeight(true) + 3 + (options.lineGap ?? 0);
    for (const line of lines) {
      const lineY = doc.y;
      if (containsArabic(line)) {
        renderRtlTokenLine(doc, line, {
          x: options.x,
          width: options.width,
          y: lineY,
          align: options.align ?? 'left',
          fontName,
          fontSize: options.fontSize,
          color: options.color,
        });
      } else {
        doc.text(line, options.x, lineY, { width: options.width, align: options.align ?? 'left', lineBreak: false });
      }
      doc.y = lineY + lineH;
    }
    return;
  }
  doc
    .font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(options.fontSize)
    .fillColor(options.color)
    .text(safe, options.x, doc.y, { width: options.width, lineGap: options.lineGap, align: options.align ?? 'left' });
}

/**
 * Renders inline runs safely without PDFKit's right-aligned `continued` overlap bug.
 * For RTL or Arabic-containing text, wraps lines first and draws each line token-by-token
 * right-to-left. For pure LTR, passes explicit (x, y, width).
 */
function renderPdfRunsSafe(
  doc: PDFKit.PDFDocument,
  runs: InlineRun[],
  options: {
    x: number;
    width: number;
    fontSize: number;
    color: string;
    isRtl: boolean;
    arabicFontRegistered: boolean;
  }
) {
  const fullText = breakLongTokens(runsToPlainString(runs, options.isRtl));
  const hasAr = containsArabic(fullText);

  if (options.isRtl || (hasAr && options.arabicFontRegistered)) {
    const fontName = hasAr && options.arabicFontRegistered ? 'ArabicFont' : 'Helvetica';
    doc.font(fontName).fontSize(options.fontSize).fillColor(options.color);
    const wrapped = wrapTextToLines(doc, fullText, options.width);
    const lineH = doc.currentLineHeight(true) + 3;

    for (const rawLine of wrapped) {
      if (doc.y + lineH > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        doc.font(fontName).fontSize(options.fontSize).fillColor(options.color);
      }
      const lineY = doc.y;
      if (containsArabic(rawLine)) {
        renderRtlTokenLine(doc, rawLine, {
          x: options.x,
          width: options.width,
          y: lineY,
          align: 'right',
          fontName,
          fontSize: options.fontSize,
          color: options.color,
        });
        doc.y = lineY + lineH;
      } else {
        doc.text(rawLine, options.x, lineY, {
          width: options.width,
          align: options.isRtl ? 'right' : 'left',
          lineGap: 3,
        });
      }
    }
    doc.x = doc.page.margins.left;
    return;
  }

  // Pure LTR multi-run rendering with explicit initial (x, y, width)
  const startY = doc.y;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i]!;
    const isLast = i === runs.length - 1;
    const rawText =
      r.type === 'needsConfirmation'
        ? '[Requires Confirmation]'
        : r.type === 'citation'
          ? ` ${r.label}`
          : r.text;
    const text = breakLongTokens(rawText);

    if (r.type === 'bold') {
      doc.font('Helvetica-Bold').fillColor(options.color);
    } else if (r.type === 'italic') {
      doc.font('Helvetica-Oblique').fillColor(options.color);
    } else if (r.type === 'citation') {
      doc.font('Helvetica-Bold').fillColor('#0369a1');
    } else if (r.type === 'needsConfirmation') {
      doc.font('Helvetica-Bold').fillColor('#b45309');
    } else if (r.type === 'code') {
      doc.font('Courier').fillColor('#0f172a');
    } else {
      doc.font('Helvetica').fillColor(options.color);
    }

    if (i === 0) {
      doc.fontSize(options.fontSize).text(text, options.x, startY, {
        width: options.width,
        continued: !isLast,
        align: 'left',
        lineGap: 3,
      });
    } else {
      doc.fontSize(options.fontSize).text(text, {
        width: options.width,
        continued: !isLast,
        align: 'left',
        lineGap: 3,
      });
    }
  }
  doc.x = doc.page.margins.left;
}

/** Column widths that follow the text: a price or number column stays narrow, a description gets the room. */
function pdfColumnWidths(
  doc: PDFKit.PDFDocument,
  block: { headers: InlineRun[][]; rows: InlineRun[][][] },
  total: number,
  rtl: boolean,
  arabicFontRegistered: boolean
): number[] {
  const n = Math.max(1, block.headers.length);
  const min: number[] = Array(n).fill(20);
  const want: number[] = Array(n).fill(20);
  for (const [r, row] of [block.headers, ...block.rows].entries()) {
    for (let c = 0; c < n; c++) {
      const text = breakLongTokens(runsToPlainString(row[c] ?? [], rtl), 28);
      const ar = arabicFontRegistered && containsArabic(text);
      const bold = r === 0 || text.length < 24;
      doc.font(ar ? (bold ? 'ArabicFontBold' : 'ArabicFont') : bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      for (const word of text.split(/\s+/)) min[c] = Math.max(min[c]!, doc.widthOfString(word) + 12);
      want[c] = Math.max(want[c]!, Math.min(260, doc.widthOfString(text) + 12));
    }
  }
  const minSum = min.reduce((a, v) => a + v, 0);
  if (minSum >= total) return min.map((w) => (w / minSum) * total);
  const extra = want.map((w, i) => Math.max(0, w - min[i]!));
  const extraSum = extra.reduce((a, v) => a + v, 0);
  return min.map((w, i) => w + (total - minSum) * (extraSum > 0 ? extra[i]! / extraSum : 1 / n));
}

async function buildPdfBuffer(params: ExportRenderPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const tpl = params.templateConfig;
    const mmToPt = (mm: number) => Math.round(mm * 2.83465);
    const margins = tpl?.marginsMm ?? { top: 22, right: 20, bottom: 24, left: 20 };

    const doc = new PDFDocument({
      size: tpl?.pageSize === 'Letter' ? 'LETTER' : 'A4',
      bufferPages: true,
      margins: {
        top: Math.max(56, mmToPt(margins.top)),
        right: mmToPt(margins.right),
        bottom: Math.max(60, mmToPt(margins.bottom)),
        left: mmToPt(margins.left),
      },
    });

    const arabicFontPath = resolveOptionalArabicFontPath();
    let arabicFontRegistered = false;
    if (arabicFontPath) {
      try {
        doc.registerFont('ArabicFont', arabicFontPath);
        doc.registerFont('ArabicFontBold', resolveOptionalArabicFontPath('bold') ?? arabicFontPath);
        arabicFontRegistered = true;
      } catch {
        arabicFontRegistered = false;
      }
    }

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const b = params.branding;
    const accent = b?.brandColor ?? '#0f4c81';
    const dateFmt = tpl?.dateFormat ?? 'DD MMM YYYY';
    const currStyle = tpl?.currencyDisplay ?? 'prefix';
const language = params.language ?? 'en';
    // Without an Arabic font the fixed words stay in English instead of printing empty boxes.
    const labels = exportLabels(arabicFontRegistered ? language : 'en', params.documentType, dateFmt);
    const L = labels.t;
    const formattedDeadline = labels.date(params.deadline);
    const leftX = doc.page.margins.left;
    const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottomLimit = () => doc.page.height - doc.page.margins.bottom;
    const side = labels.rtl ? 'right' : 'left';
    /** One block of the document's own fixed text, in its language and on its side of the page. */
    const say = (text: string, o: { size?: number; bold?: boolean; color?: string } = {}) => {
      const size = o.size ?? 10;
      doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
      if (doc.y + size * 2 > bottomLimit()) doc.addPage();
      drawPlainTextBlock(doc, text, { x: leftX, width: usableWidth, bold: Boolean(o.bold), fontSize: size, color: o.color ?? '#334155', arabicFontRegistered, lineGap: 3, align: side });
      doc.moveDown(0.2);
    };
    /** One line that never wraps: page headers and footers. */
    const sayLine = (text: string, x: number, y: number, width: number, align: 'left' | 'right', o: { size: number; bold?: boolean; color: string }) => {
      const ar = arabicFontRegistered && containsArabic(text);
      const fontName = ar ? (o.bold ? 'ArabicFontBold' : 'ArabicFont') : o.bold ? 'Helvetica-Bold' : 'Helvetica';
      doc.font(fontName).fontSize(o.size).fillColor(o.color);
      if (!ar) {
        doc.text(text, x, y, { width, align, lineBreak: false, ellipsis: true });
        return;
      }
      renderRtlTokenLine(doc, wrapTextToLines(doc, text, width)[0] ?? '', { x, width, y, align, fontName, fontSize: o.size, color: o.color });
    };

    // Branded Cover Page (Page 0)
    doc.rect(0, 0, doc.page.width, 18).fill(accent);
    doc.y = doc.page.margins.top + 16;

    if (params.watermark) {
      if (labels.rtl) say(params.watermark, { size: 11, bold: true, color: '#dc2626' });
      else doc.font('Helvetica-Bold').fillColor('#dc2626').fontSize(11).text(params.watermark, leftX, doc.y, { width: usableWidth, align: 'center' });
      doc.moveDown(1);
    }

    const logo = loadRasterLogoBytes(b);
    if (logo) {
      try {
        doc.image(logo.bytes, labels.rtl ? leftX + usableWidth - 120 : leftX, doc.y, { fit: [120, 60], align: labels.rtl ? 'right' : undefined });
        doc.y += 72;
      } catch {
        // Ignore gracefully
      }
    }

    const docLabel = labels.document;
    const company = b ? (b.displayName === b.legalName ? b.legalName : `${b.displayName} (${b.legalName})`) : null;
    if (company) {
      say(company, { size: 12, bold: true, color: accent });
      doc.moveDown(0.2);
    }
    say(labels.rtl ? docLabel : docLabel.toUpperCase(), { size: 11, bold: true, color: accent });
    say(`${params.title} — ${docLabel}`, { size: 22, bold: true, color: '#0f172a' });
    say(labels.subtitle, { size: 12, color: '#475569' });
    doc.moveDown(1);

    const coverLines = [
      `${L('Prepared For', 'مقدم إلى')}: ${params.customerName}`,
      `${L('Opportunity Reference', 'رقم المنافسة')}: ${params.opportunityCode}`,
      `${L('Submission Deadline', 'الموعد النهائي للتقديم')}: ${formattedDeadline}`,
      // The content fingerprint is for internal tracing, so only a draft shows it.
      `${L('Version', 'الإصدار')}: v${params.versionNumber}${params.watermark ? ` (${params.versionHash.slice(0, 12)})` : ''}`,
      b?.address ? `${L('Address', 'العنوان')}: ${b.address}` : null,
      b?.contactEmail || b?.contactPhone
        ? `${L('Proposal Contact', 'التواصل بشأن العرض')}: ${[b.contactEmail, b.contactPhone].filter(Boolean).join(' | ')}`
        : null,
      b?.registrationId ? `${L('Registration ID', 'رقم السجل')}: ${b.registrationId}` : null,
      b?.taxId ? `${L('Tax ID', 'الرقم الضريبي')}: ${b.taxId}` : null,
    ].filter(Boolean) as string[];
    for (const line of coverLines) say(line);

    // Automatic Table of Contents Page
    doc.addPage();
    if (language === 'ar' && arabicFontRegistered) {
      drawPlainTextBlock(doc, TOC_TITLE_AR, {
        x: leftX,
        width: usableWidth,
        bold: true,
        fontSize: 15,
        color: accent,
        arabicFontRegistered,
        align: 'right',
      });
    } else {
      doc.font('Helvetica-Bold').fillColor(accent).fontSize(15).text('Table of Contents', leftX, doc.y, {
        width: usableWidth,
      });
      if (language === 'bilingual' && arabicFontRegistered) {
        drawPlainTextBlock(doc, TOC_TITLE_AR, {
          x: leftX,
          width: usableWidth,
          bold: true,
          fontSize: 13,
          color: accent,
          arabicFontRegistered,
          align: 'right',
        });
      }
    }
    doc.moveDown(0.5);
    for (let sIdx = 0; sIdx < params.sections.length; sIdx++) {
      const sec = params.sections[sIdx]!;
      const numLabel = sec.sectionNumber || `${sIdx + 1}.`;
      const tocEntry = sec.title.startsWith(numLabel) ? sec.title : `${numLabel} ${sec.title}`;
      drawPlainTextBlock(doc, tocEntry, {
        x: leftX,
        width: usableWidth,
        bold: false,
        fontSize: 10.5,
        color: '#1e293b',
        arabicFontRegistered,
        lineGap: 3,
        align: language === 'ar' ? 'right' : 'left',
      });
      const arabicLine = bilingualArabicHeading(language, sec, numLabel);
      if (arabicLine && arabicFontRegistered) {
        drawPlainTextBlock(doc, arabicLine, {
          x: leftX,
          width: usableWidth,
          bold: false,
          fontSize: 10.5,
          color: '#475569',
          arabicFontRegistered,
          lineGap: 3,
          align: 'right',
        });
      }
      doc.moveDown(0.15);
    }

    // Content Pages
    doc.addPage();
    const registry = new CitationRegistry(params.sourceLookup);

    for (let sIdx = 0; sIdx < params.sections.length; sIdx++) {
      const sec = params.sections[sIdx]!;
      const numLabel = sec.sectionNumber || `${sIdx + 1}.`;
      const headingTitle = sec.title.startsWith(numLabel) ? sec.title : `${numLabel} ${sec.title}`;
      const isRtl = sec.rtlDirection === 'rtl';

      // Keep section heading with at least ~80pt of content below it
      if (doc.y + 95 > bottomLimit()) {
        doc.addPage();
      }

      if (sIdx > 0) {
        doc.moveDown(0.5);
      }

      try {
        doc.outline.addItem(headingTitle);
      } catch {
        // Ignore outline errors on non-standard PDF state
      }

      renderPdfRunsSafe(doc, [{ type: 'bold', text: headingTitle }], {
        x: leftX,
        width: usableWidth,
        fontSize: 14,
        color: accent,
        isRtl,
        arabicFontRegistered,
      });
      const arabicHeading = bilingualArabicHeading(params.language ?? 'en', sec, numLabel);
      if (arabicHeading && arabicFontRegistered) {
        renderPdfRunsSafe(doc, [{ type: 'bold', text: arabicHeading }], {
          x: leftX,
          width: usableWidth,
          fontSize: 13,
          color: accent,
          isRtl: true,
          arabicFontRegistered,
        });
      }
      doc
        .moveTo(leftX, doc.y + 2)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y + 2)
        .strokeColor(accent)
        .lineWidth(1)
        .stroke();
      doc.y += 12;
      doc.x = leftX;

      const cleanText = registry.normalizeText(sec.content || labels.emptySection);
      const blocks = parseRichBlocks(cleanText);

      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        const block = blocks[bIdx]!;

        if (block.type === 'pageBreak') {
          doc.addPage();
          continue;
        }

        if (block.type === 'heading') {
          const size = block.level === 1 ? 13 : block.level === 2 ? 11.5 : 10.5;
          const hHeight = measurePdfRunsHeight(doc, block.runs, {
            fontSize: size,
            width: usableWidth,
            isRtl,
            arabicFontRegistered,
          });
          // Keep subheading with at least 48pt of following block
          if (doc.y + hHeight + 48 > bottomLimit()) {
            doc.addPage();
          }
          doc.moveDown(0.35);
          renderPdfRunsSafe(doc, block.runs, {
            x: leftX,
            width: usableWidth,
            fontSize: size,
            color: accent,
            isRtl,
            arabicFontRegistered,
          });
          doc.moveDown(0.3);
        } else if (block.type === 'paragraph') {
          const pH = measurePdfRunsHeight(doc, block.runs, {
            fontSize: 10,
            width: usableWidth,
            isRtl,
            arabicFontRegistered,
          });
          if (doc.y + Math.min(pH, 36) > bottomLimit()) {
            doc.addPage();
          }
          renderPdfRunsSafe(doc, block.runs, {
            x: leftX,
            width: usableWidth,
            fontSize: 10,
            color: '#1e293b',
            isRtl,
            arabicFontRegistered,
          });
          doc.moveDown(0.5);
        } else if (block.type === 'callout') {
          const textWidth = usableWidth - 14;
          const cH = measurePdfRunsHeight(doc, block.runs, {
            fontSize: 9.5,
            width: textWidth,
            isRtl,
            arabicFontRegistered,
          });
          const boxHeight = cH + 10;
          if (doc.y + boxHeight > bottomLimit()) {
            doc.addPage();
          }
          const startY = doc.y;
          const barX = isRtl ? doc.page.width - doc.page.margins.right - 3 : leftX;
          const textX = isRtl ? leftX : leftX + 12;
          doc.save();
          doc.rect(barX, startY, 3, boxHeight).fill(accent);
          doc.restore();
          doc.y = startY + 4;
          renderPdfRunsSafe(doc, block.runs, {
            x: textX,
            width: textWidth,
            fontSize: 9.5,
            color: '#334155',
            isRtl,
            arabicFontRegistered,
          });
          doc.y = Math.max(doc.y + 4, startY + boxHeight + 6);
          doc.x = leftX;
        } else if (block.type === 'list') {
          for (let i = 0; i < block.items.length; i++) {
            const item = block.items[i]!;
            const indent = 14 + item.level * 14;
            const itemWidth = usableWidth - indent;
            const itemX = isRtl ? leftX : leftX + indent;
            const prefix = block.ordered ? `${i + 1}. ` : '• ';
            const runsForRender: InlineRun[] = isRtl
              ? item.runs
              : [{ type: 'bold', text: prefix }, ...item.runs];

            const itemH = measurePdfRunsHeight(doc, runsForRender, {
              fontSize: 10,
              width: itemWidth,
              isRtl,
              arabicFontRegistered,
            });
            if (doc.y + Math.min(itemH, 32) > bottomLimit()) {
              doc.addPage();
            }

            if (isRtl) {
              const startY = doc.y;
              doc
                .font('Helvetica-Bold')
                .fontSize(10)
                .fillColor('#1e293b')
                .text(prefix.trim(), leftX + itemWidth, startY, {
                  width: indent,
                  align: 'right',
                  lineBreak: false,
                });
              doc.y = startY;
            }

            renderPdfRunsSafe(doc, runsForRender, {
              x: itemX,
              width: itemWidth,
              fontSize: 10,
              color: '#1e293b',
              isRtl,
              arabicFontRegistered,
            });
            doc.moveDown(0.35);
          }
          doc.moveDown(0.25);
        } else if (block.type === 'table') {
          const colCount = Math.max(1, block.headers.length);
          const colWidths = pdfColumnWidths(doc, block, usableWidth, isRtl, arabicFontRegistered);
          /** Left edge of each column; an Arabic table starts at the right-hand side. */
          const colX: number[] = [];
          for (let c = 0, used = 0; c < colCount; c++) {
            used += colWidths[c]!;
            colX.push(isRtl ? leftX + usableWidth - used : leftX + used - colWidths[c]!);
          }

          const measureAndRenderRow = (cells: InlineRun[][], isHeader: boolean, rowIdx: number) => {
            const prepared = cells.slice(0, colCount).map((cellRuns, cIdx) => {
              const colW = colWidths[cIdx]!;
              const rawText = breakLongTokens(runsToPlainString(cellRuns, isRtl), 28);
              const cellHasArabic = containsArabic(rawText);
              const cellIsRtl = cellHasArabic || isRtl;
              const bold = isHeader || (cellRuns.length > 0 && cellRuns.every((r) => r.type === 'bold'));
              const fontName =
                cellHasArabic && arabicFontRegistered
                  ? bold
                    ? 'ArabicFontBold'
                    : 'ArabicFont'
                  : bold
                    ? 'Helvetica-Bold'
                    : 'Helvetica';
              doc.font(fontName).fontSize(8.5);
              const lines = wrapTextToLines(doc, rawText, colW - 10);
              const lineH = doc.currentLineHeight(true) + 2;
              const h = Math.max(24, lines.length * lineH + 10);
              return { rawLines: lines, cellHasArabic, fontName, colW, h, cellIsRtl };
            });

            const rowHeight = Math.max(24, ...prepared.map((p) => p.h));
            if (doc.y + rowHeight > bottomLimit()) {
              doc.addPage();
              if (!isHeader) {
                measureAndRenderRow(block.headers, true, 0);
              }
            }

            const y = doc.y;
            for (const [c, cell] of prepared.entries()) {
              doc
                .rect(colX[c]!, y, cell.colW, rowHeight)
                .fillAndStroke(isHeader ? accent : rowIdx % 2 === 1 ? '#f8fafc' : '#ffffff', '#cbd5e1');
            }

            const cellTextColor = isHeader ? '#ffffff' : '#1e293b';
            for (const [c, cell] of prepared.entries()) {
              const cellX = colX[c]!;
              doc
                .font(cell.fontName)
                .fontSize(8.5)
                .fillColor(cellTextColor);
              let lineY = y + 5;
              const step = doc.currentLineHeight(true) + 2;
              for (const ln of cell.rawLines) {
                if (cell.cellHasArabic && containsArabic(ln)) {
                  renderRtlTokenLine(doc, ln, {
                    x: cellX + 5,
                    width: cell.colW - 10,
                    y: lineY,
                    align: 'right',
                    fontName: cell.fontName,
                    fontSize: 8.5,
                    color: cellTextColor,
                  });
                } else {
                  doc.text(ln, cellX + 5, lineY, {
                    width: cell.colW - 10,
                    align: cell.cellIsRtl ? 'right' : 'left',
                    lineBreak: false,
                  });
                }
                lineY += step;
              }
            }

            doc.y = y + rowHeight;
            doc.x = leftX;
          };

          measureAndRenderRow(block.headers, true, 0);
          block.rows.forEach((r, idx) => measureAndRenderRow(r, false, idx));
          doc.moveDown(0.7);
        }
      }

      doc.moveDown(0.5);
    }

    // Closing pages: only what the sections have not already shown. The internal margin is never printed.
    const closing = closingPages(params);
    const cash = (v: string) => formatLocalCurrency(v, params.currency, currStyle);
    if (closing.prices) {
      const est = closing.prices;
      doc.addPage();
      say(labels.both('Commercial Pricing Summary', 'ملخص الأسعار'), { size: 15, bold: true, color: accent });
      for (const sec of sectionSubtotalRows(est.lineItems)) {
        say(`${sec.title || L('Other items', 'بنود أخرى')}: ${cash(sec.amount)}`);
      }
      say(`${L('Subtotal', 'المجموع')}: ${cash(est.subtotal)}`);
      if (Number(est.discountTotal) !== 0) say(`${L('Discounts', 'الخصومات')}: ${cash(est.discountTotal)}`);
      say(`${L('VAT', 'ضريبة القيمة المضافة')}: ${cash(est.taxAmount)}`);
      say(`${L('Total Proposed Price', 'إجمالي سعر العرض')}: ${cash(est.totalPrice)}`, { bold: true, color: accent });
      const words = amountInWords(est.totalPrice, params.currency, labels.rtl ? 'ar' : 'en');
      if (words) say(words);
    }
    if (closing.terms) {
      doc.moveDown(0.5);
      say(`${L('Assumptions', 'الافتراضات')}: ${closing.terms.assumptions || L('None specified', 'لا يوجد')}`);
      say(`${L('Exclusions', 'الاستثناءات')}: ${closing.terms.exclusions || L('None specified', 'لا يوجد')}`);
    }
    if (closing.manpower) {
      const cm = closing.manpower;
      doc.moveDown(0.8);
      say(labels.both('Manpower Rates', 'أسعار القوى العاملة'), { size: 13, bold: true, color: accent });
      for (const m of cm.manpower) {
        say(L(`${m.title}: ${m.headcount} × ${m.months} months at ${cash(m.monthlyRate)} a month = ${cash(m.total)}`, `${m.title}: العدد ${m.headcount}، الأشهر ${m.months}، السعر الشهري ${cash(m.monthlyRate)}، الإجمالي ${cash(m.total)}`));
      }
      if (cm.manpowerTotal) say(`${L('Manpower total', 'إجمالي القوى العاملة')}: ${cash(cm.manpowerTotal)}`);
    }
    if (closing.schedule) {
      const cm = closing.schedule;
      doc.moveDown(0.6);
      say(labels.both('Payment Schedule', 'جدول الدفعات'), { size: 13, bold: true, color: accent });
      for (const m of cm.schedule) say(`${m.label} (${m.pct}%)${m.trigger ? `${L(',', '،')} ${m.trigger}` : ''}: ${cash(m.amount)}`);
      const terms = [
        cm.advancePct ? `${L('Advance payment', 'الدفعة المقدمة')}: ${cm.advancePct}%` : null,
        cm.retentionPct ? `${L('Retention', 'المحتجز')}: ${cm.retentionPct}%` : null,
        cm.paymentDays !== null ? `${L('Payment period', 'مدة السداد')}: ${cm.paymentDays} ${L('days', 'يومًا')}` : null,
      ].filter(Boolean);
      if (terms.length) say(terms.join(' · '));
    }

    // Clean Deduplicated Endnotes / Source References
    const allCitations = registry.getEntries();
    if (allCitations.length > 0) {
      doc.moveDown(1);
      if (doc.y + 80 > bottomLimit()) doc.addPage();
      say(labels.both('Source References & Traceability Notes', 'المراجع والمصادر'), { size: 13, bold: true, color: accent });
      doc.moveDown(0.2);
      for (const c of allCitations) say(`[${c.number}] ${c.detail}`, { size: 9 });
    }

    // Draw consistent headers and footers safely inside page margins (zero body collision)
    const pageRange = doc.bufferedPageRange();
    for (let i = 0; i < pageRange.count; i++) {
      doc.switchToPage(pageRange.start + i);
      const pWidth = doc.page.width;
      const pHeight = doc.page.height;
      const pLeft = doc.page.margins.left;
      const pUsable = pWidth - doc.page.margins.left - doc.page.margins.right;
      const savedTop = doc.page.margins.top;
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.top = 0;
      doc.page.margins.bottom = 0;

      try {
        const grey = '#64748b';
        // Arabic pages mirror: the document name sits on the right, the page number on the left.
        const wide = pUsable * 0.65;
        const narrow = pUsable * 0.33;
        const mainX = labels.rtl ? pLeft + pUsable - wide : pLeft;
        const otherX = labels.rtl ? pLeft : pLeft + pUsable - narrow;
        const other = labels.rtl ? 'left' : 'right';
        if (i > 0) {
          sayLine(`${docLabel} · ${b?.headerText || params.title}`, mainX, 24, wide, side, { size: 8, color: grey });
          if (params.watermark) sayLine(labels.draftTag, otherX, 24, narrow, other, { size: 7.5, bold: true, color: '#dc2626' });
        }
        sayLine(`${docLabel} · ${b?.footerText || L('Confidential Proposal', 'عرض سري')}`, mainX, pHeight - 32, wide, side, { size: 8, color: grey });
        sayLine(labels.page(i + 1, pageRange.count), otherX, pHeight - 32, narrow, other, { size: 8, color: grey });
      } finally {
        doc.page.margins.top = savedTop;
        doc.page.margins.bottom = savedBottom;
      }
    }

    doc.end();
  });
}

/**
 * Inline runs for Word. In a right-to-left paragraph every run is marked right-to-left too, so Word lays
 * out Arabic words, numbers and Latin terms in the right order (paragraph direction alone is not enough).
 */
function toDocxRuns(runs: InlineRun[], fontFamily: string, rtl = false): TextRun[] {
  const rightToLeft = rtl || undefined;
  return runs.map((r) => {
    switch (r.type) {
      case 'bold':
        return new TextRun({ text: r.text, bold: true, font: fontFamily, rightToLeft });
      case 'italic':
        return new TextRun({ text: r.text, italics: true, font: fontFamily, rightToLeft });
      case 'code':
        return new TextRun({ text: r.text, font: 'Courier New' });
      case 'citation':
        return new TextRun({ text: ` ${r.label}`, bold: true, superScript: true, color: '0369A1', font: fontFamily, rightToLeft });
      case 'needsConfirmation':
        return new TextRun({ text: confirmationLabel(rtl), bold: true, color: 'B45309', font: fontFamily, rightToLeft });
      default:
        return new TextRun({ text: r.text, font: fontFamily, rightToLeft });
    }
  });
}

/** A plain two-or-more column table for document control, revisions and commercial schedules. */
function simpleDocxTable(headers: string[], rows: string[][], fontFamily: string, accentHex: string, rtl = false): Table {
  const margins = { top: 60, bottom: 60, left: 100, right: 100 };
  const cell = (text: string, header: boolean) =>
    new TableCell({
      margins,
      shading: header ? { type: ShadingType.CLEAR, fill: accentHex } : undefined,
      children: [
        new Paragraph({
          bidirectional: rtl,
          alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          children: [new TextRun({ text, bold: header, color: header ? 'FFFFFF' : undefined, font: fontFamily, rightToLeft: rtl || undefined })],
        }),
      ],
    });
  const border = { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: rtl,
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((h) => cell(h, true)) }),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c) => cell(c, false)) })),
    ],
  });
}

async function buildDocxBuffer(params: ExportRenderPayload): Promise<Buffer> {
  const b = params.branding;
  const tpl = params.templateConfig;
  const accentHex = (b?.brandColor ?? '#0f4c81').replace('#', '');
  const fontFamily = tpl?.fontFamily ?? 'Calibri';
  const dateFmt = tpl?.dateFormat ?? 'DD MMM YYYY';
  const currStyle = tpl?.currencyDisplay ?? 'prefix';
const language = params.language ?? 'en';
  const labels = exportLabels(language, params.documentType, dateFmt);
  const docRtl = labels.rtl;
  const dc = labels.both;
  const formattedDeadline = labels.date(params.deadline);
  /** A paragraph of the document's own fixed text, in its direction. */
  const line = (text: string, o: { bold?: boolean; color?: string; heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel]; before?: number; after?: number; center?: boolean } = {}) =>
    new Paragraph({
      heading: o.heading,
      keepNext: Boolean(o.heading),
      bidirectional: docRtl,
      alignment: o.center ? AlignmentType.CENTER : docRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { before: o.before, after: o.after ?? 80 },
      children: [new TextRun({ text, bold: o.bold, color: o.color, font: fontFamily, rightToLeft: docRtl || undefined })],
    });
  const margins = tpl?.marginsMm ?? { top: 20, right: 20, bottom: 20, left: 20 };
  const mmToTwip = (mm: number) => Math.round((mm / 25.4) * 1440);

  const children: Array<Paragraph | Table | TableOfContents> = [];

  if (params.watermark) children.push(line(params.watermark, { bold: true, color: 'DC2626', center: true }));

  const logo = loadRasterLogoBytes(b);
  if (logo) {
    children.push(
      new Paragraph({
        alignment: docRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        children: [
          new ImageRun({
            type: logo.type,
            data: logo.bytes,
            transformation: { width: 96, height: 48 },
          }),
        ],
      })
    );
  }

  const docLabel = labels.document;
  if (b) children.push(line(b.displayName === b.legalName ? b.legalName : `${b.displayName} (${b.legalName})`, { bold: true, color: accentHex }));
  children.push(line(`${params.title} — ${docLabel}`, { heading: HeadingLevel.TITLE }));
  children.push(line(labels.subtitle, { color: '475569', after: 160 }));
  for (const text of [
    `${labels.t('Prepared For', 'مقدم إلى')}: ${params.customerName}`,
    `${labels.t('Opportunity', 'رقم المنافسة')}: ${params.opportunityCode}`,
    `${labels.t('Deadline', 'الموعد النهائي للتقديم')}: ${formattedDeadline}`,
    `${labels.t('Version', 'الإصدار')}: v${params.versionNumber}${params.watermark ? ` (${params.versionHash.slice(0, 12)})` : ''}`,
    b?.address ? `${labels.t('Address', 'العنوان')}: ${b.address}` : '',
    b?.contactEmail || b?.contactPhone ? `${labels.t('Contact', 'التواصل')}: ${[b.contactEmail, b.contactPhone].filter(Boolean).join(' | ')}` : '',
    b?.registrationId ? `${labels.t('Registration ID', 'رقم السجل')}: ${b.registrationId}` : '',
    b?.taxId ? `${labels.t('Tax ID', 'الرقم الضريبي')}: ${b.taxId}` : '',
  ]) {
    if (text) children.push(line(text));
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));

  // Document control and revision history, so a reader knows which version this is and who it is for.
  const classification = labels.classification(params.classification || 'confidential');
  // The fingerprint, the approval status and the internal change notes are for the team, so only a draft has them.
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      keepNext: true,
      bidirectional: docRtl,
      alignment: docRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: [new TextRun({ text: dc('Document control', 'ضبط الوثيقة'), bold: true, color: accentHex, font: fontFamily, rightToLeft: docRtl || undefined })],
    })
  );
  children.push(
    simpleDocxTable(
      [dc('Item', 'البند'), dc('Value', 'القيمة')],
      [
        [dc('Document', 'الوثيقة'), `${params.title} — ${docLabel}`],
        [dc('Prepared for', 'مقدمة إلى'), params.customerName],
        [dc('Reference', 'المرجع'), params.opportunityCode],
        [dc('Version', 'الإصدار'), `v${params.versionNumber}`],
        ...(params.watermark ? [[dc('Content fingerprint', 'بصمة المحتوى'), params.versionHash.slice(0, 16)]] : []),
        [dc('Submission deadline', 'الموعد النهائي للتقديم'), formattedDeadline],
        [dc('Classification', 'التصنيف'), classification],
        ...(params.watermark ? [[dc('Status', 'الحالة'), dc('Draft, not approved for submission', 'مسودة غير معتمدة للتقديم')]] : []),
      ],
      fontFamily,
      accentHex,
      docRtl
    )
  );
  const revisions = params.watermark ? (params.revisions ?? []) : [];
  if (revisions.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
        spacing: { before: 240 },
        bidirectional: docRtl,
        alignment: docRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        children: [new TextRun({ text: dc('Revision history', 'سجل المراجعات'), bold: true, color: accentHex, font: fontFamily, rightToLeft: docRtl || undefined })],
      })
    );
    children.push(
      simpleDocxTable(
        [dc('Version', 'الإصدار'), dc('Date', 'التاريخ'), dc('Change', 'التغيير'), dc('Fingerprint', 'البصمة')],
        revisions.slice(0, 20).map((r) => [`v${r.version}`, formatLocalDate(r.date, dateFmt, docRtl ? 'ar' : 'en'), r.note || '—', r.hash.slice(0, 12)]),
        fontFamily,
        accentHex,
        docRtl
      )
    );
  }
  children.push(new Paragraph({ children: [new PageBreak()] }));

  // Table of contents as a Word field: it lists every heading with a link, and Word fills in the page
  // numbers when it opens the file (it asks to update the table). Bilingual offers list the Arabic
  // heading under each English one, since those are level-2 headings.
  children.push(
    new Paragraph({
      keepNext: true,
      bidirectional: docRtl,
      alignment: docRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { after: language === 'bilingual' ? 40 : 140 },
      children: [new TextRun({ text: docRtl ? TOC_TITLE_AR : 'Table of Contents', bold: true, size: 32, color: accentHex, font: fontFamily, rightToLeft: docRtl || undefined })],
    })
  );
  if (language === 'bilingual') {
    children.push(
      new Paragraph({
        keepNext: true,
        bidirectional: true,
        alignment: AlignmentType.RIGHT,
        spacing: { after: 140 },
        children: [new TextRun({ text: TOC_TITLE_AR, bold: true, size: 28, font: fontFamily, rightToLeft: true })],
      })
    );
  }
  children.push(new TableOfContents(docRtl ? TOC_TITLE_AR : 'Table of Contents', { hyperlink: true, headingStyleRange: '1-2' }));
  children.push(new Paragraph({ children: [new PageBreak()] }));

  const registry = new CitationRegistry(params.sourceLookup);

  for (let sIdx = 0; sIdx < params.sections.length; sIdx++) {
    const sec = params.sections[sIdx]!;
    const isRtl = sec.rtlDirection === 'rtl';
    const numLabel = sec.sectionNumber || `${sIdx + 1}.`;
    const headingTitle = sec.title.startsWith(numLabel) ? sec.title : `${numLabel} ${sec.title}`;

    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        bidirectional: isRtl,
        alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        spacing: { before: 240, after: 140 },
        children: [new TextRun({ text: headingTitle, bold: true, color: accentHex, font: fontFamily, rightToLeft: isRtl || undefined })],
      })
    );
    const arabicHeading = bilingualArabicHeading(params.language ?? 'en', sec, numLabel);
    if (arabicHeading) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          spacing: { before: 0, after: 140 },
          children: [new TextRun({ text: arabicHeading, bold: true, color: accentHex, font: fontFamily, rightToLeft: true })],
        })
      );
    }

    const cleanText = registry.normalizeText(sec.content || labels.emptySection);
    const blocks = parseRichBlocks(cleanText);

    for (const block of blocks) {
      if (block.type === 'pageBreak') {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      } else if (block.type === 'heading') {
        children.push(
          new Paragraph({
            heading: block.level === 1 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
            keepNext: true,
            bidirectional: isRtl,
            alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
            spacing: { before: 180, after: 100 },
            children: toDocxRuns(block.runs, fontFamily, isRtl),
          })
        );
      } else if (block.type === 'paragraph' || block.type === 'callout') {
        children.push(
          new Paragraph({
            bidirectional: isRtl,
            alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
            keepLines: block.type === 'callout',
            spacing: { after: 140 },
            children: toDocxRuns(block.runs, fontFamily, isRtl),
          })
        );
      } else if (block.type === 'list') {
        block.items.forEach((item, idx) => {
          const runs = block.ordered
            ? [new TextRun({ text: `${idx + 1}. `, bold: true, font: fontFamily, rightToLeft: isRtl || undefined }), ...toDocxRuns(item.runs, fontFamily, isRtl)]
            : toDocxRuns(item.runs, fontFamily, isRtl);
          children.push(
            new Paragraph({
              bidirectional: isRtl,
              alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
              bullet: block.ordered ? undefined : { level: item.level },
              indent: block.ordered ? { left: convertInchesToTwip(0.25 * (item.level + 1)) } : undefined,
              spacing: { after: 100 },
              children: runs,
            })
          );
        });
      } else if (block.type === 'table') {
        const cellMargins = { top: 80, bottom: 80, left: 100, right: 100 };
        const headerRow = new TableRow({
          cantSplit: true,
          tableHeader: true,
          children: block.headers.map(
            (hRuns) =>
              new TableCell({
                margins: cellMargins,
                shading: { type: ShadingType.CLEAR, fill: accentHex },
                children: [
                  new Paragraph({
                    bidirectional: isRtl,
                    alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                    children: [new TextRun({ text: runsToPlainString(hRuns, isRtl), bold: true, color: 'FFFFFF', font: fontFamily, rightToLeft: isRtl || undefined })],
                  }),
                ],
              })
          ),
        });
        const bodyRows = block.rows.map(
          (rowCells) =>
            new TableRow({
              cantSplit: true,
              children: rowCells.map(
                (cRuns) =>
                  new TableCell({
                    margins: cellMargins,
                    children: [
                      new Paragraph({
                        bidirectional: isRtl,
                        alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                        children: toDocxRuns(cRuns, fontFamily, isRtl),
                      }),
                    ],
                  })
              ),
            })
        );
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: isRtl,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            },
            rows: [headerRow, ...bodyRows],
          })
        );
      }
    }
  }

  const closing = closingPages(params);
  const cash = (v: string) => formatLocalCurrency(v, params.currency, currStyle);
  const H1 = { heading: HeadingLevel.HEADING_1, bold: true, color: accentHex, before: 240, after: 120 };
  const H2 = { ...H1, heading: HeadingLevel.HEADING_2 };
  if (closing.prices) {
    const est = closing.prices;
    const words = amountInWords(est.totalPrice, params.currency, docRtl ? 'ar' : 'en');
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(line(dc('Commercial Summary', 'ملخص الأسعار'), H1));
    children.push(
      simpleDocxTable(
        [dc('Item', 'البند'), dc('Amount', 'المبلغ')],
        [
          ...sectionSubtotalRows(est.lineItems).map((sec) => [sec.title || dc('Other items', 'بنود أخرى'), cash(sec.amount)]),
          [dc('Subtotal', 'المجموع'), cash(est.subtotal)],
          ...(Number(est.discountTotal) !== 0 ? [[dc('Discounts', 'الخصومات'), cash(est.discountTotal)]] : []),
          [dc('VAT', 'ضريبة القيمة المضافة'), cash(est.taxAmount)],
          [dc('Total Proposed Price', 'إجمالي سعر العرض'), cash(est.totalPrice)],
          ...(words ? [[dc('Total in words', 'الإجمالي كتابةً'), words]] : []),
        ],
        fontFamily,
        accentHex,
        docRtl
      )
    );
  }
  if (closing.terms) {
    children.push(line(`${dc('Assumptions', 'الافتراضات')}: ${closing.terms.assumptions || dc('None', 'لا يوجد')}`, { before: 160 }));
    children.push(line(`${dc('Exclusions', 'الاستثناءات')}: ${closing.terms.exclusions || dc('None', 'لا يوجد')}`));
  }
  if (closing.manpower) {
    const cm = closing.manpower;
    children.push(line(dc('Manpower rates', 'أسعار القوى العاملة'), H2));
    children.push(
      simpleDocxTable(
        [dc('Role', 'الوظيفة'), dc('Headcount', 'العدد'), dc('Months', 'الأشهر'), dc('Monthly rate', 'السعر الشهري'), dc('Total', 'الإجمالي')],
        [
          ...cm.manpower.map((m) => [m.title, String(m.headcount), m.months, cash(m.monthlyRate), cash(m.total)]),
          ...(cm.manpowerTotal ? [[dc('Total', 'الإجمالي'), '', '', '', cash(cm.manpowerTotal)]] : []),
        ],
        fontFamily,
        accentHex,
        docRtl
      )
    );
  }
  if (closing.schedule) {
    const cm = closing.schedule;
    children.push(line(dc('Payment schedule', 'جدول الدفعات'), H2));
    children.push(
      simpleDocxTable(
        [dc('Milestone', 'الدفعة'), '%', dc('When', 'موعد الاستحقاق'), dc('Amount', 'المبلغ')],
        cm.schedule.map((m) => [m.label, m.pct, m.trigger || '—', cash(m.amount)]),
        fontFamily,
        accentHex,
        docRtl
      )
    );
    const terms = [
      cm.advancePct ? `${dc('Advance payment', 'الدفعة المقدمة')}: ${cm.advancePct}%` : null,
      cm.retentionPct ? `${dc('Retention', 'المحتجز')}: ${cm.retentionPct}%` : null,
      cm.paymentDays !== null ? `${dc('Payment period', 'مدة السداد')}: ${cm.paymentDays} ${dc('days', 'يومًا')}` : null,
    ].filter(Boolean);
    if (terms.length) children.push(line(terms.join(' · '), { before: 120 }));
  }

  const allCitations = registry.getEntries();
  if (allCitations.length > 0) {
    children.push(line(dc('Source References & Traceability Notes', 'المراجع والمصادر'), H1));
    for (const c of allCitations) children.push(line(`[${c.number}] ${c.detail}`));
  }

  const doc = new Document({
    // Word refreshes the table of contents and page fields when it opens the file.
    features: { updateFields: true },
    sections: [
      {
        properties: {
          page: {
            size:
              tpl?.pageSize === 'Letter'
                ? { width: 12240, height: 15840 }
                : { width: 11906, height: 16838 },
            margin: {
              top: mmToTwip(margins.top),
              right: mmToTwip(margins.right),
              bottom: mmToTwip(margins.bottom),
              left: mmToTwip(margins.left),
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: docRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                bidirectional: docRtl,
                children: [
                  new TextRun({
                    text: [b?.headerText || params.title, docLabel, classification.toUpperCase()].join(' · '),
                    size: 16,
                    color: '64748B',
                    font: fontFamily,
                    rightToLeft: docRtl || undefined,
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                bidirectional: docRtl,
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: b?.footerText ? `${b.footerText} · ` : '', size: 16, color: '64748B', font: fontFamily, rightToLeft: docRtl || undefined }),
                  new TextRun({ children: [docRtl ? 'الصفحة ' : 'Page ', PageNumber.CURRENT, docRtl ? ' من ' : ' of ', PageNumber.TOTAL_PAGES], size: 16, color: '64748B', font: fontFamily, rightToLeft: docRtl || undefined }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export async function loadBidSourceLookup(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const [files, assets] = await Promise.all([
    db.query<{ id: string; original_name: string }>(
      `SELECT id, original_name FROM source_files WHERE tenant_id = ? AND bid_id = ?`,
      [tenantId, bidId]
    ),
    db.query<{ id: string; title: string }>(
      `SELECT id, title FROM knowledge_assets WHERE tenant_id = ?`,
      [tenantId]
    ),
  ]);
  for (const f of files) map.set(f.id, f.original_name);
  for (const a of assets) map.set(a.id, a.title);
  return map;
}

export async function loadBidTemplateConfig(
  db: DatabaseAdapter,
  tenantId: string,
  templateId: string | null
): Promise<TemplateConfig | null> {
  const row = templateId
    ? await db.queryOne<{ layout_config_json: string }>(
        `SELECT tv.layout_config_json
         FROM document_templates dt
         JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
         WHERE dt.id = ? AND dt.tenant_id = ?`,
        [templateId, tenantId]
      )
    : await db.queryOne<{ layout_config_json: string }>(
        `SELECT tv.layout_config_json
         FROM document_templates dt
         JOIN template_versions tv ON tv.id = dt.current_version_id AND tv.tenant_id = dt.tenant_id
         WHERE dt.tenant_id = ? AND dt.status = 'approved' ORDER BY dt.is_default DESC LIMIT 1`,
        [tenantId]
      );
  if (!row) return null;
  const parsed =
    typeof row.layout_config_json === 'string'
      ? JSON.parse(row.layout_config_json)
      : row.layout_config_json;
  return parsed?.sections ? (parsed as TemplateConfig) : null;
}

export async function generateBidExport(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  documentType?: ProposalDocumentType;
  actorId: string;
  format: 'pdf' | 'docx';
  mode: 'final' | 'draft_preview';
  /** False for roles that may not see prices: a technical template's pricing block is left out. */
  includePrices: boolean;
}): Promise<
  | {
      ok: true;
      exportId: string;
      documentType: ProposalDocumentType;
      fileName: string;
      contentHash: string;
      isDraftWatermark: boolean;
      brandingSnapshotId: string | null;
    }
  | { ok: false; status: number; reasons: string[] }
> {
  const { db, tenantId, bidId, actorId, format, mode, documentType = 'technical' } = params;

  const gate = await evaluateExportGate({ db, tenantId, bidId, documentType });
  if (mode === 'final' && !gate.canExportFinal) {
    await recordAuditEvent(db, {
      tenantId,
      actorId,
      eventType: 'export.denied',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { documentType, format, mode, reasons: gate.reasons },
    });
    return { ok: false, status: 403, reasons: gate.reasons };
  }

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
    confidentiality: string | null;
    technical_output_language: string | null;
    commercial_output_language: string | null;
  }>(
    `SELECT id, title, customer_name, opportunity_code, deadline, currency, current_version_id, technical_version_id, commercial_version_id, company_profile_id, template_id, technical_template_id, commercial_template_id, response_language,
            confidentiality, technical_output_language, commercial_output_language
     FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  if (!bid) {
    return { ok: false, status: 404, reasons: ['Bid not found'] };
  }

  const docVersionId =
    documentType === 'commercial'
      ? bid.commercial_version_id
      : (bid.technical_version_id ?? bid.current_version_id);

  const bidVersion = docVersionId
    ? await db.queryOne<{ id: string; version_number: number; content_hash: string }>(
        `SELECT id, version_number, content_hash FROM bid_versions WHERE id = ? AND tenant_id = ? AND document_type = ?`,
        [docVersionId, tenantId, documentType]
      )
    : null;

  const isDraftWatermark = mode === 'draft_preview' || !gate.canExportFinal;

  const brandingSnap = bidVersion
    ? await getOrCaptureBidBrandingSnapshot({
        db,
        tenantId,
        bidId,
        bidVersionId: bidVersion.id,
        companyProfileId: bid.company_profile_id,
        freezeNew: !isDraftWatermark,
      })
    : null;

  const chosenTplId =
    documentType === 'commercial'
      ? (bid.commercial_template_id ?? bid.template_id)
      : (bid.technical_template_id ?? bid.template_id);

  const [sections, estRow, sourceLookup, templateConfig] = await Promise.all([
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
      [tenantId, bidId, documentType]
    ),
    db.queryOne<{
      subtotal: string;
      discount_total: string;
      tax_amount: string;
      total_price: string;
      gross_margin_pct: string;
      assumptions: string;
      exclusions: string;
      line_items_json: string;
    }>(
      `SELECT subtotal, discount_total, tax_amount, total_price, gross_margin_pct, assumptions, exclusions, line_items_json
       FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [tenantId, bidId]
    ),
    loadBidSourceLookup(db, tenantId, bidId),
    loadBidTemplateConfig(db, tenantId, chosenTplId),
  ]);

  // Each document's own output language from the project setup wins over the bid's response language
  // (instructions section 6: a technical proposal in Arabic and a commercial one in English).
  const language = offerLanguage(
    (documentType === 'commercial' ? bid.commercial_output_language : bid.technical_output_language) ?? bid.response_language
  );
  const watermark = isDraftWatermark ? exportLabels(language, documentType, 'DD MMM YYYY').watermark : null;

  const revisions = await db.query<{ version_number: number; created_at: string; summary_note: string; content_hash: string }>(
    `SELECT version_number, created_at, summary_note, content_hash FROM bid_versions
     WHERE tenant_id = ? AND bid_id = ? AND document_type = ? ORDER BY version_number DESC LIMIT 20`,
    [tenantId, bidId, documentType]
  );
  // Only the client-facing side of the commercial model: sell rates, totals and the schedule.
  let commercialModel: ExportRenderPayload['commercialModel'] = null;
  if (documentType === 'commercial') {
    const view = await buildCommercialModelView(db, tenantId, bidId);
    commercialModel = {
      manpower: view.manpower.lines.map((l) => ({ title: l.title, headcount: l.headcount, months: l.months, monthlyRate: l.monthlySellRate, total: l.totalSell })),
      manpowerTotal: view.manpower.lines.length ? view.manpower.totalSell : null,
      schedule: (view.schedule?.milestones ?? []).map((m) => ({ label: m.label, pct: m.pct, amount: m.gross, trigger: m.trigger })),
      advancePct: view.model.paymentTerms.advancePct,
      retentionPct: view.model.paymentTerms.retentionPct,
      paymentDays: view.model.paymentTerms.paymentDays,
    };
  }

  const renderPayload: ExportRenderPayload = {
    documentType,
    title: bid.title,
    customerName: bid.customer_name,
    opportunityCode: bid.opportunity_code,
    deadline: bid.deadline,
    currency: bid.currency,
    versionNumber: bidVersion?.version_number ?? 1,
    versionHash: bidVersion?.content_hash ?? 'unversioned',
    watermark,
    branding: brandingSnap?.payload ?? null,
    templateConfig,
    sourceLookup,
    language,
    classification: bid.confidentiality ?? 'confidential',
    revisions: revisions.map((r) => ({ version: Number(r.version_number), date: String(r.created_at), note: stripEstimateFigures(r.summary_note), hash: r.content_hash })),
    commercialModel,
    sections: sections.map((s) => ({
      key: s.section_key,
      title: cleanSectionTitle(s.title),
      titleAr: arabicSectionTitle(s),
      sectionNumber: s.section_number || '',
      // Notes for the team stay in the draft; an approved document never carries them.
      content: isDraftWatermark ? (s.content ?? '') : stripDraftNotes(s.content ?? ''),
      rtlDirection: s.rtl_direction === 'rtl' ? 'rtl' : 'ltr',
      isOptional: Boolean(s.is_optional),
    })),
    estimate: estRow && params.includePrices
      ? {
          subtotal: estRow.subtotal,
          discountTotal: estRow.discount_total,
          taxAmount: estRow.tax_amount,
          totalPrice: estRow.total_price,
          grossMarginPct: estRow.gross_margin_pct,
          assumptions: estRow.assumptions,
          exclusions: estRow.exclusions,
          lineItems:
            typeof estRow.line_items_json === 'string'
              ? JSON.parse(estRow.line_items_json)
              : estRow.line_items_json,
        }
      : null,
  };

  const buffer =
    format === 'pdf' ? await buildPdfBuffer(renderPayload) : await buildDocxBuffer(renderPayload);

  // Final rendered-artifact review for two-envelope price leakage and commercial confidentiality
  if (mode === 'final') {
    let renderedText = '';
    try {
      if (format === 'docx') {
        const zip = await JSZip.loadAsync(buffer);
        const xml = await zip.file('word/document.xml')?.async('string');
        renderedText = (xml ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      } else {
        const { extractText, getDocumentProxy } = await import('unpdf');
        const proxy = await getDocumentProxy(new Uint8Array(buffer));
        const extracted = await extractText(proxy, { mergePages: true });
        renderedText = Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text ?? '');
      }
    } catch {
      // Fallback to raw section content if artifact text extraction fails
      renderedText = renderPayload.sections.map((s) => `${s.title}\n${s.content}`).join('\n');
    }

    if (documentType === 'technical' && !templateExplicitlyRequiresPricing(templateConfig)) {
      const artifactLeakage = inspectTechnicalPriceLeakage(renderedText);
      if (artifactLeakage.hasLeakage) {
        const reasons = [
          `Final rendered Technical ${format.toUpperCase()} failed Two-Envelope Price Leakage scan (${artifactLeakage.findings[0]?.excerpt ?? 'monetary token'}).`,
        ];
        await recordAuditEvent(db, {
          tenantId,
          actorId,
          eventType: 'export.denied',
          resourceType: 'bid',
          resourceId: bidId,
          metadata: { documentType, format, mode, reasons },
        });
        return { ok: false, status: 403, reasons };
      }
    }

    if (documentType === 'commercial') {
      const confLeakage = inspectCommercialConfidentiality(renderedText);
      if (confLeakage.hasLeakage) {
        const reasons = [
          `Final rendered Commercial ${format.toUpperCase()} exposes confidential internal cost/margin data (${confLeakage.findings[0]?.excerpt ?? 'confidential cost'}).`,
        ];
        await recordAuditEvent(db, {
          tenantId,
          actorId,
          eventType: 'export.denied',
          resourceType: 'bid',
          resourceId: bidId,
          metadata: { documentType, format, mode, reasons },
        });
        return { ok: false, status: 403, reasons };
      }
    }
  }

  const exportId = randomId('exp');
  const contentHash = sha256Hex(buffer);
  const cfg = getConfig();
  const storageKey = `${tenantId}/exports/${exportId}-${documentType}.${format}`;
  const fullPath = path.join(cfg.storageRoot, storageKey);

  const now = new Date().toISOString();
  const bidVersionId = bidVersion?.id ?? gate.currentBidVersionId ?? 'unversioned';
  const brandingSnapshotId = !isDraftWatermark && brandingSnap ? brandingSnap.snapshotId : null;

  const store = async (tx: DatabaseAdapter) => {
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);
    if (!bidVersion) return;
    await tx.execute(
      `INSERT INTO export_artifacts (id, tenant_id, bid_id, document_type, bid_version_id, format, is_draft_watermark, content_hash, storage_key, exported_by, branding_snapshot_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        exportId,
        tenantId,
        bidId,
        documentType,
        bidVersionId,
        format,
        isDraftWatermark ? 1 : 0,
        contentHash,
        storageKey,
        actorId,
        brandingSnapshotId,
        now,
      ]
    );
  };

  if (isDraftWatermark) {
    await store(db);
  } else {
    // Rendering takes seconds, and someone may edit the bid or withdraw an approval meanwhile. The gate
    // is therefore checked again with the bid row locked, and the file is released only if it passes for
    // the very version that was rendered. A change that lands later waits for the lock.
    const reasons = await db.transaction(async (tx) => {
      if (tx.dialect === 'postgres') {
        await tx.query(`SELECT id FROM bids WHERE id = ? AND tenant_id = ? FOR UPDATE`, [bidId, tenantId]);
      }
      const recheck = await evaluateExportGate({ db: tx, tenantId, bidId, documentType });
      const sameVersion =
        recheck.currentBidVersionId === gate.currentBidVersionId &&
        recheck.currentVersionHash === gate.currentVersionHash &&
        bidVersion?.id === gate.currentBidVersionId;
      if (!recheck.canExportFinal || !sameVersion) {
        return ['The bid changed while the file was being prepared, so no file was released. Export it again.', ...recheck.reasons];
      }
      await store(tx);
      const docStatusCol = documentType === 'commercial' ? 'commercial_status' : 'technical_status';
      await tx.execute(
        `UPDATE bids SET ${docStatusCol} = 'exported', status = 'exported', updated_at = ? WHERE id = ? AND tenant_id = ?`,
        [now, bidId, tenantId]
      );
      return null;
    }, tenantId);
    if (reasons) {
      await recordAuditEvent(db, {
        tenantId,
        actorId,
        eventType: 'export.denied',
        resourceType: 'bid',
        resourceId: bidId,
        metadata: { documentType, format, mode, reasons },
      });
      return { ok: false, status: 409, reasons };
    }
  }

  await recordAuditEvent(db, {
    tenantId,
    actorId,
    eventType: isDraftWatermark ? 'export.draft_preview' : 'export.final_approved',
    resourceType: 'export_artifact',
    resourceId: exportId,
    metadata: {
      bidId,
      documentType,
      bidVersionId,
      format,
      contentHash,
      isDraftWatermark,
      brandingSnapshotId,
    },
  });

  return {
    ok: true,
    exportId,
    documentType,
    fileName: `${bid.opportunity_code}-${documentType}-v${bidVersion?.version_number ?? 1}${isDraftWatermark ? '-DRAFT' : ''}.${format}`,
    contentHash,
    isDraftWatermark,
    brandingSnapshotId,
  };
}
