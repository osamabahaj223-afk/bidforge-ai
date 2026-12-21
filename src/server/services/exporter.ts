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
import { inspectCommercialConfidentiality, inspectTechnicalPriceLeakage } from './leakage-guard';
import { templateExplicitlyRequiresPricing } from './template-analyzer';
import { agentReviewState, openCriticalTopics } from './collaboration';
import { fillCollabText } from '@/lib/collaboration/triggers';
import { buildCommercialModelView } from './commercial-model';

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

  const approvals = await db.query<{
    stage: string;
    decision: string;
    is_exception_approval: number | boolean;
  }>(
    `SELECT stage, decision, is_exception_approval
     FROM approvals
     WHERE tenant_id = ? AND bid_id = ? AND document_type = ? AND bid_version_id = ? AND version_hash = ? AND decision = 'approved'`,
    [tenantId, bidId, documentType, version.id, liveHash]
  );

  const approvedSet = new Set(approvals.map((a) => a.stage));
  const missingStages = requiredStages.filter((s) => !approvedSet.has(s));
  const hasSignedMarginException = approvals.some(
    (a) => Boolean(a.is_exception_approval) && a.stage === (policy?.exception_approver_role ?? 'executive_approver')
  );

  const compliance = await runComplianceEvaluation({ db, tenantId, bidId, documentType, persist: false });
  const estimate =
    documentType === 'commercial'
      ? await db.queryOne<{ below_floor: number | boolean }>(
          `SELECT below_floor FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`,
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

function runsToPlainString(runs: InlineRun[]): string {
  return runs
    .map((r) => (r.type === 'needsConfirmation' ? '[Requires Confirmation]' : r.type === 'citation' ? r.label : r.text))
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
    }>;
  } | null;
}

function measurePdfRunsHeight(
  doc: PDFKit.PDFDocument,
  runs: InlineRun[],
  options: { fontSize: number; width: number; isRtl: boolean; arabicFontRegistered: boolean }
): number {
  const fullText = breakLongTokens(runsToPlainString(runs));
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
        doc.text(line, options.x, lineY, { width: options.width, lineBreak: false });
      }
      doc.y = lineY + lineH;
    }
    return;
  }
  doc
    .font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(options.fontSize)
    .fillColor(options.color)
    .text(safe, options.x, doc.y, { width: options.width, lineGap: options.lineGap });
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
  const fullText = breakLongTokens(runsToPlainString(runs));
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
    const formattedDeadline = formatLocalDate(params.deadline, dateFmt, tpl?.languageMode === 'ar' ? 'ar' : 'en');
    const leftX = doc.page.margins.left;
    const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottomLimit = () => doc.page.height - doc.page.margins.bottom;

    // Branded Cover Page (Page 0)
    doc.rect(0, 0, doc.page.width, 18).fill(accent);
    doc.y = doc.page.margins.top + 16;

    if (params.watermark) {
      doc.font('Helvetica-Bold').fillColor('#dc2626').fontSize(11).text(params.watermark, leftX, doc.y, {
        width: usableWidth,
        align: 'center',
      });
      doc.moveDown(1);
    }

    const logo = loadRasterLogoBytes(b);
    if (logo) {
      try {
        doc.image(logo.bytes, leftX, doc.y, { fit: [120, 60] });
        doc.y += 72;
      } catch {
        // Ignore gracefully
      }
    }

    const docLabel = params.documentType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal';
    const docSubtitle =
      params.documentType === 'commercial'
        ? 'Commercial Proposal — Pricing, Rate Breakdown, Taxes & Payment Terms'
        : 'Technical Proposal — Scope, Architecture, Delivery Plan & Compliance';

    if (b) {
      drawPlainTextBlock(doc, `${b.displayName} (${b.legalName})`, {
        x: leftX,
        width: usableWidth,
        bold: true,
        fontSize: 12,
        color: accent,
        arabicFontRegistered,
      });
      doc.moveDown(0.4);
    }

    doc.font('Helvetica-Bold').fillColor(accent).fontSize(11).text(docLabel.toUpperCase(), leftX, doc.y, {
      width: usableWidth,
    });
    doc.moveDown(0.2);

    drawPlainTextBlock(doc, `${params.title} — ${docLabel}`, {
      x: leftX,
      width: usableWidth,
      bold: true,
      fontSize: 22,
      color: '#0f172a',
      arabicFontRegistered,
    });
    doc.moveDown(0.3);
    doc.font('Helvetica').fillColor('#475569').fontSize(12).text(docSubtitle, leftX, doc.y, {
      width: usableWidth,
    });
    doc.moveDown(1.2);

    doc.font('Helvetica').fontSize(10).fillColor('#334155');
    const coverLines = [
      `Prepared For: ${params.customerName}`,
      `Opportunity Reference: ${params.opportunityCode}`,
      `Submission Deadline: ${formattedDeadline}`,
      `Snapshot Version: v${params.versionNumber} (${params.versionHash.slice(0, 12)})`,
      b?.address ? `Address: ${b.address}` : null,
      b?.contactEmail || b?.contactPhone
        ? `Proposal Contact: ${[b.contactEmail, b.contactPhone].filter(Boolean).join(' | ')}`
        : null,
      b?.registrationId ? `Registration ID: ${b.registrationId}` : null,
      b?.taxId ? `Tax ID: ${b.taxId}` : null,
    ].filter(Boolean) as string[];

    for (const line of coverLines) {
      drawPlainTextBlock(doc, line, {
        x: leftX,
        width: usableWidth,
        bold: false,
        fontSize: 10,
        color: '#334155',
        arabicFontRegistered,
        lineGap: 3,
      });
      doc.moveDown(0.2);
    }

    // Automatic Table of Contents Page
    doc.addPage();
    const language = params.language ?? 'en';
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

      const cleanText = registry.normalizeText(sec.content || 'Section content pending review.');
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
          const colWidths =
            colCount === 4
              ? [usableWidth * 0.14, usableWidth * 0.38, usableWidth * 0.16, usableWidth * 0.32]
              : Array.from({ length: colCount }, () => usableWidth / colCount);

          const measureAndRenderRow = (cells: InlineRun[][], isHeader: boolean, rowIdx: number) => {
            const prepared = cells.slice(0, colCount).map((cellRuns, cIdx) => {
              const colW = colWidths[cIdx]!;
              const rawText = breakLongTokens(runsToPlainString(cellRuns), 28);
              const cellHasArabic = containsArabic(rawText);
              const cellIsRtl = cellHasArabic || (isRtl && isHeader);
              const fontName =
                cellHasArabic && arabicFontRegistered
                  ? 'ArabicFont'
                  : isHeader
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
            let cursorX = leftX;
            for (const cell of prepared) {
              doc
                .rect(cursorX, y, cell.colW, rowHeight)
                .fillAndStroke(isHeader ? accent : rowIdx % 2 === 1 ? '#f8fafc' : '#ffffff', '#cbd5e1');
              cursorX += cell.colW;
            }

            cursorX = leftX;
            const cellTextColor = isHeader ? '#ffffff' : '#1e293b';
            for (const cell of prepared) {
              doc
                .font(cell.fontName)
                .fontSize(8.5)
                .fillColor(cellTextColor);
              let lineY = y + 5;
              const step = doc.currentLineHeight(true) + 2;
              for (const ln of cell.rawLines) {
                if (cell.cellHasArabic && containsArabic(ln)) {
                  renderRtlTokenLine(doc, ln, {
                    x: cursorX + 5,
                    width: cell.colW - 10,
                    y: lineY,
                    align: 'right',
                    fontName: cell.fontName,
                    fontSize: 8.5,
                    color: cellTextColor,
                  });
                } else {
                  doc.text(ln, cursorX + 5, lineY, {
                    width: cell.colW - 10,
                    align: cell.cellIsRtl ? 'right' : 'left',
                    lineBreak: false,
                  });
                }
                lineY += step;
              }
              cursorX += cell.colW;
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

    // Commercial Summary — only in Commercial Proposal (or if a Technical template explicitly requires pricing)
    const includePricing =
      Boolean(params.estimate) && (params.documentType === 'commercial' || templateExplicitlyRequiresPricing(tpl));
    if (includePricing && params.estimate) {
      doc.addPage();
      doc.font('Helvetica-Bold').fillColor(accent).fontSize(15).text('Commercial Pricing Summary', leftX, doc.y, {
        width: usableWidth,
      });
      doc.moveDown(0.6);
      doc.font('Helvetica').fillColor('#334155').fontSize(10);
      const summaryLines = [
        `Subtotal: ${formatLocalCurrency(params.estimate.subtotal, params.currency, currStyle)}`,
        `Discounts: ${formatLocalCurrency(params.estimate.discountTotal, params.currency, currStyle)}`,
        `Configured VAT/Tax (Requires Finance Confirmation): ${formatLocalCurrency(params.estimate.taxAmount, params.currency, currStyle)}`,
      ];
      for (const line of summaryLines) {
        doc.text(line, leftX, doc.y, { width: usableWidth, lineGap: 3 });
        doc.moveDown(0.2);
      }
      doc.font('Helvetica-Bold').fillColor(accent).text(
        `Total Proposed Price: ${formatLocalCurrency(params.estimate.totalPrice, params.currency, currStyle)}`,
        leftX,
        doc.y,
        { width: usableWidth }
      );
      // The internal margin is never printed in a client document (master prompt: no internal finance figures).
      doc.moveDown(0.5);
      doc.text(breakLongTokens(`Assumptions: ${params.estimate.assumptions || 'None specified'}`), leftX, doc.y, {
        width: usableWidth,
        lineGap: 3,
      });
      doc.moveDown(0.25);
      doc.text(breakLongTokens(`Exclusions: ${params.estimate.exclusions || 'None specified'}`), leftX, doc.y, {
        width: usableWidth,
        lineGap: 3,
      });
    }
    const cm = params.documentType === 'commercial' ? params.commercialModel : null;
    if (cm && (cm.manpower.length > 0 || cm.schedule.length > 0)) {
      const line = (text: string, bold = false) => {
        const t = breakLongTokens(text);
        if (doc.y + doc.heightOfString(t, { width: usableWidth }) > bottomLimit()) doc.addPage();
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fillColor(bold ? accent : '#334155').fontSize(bold ? 13 : 10);
        doc.text(t, leftX, doc.y, { width: usableWidth, lineGap: 3 });
        doc.moveDown(0.2);
      };
      doc.moveDown(0.8);
      if (cm.manpower.length > 0) {
        line('Manpower Rates', true);
        for (const m of cm.manpower) {
          line(`${m.title}: ${m.headcount} × ${m.months} months at ${formatLocalCurrency(m.monthlyRate, params.currency, currStyle)} a month = ${formatLocalCurrency(m.total, params.currency, currStyle)}`);
        }
        if (cm.manpowerTotal) line(`Manpower total: ${formatLocalCurrency(cm.manpowerTotal, params.currency, currStyle)}`);
      }
      if (cm.schedule.length > 0) {
        doc.moveDown(0.4);
        line('Payment Schedule', true);
        for (const m of cm.schedule) {
          line(`${m.label} (${m.pct}%)${m.trigger ? `, ${m.trigger}` : ''}: ${formatLocalCurrency(m.amount, params.currency, currStyle)}`);
        }
        const terms = [
          cm.advancePct ? `Advance payment: ${cm.advancePct}%` : null,
          cm.retentionPct ? `Retention: ${cm.retentionPct}%` : null,
          cm.paymentDays !== null ? `Payment period: ${cm.paymentDays} days` : null,
        ].filter(Boolean);
        if (terms.length) line(terms.join(' · '));
      }
    }

    // Clean Deduplicated Endnotes / Source References
    const allCitations = registry.getEntries();
    if (allCitations.length > 0) {
      doc.moveDown(1);
      if (doc.y + 80 > bottomLimit()) doc.addPage();
      doc.font('Helvetica-Bold').fillColor(accent).fontSize(13).text('Source References & Traceability Notes', leftX, doc.y, {
        width: usableWidth,
      });
      doc.moveDown(0.4);
      doc.font('Helvetica').fontSize(9).fillColor('#334155');
      for (const c of allCitations) {
        const refText = breakLongTokens(`[${c.number}] ${c.detail}`);
        const h = doc.heightOfString(refText, { width: usableWidth }) + 4;
        if (doc.y + h > bottomLimit()) {
          doc.addPage();
          doc.font('Helvetica').fontSize(9).fillColor('#334155');
        }
        doc.text(refText, leftX, doc.y, { width: usableWidth, lineGap: 2 });
        doc.moveDown(0.15);
      }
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
        if (i > 0) {
          const hdrText = `${docLabel} · ${b?.headerText || params.title}`;
          doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(hdrText, pLeft, 24, {
            width: pUsable * 0.65,
            align: 'left',
            lineBreak: false,
            ellipsis: true,
          });
          if (params.watermark) {
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#dc2626').text('DRAFT — NOT APPROVED', pLeft + pUsable * 0.65, 24, {
              width: pUsable * 0.35,
              align: 'right',
              lineBreak: false,
            });
          }
        }

        const footerLeft = `${docLabel} · ${b?.footerText || 'Confidential Proposal'}`;
        doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(footerLeft, pLeft, pHeight - 32, {
          width: pUsable * 0.75,
          align: 'left',
          lineBreak: false,
          ellipsis: true,
        });
        doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(`Page ${i + 1} of ${pageRange.count}`, pLeft + pUsable * 0.75, pHeight - 32, {
          width: pUsable * 0.25,
          align: 'right',
          lineBreak: false,
        });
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
        return new TextRun({ text: rtl ? '[يتطلب تأكيدًا]' : '[Requires Confirmation]', bold: true, color: 'B45309', font: fontFamily, rightToLeft });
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
  const formattedDeadline = formatLocalDate(params.deadline, dateFmt, tpl?.languageMode === 'ar' ? 'ar' : 'en');
  const margins = tpl?.marginsMm ?? { top: 20, right: 20, bottom: 20, left: 20 };
  const mmToTwip = (mm: number) => Math.round((mm / 25.4) * 1440);

  const children: Array<Paragraph | Table | TableOfContents> = [];

  if (params.watermark) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: params.watermark, bold: true, color: 'DC2626', font: fontFamily })],
      })
    );
  }

  const logo = loadRasterLogoBytes(b);
  if (logo) {
    children.push(
      new Paragraph({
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

  if (b) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `${b.displayName} (${b.legalName})`,
            bold: true,
            color: accentHex,
            font: fontFamily,
          }),
        ],
      })
    );
  }

  const docLabel = params.documentType === 'commercial' ? 'Commercial Proposal' : 'Technical Proposal';
  const docSubtitle =
    params.documentType === 'commercial'
      ? 'Commercial Proposal — Pricing, Rate Breakdown, Taxes & Payment Terms'
      : 'Technical Proposal — Scope, Architecture, Delivery Plan & Compliance';

  children.push(
    new Paragraph({
      text: `${params.title} — ${docLabel}`,
      heading: HeadingLevel.TITLE,
      keepNext: true,
    })
  );
  children.push(
    new Paragraph({
      spacing: { after: 160 },
      children: [new TextRun({ text: docSubtitle, color: '475569', font: fontFamily })],
    })
  );
  children.push(
    new Paragraph({
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: `Prepared For: ${params.customerName} | Opportunity: ${params.opportunityCode} | Deadline: ${formattedDeadline} | Version v${params.versionNumber} (${params.versionHash.slice(0, 12)})`,
          font: fontFamily,
        }),
      ],
    })
  );
  if (b?.address) children.push(new Paragraph({ text: `Address: ${b.address}` }));
  if (b?.contactEmail || b?.contactPhone) {
    children.push(
      new Paragraph({ text: `Contact: ${[b.contactEmail, b.contactPhone].filter(Boolean).join(' | ')}` })
    );
  }
  if (b?.registrationId) children.push(new Paragraph({ text: `Registration ID: ${b.registrationId}` }));
  if (b?.taxId) children.push(new Paragraph({ text: `Tax ID: ${b.taxId}` }));

  children.push(new Paragraph({ children: [new PageBreak()] }));

  const language = params.language ?? 'en';
  const docRtl = language === 'ar';

  // Document control and revision history, so a reader knows which version this is and who it is for.
  const dc = (en: string, ar: string) => (docRtl ? ar : language === 'bilingual' ? `${en} / ${ar}` : en);
  const classification = (params.classification || 'confidential').replace(/_/g, ' ');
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
        [dc('Content fingerprint', 'بصمة المحتوى'), params.versionHash.slice(0, 16)],
        [dc('Submission deadline', 'الموعد النهائي للتقديم'), formattedDeadline],
        [dc('Classification', 'التصنيف'), classification],
        [dc('Status', 'الحالة'), params.watermark ? dc('Draft, not approved for submission', 'مسودة غير معتمدة للتقديم') : dc('Approved for submission', 'معتمدة للتقديم')],
      ],
      fontFamily,
      accentHex,
      docRtl
    )
  );
  const revisions = params.revisions ?? [];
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

    const cleanText = registry.normalizeText(sec.content || 'Section content pending review.');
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
                    children: [new TextRun({ text: runsToPlainString(hRuns), bold: true, color: 'FFFFFF', font: fontFamily, rightToLeft: isRtl || undefined })],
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

  const includePricingDocx =
    Boolean(params.estimate) && (params.documentType === 'commercial' || templateExplicitlyRequiresPricing(tpl));
  if (includePricingDocx && params.estimate) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(new Paragraph({ text: 'Commercial Summary', heading: HeadingLevel.HEADING_1, keepNext: true }));
    children.push(new Paragraph({ text: `Subtotal: ${formatLocalCurrency(params.estimate.subtotal, params.currency, currStyle)}` }));
    children.push(new Paragraph({ text: `Discounts: ${formatLocalCurrency(params.estimate.discountTotal, params.currency, currStyle)}` }));
    children.push(new Paragraph({ text: `Tax/VAT (Requires Confirmation): ${formatLocalCurrency(params.estimate.taxAmount, params.currency, currStyle)}` }));
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: `Total Proposed Price: ${formatLocalCurrency(params.estimate.totalPrice, params.currency, currStyle)}`,
            bold: true,
            color: accentHex,
            font: fontFamily,
          }),
        ],
      })
    );
    children.push(new Paragraph({ text: `Assumptions: ${params.estimate.assumptions || 'None'}` }));
    children.push(new Paragraph({ text: `Exclusions: ${params.estimate.exclusions || 'None'}` }));
  }
  const cmDocx = params.documentType === 'commercial' ? params.commercialModel : null;
  if (cmDocx && cmDocx.manpower.length > 0) {
    children.push(new Paragraph({ text: dc('Manpower rates', 'أسعار القوى العاملة'), heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 240, after: 120 } }));
    children.push(
      simpleDocxTable(
        [dc('Role', 'الوظيفة'), dc('Headcount', 'العدد'), dc('Months', 'الأشهر'), dc('Monthly rate', 'السعر الشهري'), dc('Total', 'الإجمالي')],
        [
          ...cmDocx.manpower.map((m) => [m.title, String(m.headcount), m.months, formatLocalCurrency(m.monthlyRate, params.currency, currStyle), formatLocalCurrency(m.total, params.currency, currStyle)]),
          ...(cmDocx.manpowerTotal ? [[dc('Total', 'الإجمالي'), '', '', '', formatLocalCurrency(cmDocx.manpowerTotal, params.currency, currStyle)]] : []),
        ],
        fontFamily,
        accentHex,
        docRtl
      )
    );
  }
  if (cmDocx && cmDocx.schedule.length > 0) {
    children.push(new Paragraph({ text: dc('Payment schedule', 'جدول الدفعات'), heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 240, after: 120 } }));
    children.push(
      simpleDocxTable(
        [dc('Milestone', 'الدفعة'), '%', dc('When', 'موعد الاستحقاق'), dc('Amount', 'المبلغ')],
        cmDocx.schedule.map((m) => [m.label, m.pct, m.trigger || '—', formatLocalCurrency(m.amount, params.currency, currStyle)]),
        fontFamily,
        accentHex,
        docRtl
      )
    );
    const terms = [
      cmDocx.advancePct ? `${dc('Advance payment', 'الدفعة المقدمة')}: ${cmDocx.advancePct}%` : null,
      cmDocx.retentionPct ? `${dc('Retention', 'المحتجز')}: ${cmDocx.retentionPct}%` : null,
      cmDocx.paymentDays !== null ? `${dc('Payment period', 'مدة السداد')}: ${cmDocx.paymentDays}` : null,
    ].filter(Boolean);
    if (terms.length) children.push(new Paragraph({ spacing: { before: 120 }, text: terms.join(' · ') }));
  }

  const allCitations = registry.getEntries();
  if (allCitations.length > 0) {
    children.push(
      new Paragraph({
        text: 'Source References & Traceability Notes',
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        spacing: { before: 240, after: 120 },
      })
    );
    for (const c of allCitations) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({ text: `[${c.number}] `, bold: true, color: '0369A1', font: fontFamily }),
            new TextRun({ text: c.detail, font: fontFamily }),
          ],
        })
      );
    }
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
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: b?.footerText ? `${b.footerText} · ` : '', size: 16, color: '64748B', font: fontFamily }),
                  new TextRun({ children: [docRtl ? 'الصفحة ' : 'Page ', PageNumber.CURRENT, docRtl ? ' من ' : ' of ', PageNumber.TOTAL_PAGES], size: 16, color: '64748B', font: fontFamily }),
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
       FROM estimates WHERE tenant_id = ? AND bid_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [tenantId, bidId]
    ),
    loadBidSourceLookup(db, tenantId, bidId),
    loadBidTemplateConfig(db, tenantId, chosenTplId),
  ]);

  const watermark = isDraftWatermark
    ? `DRAFT ${documentType.toUpperCase()} — NOT APPROVED FOR SUBMISSION (INTERNAL REVIEW ONLY)`
    : null;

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
    // Each document's own output language from the project setup wins over the bid's response language
    // (instructions section 6: a technical proposal in Arabic and a commercial one in English).
    language: offerLanguage(
      (documentType === 'commercial' ? bid.commercial_output_language : bid.technical_output_language) ?? bid.response_language
    ),
    classification: bid.confidentiality ?? 'confidential',
    revisions: revisions.map((r) => ({ version: Number(r.version_number), date: String(r.created_at), note: r.summary_note, hash: r.content_hash })),
    commercialModel,
    sections: sections.map((s) => ({
      title: cleanSectionTitle(s.title),
      titleAr: arabicSectionTitle(s),
      sectionNumber: s.section_number || '',
      content: s.content ?? '',
      rtlDirection: s.rtl_direction === 'rtl' ? 'rtl' : 'ltr',
      isOptional: Boolean(s.is_optional),
    })),
    estimate: estRow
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
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);

  const now = new Date().toISOString();
  const bidVersionId = bidVersion?.id ?? gate.currentBidVersionId ?? 'unversioned';
  const brandingSnapshotId = !isDraftWatermark && brandingSnap ? brandingSnap.snapshotId : null;

  if (bidVersion) {
    await db.execute(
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
  }

  if (!isDraftWatermark) {
    const docStatusCol = documentType === 'commercial' ? 'commercial_status' : 'technical_status';
    await db.execute(
      `UPDATE bids SET ${docStatusCol} = 'exported', status = 'exported', updated_at = ? WHERE id = ? AND tenant_id = ?`,
      [now, bidId, tenantId]
    );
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
